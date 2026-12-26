export const dynamic = "force-dynamic";
﻿import { NextResponse } from "next/server";
import { readData, writeData, nextId } from "@/lib/data-store";

export async function GET() {
  const data = readData();
  const pembelian = (data.purchase_orders || []).map((p: any) => {
    const sup = (data.data_supplier || []).find((s: any) => s.id === p.supplier_id);
    return {
      ...p,
      supplier_nama: sup ? sup.nama_supplier : "Unknown"
    };
  }).reverse();
  return NextResponse.json(pembelian);
}

// Helper angka desimal yang mendukung koma (,) maupun titik (.)
function parseDecimal(val: any): number {
  if (typeof val === "number") return Number.isFinite(val) ? val : 0;
  const cleaned = String(val ?? "").trim().replace(",", ".");
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : 0;
}

function normalizePoItems(rawItems: any[]) {
  return (Array.isArray(rawItems) ? rawItems : []).map((it: any) => {
    const rawDetails = Array.isArray(it.roll_details) ? it.roll_details : [];
    const normalizedDetails = rawDetails.map((rd: any) => {
      const m = parseDecimal(rd);
      return String(Math.round(m * 1000) / 1000);
    });
    const rollMeterSum = normalizedDetails.reduce((s: number, v: string) => s + parseDecimal(v), 0);
    const meter =
      normalizedDetails.length > 0
        ? Math.round(rollMeterSum * 1000) / 1000
        : Math.round(parseDecimal(it.meter) * 1000) / 1000;
    const harga_meter = Math.max(0, parseDecimal(it.harga_meter));
    const subtotal = Math.round(meter * harga_meter);
    const roll = normalizedDetails.length > 0 ? normalizedDetails.length : Math.max(0, Math.round(parseDecimal(it.roll)));
    return {
      ...it,
      nama_kain: String(it.nama_kain || "").trim(),
      warna: String(it.warna || "").trim(),
      roll,
      meter,
      harga_meter,
      subtotal,
      roll_details: normalizedDetails,
    };
  });
}

function recalcKainAveragePrice(data: any, namaKain: string, warna: string) {
  const kain = (data.data_kain || []).find((k: any) => k.nama_kain === namaKain && (k.warna || "") === (warna || ""));
  if (!kain) return;
  let totalMeterWeighted = 0;
  let totalCostWeighted = 0;
  for (const po of data.purchase_orders || []) {
    if (po.status !== "Diterima") continue;
    for (const it of po.items || []) {
      if (it.nama_kain === namaKain && (it.warna || "") === (warna || "")) {
        const m = parseDecimal(it.meter);
        const h = parseDecimal(it.harga_meter);
        if (m > 0 && h > 0) {
          totalMeterWeighted += m;
          totalCostWeighted += m * h;
        }
      }
    }
  }
  if (totalMeterWeighted > 0) {
    kain.harga_beli = Math.round(totalCostWeighted / totalMeterWeighted);
  }
}

export async function POST(req: Request) {
  const body = await req.json();
  const data = readData();
  if (!data.purchase_orders) data.purchase_orders = [];
  if (!data.hutang) data.hutang = [];
  if (!data.data_kain) data.data_kain = [];
  
  const { tanggal, supplier_id, status = "Diterima", metode_pembayaran = "Tempo", catatan } = body;
  const items = normalizePoItems(body.items || []);

  if (!tanggal || !supplier_id || items.length === 0) {
    return NextResponse.json({ error: "Data tidak lengkap" }, { status: 400 });
  }

  const newId = nextId(data, "purchase_orders" as any);
  const uid = `POK-${String(newId).padStart(4, '0')}`;
  
  let totalBelanja = 0;
  for (const item of items) {
    totalBelanja += Number(item.subtotal) || 0;
  }

  const newPO = {
    id: newId,
    uid,
    tanggal,
    supplier_id: Number(supplier_id),
    status,
    metode_pembayaran,
    catatan: catatan || "",
    items, // includes normalized roll_details
    total: totalBelanja,
    createdAt: new Date().toISOString()
  };

  data.purchase_orders.push(newPO);

  if (status === "Diterima") {
    processStockAddition(data, items, newPO.uid);
  }

  if (metode_pembayaran === "Tempo" || metode_pembayaran === "Hutang") {
    const hutangId = nextId(data, "hutang" as any);
    data.hutang.push({
      id: hutangId,
      po_id: newPO.id,
      po_uid: newPO.uid,
      tanggal,
      supplier_id: Number(supplier_id),
      total_tagihan: totalBelanja,
      jumlah_dibayar: 0,
      status: "Belum Lunas",
      createdAt: new Date().toISOString()
    });
  }

  writeData(data);
  return NextResponse.json({ success: true, id: newId });
}

