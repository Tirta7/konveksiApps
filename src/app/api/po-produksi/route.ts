export const dynamic = "force-dynamic";
﻿import { NextRequest, NextResponse } from "next/server";
import { readData, writeData, nextId } from "@/lib/data-store";
import { getCmtCompletion, cmtReports } from "@/lib/po-lifecycle";
import { vendorStageSummary } from "@/lib/stock";
import { cascadeDeadlineFromPo } from "@/lib/deadline-sync";
import { emitEvent } from "@/lib/realtime-hub";
import crypto from "crypto";
import QRCode from "qrcode";

export async function GET() {
  const data = readData();
  
  // (Washing dihitung via vendorStageSummary — transfer vendor riil, tahap via resolver bersama)

  // Calculate saldo for each PO
  const poList = data.po_produksi.map((po: any) => {
    // Hanya laporan CMT pemegang PO (laporan washing/vendor lanjutan tidak dihitung sebagai jahit)
    const myCmtReports = cmtReports(data, po);
    const cmtReportIds = new Set(myCmtReports.map((r: any) => r.id));
    const pengambilans = data.po_pengambilan.filter((p: any) =>
      p.poId === po.id && (p.laporanId == null || cmtReportIds.has(p.laporanId))
    );
    const totalDiambil = pengambilans.reduce((sum: number, p: any) => sum + p.jumlahDiambil, 0);
    const sisa = po.jumlahTerbit - totalDiambil;
    const cmt = getCmtCompletion(data, po);

    // CMT progress
    const progresRecords = myCmtReports;
    const approvedRecords = progresRecords.filter((p: any) => p.status === "Diverifikasi" || p.status === "Diterima");
    const pendingRecords = progresRecords.filter((p: any) => p.status === "Menunggu" || p.status === "Pending");

    const sizeProgress: Record<string, number> = {};
    const sizePending: Record<string, number> = {};
    for (const rec of approvedRecords) {
      for (const item of (rec.items || [])) {
        sizeProgress[item.size] = (sizeProgress[item.size] || 0) + Number(item.jumlah || 0);
      }
    }
    for (const rec of pendingRecords) {
      for (const item of (rec.items || [])) {
        sizePending[item.size] = (sizePending[item.size] || 0) + Number(item.jumlah || 0);
      }
    }

    const totalDilaporkan = [...approvedRecords, ...pendingRecords]
      .reduce((sum: number, rec: any) => sum + (rec.items || []).reduce((s2: number, i: any) => s2 + Number(i.jumlah || 0), 0), 0);
    const totalDisetujui = approvedRecords
      .reduce((sum: number, rec: any) => sum + (rec.items || []).reduce((s2: number, i: any) => s2 + Number(i.jumlah || 0), 0), 0);
    const pctCmt = po.jumlahTerbit > 0 ? Math.round((totalDilaporkan / po.jumlahTerbit) * 100) : 0;
    const pctDisetujui = po.jumlahTerbit > 0 ? Math.round((totalDisetujui / po.jumlahTerbit) * 100) : 0;

    // Washing progress (hanya pengiriman ke vendor washing; pool/penarikan tidak dihitung)
    const ws = vendorStageSummary(data, po.id, "washing");
    const washingKirim = ws.kirim;
    const washingACC = ws.approved;
    const washingProses = ws.proses; // still in washing
    const pctWashing = po.jumlahTerbit > 0 ? Math.min(100, Math.round((washingKirim / po.jumlahTerbit) * 100)) : 0;
    const pctWashingACC = po.jumlahTerbit > 0 ? Math.min(100, Math.round((washingACC / po.jumlahTerbit) * 100)) : 0;

    // Target selesai lookup from pemotongan if null
    const pemotongan = (data.pemotongan_kain || []).find((pk: any) => pk.id === po.pemotongan_id);
    const targetSelesai = po.target_selesai || pemotongan?.target_selesai || null;

    // Current stage determination
    let currentStage = "cmt";
    if (washingACC > 0 && washingProses === 0) currentStage = "selesai_washing";
    else if (washingKirim > 0) currentStage = "washing";
    else if (totalDisetujui > 0) currentStage = "siap_tarik";
    else if (totalDilaporkan > 0) currentStage = "dilaporkan";

    // Vendor details lookup
    const vendorObj = (data.vendors || []).find((v: any) => v.id === po.vendorId) || null;

    // Hitung aksesoris proporsional sesuai porsi PO terhadap total batch pemotongan
    const pemoTotal = Number(pemotongan?.total_pcs) || 0;
    const poQty = Number(po.jumlahTerbit) || 0;
    const rawItems = Array.isArray(po.item_pendukung_used)
      ? po.item_pendukung_used
      : (Array.isArray(pemotongan?.item_pendukung_used) ? pemotongan.item_pendukung_used : []);
    const scaledItems = (pemoTotal > 0 && poQty > 0 && poQty < pemoTotal && !po.item_pendukung_scaled)
      ? rawItems.map((it: any) => {
          const origQty = Number(it.qty) || 0;
          const isPerPcs = /^(pcs|pc|biji|buah|set|pasang)$/i.test(String(it.satuan || "").trim());
          const scaledQty = isPerPcs && origQty === pemoTotal
            ? poQty
            : Math.max(origQty > 0 ? 1 : 0, Math.round((origQty * poQty) / pemoTotal));
          return { ...it, qty: scaledQty };
        })
      : rawItems;

    return {
      ...po,
      warna: po.warna || pemotongan?.target_warna || "",
      warna_breakdown: po.warna_breakdown || (po.warna ? [{ warna: po.warna, jumlah: po.jumlahTerbit }] : []),
      nama_kain: po.nama_kain || pemotongan?.nama_barang || "-",
      jenis_jahitan: po.jenis_jahitan || pemotongan?.jenis_jahitan || "",
      tipe_benang: po.tipe_benang || pemotongan?.tipe_benang || "",
      tipe_resleting: po.tipe_resleting || pemotongan?.tipe_resleting || "",
      catatan_jahitan: po.catatan_jahitan || pemotongan?.catatan_jahitan || "",
      item_pendukung_used: scaledItems,
      target_selesai: targetSelesai,
      pemotongan_target_selesai: pemotongan?.target_selesai || null,
      vendor_nama: vendorObj?.nama || null,
      vendor_kode: vendorObj?.kodeVendor || null,
      vendor_tipe: vendorObj?.tipe || null,
      vendor_kontak: vendorObj?.kontak || null,
      vendor: vendorObj,
      supir_id: po.supir_id ?? pemotongan?.supir_id ?? null,
      supir_nama: po.supir_nama || pemotongan?.supir_nama || "",
      totalDiambil,
      sisa,
      sizeProgress,
      sizePending,
      totalDilaporkan,
      totalDisetujui,
      pctCmt,
      pctDisetujui,
      // Washing
      washingKirim,
      washingACC,
      washingProses,
      pctWashing,
      pctWashingACC,
      currentStage,
      // Lifecycle CMT (aturan terpusat: lib/po-lifecycle)
      cmt_selesai: cmt.done,
      cmt_selesai_at: cmt.selesaiAt,
      cmt_menunggu_acc: cmt.waitingAcc,
      cmt_is_overdue: cmt.isOverdue,
      cmt_late_days: cmt.lateDays,
      cmt_terlambat_hari: cmt.done || cmt.waitingAcc ? cmt.lateDays : 0,
      status: sisa <= 0 ? "Closed" : po.status
    };
  }).reverse();

  return NextResponse.json(poList);
}

