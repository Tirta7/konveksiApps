// Centralized, zero-hardcode dynamic synchronization engine for data_kain, rolls, purchase_orders, and pemotongan_kain.
// Single source of truth:
// - Used rolls are NEVER deleted from data_kain.rolls; they are marked with:
//   { used: true, used_in_po_id, used_in_po_code, used_at, used_model }
// - stok_meter is ALWAYS derived dynamically from unused (available) rolls.
// - Duplicate data_kain rows caused by trailing spaces / case differences are merged automatically.

export function normKey(val: any): string {
  return String(val ?? "").trim().replace(/\s+/g, " ").toUpperCase();
}

export function parseDecimal(val: any): number {
  if (typeof val === "number") return Number.isFinite(val) ? val : 0;
  const cleaned = String(val ?? "").trim().replace(",", ".");
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : 0;
}

export function isRollUsed(roll: any): boolean {
  return Boolean(roll && (roll.used === true || roll.used_in_po_id));
}

export function isRollBooked(roll: any): boolean {
  return Boolean(roll && !isRollUsed(roll) && (roll.booked === true || roll.booked_in_po_id));
}

export function findKainIndex(dataKain: any[], namaKain: string, warna?: string): number {
  const targetName = normKey(namaKain);
  const targetWarna = normKey(warna);
  if (!targetName) return -1;

  // 1. Exact normalized match on both nama_kain and warna
  if (targetWarna) {
    const exact = dataKain.findIndex(
      (k: any) => normKey(k.nama_kain) === targetName && normKey(k.warna) === targetWarna
    );
    if (exact !== -1) return exact;
  }

  // 2. Fallback: normalized match on nama_kain only (useful for pemotongan_kain which stores nama_barang)
  return dataKain.findIndex((k: any) => normKey(k.nama_kain) === targetName);
}

/**
 * Reconciles and self-heals all data_kain entries and rolls dynamically against
 * purchase_orders and pemotongan_kain. Returns true if data was mutated.
 */
