export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { readData, writeData, nextId } from "@/lib/data-store";
import { computeAllVendorsSalarySummary } from "@/lib/vendor-salary";

function buildPoKainSummary(po: any): string {
  if (!po || !Array.isArray(po.items) || po.items.length === 0) return "";
  return po.items
    .map((it: any) => {
      const nama = String(it.nama_kain || "-").trim();
      const warna = String(it.warna || "").trim();
      const rollCount = Array.isArray(it.roll_details) && it.roll_details.length > 0
        ? it.roll_details.length
        : Number(it.roll || 0);
      const meter = Number(it.meter || 0);
      const harga = Number(it.harga_meter || 0);
      const rollPart = rollCount > 0 ? `${rollCount} Roll` : "";
      const meterPart = meter > 0 ? `${meter.toLocaleString("id-ID")}m` : "";
      const qtyStr = [rollPart, meterPart ? `(${meterPart})` : ""].filter(Boolean).join(" ");
      const hargaPart = harga > 0 ? ` @ Rp ${harga.toLocaleString("id-ID")}/m` : "";
      return `${nama}${warna ? ` (${warna})` : ""}${qtyStr ? ` · ${qtyStr}` : ""}${hargaPart}`;
    })
    .join(" | ");
}

function calcAgingDays(tanggal?: string): number {
  if (!tanggal) return 0;
  const d = new Date(tanggal);
  if (Number.isNaN(d.getTime())) return 0;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  d.setHours(0, 0, 0, 0);
  return Math.max(0, Math.floor((today.getTime() - d.getTime()) / (1000 * 60 * 60 * 24)));
}

