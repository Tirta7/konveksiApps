import { NextResponse } from "next/server";
import { readData, writeData } from "@/lib/data-store";
import { findKainIndex, isRollUsed, syncAllKainAndRolls } from "@/lib/kain-sync";
import { cascadeDeadlineFromPemotongan } from "@/lib/deadline-sync";
import { emitEvent } from "@/lib/realtime-hub";

export async function PUT(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const body = await req.json();
  const data = readData();
  if (!data.pemotongan_kain) data.pemotongan_kain = [];
  
  const { id: rawId } = await params;
  const id = Number(rawId);
  const index = data.pemotongan_kain.findIndex((p: any) => p.id === id);
  
  if (index === -1) {
    return NextResponse.json({ error: "Data tidak ditemukan" }, { status: 404 });
  }

  const existingData = data.pemotongan_kain[index];
  const { tanggal, nama_barang, meter_kain, pemakaian_cm, tukang_potong_id, model, total_pcs, sizeBreakdown, status } = body;

  const finalStatus = status || existingData.status || "Selesai";

  // Validasi: jangan izinkan roll yang sudah dipakai PO LAIN ikut dipilih di PO ini
  if (finalStatus !== "Draft" && data.data_kain && Array.isArray(body.selectedRolls) && body.selectedRolls.length > 0) {
    syncAllKainAndRolls(data);
    const kIdx = findKainIndex(data.data_kain, nama_barang);
    if (kIdx !== -1 && Array.isArray(data.data_kain[kIdx].rolls)) {
      const conflictRoll = body.selectedRolls.find((sr: any) => {
        const found = data.data_kain[kIdx].rolls.find((r: any) => sr?.id && String(r.id) === String(sr.id));
        return found && isRollUsed(found) && Number(found.used_in_po_id) !== Number(id);
      });
      if (conflictRoll) {
        return NextResponse.json(
          { error: `Roll (${conflictRoll.meter || 0}m) sudah digunakan di PO pemotongan lain.` },
          { status: 400 }
        );
      }
    }
  }

  // Handle stock changes for item pendukung
  if (data.item_pendukung) {
    const isOldSelesai = existingData.status !== "Draft";
    const isNewSelesai = finalStatus !== "Draft";

    // Revert old item pendukung stock if previously Selesai & sumber === "gudang"
    if (isOldSelesai && Array.isArray(existingData.item_pendukung_used)) {
      for (const oldItem of existingData.item_pendukung_used) {
        if (oldItem.sumber && oldItem.sumber !== "gudang") continue;
        const itIdx = data.item_pendukung.findIndex((ip: any) => ip.id === Number(oldItem.item_id));
        if (itIdx !== -1) {
          data.item_pendukung[itIdx].stok = (Number(data.item_pendukung[itIdx].stok) || 0) + (Number(oldItem.qty) || 0);
        }
      }
    }

    // Deduct new item pendukung stock ONLY if new status is Selesai & sumber === "gudang"
    if (isNewSelesai && Array.isArray(body.item_pendukung_used)) {
      for (const newItem of body.item_pendukung_used) {
        if (newItem.sumber !== "gudang") continue;
        const itIdx = data.item_pendukung.findIndex((ip: any) => ip.id === Number(newItem.item_id));
        if (itIdx !== -1) {
          data.item_pendukung[itIdx].stok = Math.max(0, (Number(data.item_pendukung[itIdx].stok) || 0) - (Number(newItem.qty) || 0));
        }
      }
    }
  }

  // Validate size breakdown so they don't reduce below what's already taken
  for (const s of sizeBreakdown) {
    const oldS = existingData.sizeBreakdown?.find((old: any) => old.size === s.size);
    const oldJumlah = oldS ? Number(oldS.jumlah) : 0;
    const oldSisa = oldS && oldS.sisa !== undefined ? Number(oldS.sisa) : oldJumlah;
    const distributed = oldJumlah - oldSisa;
    const newJumlah = Number(s.jumlah) || 0;
    
    if (newJumlah < distributed) {
      return NextResponse.json({ 
        error: `Size ${s.size} tidak bisa diubah menjadi ${newJumlah}, karena ${distributed} pcs sudah dialokasikan ke CMT.` 
      }, { status: 400 });
    }
  }

  const updatedPemotongan = {
    ...existingData,
    tanggal,
    target_selesai: body.target_selesai !== undefined ? body.target_selesai : (existingData.target_selesai || null),
    nama_barang,
    meter_kain: Number(meter_kain) || 0,
    pemakaian_cm: Number(pemakaian_cm) || 0,
    tukang_potong_id: Number(tukang_potong_id),
    supir_id: body.supir_id !== undefined ? (body.supir_id ? Number(body.supir_id) : null) : (existingData.supir_id || null),
    supir_nama: (() => {
      const sid = body.supir_id !== undefined ? (body.supir_id ? Number(body.supir_id) : null) : (existingData.supir_id || null);
      if (!sid) return "";
      const sp = ((data as any).supir_internal || []).find((s: any) => Number(s.id) === sid);
      return sp ? sp.nama : (body.supir_nama || existingData.supir_nama || "");
    })(),
    model,
    target_warna: body.target_warna !== undefined ? body.target_warna : (existingData.target_warna || ""),
    target_warna_breakdown: body.target_warna_breakdown !== undefined ? body.target_warna_breakdown : (existingData.target_warna_breakdown || []),
    total_pcs: Number(total_pcs),
    jenis_jahitan: body.jenis_jahitan !== undefined ? body.jenis_jahitan : (existingData.jenis_jahitan || ""),
    tipe_benang: body.tipe_benang !== undefined ? body.tipe_benang : (existingData.tipe_benang || ""),
    tipe_resleting: body.tipe_resleting !== undefined ? body.tipe_resleting : (existingData.tipe_resleting || ""),
    catatan_jahitan: body.catatan_jahitan !== undefined ? body.catatan_jahitan : (existingData.catatan_jahitan || ""),
    item_pendukung_used: body.item_pendukung_used !== undefined ? body.item_pendukung_used : (existingData.item_pendukung_used || []),
    sizeBreakdown: sizeBreakdown.map((s: any) => {
      const oldS = existingData.sizeBreakdown?.find((old: any) => old.size === s.size);
      const oldJumlah = oldS ? Number(oldS.jumlah) : 0;
      const oldSisa = oldS && oldS.sisa !== undefined ? Number(oldS.sisa) : oldJumlah;
      const distributed = oldJumlah - oldSisa;
      const newJumlah = Number(s.jumlah) || 0;
      
      return {
        ...s,
        sisa: newJumlah - distributed
      };
    }),
    status: finalStatus,
    selectedRolls: body.selectedRolls || [],
    roll_breakdown: body.roll_breakdown !== undefined ? body.roll_breakdown : (existingData.roll_breakdown || []),
    seri_per_tikel: body.seri_per_tikel !== undefined ? body.seri_per_tikel : (existingData.seri_per_tikel || null),
    isi_per_bundle: body.isi_per_bundle !== undefined ? Number(body.isi_per_bundle) : (existingData.isi_per_bundle || 20)
  };

  const oldTargetSelesai = existingData.target_selesai || null;
  data.pemotongan_kain[index] = updatedPemotongan;

  // Cascade target_selesai ke semua PO CMT, po_pipeline, & produksi_transfers aktif yang terhubung!
  let deadlineSync = null;
  if (body.target_selesai !== undefined && (updatedPemotongan.target_selesai || null) !== oldTargetSelesai) {
    deadlineSync = cascadeDeadlineFromPemotongan(data, id, oldTargetSelesai, updatedPemotongan.target_selesai || null);
  }

  syncAllKainAndRolls(data);
  writeData(data);

  if (deadlineSync && (deadlineSync.updatedPos > 0 || deadlineSync.updatedTransfers > 0)) {
    emitEvent("poUpdated", {
      pemotongan_id: Number(id),
      target_selesai: updatedPemotongan.target_selesai || null,
      updated_pos: deadlineSync.updatedPos,
      updated_transfers: deadlineSync.updatedTransfers,
      affected_vendor_ids: deadlineSync.affectedVendorIds,
      affected_po_nos: deadlineSync.affectedPoNos,
    });
  }

  return NextResponse.json({ success: true, deadlineSync });
}