export function syncAllKainAndRolls(data: any): boolean {
  if (!data) return false;
  if (!Array.isArray(data.data_kain)) data.data_kain = [];
  const pemotonganList = Array.isArray(data.pemotongan_kain) ? data.pemotongan_kain : [];
  const purchaseOrders = Array.isArray(data.purchase_orders) ? data.purchase_orders : [];

  let changed = false;

  // 1. Auto-merge duplicate data_kain rows (same normalized nama_kain + warna)
  const mergedByKey = new Map<string, any>();
  const dedupedList: any[] = [];

  for (const rawKain of data.data_kain) {
    const trimmedName = String(rawKain.nama_kain ?? "").trim().replace(/\s+/g, " ");
    const trimmedWarna = String(rawKain.warna ?? "").trim().replace(/\s+/g, " ");
    if (trimmedName !== rawKain.nama_kain || trimmedWarna !== (rawKain.warna ?? "")) {
      rawKain.nama_kain = trimmedName;
      rawKain.warna = trimmedWarna;
      changed = true;
    }

    const key = `${normKey(trimmedName)}|||${normKey(trimmedWarna)}`;
    const existing = mergedByKey.get(key);
    if (!existing) {
      if (!Array.isArray(rawKain.rolls)) rawKain.rolls = [];
      mergedByKey.set(key, rawKain);
      dedupedList.push(rawKain);
    } else {
      changed = true;
      // Merge rolls into existing canonical row without duplicating roll IDs
      const existingIds = new Set((existing.rolls || []).map((r: any) => String(r?.id || "")).filter(Boolean));
      for (const r of Array.isArray(rawKain.rolls) ? rawKain.rolls : []) {
        const rid = String(r?.id || "");
        if (rid && existingIds.has(rid)) continue;
        if (rid) existingIds.add(rid);
        existing.rolls.push(r);
      }
      if (!Number(existing.harga_beli) && Number(rawKain.harga_beli) > 0) {
        existing.harga_beli = Number(rawKain.harga_beli);
      }
    }
  }
  if (dedupedList.length !== data.data_kain.length) {
    data.data_kain = dedupedList;
    changed = true;
  }

  // 2. Reset transient usage flags on all rolls before recomputing from pemotongan_kain
  for (const kain of data.data_kain) {
    if (!Array.isArray(kain.rolls)) kain.rolls = [];
    for (const r of kain.rolls) {
      if (r && typeof r === "object") {
        r.meter = Math.round(parseDecimal(r.meter) * 1000) / 1000;
        delete r.used;
        delete r.used_in_po_id;
        delete r.used_in_po_code;
        delete r.used_at;
        delete r.used_model;
        delete r.booked;
        delete r.booked_in_po_id;
        delete r.booked_in_po_code;
        delete r.booked_model;
      }
    }
  }

  // 3. Re-apply all active (non-Draft) pemotongan_kain roll consumptions dynamically
  for (const p of pemotonganList) {
    if (!p || p.status === "Draft") continue;
    const selectedRolls = Array.isArray(p.selectedRolls) ? p.selectedRolls : [];
    if (selectedRolls.length === 0) continue;

    const kIdx = findKainIndex(data.data_kain, p.nama_barang);
    if (kIdx === -1) continue;

    const kain = data.data_kain[kIdx];
    const poCode = `PO-POT-${String(p.id).padStart(4, "0")}`;

    for (const sr of selectedRolls) {
      const srId = sr?.id ? String(sr.id) : "";
      const srMeter = Math.round(parseDecimal(sr?.meter) * 1000) / 1000;

      // Match 1: exact roll ID among unmarked rolls
      let targetRoll = srId
        ? kain.rolls.find((r: any) => !r.used && String(r.id || "") === srId)
        : null;

      // Match 2: fallback by matching meter among unmarked rolls (e.g. if PO edit regenerated roll IDs)
      if (!targetRoll && srMeter > 0) {
        targetRoll = kain.rolls.find(
          (r: any) => !r.used && Math.abs(parseDecimal(r.meter) - srMeter) < 0.01
        );
      }

      if (targetRoll) {
        targetRoll.used = true;
        targetRoll.used_in_po_id = p.id;
        targetRoll.used_in_po_code = poCode;
        targetRoll.used_at = p.tanggal || "";
        targetRoll.used_model = p.model || "";
        // Keep sr.id synced with the matched roll ID so future edits stay 1:1
        if (sr && typeof sr === "object" && targetRoll.id && sr.id !== targetRoll.id) {
          sr.id = targetRoll.id;
          changed = true;
        }
      } else if (srMeter > 0) {
        // Match 3: legacy roll was previously spliced out by older pemotongan code -> restore as marked "used"
        const restoredId = srId || `R-USED-${p.id}-${Math.floor(Math.random() * 10000)}`;
        kain.rolls.push({
          id: restoredId,
          meter: srMeter,
          po_uid: sr?.po_uid || null,
          date_added: sr?.date_added || p.createdAt || new Date().toISOString(),
          used: true,
          used_in_po_id: p.id,
          used_in_po_code: poCode,
          used_at: p.tanggal || "",
          used_model: p.model || "",
        });
        if (sr && typeof sr === "object" && !sr.id) sr.id = restoredId;
        changed = true;
      }
    }
  }

  // 3B. Mark rolls booked by Draft pemotongan_kain (so they are reserved and deducted from available stock)
  for (const p of pemotonganList) {
    if (!p || p.status !== "Draft") continue;
    const selectedRolls = Array.isArray(p.selectedRolls) ? p.selectedRolls : [];
    if (selectedRolls.length === 0) continue;

    const kIdx = findKainIndex(data.data_kain, p.nama_barang);
    if (kIdx === -1) continue;

    const kain = data.data_kain[kIdx];
    const poCode = `PO-POT-${String(p.id).padStart(4, "0")}`;

    for (const sr of selectedRolls) {
      const srId = sr?.id ? String(sr.id) : "";
      const srMeter = Math.round(parseDecimal(sr?.meter) * 1000) / 1000;

      let targetRoll = srId
        ? kain.rolls.find((r: any) => !r.used && !r.booked && String(r.id || "") === srId)
        : null;
      if (!targetRoll && srMeter > 0) {
        targetRoll = kain.rolls.find(
          (r: any) => !r.used && !r.booked && Math.abs(parseDecimal(r.meter) - srMeter) < 0.01
        );
      }

      if (targetRoll) {
        targetRoll.booked = true;
        targetRoll.booked_in_po_id = p.id;
        targetRoll.booked_in_po_code = poCode;
        targetRoll.booked_model = p.model || "";
        if (sr && typeof sr === "object" && targetRoll.id && sr.id !== targetRoll.id) {
          sr.id = targetRoll.id;
          changed = true;
        }
      }
    }
  }

  // 4. Recompute stok_meter (ONLY unused & unbooked rolls), counts, and weighted average harga_beli
  for (const kain of data.data_kain) {
    const rolls = Array.isArray(kain.rolls) ? kain.rolls : [];
    const availableRolls = rolls.filter((r: any) => !r.used && !r.booked && parseDecimal(r.meter) > 0);
    const bookedRolls = rolls.filter((r: any) => !r.used && r.booked === true);
    const usedRolls = rolls.filter((r: any) => r.used === true);

    if (rolls.length > 0) {
      const computedStok = Math.round(availableRolls.reduce((s: number, r: any) => s + parseDecimal(r.meter), 0) * 1000) / 1000;
      if (Math.abs(parseDecimal(kain.stok_meter) - computedStok) > 0.001) {
        kain.stok_meter = computedStok;
        changed = true;
      }
    }
    kain.available_rolls_count = availableRolls.length;
    kain.booked_rolls_count = bookedRolls.length;
    kain.used_rolls_count = usedRolls.length;
    kain.total_rolls_count = rolls.length;

    // Weighted average harga_beli from received purchase_orders
    let totalMeterWeighted = 0;
    let totalCostWeighted = 0;
    const kName = normKey(kain.nama_kain);
    const kWarna = normKey(kain.warna);
    for (const po of purchaseOrders) {
      if (po.status !== "Diterima") continue;
      for (const it of po.items || []) {
        if (normKey(it.nama_kain) === kName && (!kWarna || !normKey(it.warna) || normKey(it.warna) === kWarna)) {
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
      const avg = Math.round(totalCostWeighted / totalMeterWeighted);
      if (Number(kain.harga_beli || 0) !== avg) {
        kain.harga_beli = avg;
        changed = true;
      }
    }
  }

  return changed;
}