export async function GET(req: NextRequest) {
  const data = readData();
  const { searchParams } = new URL(req.url);
  const includeUpah = searchParams.get("includeUpah") === "true";

  const suppliers = Array.isArray(data.data_supplier) ? data.data_supplier : [];
  const purchaseOrders = Array.isArray(data.purchase_orders) ? data.purchase_orders : [];
  const rawPayments = Array.isArray((data as any).hutang_pembayaran) ? (data as any).hutang_pembayaran : [];

  // Join dengan data supplier & detail kain dari purchase_orders
  const hutangSupplier = (data.hutang || [])
    .map((h: any) => {
      const sup = suppliers.find((s: any) => Number(s.id) === Number(h.supplier_id));
      const po = purchaseOrders.find(
        (p: any) => Number(p.id) === Number(h.po_id) || (h.po_uid && String(p.uid) === String(h.po_uid))
      );
      const total = Number(h.total_tagihan || 0);
      const dibayar = Number(h.jumlah_dibayar || 0);
      const sisa = Math.max(0, total - dibayar);
      return {
        ...h,
        supplier_nama: sup ? sup.nama_supplier : "Unknown",
        supplier_kontak: sup ? (sup.kontak || sup.telepon || "") : "",
        kain_ringkasan: buildPoKainSummary(po),
        catatan_po: po?.catatan || "",
        umur_hari: sisa > 0 ? calcAgingDays(h.tanggal) : 0,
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
  const priority = body.priority === "smallest" ? "smallest" : "fifo";
  const selectedIds: number[] = Array.isArray(body.selected_hutang_ids)
    ? body.selected_hutang_ids.map((x: any) => Number(x)).filter((n: number) => n > 0)
    : [];
  const bayarAmount = Math.round(Number(body.bayar_amount) || 0);
  const tanggalBayar = String(body.tanggal || new Date().toISOString().split("T")[0]);
  const metode = String(body.metode || "Transfer Bank");
  const catatan = String(body.catatan || "").trim();

  if (bayarAmount <= 0) {
    return NextResponse.json({ error: "Nominal pembayaran harus lebih dari 0" }, { status: 400 });
  }

  const suppliers = Array.isArray(data.data_supplier) ? data.data_supplier : [];
  const purchaseOrders = Array.isArray(data.purchase_orders) ? data.purchase_orders : [];

  // MODE A: BAYAR GABUNGAN TOTAL HUTANG SUPPLIER (PARTIAL / FULL — FIFO / SISA TERKECIL / PO TERPILIH)
  if (mode === "supplier") {
    const supplierId = Number(body.supplier_id);
    if (!supplierId) {
      return NextResponse.json({ error: "Supplier wajib dipilih" }, { status: 400 });
    }

    const allSupplierUnpaid = data.hutang.filter(
      (h: any) => Number(h.supplier_id) === supplierId && Math.max(0, Number(h.total_tagihan || 0) - Number(h.jumlah_dibayar || 0)) > 0
    );

    const targetList = (selectedIds.length > 0
      ? allSupplierUnpaid.filter((h: any) => selectedIds.includes(Number(h.id)))
      : allSupplierUnpaid
    ).sort((a: any, b: any) => {
      if (priority === "smallest") {
        const sa = Math.max(0, Number(a.total_tagihan || 0) - Number(a.jumlah_dibayar || 0));
        const sb = Math.max(0, Number(b.total_tagihan || 0) - Number(b.jumlah_dibayar || 0));
        if (sa !== sb) return sa - sb;
      }
      return String(a.tanggal || "").localeCompare(String(b.tanggal || "")) || Number(a.id) - Number(b.id);
    });

    if (targetList.length === 0) {
      return NextResponse.json({ error: "Tidak ada tagihan belum lunas yang dipilih untuk supplier ini" }, { status: 400 });
    }

    const totalSisaSupplierSebelum = allSupplierUnpaid.reduce(
      (sum: number, h: any) => sum + Math.max(0, Number(h.total_tagihan || 0) - Number(h.jumlah_dibayar || 0)),
      0
    );
    const maxPayableTarget = targetList.reduce(
      (sum: number, h: any) => sum + Math.max(0, Number(h.total_tagihan || 0) - Number(h.jumlah_dibayar || 0)),
      0
    );

    if (bayarAmount > maxPayableTarget) {
      return NextResponse.json(
        { error: `Nominal bayar (Rp ${bayarAmount.toLocaleString("id-ID")}) melebihi sisa tagihan PO terpilih (Rp ${maxPayableTarget.toLocaleString("id-ID")})` },
        { status: 400 }
      );
    }

    let remaining = bayarAmount;
    const alokasi: any[] = [];

    for (const h of targetList) {
      if (remaining <= 0) break;
      const total = Number(h.total_tagihan || 0);
      const dibayar = Number(h.jumlah_dibayar || 0);
      const sisaPo = Math.max(0, total - dibayar);
      const bayarPo = Math.min(remaining, sisaPo);

      h.jumlah_dibayar = dibayar + bayarPo;
      const sisaSesudah = Math.max(0, total - h.jumlah_dibayar);
      h.status = sisaSesudah <= 0 ? "Lunas" : "Belum Lunas";

      const poObj = purchaseOrders.find(
        (p: any) => Number(p.id) === Number(h.po_id) || (h.po_uid && String(p.uid) === String(h.po_uid))
      );

      alokasi.push({
        hutang_id: h.id,
        po_uid: h.po_uid || `PO-${h.po_id || h.id}`,
        tanggal_po: h.tanggal || "-",
        kain_ringkasan: buildPoKainSummary(poObj),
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
      priority,
      tanggal: tanggalBayar,
      nominal: bayarAmount,
      metode,
      catatan,
      alokasi,
      total_hutang_supplier_sebelum: totalSisaSupplierSebelum,
      sisa_hutang_supplier_sesudah: Math.max(0, totalSisaSupplierSebelum - bayarAmount),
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
  const poObj = purchaseOrders.find(
    (p: any) => Number(p.id) === Number(h.po_id) || (h.po_uid && String(p.uid) === String(h.po_uid))
  );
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
        kain_ringkasan: buildPoKainSummary(poObj),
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

export async function DELETE(req: NextRequest) {
  const data = readData();
  const { searchParams } = new URL(req.url);
  const paymentId = Number(searchParams.get("paymentId"));
  if (!paymentId) {
    return NextResponse.json({ error: "ID pembayaran dibutuhkan" }, { status: 400 });
  }

  const list = Array.isArray((data as any).hutang_pembayaran) ? (data as any).hutang_pembayaran : [];
  const idx = list.findIndex((p: any) => Number(p.id) === paymentId);
  if (idx === -1) {
    return NextResponse.json({ error: "Riwayat pembayaran tidak ditemukan" }, { status: 404 });
  }

  const inv = list[idx];
  // Rollback saldo jumlah_dibayar pada setiap PO yang terkena alokasi
  for (const a of inv.alokasi || []) {
    const h = (data.hutang || []).find((x: any) => Number(x.id) === Number(a.hutang_id));
    if (h) {
      h.jumlah_dibayar = Math.max(0, Number(h.jumlah_dibayar || 0) - Number(a.dibayar_tahap_ini || 0));
      h.status = h.jumlah_dibayar >= Number(h.total_tagihan || 0) && Number(h.total_tagihan || 0) > 0 ? "Lunas" : "Belum Lunas";
    }
  }

  list.splice(idx, 1);
  (data as any).hutang_pembayaran = list;
  writeData(data);
  return NextResponse.json({ success: true, message: `Pembayaran ${inv.no_invoice} berhasil dibatalkan & saldo hutang dikembalikan.` });
}
