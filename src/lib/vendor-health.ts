import { OPEN_REQUEST, requestRemaining } from "@/lib/pool-guard";

export interface VendorHealthSummary {
  vendor_id: number;
  vendor_nama: string;
  vendor_tipe: string;
  activePoCount: number;
  totalTerbit: number;
  totalSelesai: number;
  sisaPcs: number;
  overallPct: number;
  baseMinPct: number;
  throttlePenalty: number;
  effectiveMinPct: number;
  overduePoCount: number;
  maxOverdueDays: number;
  overduePos: { noPo: string; overdueDays: number; sisa: number }[];
  pendingRequestCount: number;
  pendingRequestPcs: number;
  blocked: boolean;
  lockedZero: boolean;
  statusTier: "locked_zero" | "dispensasi" | "ready";
  reason: string;
}

export function computeVendorHealth(data: any, vendorId: number | string): VendorHealthSummary {
  const vendor = (data.vendors || []).find((v: any) => String(v.id) === String(vendorId));
  const todayMs = new Date(new Date().toISOString().slice(0, 10)).getTime();

  let activePoCount = 0;
  let totalTerbit = 0;
  let totalSelesai = 0;
  let maxOverdueDays = 0;
  const overduePos: { noPo: string; overdueDays: number; sisa: number }[] = [];

  // 1) PO Produksi langsung (CMT Jahit)
  const poList = (data.po_produksi || []).filter(
    (p: any) =>
      String(p.vendorId ?? p.vendor_id) === String(vendorId) &&
      !p.cmt_selesai &&
      !["Selesai", "Closed", "Batal", "Draft"].includes(String(p.status || ""))
  );
  for (const p of poList) {
    const terbit = Number(p.jumlahTerbit ?? p.jumlah_terbit ?? 0);
    const done = Number(p.jumlahSelesai ?? p.jumlah_selesai ?? 0);
    const sisa = Math.max(0, terbit - done);
    if (sisa <= 0 && terbit > 0) continue;
    activePoCount++;
    totalTerbit += terbit;
    totalSelesai += done;
    const pemo = (data.pemotongan_kain || []).find((pm: any) => String(pm.id) === String(p.pemotongan_id ?? p.pemotonganId));
    const dl = p.target_selesai || p.targetSelesai || pemo?.target_selesai || "";
    if (dl && sisa > 0) {
      const dlMs = new Date(String(dl).slice(0, 10)).getTime();
      if (!Number.isNaN(dlMs) && todayMs > dlMs) {
        const days = Math.floor((todayMs - dlMs) / 86400000);
        if (days > 0) {
          maxOverdueDays = Math.max(maxOverdueDays, days);
          overduePos.push({ noPo: p.noPo || `PO-${p.id}`, overdueDays: days, sisa });
        }
      }
    }
  }

  // 2) Transfer Produksi aktif (Washing / Finishing / Rework)
  const tfList = (data.produksi_transfers || []).filter(
    (t: any) =>
      String(t.vendor_id) === String(vendorId) &&
      !["Selesai", "Ditolak", "Ditarik Penuh", "Standby"].includes(String(t.status || "")) &&
      !String(t.ke || "").toLowerCase().includes("gudang")
  );
  for (const t of tfList) {
    const terbit = Number(t.jumlah_kirim || 0);
    const approved = (data.cmt_progres || [])
      .filter((pr: any) => String(pr.transfer_id) === String(t.id) && pr.status === "Diterima")
      .reduce((s: number, pr: any) => s + Number(pr.jumlah_selesai || 0), 0);
    const sisa = Math.max(0, terbit - approved);
    if (sisa <= 0 && terbit > 0) continue;
    activePoCount++;
    totalTerbit += terbit;
    totalSelesai += approved;
    const po = (data.po_produksi || []).find((p: any) => Number(p.id) === Number(t.po_id));
    const pemo = po ? (data.pemotongan_kain || []).find((pm: any) => String(pm.id) === String(po.pemotongan_id ?? po.pemotonganId)) : null;
    const dl = t.target_selesai || po?.target_selesai || po?.targetSelesai || pemo?.target_selesai || "";
    if (dl && sisa > 0) {
      const dlMs = new Date(String(dl).slice(0, 10)).getTime();
      if (!Number.isNaN(dlMs) && todayMs > dlMs) {
        const days = Math.floor((todayMs - dlMs) / 86400000);
        if (days > 0) {
          maxOverdueDays = Math.max(maxOverdueDays, days);
          overduePos.push({ noPo: po?.noPo || `TF-${t.id}`, overdueDays: days, sisa });
        }
      }
    }
  }

  const sisaPcs = Math.max(0, totalTerbit - totalSelesai);
  const overallPct = totalTerbit > 0 ? Math.round((totalSelesai / totalTerbit) * 100) : 0;
  const baseMinPct = Number(vendor?.min_progress_pct ?? 70);
  const throttlePenalty = maxOverdueDays;
  const effectiveMinPct = Math.min(100, baseMinPct + throttlePenalty);
  const hasActive = activePoCount > 0 && totalTerbit > 0;
  const blocked = hasActive && effectiveMinPct > 0 && overallPct < effectiveMinPct;
  const lockedZero = hasActive && overallPct === 0;

  const openReqs = (data.cmt_requests || []).filter(
    (r: any) => String(r.vendor_id) === String(vendorId) && OPEN_REQUEST.has(r.status)
  );
  const pendingRequestCount = openReqs.length;
  const pendingRequestPcs = openReqs.reduce((s: number, r: any) => s + requestRemaining(r), 0);

  const statusTier: VendorHealthSummary["statusTier"] = lockedZero
    ? "locked_zero"
    : blocked
      ? "dispensasi"
      : "ready";

  const reason = lockedZero
    ? `Progres masih 0% (0/${totalTerbit} pcs selesai)${overduePos.length ? ` & ${overduePos.length} PO lewat target (+${maxOverdueDays} hr)` : ""}. Wajib setor progres dulu.`
    : blocked
      ? `Progres ${overallPct}% di bawah target ${effectiveMinPct}% (sisa ${sisaPcs} pcs). Butuh dispensasi Admin.`
      : hasActive
        ? `Progres prima ${overallPct}% (target ${effectiveMinPct}%).`
        : "Tidak ada tanggungan PO aktif — siap terima kerjaan baru.";

  return {
    vendor_id: Number(vendorId),
    vendor_nama: vendor?.nama || "Vendor",
    vendor_tipe: vendor?.tipe || "cmt",
    activePoCount,
    totalTerbit,
    totalSelesai,
    sisaPcs,
    overallPct,
    baseMinPct,
    throttlePenalty,
    effectiveMinPct,
    overduePoCount: overduePos.length,
    maxOverdueDays,
    overduePos,
    pendingRequestCount,
    pendingRequestPcs,
    blocked,
    lockedZero,
    statusTier,
    reason,
  };
}