export async function POST(req: NextRequest) {
  const body = await req.json();
  const data = readData();
  const { pemotonganId, sizeBreakdown, jumlahTerbit, vendorId, catatan } = body;
  
  if (!pemotonganId || !jumlahTerbit || !vendorId || !sizeBreakdown?.length) {
    return NextResponse.json({ error: "Data tidak lengkap" }, { status: 400 });
  }

  // 1. Cari data Pemotongan
  console.log("POST /api/po-produksi", { pemotonganId, receivedBody: body, pemotongan_kain: data.pemotongan_kain.map((x:any)=>x.id) });
  const pemotonganIndex = data.pemotongan_kain.findIndex((p:any) => String(p.id) === String(pemotonganId));
  if (pemotonganIndex === -1) return NextResponse.json({ error: `Stok potongan tidak ditemukan (ID: ${pemotonganId})` }, { status: 404 });
  const pemotongan = data.pemotongan_kain[pemotonganIndex];

  // 2. Cari kode Tukang Potong untuk prefix No PO
  const tukangPotong = data.tukang_potong.find((t:any) => t.id === pemotongan.tukang_potong_id);
  const prefix = tukangPotong ? tukangPotong.kode : "PO";

  // 3. Sinkronkan No PO dengan nomor PO-POT induknya (misal PO-POT-0535 + tukang SJ -> SJ-0535)
  // Jika 1 potongan dipecah ke beberapa CMT, otomatis diberi akhiran -B, -C, dst agar unik & tetap jelas asalnya.
  const baseNoPo = `${prefix}-${String(pemotongan.id).padStart(4, "0")}`;
  let noPo = baseNoPo;
  if (data.po_produksi.some((p: any) => String(p.noPo || "").toUpperCase() === noPo.toUpperCase())) {
    const suffixes = "BCDEFGHIJKLMNOPQRSTUVWXYZ";
    let found = false;
    for (let i = 0; i < suffixes.length; i++) {
      const candidate = `${baseNoPo}-${suffixes[i]}`;
      if (!data.po_produksi.some((p: any) => String(p.noPo || "").toUpperCase() === candidate.toUpperCase())) {
        noPo = candidate;
        found = true;
        break;
      }
    }
    if (!found) {
      noPo = `${baseNoPo}-${Date.now().toString().slice(-3)}`;
    }
  }

  const now = new Date().toISOString();
  const poId = nextId(data, "po_produksi");

  // 4. Kurangi stok sisa di Pemotongan
  for (const requestedSize of sizeBreakdown) {
    const sIndex = pemotongan.sizeBreakdown.findIndex((s:any) => s.size === requestedSize.size);
    if (sIndex !== -1) {
      if (pemotongan.sizeBreakdown[sIndex].sisa < requestedSize.jumlah) {
        return NextResponse.json({ error: `Stok size ${requestedSize.size} tidak mencukupi` }, { status: 400 });
      }
      pemotongan.sizeBreakdown[sIndex].sisa -= requestedSize.jumlah;
    }
  }

  // Olah multi-warna / warna_breakdown
  const rawWarnaBreakdown = Array.isArray(body.warna_breakdown) ? body.warna_breakdown : [];
  let warnaBreakdown: { warna: string; jumlah: number }[] = rawWarnaBreakdown
    .filter((w: any) => w && String(w.warna || "").trim() && Number(w.jumlah || 0) > 0)
    .map((w: any) => ({ warna: String(w.warna).trim(), jumlah: Number(w.jumlah) }));

  if (warnaBreakdown.length === 0) {
    const fallbackWarna = body.warna ? String(body.warna).trim() : (pemotongan.target_warna || "");
    if (fallbackWarna) {
      const parts = fallbackWarna.split(",").map((s: string) => s.trim()).filter(Boolean);
      if (parts.length > 1) {
        const perColor = Math.floor(Number(jumlahTerbit) / parts.length);
        const rem = Number(jumlahTerbit) % parts.length;
        warnaBreakdown = parts.map((w: string, idx: number) => ({
          warna: w,
          jumlah: perColor + (idx === 0 ? rem : 0)
        }));
      } else if (parts.length === 1) {
        warnaBreakdown = [{ warna: parts[0], jumlah: Number(jumlahTerbit) }];
      }
    }
  }

  const warnaStr = warnaBreakdown.length > 0
    ? warnaBreakdown.map((w: any) => w.warna).join(", ")
    : (body.warna ? String(body.warna).trim() : (pemotongan.target_warna || ""));

  const newPo = {
    id: poId,
    noPo,
    model: pemotongan.model,
    warna: warnaStr,
    warna_breakdown: warnaBreakdown,
    pemotongan_id: pemotongan.id,
    nama_kain: pemotongan.nama_barang || "",
    jenis_jahitan: pemotongan.jenis_jahitan || "",
    tipe_benang: pemotongan.tipe_benang || "",
    tipe_resleting: pemotongan.tipe_resleting || "",
    catatan_jahitan: pemotongan.catatan_jahitan || "",
    item_pendukung_scaled: true,
    item_pendukung_used: (() => {
      const src = Array.isArray(pemotongan.item_pendukung_used) ? pemotongan.item_pendukung_used : [];
      const pTotal = Number(pemotongan.total_pcs) || 0;
      const q = Number(jumlahTerbit) || 0;
      if (pTotal > 0 && q > 0 && q < pTotal) {
        return src.map((it: any) => {
          const origQty = Number(it.qty) || 0;
          const isPerPcs = /^(pcs|pc|biji|buah|set|pasang)$/i.test(String(it.satuan || "").trim());
          const scaledQty = isPerPcs && origQty === pTotal
            ? q
            : Math.max(origQty > 0 ? 1 : 0, Math.round((origQty * q) / pTotal));
          return { ...it, qty: scaledQty };
        });
      }
      return src;
    })(),
    sizeBreakdown, // e.g. [{ size: 'M', jumlah: 100 }]
    jumlahTerbit: Number(jumlahTerbit),
    vendorId: Number(vendorId),
    supir_id: body.supir_id ? Number(body.supir_id) : (pemotongan.supir_id || null),
    supir_nama: (() => {
      const sid = body.supir_id ? Number(body.supir_id) : (pemotongan.supir_id || null);
      if (sid) {
        const sp = ((data as any).supir_internal || []).find((s: any) => Number(s.id) === sid);
        if (sp?.nama) return sp.nama;
      }
      return String(body.supir_nama || pemotongan.supir_nama || "");
    })(),
    status: "Open",
    catatan: catatan || "",
    target_selesai: body.target_selesai || null,
    tanggalTerbit: now
  };

  data.po_produksi.push(newPo);

  // Safely initialize arrays if they don't exist yet in the JSON
  if (!data.po_ledgers) data.po_ledgers = [];
  if (!data.barcode_item) data.barcode_item = [];

  // Catat transaksi awal di Ledger
  const warnaNote = warnaBreakdown.length > 1
    ? warnaBreakdown.map((w: any) => `${w.warna} (${w.jumlah} pcs)`).join(" + ")
    : newPo.warna;

  data.po_ledgers.push({
    id: nextId(data, "po_ledgers"),
    poId,
    dari: "SISTEM",
    ke_vendor_id: Number(vendorId),
    jumlah: Number(jumlahTerbit),
    tanggal: now,
    catatan: `Penerbitan PO Awal${warnaNote ? ` · Warna/Washing: ${warnaNote}` : ""}`
  });

  // Antrean kuota warna untuk alokasi per pcs barcode
  const remainingColorQuota: { warna: string; sisa: number }[] = warnaBreakdown.map(w => ({
    warna: w.warna,
    sisa: Number(w.jumlah)
  }));

  // Generate barcodes per item
  for (const sizeItem of sizeBreakdown) {
    const sizeQty = Number(sizeItem.jumlah);

    // Hitung alokasi warna untuk size ini secara proporsional
    const colorsForThisSize: string[] = [];
    if (remainingColorQuota.length > 0) {
      const totalSisa = remainingColorQuota.reduce((s, c) => s + c.sisa, 0);
      let assignedInSize = 0;

      for (let ci = 0; ci < remainingColorQuota.length; ci++) {
        const cq = remainingColorQuota[ci];
        if (ci === remainingColorQuota.length - 1) {
          // Warna terakhir mengambil sisa porsi di size ini
          const take = Math.min(cq.sisa, sizeQty - assignedInSize);
          for (let k = 0; k < take; k++) colorsForThisSize.push(cq.warna);
          cq.sisa -= take;
          assignedInSize += take;
        } else {
          const ratio = totalSisa > 0 ? cq.sisa / totalSisa : 0;
          let take = Math.round(sizeQty * ratio);
          take = Math.min(take, cq.sisa, sizeQty - assignedInSize);
          for (let k = 0; k < take; k++) colorsForThisSize.push(cq.warna);
          cq.sisa -= take;
          assignedInSize += take;
        }
      }

      // Jika masih ada sisa di size ini yang belum teralokasi, ambil dari kuota yang masih ada
      while (colorsForThisSize.length < sizeQty) {
        const available = remainingColorQuota.find(c => c.sisa > 0);
        if (!available) {
          colorsForThisSize.push(warnaBreakdown[0]?.warna || newPo.warna || "");
        } else {
          colorsForThisSize.push(available.warna);
          available.sisa--;
        }
      }
    }

    for (let i = 0; i < sizeItem.jumlah; i++) {
      const barcodeId = nextId(data, "barcode_item");
      const kodeBarcode = `${noPo}-${sizeItem.size}-${String(i + 1).padStart(3, '0')}`;
      const itemWarna = colorsForThisSize[i] || newPo.warna || "";
      
      // Generate QR base64
      const qrData = await QRCode.toDataURL(kodeBarcode);

      data.barcode_item.push({
        id: barcodeId,
        poId,
        noPo,
        model: pemotongan.model,
        warna: itemWarna,
        kodeBarcode,
        size: sizeItem.size,
        qrCode: qrData,
        status: "potong",
        createdAt: now
      });
    }
  }

  writeData(data);
  const poVendor = (data.vendors || []).find((v: any) => Number(v.id) === Number(newPo.vendorId));
  emitEvent("poCreated", {
    po_id: newPo.id,
    no_po: newPo.noPo || "",
    vendor_id: Number(newPo.vendorId || 0),
    vendor_nama: poVendor?.nama || "",
    vendor_kontak: poVendor?.kontak || "",
    vendor_tipe: poVendor?.tipe || "cmt",
    model: newPo.model || "",
    jumlah: Number(newPo.jumlahTerbit || 0),
    target_selesai: newPo.target_selesai || null,
  });
  return NextResponse.json(newPo);
}

