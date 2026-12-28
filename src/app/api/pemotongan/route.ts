export const dynamic = "force-dynamic";
﻿import { NextResponse } from "next/server";
import { readData, writeData, nextId } from "@/lib/data-store";
import { findKainIndex, isRollUsed, syncAllKainAndRolls } from "@/lib/kain-sync";

export async function GET() {
  const data = readData();
  
  // Join dengan data tukang potong, supir internal & PO Produksi
  const pemotongan = (data.pemotongan_kain || []).map((p: any) => {
    const tp = (data.tukang_potong || []).find((t: any) => t.id === p.tukang_potong_id);
    const sp = ((data as any).supir_internal || []).find((s: any) => Number(s.id) === Number(p.supir_id));
    
    // Ambil history PO berdasarkan pemotongan_id (snake_case)
    const poList = (data.po_produksi || []).filter((po: any) => String(po.pemotongan_id) === String(p.id));
    const distribusi = poList.map((po: any) => {
      const vendor = (data.vendors || []).find((v: any) => String(v.id) === String(po.vendorId));
      return {
        noPo: po.noPo,
        po_id: po.id,
        vendor_nama: vendor ? vendor.nama : "Unknown",
        tanggal: po.tanggalTerbit || po.tanggal,
        jumlahTerbit: po.jumlahTerbit,
        sizeBreakdown: po.sizeBreakdown
      };
    });

    return {
      ...p,
      tukang_potong_nama: tp ? tp.nama : "Unknown",
      tukang_potong_kode: tp ? tp.kode : "??",
      supir_nama: sp ? sp.nama : (p.supir_nama || ""),
      supir_kendaraan: sp ? (sp.kendaraan || "") : "",
      distribusi
    };
  }).reverse();

  return NextResponse.json(pemotongan);
}

