export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { readData, writeData, nextId } from "@/lib/data-store";
import { computeAllVendorsSalarySummary } from "@/lib/vendor-salary";

export async function GET(req: NextRequest) {
  const data = readData();
  const { searchParams } = new URL(req.url);
  const includeUpah = searchParams.get("includeUpah") === "true";

  const suppliers = Array.isArray(data.data_supplier) ? data.data_supplier : [];
  const rawPayments = Array.isArray((data as any).hutang_pembayaran) ? (data as any).hutang_pembayaran : [];

  // Join dengan data supplier
  const hutangSupplier = (data.hutang || [])
    .map((h: any) => {
      const sup = suppliers.find((s: any) => Number(s.id) === Number(h.supplier_id));
      const total = Number(h.total_tagihan || 0);
      const dibayar = Number(h.jumlah_dibayar || 0);
      const sisa = Math.max(0, total - dibayar);
      return {
        ...h,
        supplier_nama: sup ? sup.nama_supplier : "Unknown",
        supplier_kontak: sup ? (sup.kontak || sup.telepon || "") : "",
        sisa,
        status: sisa <= 0 && total > 0 ? "Lunas" : h.status || "Belum Lunas",
      };
    })
    .reverse();

  // Rekap per supplier (dinamis)
  const supplierMap = new Map<number, any>();
  for (const h of hutangSupplier) {
    const sid = Number(h.supplier_id || 0);
    if (!supplierMap.has(sid)) {
      const sup = suppliers.find((s: any) => Number(s.id) === sid);
      supplierMap.set(sid, {
        supplier_id: sid,
        supplier_nama: sup ? sup.nama_supplier : h.supplier_nama || "Unknown",
        kontak: sup ? (sup.kontak || sup.telepon || "") : "",
        total_po: 0,
        po_belum_lunas: 0,
        total_tagihan: 0,
        total_dibayar: 0,
        sisa_hutang: 0,
        jumlah_tahap_bayar: 0,
      });
    }
    const rec = supplierMap.get(sid);
    rec.total_po += 1;
    if (h.sisa > 0) rec.po_belum_lunas += 1;
    rec.total_tagihan += Number(h.total_tagihan || 0);
    rec.total_dibayar += Number(h.jumlah_dibayar || 0);
    rec.sisa_hutang += Number(h.sisa || 0);
  }

  for (const pay of rawPayments) {
    const sid = Number(pay.supplier_id || 0);
    if (supplierMap.has(sid)) {
      supplierMap.get(sid).jumlah_tahap_bayar += 1;
    }
  }

  const rekapSupplier = Array.from(supplierMap.values()).sort(
    (a, b) => b.sisa_hutang - a.sisa_hutang || a.supplier_nama.localeCompare(b.supplier_nama)
  );

  const riwayatPembayaran = [...rawPayments].reverse();

  if (!includeUpah) {
    return NextResponse.json(hutangSupplier);
  }

  const vendorSummaries = computeAllVendorsSalarySummary(data);
  const hutangUpah = vendorSummaries
    .filter((s: any) => s.totalHakGaji > 0 || s.totalSudahDibayar > 0)
    .map((s: any) => ({
      vendorId: s.vendorId,
      kodeVendor: s.kodeVendor,
      namaVendor: s.vendorNama,
      tipeVendor: s.tipe,
      totalPcsSelesai: s.totalPcsSelesai,
      totalTagihan: s.totalHakGaji,
      jumlahDibayar: s.totalSudahDibayar,
      sisaHutang: s.sisaHakGaji,
      status: s.statusPembayaran,
      rincianGajiPerPo: s.rincianGajiPerPo,
      officialSlips: s.officialSlips,
    }));

  const sisaSupplier = hutangSupplier.reduce((sum: number, h: any) => sum + Number(h.sisa || 0), 0);
  const sisaUpah = hutangUpah.reduce((sum: number, u: any) => sum + Number(u.sisaHutang || 0), 0);
  const dibayarSupplier = hutangSupplier.reduce((sum: number, h: any) => sum + Number(h.jumlah_dibayar || 0), 0);
  const dibayarUpah = hutangUpah.reduce((sum: number, u: any) => sum + Number(u.jumlahDibayar || 0), 0);

  return NextResponse.json({
    hutangSupplier,
    hutangUpah,
    rekapSupplier,
    riwayatPembayaran,
    ringkasan: {
      sisaSupplier,
      sisaUpah,
      totalSisaHutang: sisaSupplier + sisaUpah,
      dibayarSupplier,
      dibayarUpah,
      totalSudahDibayar: dibayarSupplier + dibayarUpah,
    },
  });
}

