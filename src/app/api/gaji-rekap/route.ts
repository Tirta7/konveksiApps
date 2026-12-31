export const dynamic = "force-dynamic";
import { NextResponse } from "next/server";
import { readData } from "@/lib/data-store";
import { computeVendorSalarySummary } from "@/lib/vendor-salary";

export async function GET() {
  try {
    const data: any = readData();
    const kasbonList: any[] = Array.isArray(data.piutang_karyawan) ? data.piutang_karyawan : [];
    const gajiList: any[] = Array.isArray(data.gaji_cmt) ? data.gaji_cmt : [];

    const getKasbonItems = (tipe: string, id: number | string, nama: string) =>
      kasbonList
        .map((k) => {
          const nominal = Math.max(0, Math.round(Number(k.nominal || 0)));
          const dibayar = Math.min(nominal, Math.max(0, Math.round(Number(k.jumlah_dibayar || 0))));
          const sisa = Math.max(0, nominal - dibayar);
          return { ...k, nominal, jumlah_dibayar: dibayar, sisa };
        })
        .filter((k) => {
          if (k.sisa <= 0) return false;
          if (k.tipe_akun === tipe && k.akun_id != null && String(k.akun_id) === String(id)) return true;
          return String(k.nama_akun || "").trim().toLowerCase() === String(nama || "").trim().toLowerCase();
        });

    // 1. Rekap Gaji Tukang Potong lengkap dengan breakdown per PO Potong, per Model, Riwayat Pembayaran & Kasbon
    const potList: any[] = Array.isArray(data.pemotongan_kain) ? data.pemotongan_kain : [];
    const tukangPotong = (data.tukang_potong || []).map((t: any) => {
      const mySpks = potList
        .filter((p) => Number(p.tukang_potong_id) === Number(t.id) && String(p.status || "").toLowerCase() !== "draft")
        .sort((a, b) => Number(a.id) - Number(b.id));

      const tarifPerPcs = Number(t.upah_per_pcs ?? t.tarif_per_pcs ?? t.gaji_per_pcs ?? 0);
      const myPayouts = gajiList
        .filter(
          (g) =>
            g.entityType === "tukang_potong" && Number(g.tukangPotongId) === Number(t.id) ||
            String(g.cmtId) === `TP-${t.id}`
        )
        .sort((a, b) => new Date(b.tanggal || 0).getTime() - new Date(a.tanggal || 0).getTime());

      const totalSudahDibayar = myPayouts.reduce((s, g) => s + Math.max(0, Number(g.dibayar ?? g.totalGaji ?? 0)), 0);

      // Alokasi pembayaran: spesifik per poId dulu, lalu sisanya FIFO ke PO tertua
      const directPaidByPo = new Map<number, number>();
      let fifoPool = 0;
      for (const g of myPayouts) {
        const amt = Math.max(0, Number(g.dibayar ?? g.totalGaji ?? 0));
        const pId = Number(g.poId ?? g.po_id ?? 0);
        if (pId > 0 && mySpks.some((sp) => Number(sp.id) === pId)) {
          directPaidByPo.set(pId, (directPaidByPo.get(pId) || 0) + amt);
        } else {
          fifoPool += amt;
        }
      }

      const categoryBreakdown: Record<string, { pcs: number; gaji: number; tarif: number }> = {};
      const poBreakdown = mySpks.map((p) => {
        const pcs =
          (Array.isArray(p.sizeBreakdown)
            ? p.sizeBreakdown.reduce((a: number, b: any) => a + Number(b.jumlah || 0), 0)
            : 0) || Number(p.total_pcs || 0);
        const subtotal = Math.round(pcs * tarifPerPcs);
        const direct = directPaidByPo.get(Number(p.id)) || 0;
        const needAfterDirect = Math.max(0, subtotal - direct);
        const fromFifo = Math.min(fifoPool, needAfterDirect);
        fifoPool = Math.max(0, fifoPool - fromFifo);
        const dibayarPo = Math.min(subtotal, direct + fromFifo);
        const sisaHakPo = Math.max(0, subtotal - dibayarPo);
        const statusBayar =
          subtotal === 0 ? "Belum Ada Output" : sisaHakPo === 0 ? "Lunas" : dibayarPo > 0 ? "Sebagian Dibayar" : "Belum Dibayar";

        const modelName = String(p.model || p.nama_barang || "Potong Kain").trim();
        if (!categoryBreakdown[modelName]) {
          categoryBreakdown[modelName] = { pcs: 0, gaji: 0, tarif: tarifPerPcs };
        }
        categoryBreakdown[modelName].pcs += pcs;
        categoryBreakdown[modelName].gaji += subtotal;

        return {
          poId: Number(p.id),
          noPo: `PO-POT-${String(p.id).padStart(4, "0")}`,
          tanggal: p.tanggal || "",
          model: modelName,
          namaKain: p.nama_barang || "-",
          meterKain: Math.round(Number(p.meter_kain || 0) * 10) / 10,
          targetPcs: pcs,
          pcsSelesai: pcs,
          tarif: tarifPerPcs,
          subtotal,
          dibayar: dibayarPo,
          sisaHak: sisaHakPo,
          statusBayar,
          isDone: true,
        };
      });

      const totalSpk = mySpks.length;
      const totalPcs = poBreakdown.reduce((s, r) => s + r.pcsSelesai, 0);
      const totalMeter = Math.round(mySpks.reduce((s, p) => s + Number(p.meter_kain || 0), 0) * 10) / 10;
      const totalBruto = poBreakdown.reduce((s, r) => s + r.subtotal, 0);
      const sisaHakGaji = Math.max(0, totalBruto - totalSudahDibayar);
      const kasbonItems = getKasbonItems("tukang_potong", t.id, t.nama);
      const kasbonAktif = kasbonItems.reduce((s, k) => s + k.sisa, 0);
      const gajiBersih = Math.max(0, sisaHakGaji - kasbonAktif);
      const statusPembayaran =
        totalBruto === 0
          ? "Belum Ada Tagihan"
          : sisaHakGaji === 0
            ? "Lunas"
            : totalSudahDibayar > 0
              ? "Sebagian Dibayar"
              : "Belum Dibayar";

      return {
        id: t.id,
        kode: t.kode || `TP-${t.id}`,
        nama: t.nama,
        kontak: t.kontak || "",
        tarifPerPcs,
        totalSpk,
        totalPcs,
        totalMeter,
        totalBruto,
        totalSudahDibayar,
        sisaHakGaji,
        statusPembayaran,
        kasbonAktif,
        kasbonItems,
        gajiBersih,
        categoryBreakdown,
        poBreakdown,
        gajiRecords: myPayouts,
      };
    });

    // 2. Rekap Gaji Semua Vendor (CMT, Washing, Bersih Benang, Finishing) + Kasbon Items
    const vendors = (data.vendors || []).map((v: any) => {
      const sum: any = computeVendorSalarySummary(data, v);
      const kasbonItems = getKasbonItems("vendor", v.id, v.nama);
      const kasbonAktif = kasbonItems.reduce((s, k) => s + k.sisa, 0);
      const sisaHak = Number(sum?.sisaHakGaji ?? sum?.sisaHak ?? sum?.sisaUpah ?? 0);
      const siapCairBersih = Math.max(0, sisaHak - kasbonAktif);
      return {
        id: v.id,
        kode: v.kodeVendor || v.kode || "-",
        nama: v.nama,
        tipe: String(v.tipe || "cmt").toUpperCase(),
        kontak: v.kontak || "",
        totalPcsSelesai: Number(sum?.totalPcsSelesai ?? sum?.totalPcs ?? 0),
        totalHakUpah: Number(sum?.totalHakGaji ?? sum?.totalHak ?? sum?.totalUpah ?? 0),
        totalDibayar: Number(sum?.totalSudahDibayar ?? sum?.totalDibayar ?? 0),
        sisaHak,
        kasbonAktif,
        kasbonItems,
        siapCairBersih,
      };
    });

    const totalGajiTukangBruto = tukangPotong.reduce((s: number, x: any) => s + x.totalBruto, 0);
    const totalGajiTukangSisa = tukangPotong.reduce((s: number, x: any) => s + x.sisaHakGaji, 0);
    const totalGajiVendorSisa = vendors.reduce((s: number, x: any) => s + x.sisaHak, 0);
    const totalKasbonAktif = kasbonList.reduce(
      (s, k) => s + Math.max(0, Number(k.nominal || 0) - Number(k.jumlah_dibayar || 0)),
      0
    );

    return NextResponse.json({
      tukangPotong,
      vendors,
      totalGajiTukangBruto,
      totalGajiTukangSisa,
      totalGajiVendorSisa,
      totalKasbonAktif,
    });
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || "Gagal memuat rekap gaji" }, { status: 500 });
  }
}