export async function POST(req: Request) {
  const body = await req.json();
  const data = readData();
  if (!data.pemotongan_kain) data.pemotongan_kain = [];
  
  const { tanggal, nama_barang, meter_kain, pemakaian_cm, tukang_potong_id, model, total_pcs, sizeBreakdown } = body;

  if (!tanggal || !nama_barang || !tukang_potong_id || !model || !total_pcs || !sizeBreakdown) {
    return NextResponse.json({ error: "Data tidak lengkap" }, { status: 400 });
  }

  const finalStatus = body.status || "Selesai";

  // Dukung nomor PO custom (misal 535 -> PO-POT-0535) agar sinkron dengan nomor cetak ceklist kain / buku lama
  const customNum = body.custom_po_number ? Math.floor(Number(body.custom_po_number)) : 0;
  let newId: number;
  if (customNum > 0) {
    const exists = data.pemotongan_kain.some((p: any) => Number(p.id) === customNum);
    if (exists) {
      return NextResponse.json(
        { error: `Nomor PO-POT-${String(customNum).padStart(4, "0")} sudah digunakan. Silakan pilih nomor lain.` },
        { status: 409 }
      );
    }
    newId = customNum;
    if (!data._counters) data._counters = {};
    data._counters["pemotongan_kain"] = Math.max(Number(data._counters["pemotongan_kain"] || 0), customNum);
  } else {
    const lastPrinted = Number((data as any)._last_printed_po_num || 0);
    const baseNext = nextId(data, "pemotongan_kain" as any);
    newId = Math.max(baseNext, lastPrinted + 1);
    if (!data._counters) data._counters = {};
    data._counters["pemotongan_kain"] = Math.max(Number(data._counters["pemotongan_kain"] || 0), newId);
  }
  // Sinkronkan _last_printed_po_num & bersihkan antrean nota tercetak untuk nomor yang baru terpakai
  (data as any)._last_printed_po_num = Math.max(Number((data as any)._last_printed_po_num || 0), newId);
  if (Array.isArray((data as any).nota_potong_queue)) {
    (data as any).nota_potong_queue = (data as any).nota_potong_queue.filter(
      (x: any) => Number(x?.poNum) !== Number(newId)
    );
  }
  const newPemotongan = {
    id: newId,
    tanggal,
    target_selesai: body.target_selesai || null,
    nama_barang,
    meter_kain: Number(meter_kain) || 0,
    pemakaian_cm: Number(pemakaian_cm) || 0,
    tukang_potong_id: Number(tukang_potong_id),
    supir_id: body.supir_id ? Number(body.supir_id) : null,
    supir_nama: (() => {
      const sp = ((data as any).supir_internal || []).find((s: any) => Number(s.id) === Number(body.supir_id));
      return sp ? sp.nama : String(body.supir_nama || "");
    })(),
    model,
    target_warna: body.target_warna || body.warna || "",
    target_warna_breakdown: body.target_warna_breakdown || [],
    total_pcs: Number(total_pcs),
    sizeBreakdown, // e.g. [{ size: 'M', jumlah: 100, sisa: 100 }]
    status: finalStatus,
    selectedRolls: body.selectedRolls || [],
    roll_breakdown: Array.isArray(body.roll_breakdown) ? body.roll_breakdown : [],
    seri_per_tikel: body.seri_per_tikel && typeof body.seri_per_tikel === "object" ? body.seri_per_tikel : null,
    jenis_jahitan: body.jenis_jahitan || "",
    tipe_benang: body.tipe_benang || "",
    tipe_resleting: body.tipe_resleting || "",
    catatan_jahitan: body.catatan_jahitan || "",
    item_pendukung_used: body.item_pendukung_used || [], // [{ item_id, nama_item, kategori, qty, satuan }]
    isi_per_bundle: Number(body.isi_per_bundle) || 20,
    createdAt: new Date().toISOString()
  };
  
  // Set initial 'sisa' available pieces for each size for PO generation
  newPemotongan.sizeBreakdown = sizeBreakdown.map((s: any) => ({
    ...s,
    sisa: Number(s.jumlah)
  }));

  // Validasi: jangan izinkan roll yang sudah terpakai di PO lain dipilih kembali
  if (finalStatus !== "Draft" && data.data_kain && Array.isArray(body.selectedRolls) && body.selectedRolls.length > 0) {
    syncAllKainAndRolls(data);
    const kIdx = findKainIndex(data.data_kain, nama_barang);
    if (kIdx !== -1 && Array.isArray(data.data_kain[kIdx].rolls)) {
      const alreadyUsed = body.selectedRolls.find((sr: any) => {
        const found = data.data_kain[kIdx].rolls.find((r: any) => sr?.id && String(r.id) === String(sr.id));
        return found && isRollUsed(found);
      });
      if (alreadyUsed) {
        return NextResponse.json(
          { error: `Roll (${alreadyUsed.meter || 0}m) sudah habis digunakan di pemotongan lain dan tidak bisa dipakai ulang.` },
          { status: 400 }
        );
      }
    }
  }

  // Kurangi stok item pendukung HANYA jika sumber === "gudang" (jika beli_order / cmt tidak memotong stok gudang)
  if (finalStatus !== "Draft" && data.item_pendukung && Array.isArray(body.item_pendukung_used)) {
    for (const itemUsed of body.item_pendukung_used) {
      if (itemUsed.sumber !== "gudang") continue;
      const itIdx = data.item_pendukung.findIndex((ip: any) => ip.id === Number(itemUsed.item_id));
      if (itIdx !== -1) {
        const qtyUsed = Number(itemUsed.qty) || 0;
        data.item_pendukung[itIdx].stok = Math.max(0, (Number(data.item_pendukung[itIdx].stok) || 0) - qtyUsed);
      }
    }
  }

  data.pemotongan_kain.push(newPemotongan);

  // Tandai roll sebagai "Terpakai" (tidak dihapus dari gudang) & hitung ulang stok tersedia secara dinamis
  syncAllKainAndRolls(data);

  // Hapus nomor ini dari antrean nota cetak server (jika sebelumnya dicetak dari Cetak Ceklist Kain)
  if (Array.isArray((data as any).nota_potong_queue)) {
    (data as any).nota_potong_queue = (data as any).nota_potong_queue.filter(
      (q: any) => Number(q?.poNum) !== Number(newId)
    );
  }
  (data as any)._last_printed_po_num = Math.max(Number((data as any)._last_printed_po_num || 0), Number(newId));

  writeData(data);
  return NextResponse.json({ success: true, id: newId });
}