// PATCH: Update target_selesai / catatan pada PO Jahit secara langsung & cascade ke SPK Potong, Pipeline, & Transfer aktif
export async function PATCH(req: NextRequest) {
  try {
    const body = await req.json();
    const { id, target_selesai, catatan } = body || {};
    if (!id) {
      return NextResponse.json({ error: "ID PO wajib diisi" }, { status: 400 });
    }
    if (target_selesai !== undefined && target_selesai !== null && String(target_selesai).trim() !== "") {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(String(target_selesai).trim().slice(0, 10))) {
        return NextResponse.json({ error: "Format target_selesai harus YYYY-MM-DD" }, { status: 400 });
      }
    }
    const data = readData();
    const po = (data.po_produksi || []).find((p: any) => String(p.id) === String(id));
    if (!po) {
      return NextResponse.json({ error: "PO tidak ditemukan" }, { status: 404 });
    }
    const oldTarget = po.target_selesai || null;
    if (catatan !== undefined) {
      po.catatan = String(catatan || "");
    }
    let deadlineSync = null;
    if (target_selesai !== undefined) {
      deadlineSync = cascadeDeadlineFromPo(data, id, target_selesai, body.sync_pemotongan !== false);
    }
    writeData(data);
    if (deadlineSync) {
      const poVendor = (data.vendors || []).find((v: any) => Number(v.id) === Number(po.vendorId));
      emitEvent("poUpdated", {
        po_id: Number(id),
        no_po: po.noPo || "",
        vendor_id: Number(po.vendorId || 0),
        vendor_nama: poVendor?.nama || "",
        vendor_kontak: poVendor?.kontak || "",
        model: po.model || "",
        jumlah: Number(po.jumlahTerbit || 0),
        old_target_selesai: oldTarget,
        target_selesai: po.target_selesai || null,
        updated_transfers: deadlineSync.updatedTransfers,
        updated_pemotongan: deadlineSync.updatedPemotongan,
        affected_vendor_ids: deadlineSync.affectedVendorIds,
      });
    }
    return NextResponse.json({ success: true, po, deadlineSync });
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || "Gagal memperbarui PO" }, { status: 500 });
  }
}