export async function DELETE(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const data = readData();
  
  const { id: rawId } = await params;
  const id = Number(rawId);
  const index = data.pemotongan_kain?.findIndex((p: any) => p.id === id);
  
  if (index === undefined || index === -1) {
    return NextResponse.json({ error: "Data tidak ditemukan" }, { status: 404 });
  }

  const existingData = data.pemotongan_kain[index];

  // Prevent deletion if it has already been distributed to CMTs
  if (data.po_produksi) {
    const isUsed = data.po_produksi.some((po: any) => po.pemotongan_id === id);
    if (isUsed) {
      return NextResponse.json({ error: "Data pemotongan ini tidak bisa dihapus karena sebagian/seluruh potongannya sudah didistribusikan ke CMT (Sudah ada PO)." }, { status: 400 });
    }
  }

  // Restore item pendukung stock if it was previously Selesai & sumber === "gudang"
  if (existingData.status !== "Draft") {
    if (data.item_pendukung && Array.isArray(existingData.item_pendukung_used)) {
      for (const itemUsed of existingData.item_pendukung_used) {
        if (itemUsed.sumber && itemUsed.sumber !== "gudang") continue;
        const itIdx = data.item_pendukung.findIndex((ip: any) => ip.id === Number(itemUsed.item_id));
        if (itIdx !== -1) {
          data.item_pendukung[itIdx].stok = (Number(data.item_pendukung[itIdx].stok) || 0) + (Number(itemUsed.qty) || 0);
        }
      }
    }
  }

  // Remove data & auto-restore roll availability dynamically via syncAllKainAndRolls
  data.pemotongan_kain.splice(index, 1);
  syncAllKainAndRolls(data);
  writeData(data);
  
  return NextResponse.json({ success: true });
}
