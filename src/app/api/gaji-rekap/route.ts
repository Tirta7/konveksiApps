export const dynamic = "force-dynamic";
import { NextResponse } from "next/server";
import { readData } from "@/lib/data-store";
import { computeVendorSalarySummary } from "@/lib/vendor-salary";

export async function GET() {
  try {
    const data: any = readData();
    const kasbonList: any[] = Array.isArray(data.piutang_karyawan) ? data.piutang_karyawan : [];

    const getKasbonSisa = (tipe: string, id: number | string, nama: string) =>
      kasbonList
        .filter((k) => {
          const sisa = Math.max(0, Number(k.nominal || 0) - Number(k.jumlah_dibayar || 0));
          if (sisa <= 0) return false;
          if (k.tipe_akun === tipe && k.akun_id != null && String(k.akun_id) === String(id)) return true;
          return String(k.nama_akun || "").trim().toLowerCase() === String(nama || "").trim().toLowerCase();
        })
        .reduce((s, k) => s + Math.max(0, Number(k.nominal || 0) - Number(k.jumlah_dibayar || 0)), 0);

    // 1. Rekap Gaji Tukang Potong (dari pemotongan_kain non-Draft)
    const potList: any[] = Array.isArray(data.pemotongan_kain) ? data.pemotongan_kain : [];
    const tukangPotong = (data.tukang_potong || []).map((t: any) => {
      const mySpks = potList.filter(
        (p) => Number(p.tukang_potong_id) === Number(t.id) && String(p.status || "").toLowerCase() !== "draft"
      );
      const totalSpk = mySpks.length;
      const totalPcs = mySpks.reduce(
        (s, p) =>
          s +
          ((Array.isArray(p.sizeBreakdown) ? p.sizeBreakdown.reduce((a: number, b: any) => a + Number(b.jumlah || 0), 0) : 0) ||
            Number(p.total_pcs || 0)),
        0
      );
      const totalMeter = Math.round(mySpks.reduce((s, p) => s + Number(p.meter_kain || 0), 0) * 10) / 10;
      const tarifPerPcs = Number(t.upah_per_pcs ?? t.tarif_per_pcs ?? t.gaji_per_pcs ?? 0);
      const totalBruto = Math.round(totalPcs * tarifPerPcs);
      const kasbonAktif = getKasbonSisa("tukang_potong", t.id, t.nama);
      const gajiBersih = Math.max(0, totalBruto - kasbonAktif);
      return {
        id: t.id,
        kode: t.kode || "-",
        nama: t.nama,
        kontak: t.kontak || "",
        tarifPerPcs,
        totalSpk,
        totalPcs,
        totalMeter,
        totalBruto,
        kasbonAktif,
        gajiBersih,
      };
    });

    // 2. Rekap Gaji Semua Vendor (CMT, Washing, Bersih Benang, Finishing)
    const vendors = (data.vendors || []).map((v: any) => {
      const sum: any = computeVendorSalarySummary(data, v);
      const kasbonAktif = getKasbonSisa("vendor", v.id, v.nama);
      const sisaHak = Number(sum?.sisaHak ?? sum?.sisaUpah ?? 0);
      const siapCairBersih = Math.max(0, sisaHak - kasbonAktif);
      return {
        id: v.id,
        kode: v.kodeVendor || v.kode || "-",
        nama: v.nama,
        tipe: String(v.tipe || "cmt").toUpperCase(),
        kontak: v.kontak || "",
        totalPcsSelesai: Number(sum?.totalPcsSelesai ?? sum?.totalPcs ?? 0),
        totalHakUpah: Number(sum?.totalHak ?? sum?.totalUpah ?? 0),
        totalDibayar: Number(sum?.totalDibayar ?? 0),
        sisaHak,
        kasbonAktif,
        siapCairBersih,
      };
    });

    const totalGajiTukangBruto = tukangPotong.reduce((s: number, x: any) => s + x.totalBruto, 0);
    const totalGajiVendorSisa = vendors.reduce((s: number, x: any) => s + x.sisaHak, 0);
    const totalKasbonAktif = kasbonList.reduce(
      (s, k) => s + Math.max(0, Number(k.nominal || 0) - Number(k.jumlah_dibayar || 0)),
      0
    );

    return NextResponse.json({
      tukangPotong,
      vendors,
      totalGajiTukangBruto,
      totalGajiVendorSisa,
      totalKasbonAktif,
    });
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || "Gagal memuat rekap gaji" }, { status: 500 });
  }
}