export async function PUT(req: Request) {
  const body = await req.json();
  const data = readData();
  const { id, status, action } = body;

  const idx = data.purchase_orders.findIndex((p: any) => Number(p.id) === Number(id));
  if (idx === -1) return NextResponse.json({ error: "PO tidak ditemukan" }, { status: 404 });

  const po = data.purchase_orders[idx];

  // MODE 1: EDIT FULL PO (ROLL METER, HARGA/M, SUPPLIER, TANGGAL, METODE) -> AUTO SYNC STOK KAIN & BUKU HUTANG
  if (action === "edit" || Array.isArray(body.items)) {
    const oldStatus = po.status;
    const oldItems = Array.isArray(po.items) ? po.items : [];
    const newStatus = status || po.status;
    const newTanggal = body.tanggal || po.tanggal;
    const newSupplierId = body.supplier_id !== undefined ? Number(body.supplier_id) : po.supplier_id;
    const newMetode = body.metode_pembayaran || po.metode_pembayaran;
    const newCatatan = body.catatan !== undefined ? String(body.catatan) : (po.catatan || "");
    const newItems = normalizePoItems(body.items || oldItems);
    const newTotal = newItems.reduce((sum: number, it: any) => sum + (Number(it.subtotal) || 0), 0);

    if (oldStatus === "Diterima" && newStatus !== "Diterima") {
      processStockReduction(data, oldItems, po.uid);
    } else if (oldStatus !== "Diterima" && newStatus === "Diterima") {
      processStockAddition(data, newItems, po.uid);
    } else if (oldStatus === "Diterima" && newStatus === "Diterima") {
      if (!data.data_kain) data.data_kain = [];

      const existingPoRollsByKey = new Map<string, any[]>();
      const affectedKeys = new Set<string>();

      for (const oldIt of oldItems) {
        const key = `${oldIt.nama_kain}|||${oldIt.warna || ""}`;
        affectedKeys.add(key);
        const kain = data.data_kain.find((k: any) => k.nama_kain === oldIt.nama_kain && (k.warna || "") === (oldIt.warna || ""));
        if (kain && Array.isArray(kain.rolls)) {
          const poRolls = kain.rolls.filter((r: any) => r.po_uid === po.uid);
          existingPoRollsByKey.set(key, poRolls);
          kain.rolls = kain.rolls.filter((r: any) => r.po_uid !== po.uid);
          kain.stok_meter = Math.max(
            0,
            Math.round(kain.rolls.reduce((s: number, r: any) => s + parseDecimal(r.meter), 0) * 1000) / 1000
          );
        }
      }

      for (const newIt of newItems) {
        const key = `${newIt.nama_kain}|||${newIt.warna || ""}`;
        affectedKeys.add(key);
        const prevRolls = existingPoRollsByKey.get(key) || [];
        const updatedRolls = (newIt.roll_details || []).map((meterStr: string, rIdx: number) => {
          const prev = prevRolls[rIdx];
          return {
            id: prev?.id || `R-${Date.now()}-${rIdx}-${Math.floor(Math.random() * 10000)}`,
            meter: parseDecimal(meterStr),
            po_uid: po.uid,
            date_added: prev?.date_added || new Date().toISOString(),
          };
        });

        let kain = data.data_kain.find((k: any) => k.nama_kain === newIt.nama_kain && (k.warna || "") === (newIt.warna || ""));
        if (kain) {
          kain.rolls = [...(kain.rolls || []), ...updatedRolls];
          kain.stok_meter = Math.max(
            0,
            Math.round(kain.rolls.reduce((s: number, r: any) => s + parseDecimal(r.meter), 0) * 1000) / 1000
          );
        } else {
          const newKainId = nextId(data, "data_kain" as any);
          data.data_kain.push({
            id: newKainId,
            nama_kain: newIt.nama_kain,
            warna: newIt.warna || "",
            stok_meter: newIt.meter,
            harga_beli: newIt.harga_meter,
            rolls: updatedRolls,
          });
        }
      }

      po.tanggal = newTanggal;
      po.supplier_id = newSupplierId;
      po.status = newStatus;
      po.metode_pembayaran = newMetode;
      po.catatan = newCatatan;
      po.items = newItems;
      po.total = newTotal;
      po.updatedAt = new Date().toISOString();

      affectedKeys.forEach((key) => {
        const [nk, wr] = key.split("|||");
        recalcKainAveragePrice(data, nk, wr);
      });
    }

    po.tanggal = newTanggal;
    po.supplier_id = newSupplierId;
    po.status = newStatus;
    po.metode_pembayaran = newMetode;
    po.catatan = newCatatan;
    po.items = newItems;
    po.total = newTotal;
    po.updatedAt = new Date().toISOString();

    // Sinkronkan Buku Hutang Usaha otomatis
    if (!data.hutang) data.hutang = [];
    const hIdx = data.hutang.findIndex((h: any) => Number(h.po_id) === Number(po.id) || (po.uid && h.po_uid === po.uid));
    const isTempo = newMetode === "Tempo" || newMetode === "Hutang";

    if (isTempo) {
      if (hIdx !== -1) {
        const h = data.hutang[hIdx];
        const paid = Number(h.jumlah_dibayar || 0);
        h.tanggal = newTanggal;
        h.supplier_id = newSupplierId;
        h.total_tagihan = newTotal;
        h.status = newTotal > 0 && paid >= newTotal ? "Lunas" : "Belum Lunas";
      } else {
        const hutangId = nextId(data, "hutang" as any);
        data.hutang.push({
          id: hutangId,
          po_id: po.id,
          po_uid: po.uid,
          tanggal: newTanggal,
          supplier_id: newSupplierId,
          total_tagihan: newTotal,
          jumlah_dibayar: 0,
          status: "Belum Lunas",
          createdAt: new Date().toISOString(),
        });
      }
    } else if (hIdx !== -1 && Number(data.hutang[hIdx].jumlah_dibayar || 0) <= 0) {
      data.hutang.splice(hIdx, 1);
    }

    writeData(data);
    return NextResponse.json({ success: true, po });
  }

  // If status changed to Diterima (and wasn't before)
  if (po.status !== "Diterima" && status === "Diterima") {
    processStockAddition(data, po.items, po.uid);
  } 
  // If status changed from Diterima to something else (Undo receiving)
  else if (po.status === "Diterima" && status !== "Diterima") {
    processStockReduction(data, po.items, po.uid);
  }

  po.status = status;
  writeData(data);
  return NextResponse.json({ success: true });
}

