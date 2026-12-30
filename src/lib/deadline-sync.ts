export interface DeadlineCascadeResult {
  updatedPos: number;
  updatedPipelines: number;
  updatedTransfers: number;
  updatedPemotongan: number;
  affectedVendorIds: number[];
  affectedPoNos: string[];
}

const CLOSED_PO_STATUSES = new Set(["selesai", "pipeline selesai", "closed", "batal"]);
const CLOSED_TF_STATUSES = new Set(["selesai", "ditolak", "ditarik penuh"]);

/**
 * Sinkronisasi berantai (cascade) saat Admin mengubah `target_selesai` pada SPK Potong (`pemotongan_kain`):
 * - Mengubah `target_selesai` semua PO Jahit CMT (`po_produksi`) aktif yang terhubung ke `pemotongan_id` tersebut
 * - Mengubah `target_selesai` pada `po_pipeline` tahap aktif untuk PO terkait
 * - Mengubah `target_selesai` pada `produksi_transfers` aktif untuk PO terkait (jika kosong atau masih mengikuti target lama)
 * Sehingga Portal CMT, Portal Washing, Throttle Penalti, Alur Produksi, Dashboard, & Telegram langsung sinkron 100%!
 */
export function cascadeDeadlineFromPemotongan(
  data: any,
  pemotonganId: number | string,
  oldTarget: string | null | undefined,
  newTarget: string | null | undefined
): DeadlineCascadeResult {
  const normNew = newTarget ? String(newTarget).trim() : null;
  const normOld = oldTarget ? String(oldTarget).trim() : null;
  const nowIso = new Date().toISOString();

  let updatedPos = 0;
  let updatedPipelines = 0;
  let updatedTransfers = 0;
  const vendorSet = new Set<number>();
  const poNos: string[] = [];

  const linkedPos = (data.po_produksi || []).filter(
    (po: any) =>
      String(po.pemotongan_id ?? po.pemotonganId) === String(pemotonganId) &&
      !CLOSED_PO_STATUSES.has(String(po.status || "").toLowerCase())
  );

  for (const po of linkedPos) {
    const prevPoTarget = po.target_selesai ? String(po.target_selesai).trim() : null;
    po.target_selesai = normNew;
    if ("targetSelesai" in po) po.targetSelesai = normNew;
    po.target_selesai_updated_at = nowIso;
    updatedPos++;
    if (po.noPo) poNos.push(String(po.noPo));
    if (po.vendorId ?? po.vendor_id) vendorSet.add(Number(po.vendorId ?? po.vendor_id));

    // Sinkronkan po_pipeline tahap aktif milik PO ini
    for (const st of data.po_pipeline || []) {
      if (String(st.po_id) !== String(po.id)) continue;
      if (String(st.status || "").toLowerCase() === "selesai") continue;
      const prevSt = st.target_selesai ? String(st.target_selesai).trim() : null;
      if (!prevSt || prevSt === normOld || prevSt === prevPoTarget) {
        st.target_selesai = normNew;
        updatedPipelines++;
      }
    }

    // Sinkronkan produksi_transfers aktif milik PO ini (Washing/Finishing/Rework)
    for (const tf of data.produksi_transfers || []) {
      if (String(tf.po_id) !== String(po.id)) continue;
      if (CLOSED_TF_STATUSES.has(String(tf.status || "").toLowerCase())) continue;
      const prevTf = tf.target_selesai ? String(tf.target_selesai).trim() : null;
      if (!prevTf || prevTf === normOld || prevTf === prevPoTarget) {
        tf.target_selesai = normNew;
        updatedTransfers++;
        if (tf.vendor_id) vendorSet.add(Number(tf.vendor_id));
      }
    }
  }

  return {
    updatedPos,
    updatedPipelines,
    updatedTransfers,
    updatedPemotongan: 1,
    affectedVendorIds: [...vendorSet],
    affectedPoNos: poNos,
  };
}

/**
 * Sinkronisasi berantai (cascade) saat Admin mengubah `target_selesai` langsung pada PO / SPK Jahit (`po_produksi`):
 * - Mengubah `po.target_selesai`
 * - Mengubah `po_pipeline` & `produksi_transfers` aktif milik PO tersebut
 * - Menyelaraskan balik `pemotongan_kain.target_selesai` jika SPK Potong induk hanya memiliki PO ini atau target lamanya sama
 */
export function cascadeDeadlineFromPo(
  data: any,
  poId: number | string,
  newTarget: string | null | undefined,
  syncBackToPemotongan = true
): DeadlineCascadeResult {
  const normNew = newTarget ? String(newTarget).trim() : null;
  const nowIso = new Date().toISOString();
  const po = (data.po_produksi || []).find((p: any) => String(p.id) === String(poId));
  if (!po) {
    return { updatedPos: 0, updatedPipelines: 0, updatedTransfers: 0, updatedPemotongan: 0, affectedVendorIds: [], affectedPoNos: [] };
  }

  const oldPoTarget = po.target_selesai ? String(po.target_selesai).trim() : null;
  po.target_selesai = normNew;
  if ("targetSelesai" in po) po.targetSelesai = normNew;
  po.target_selesai_updated_at = nowIso;

  let updatedPipelines = 0;
  let updatedTransfers = 0;
  let updatedPemotongan = 0;
  const vendorSet = new Set<number>();
  if (po.vendorId ?? po.vendor_id) vendorSet.add(Number(po.vendorId ?? po.vendor_id));

  for (const st of data.po_pipeline || []) {
    if (String(st.po_id) !== String(po.id)) continue;
    if (String(st.status || "").toLowerCase() === "selesai") continue;
    const prevSt = st.target_selesai ? String(st.target_selesai).trim() : null;
    if (!prevSt || prevSt === oldPoTarget) {
      st.target_selesai = normNew;
      updatedPipelines++;
    }
  }

  for (const tf of data.produksi_transfers || []) {
    if (String(tf.po_id) !== String(po.id)) continue;
    if (CLOSED_TF_STATUSES.has(String(tf.status || "").toLowerCase())) continue;
    const prevTf = tf.target_selesai ? String(tf.target_selesai).trim() : null;
    if (!prevTf || prevTf === oldPoTarget) {
      tf.target_selesai = normNew;
      updatedTransfers++;
      if (tf.vendor_id) vendorSet.add(Number(tf.vendor_id));
    }
  }

  if (syncBackToPemotongan && (po.pemotongan_id ?? po.pemotonganId)) {
    const pm = (data.pemotongan_kain || []).find((x: any) => String(x.id) === String(po.pemotongan_id ?? po.pemotonganId));
    if (pm) {
      const siblingPos = (data.po_produksi || []).filter(
        (x: any) =>
          String(x.pemotongan_id ?? x.pemotonganId) === String(pm.id) &&
          !CLOSED_PO_STATUSES.has(String(x.status || "").toLowerCase())
      );
      const pmOld = pm.target_selesai ? String(pm.target_selesai).trim() : null;
      if (siblingPos.length <= 1 || !pmOld || pmOld === oldPoTarget) {
        pm.target_selesai = normNew;
        updatedPemotongan = 1;
      }
    }
  }

  return {
    updatedPos: 1,
    updatedPipelines,
    updatedTransfers,
    updatedPemotongan,
    affectedVendorIds: [...vendorSet],
    affectedPoNos: po.noPo ? [String(po.noPo)] : [],
  };
}