export async function PUT(req: Request) {
  const body = await req.json();
  const data = readData();
  if (!Array.isArray(data.hutang)) data.hutang = [];
  if (!Array.isArray((data as any).hutang_pembayaran)) (data as any).hutang_pembayaran = [];

  const mode = body.mode === "supplier" ? "supplier" : "po";
  const bayarAmount = Math.round(Number(body.bayar_amount) || 0);
  const tanggalBayar = String(body.tanggal || new Date().toISOString().split("T")[0]);
  const metode = String(body.metode || "Transfer Bank");
  const catatan = String(body.catatan || "").trim();

  if (bayarAmount <= 0) {
    return NextResponse.json({ error: "Nominal pembayaran harus lebih dari 0" }, { status: 400 });
  }

  const suppliers = Array.isArray(data.data_supplier) ? data.data_supplier : [];

  // MODE A: BAYAR GABUNGAN TOTAL HUTANG SUPPLIER (PARTIAL / FULL — FIFO DARI PO TERLAMA)
  if (mode === "supplier") {
    const supplierId = Number(body.supplier_id);
    if (!supplierId) {
      return NextResponse.json({ error: "Supplier wajib dipilih" }, { status: 400 });
    }

    const unpaidList = data.hutang
      .filter((h: any) => Number(h.supplier_id) === supplierId && Math.max(0, Number(h.total_tagihan || 0) - Number(h.jumlah_dibayar || 0)) > 0)
      .sort((a: any, b: any) => String(a.tanggal || "").localeCompare(String(b.tanggal || "")) || Number(a.id) - Number(b.id));

    if (unpaidList.length === 0) {
      return NextResponse.json({ error: "Semua tagihan supplier ini sudah lunas" }, { status: 400 });
    }

    const totalSisaSebelum = unpaidList.reduce(
      (sum: number, h: any) => sum + Math.max(0, Number(h.total_tagihan || 0) - Number(h.jumlah_dibayar || 0)),
      0
    );

    if (bayarAmount > totalSisaSebelum) {
      return NextResponse.json(
        { error: `Nominal bayar (Rp ${bayarAmount.toLocaleString("id-ID")}) melebihi total sisa hutang supplier (Rp ${totalSisaSebelum.toLocaleString("id-ID")})` },
        { status: 400 }
      );
    }

    let remaining = bayarAmount;
    const alokasi: any[] = [];

    for (const h of unpaidList) {
      if (remaining <= 0) break;
      const total = Number(h.total_tagihan || 0);
      const dibayar = Number(h.jumlah_dibayar || 0);
      const sisaPo = Math.max(0, total - dibayar);
      const bayarPo = Math.min(remaining, sisaPo);

      h.jumlah_dibayar = dibayar + bayarPo;
      const sisaSesudah = Math.max(0, total - h.jumlah_dibayar);
      h.status = sisaSesudah <= 0 ? "Lunas" : "Belum Lunas";

      alokasi.push({
        hutang_id: h.id,
        po_uid: h.po_uid || `PO-${h.po_id || h.id}`,
        tanggal_po: h.tanggal || "-",
        tagihan_po: total,
        dibayar_tahap_ini: bayarPo,
        sisa_po_sesudah: sisaSesudah,
        status_sesudah: h.status,
      });

      remaining -= bayarPo;
    }

    const sup = suppliers.find((s: any) => Number(s.id) === supplierId);
    const payId = nextId(data, "hutang_pembayaran" as any);
    const prevStageCount = (data as any).hutang_pembayaran.filter((p: any) => Number(p.supplier_id) === supplierId).length;
    const invoice = {
      id: payId,
      no_invoice: `INV-HTG-${String(payId).padStart(4, "0")}`,
      supplier_id: supplierId,
      supplier_nama: sup ? sup.nama_supplier : "Unknown",
      supplier_kontak: sup ? (sup.kontak || sup.telepon || "") : "",
      tahap: prevStageCount + 1,
      mode: "supplier",
      tanggal: tanggalBayar,
      nominal: bayarAmount,
      metode,
      catatan,
      alokasi,
      total_hutang_supplier_sebelum: totalSisaSebelum,
      sisa_hutang_supplier_sesudah: Math.max(0, totalSisaSebelum - bayarAmount),
      createdAt: new Date().toISOString(),
    };

    (data as any).hutang_pembayaran.push(invoice);
    writeData(data);
    return NextResponse.json({ success: true, sisa: invoice.sisa_hutang_supplier_sesudah, invoice });
  }

  // MODE B: BAYAR PER PO (PARTIAL / FULL) + TETAP BUAT INVOICE TAHAP
  const { id } = body;
  if (!id) {
    return NextResponse.json({ error: "Data tidak valid" }, { status: 400 });
  }

  const index = data.hutang.findIndex((h: any) => Number(h.id) === Number(id));
  if (index === -1) return NextResponse.json({ error: "Hutang tidak ditemukan" }, { status: 404 });

  const h = data.hutang[index];
  const supplierId = Number(h.supplier_id || 0);
  const totalSisaSupplierSebelum = data.hutang
    .filter((x: any) => Number(x.supplier_id) === supplierId)
    .reduce((sum: number, x: any) => sum + Math.max(0, Number(x.total_tagihan || 0) - Number(x.jumlah_dibayar || 0)), 0);

  const sisaPoSebelum = Math.max(0, Number(h.total_tagihan || 0) - Number(h.jumlah_dibayar || 0));
  if (bayarAmount > sisaPoSebelum) {
    return NextResponse.json({ error: "Nominal bayar melebihi sisa tagihan PO ini" }, { status: 400 });
  }

  h.jumlah_dibayar = Number(h.jumlah_dibayar || 0) + bayarAmount;
  const sisaPoSesudah = Math.max(0, Number(h.total_tagihan || 0) - h.jumlah_dibayar);
  if (sisaPoSesudah <= 0) {
    h.status = "Lunas";
    h.jumlah_dibayar = Number(h.total_tagihan || 0);
  } else {
    h.status = "Belum Lunas";
  }

  const sup = suppliers.find((s: any) => Number(s.id) === supplierId);
  const payId = nextId(data, "hutang_pembayaran" as any);
  const prevStageCount = (data as any).hutang_pembayaran.filter((p: any) => Number(p.supplier_id) === supplierId).length;
  const invoice = {
    id: payId,
    no_invoice: `INV-HTG-${String(payId).padStart(4, "0")}`,
    supplier_id: supplierId,
    supplier_nama: sup ? sup.nama_supplier : "Unknown",
    supplier_kontak: sup ? (sup.kontak || sup.telepon || "") : "",
    tahap: prevStageCount + 1,
    mode: "po",
    tanggal: tanggalBayar,
    nominal: bayarAmount,
    metode,
    catatan,
    alokasi: [
      {
        hutang_id: h.id,
        po_uid: h.po_uid || `PO-${h.po_id || h.id}`,
        tanggal_po: h.tanggal || "-",
        tagihan_po: Number(h.total_tagihan || 0),
        dibayar_tahap_ini: bayarAmount,
        sisa_po_sesudah: sisaPoSesudah,
        status_sesudah: h.status,
      },
    ],
    total_hutang_supplier_sebelum: totalSisaSupplierSebelum,
    sisa_hutang_supplier_sesudah: Math.max(0, totalSisaSupplierSebelum - bayarAmount),
    createdAt: new Date().toISOString(),
  };

  (data as any).hutang_pembayaran.push(invoice);
  writeData(data);
  return NextResponse.json({ success: true, sisa: sisaPoSesudah, invoice });
}