export async function DELETE(req: Request) {
  const data = readData();
  const { searchParams } = new URL(req.url);
  const id = Number(searchParams.get("id"));

  const idx = data.purchase_orders.findIndex((p:any) => p.id === id);
  if (idx === -1) return NextResponse.json({ error: "PO tidak ditemukan" }, { status: 404 });

  const po = data.purchase_orders[idx];

  // Rollback stock if it was already Diterima
  if (po.status === "Diterima") {
    processStockReduction(data, po.items, po.uid);
  }

  // Hapus tagihan hutang jika ada
  if (data.hutang) {
    data.hutang = data.hutang.filter((h:any) => h.po_id !== po.id);
  }

  data.purchase_orders.splice(idx, 1);
  writeData(data);
  return NextResponse.json({ success: true });
}


// --- Helper Functions for Stock ---

function processStockAddition(data: any, items: any[], poUid: string) {
  if (!data.data_kain) data.data_kain = [];
  
  for (const item of items) {
    let kainIndex = data.data_kain.findIndex((k:any) => k.nama_kain === item.nama_kain && k.warna === item.warna);
    
    // Convert roll_details strings to objects with po_uid attached and a unique ID
    const newRollObjects = (item.roll_details || []).map((meter: string, rIdx: number) => ({
      id: `R-${Date.now()}-${rIdx}-${Math.floor(Math.random() * 10000)}`,
      meter: parseDecimal(meter),
      po_uid: poUid,
      date_added: new Date().toISOString()
    }));

    if (kainIndex !== -1) {
      const kain = data.data_kain[kainIndex];
      const oldStok = parseDecimal(kain.stok_meter);
      const oldHarga = parseDecimal(kain.harga_beli);
      const addedMeter = parseDecimal(item.meter);
      const addedHarga = parseDecimal(item.harga_meter);
      const newStok = Math.round((oldStok + addedMeter) * 1000) / 1000;
      const avgHarga = newStok > 0 ? ((oldStok * oldHarga) + (addedMeter * addedHarga)) / newStok : 0;
      
      kain.stok_meter = newStok;
      kain.harga_beli = Math.round(avgHarga);
      kain.rolls = [...(kain.rolls || []), ...newRollObjects];
      
    } else {
      const newKainId = nextId(data, "data_kain" as any);
      data.data_kain.push({
        id: newKainId,
        nama_kain: item.nama_kain,
        warna: item.warna || "",
        stok_meter: parseDecimal(item.meter),
        harga_beli: parseDecimal(item.harga_meter),
        rolls: newRollObjects
      });
    }
  }
}

function processStockReduction(data: any, items: any[], poUid: string) {
  if (!data.data_kain) return;
  for (const item of items) {
    let kainIndex = data.data_kain.findIndex((k:any) => k.nama_kain === item.nama_kain && k.warna === item.warna);
    if (kainIndex !== -1) {
      const kain = data.data_kain[kainIndex];
      
      // Reduce meter
      kain.stok_meter -= Number(item.meter);
      if (kain.stok_meter < 0) kain.stok_meter = 0;
      
      // Remove rolls that match the PO UID
      if (kain.rolls) {
        kain.rolls = kain.rolls.filter((r:any) => r.po_uid !== poUid);
      }
    }
  }
}
