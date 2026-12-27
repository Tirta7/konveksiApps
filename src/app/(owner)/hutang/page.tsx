"use client";
import React, { useEffect, useState, useRef, useMemo } from "react";
import {
  CreditCard,
  CheckCircle2,
  Building2,
  Users,
  ArrowUpRight,
  Printer,
  FileText,
  Search,
  X,
  Receipt,
  Filter,
} from "lucide-react";
import Link from "next/link";
import { toast } from "sonner";

function formatRp(n: number) {
  return new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    minimumFractionDigits: 0,
  }).format(n || 0);
}

function formatRibuan(val: string | number) {
  const digits = String(val ?? "").replace(/\D/g, "");
  if (!digits) return "";
  return Number(digits).toLocaleString("id-ID");
}

function parseRibuan(val: string | number): number {
  const digits = String(val ?? "").replace(/\D/g, "");
  return digits ? Number(digits) : 0;
}

function escapeHtml(s: any) {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export default function HutangPage() {
  const [activeTab, setActiveTab] = useState<"supplier" | "upah">("supplier");
  const [dataSupplier, setDataSupplier] = useState<any[]>([]);
  const [rekapSupplier, setRekapSupplier] = useState<any[]>([]);
  const [riwayatPembayaran, setRiwayatPembayaran] = useState<any[]>([]);
  const [dataUpah, setDataUpah] = useState<any[]>([]);
  const [pengaturan, setPengaturan] = useState<any>({
    nama_usaha: "KONVEKSI APPS",
    alamat: "",
    telepon: "",
  });
  const [ringkasan, setRingkasan] = useState<any>({
    sisaSupplier: 0,
    sisaUpah: 0,
    totalSisaHutang: 0,
    dibayarSupplier: 0,
    dibayarUpah: 0,
    totalSudahDibayar: 0,
  });
  const _bgRefresh = useRef(false);
  const [loading, setLoading] = useState(true);

  // Filters (Supplier)
  const [supplierFilter, setSupplierFilter] = useState<string>("all");
  const [statusFilter, setStatusFilter] = useState<"all" | "belum" | "lunas">("all");
  const [dateFrom, setDateFrom] = useState<string>("");
  const [dateTo, setDateTo] = useState<string>("");
  const [searchQuery, setSearchQuery] = useState("");
  const [subView, setSubView] = useState<"tagihan" | "riwayat">("tagihan");

  // Filters (Mitra / CMT)
  const [upahVendorFilter, setUpahVendorFilter] = useState<string>("all");
  const [upahTipeFilter, setUpahTipeFilter] = useState<string>("all");
  const [upahStatusFilter, setUpahStatusFilter] = useState<"all" | "belum" | "lunas">("all");
  const [upahSearch, setUpahSearch] = useState("");
  const [upahSubView, setUpahSubView] = useState<"mitra" | "slip">("mitra");

  // Modal Bayar (Bisa per-PO maupun Gabungan Total Supplier FIFO / Sisa Terkecil / Pilih PO)
  const [payModal, setPayModal] = useState<{
    mode: "supplier" | "po";
    priority: "fifo" | "smallest";
    selectedIds: number[];
    id?: number;
    po_uid?: string;
    supplier_id: number;
    supplier_nama: string;
    sisa: number;
    bayar_amount: string;
    tanggal: string;
    metode: string;
    catatan: string;
  } | null>(null);
  const [isSubmittingPay, setIsSubmittingPay] = useState(false);

  // Pay Upah Modal
  const [showPayUpah, setShowPayUpah] = useState(false);
  const [payUpahForm, setPayUpahForm] = useState({
    cmtId: "",
    nama: "",
    sisaHutang: 0,
    totalGaji: "",
    metode: "Transfer Bank",
    catatan: "",
    tanggal: new Date().toISOString().split("T")[0],
  });
  const [isSubmittingUpah, setIsSubmittingUpah] = useState(false);

  const fetchData = async () => {
    if (!_bgRefresh.current) setLoading(true);
    try {
      const [res, setRes] = await Promise.all([
        fetch("/api/hutang?includeUpah=true&_t=" + Date.now()),
        fetch("/api/pengaturan").catch(() => null),
      ]);
      const json = await res.json();
      if (json && json.hutangSupplier) {
        setDataSupplier(json.hutangSupplier || []);
        setRekapSupplier(json.rekapSupplier || []);
        setRiwayatPembayaran(json.riwayatPembayaran || []);
        setDataUpah(json.hutangUpah || []);
        setRingkasan(json.ringkasan || {});
      } else if (Array.isArray(json)) {
        setDataSupplier(json);
      }
      if (setRes && setRes.ok) {
        const sd = await setRes.json();
        setPengaturan((prev: any) => ({ ...prev, ...sd }));
      }
    } catch {
      toast.error("Gagal mengambil data hutang");
    } finally {
      setLoading(false);
      _bgRefresh.current = false;
    }
  };

  useEffect(() => {
    fetchData();
  }, []);

  useEffect(() => {
    const handler = () => {
      _bgRefresh.current = true;
      fetchData();
    };
    window.addEventListener("konveksi-sync", handler);
    return () => window.removeEventListener("konveksi-sync", handler);
  }, []);

  // Filtered PO tagihan
  const filteredTagihan = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return dataSupplier.filter((item) => {
      if (supplierFilter !== "all" && String(item.supplier_id) !== supplierFilter) return false;
      const sisa = Math.max(0, Number(item.total_tagihan || 0) - Number(item.jumlah_dibayar || 0));
      if (statusFilter === "belum" && sisa <= 0) return false;
      if (statusFilter === "lunas" && sisa > 0) return false;
      if (dateFrom && String(item.tanggal || "") < dateFrom) return false;
      if (dateTo && String(item.tanggal || "") > dateTo) return false;
      if (q) {
        const hay = `${item.po_uid || ""} ${item.supplier_nama || ""} ${item.tanggal || ""} ${item.kain_ringkasan || ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [dataSupplier, supplierFilter, statusFilter, dateFrom, dateTo, searchQuery]);

  // Filtered payment history
  const filteredRiwayat = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return riwayatPembayaran.filter((p) => {
      if (supplierFilter !== "all" && String(p.supplier_id) !== supplierFilter) return false;
      if (dateFrom && String(p.tanggal || "") < dateFrom) return false;
      if (dateTo && String(p.tanggal || "") > dateTo) return false;
      if (q) {
        const poList = (p.alokasi || []).map((a: any) => `${a.po_uid} ${a.kain_ringkasan || ""}`).join(" ");
        const hay = `${p.no_invoice || ""} ${p.supplier_nama || ""} ${p.tanggal || ""} ${p.catatan || ""} ${poList}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [riwayatPembayaran, supplierFilter, dateFrom, dateTo, searchQuery]);

  const filteredTotals = useMemo(() => {
    return filteredTagihan.reduce(
      (acc, h) => {
        const tag = Number(h.total_tagihan || 0);
        const byr = Number(h.jumlah_dibayar || 0);
        acc.tagihan += tag;
        acc.dibayar += byr;
        acc.sisa += Math.max(0, tag - byr);
        return acc;
      },
      { tagihan: 0, dibayar: 0, sisa: 0 }
    );
  }, [filteredTagihan]);

  // Filtered Upah Mitra
  const filteredUpah = useMemo(() => {
    const q = upahSearch.trim().toLowerCase();
    return dataUpah.filter((u) => {
      if (upahVendorFilter !== "all" && String(u.vendorId) !== upahVendorFilter) return false;
      if (upahTipeFilter !== "all" && String(u.tipeVendor || "").toLowerCase() !== upahTipeFilter) return false;
      const sisa = Math.max(0, Number(u.sisaHutang || 0));
      if (upahStatusFilter === "belum" && sisa <= 0) return false;
      if (upahStatusFilter === "lunas" && sisa > 0) return false;
      if (q) {
        const hay = `${u.namaVendor || ""} ${u.kodeVendor || ""} ${u.tipeVendor || ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [dataUpah, upahVendorFilter, upahTipeFilter, upahStatusFilter, upahSearch]);

  const allUpahSlips = useMemo(() => {
    const list: any[] = [];
    for (const u of dataUpah) {
      if (upahVendorFilter !== "all" && String(u.vendorId) !== upahVendorFilter) continue;
      if (upahTipeFilter !== "all" && String(u.tipeVendor || "").toLowerCase() !== upahTipeFilter) continue;
      const slips = Array.isArray(u.officialSlips) ? u.officialSlips : [];
      slips.forEach((sl: any, idx: number) => {
        list.push({
          ...sl,
          vendorId: u.vendorId,
          namaVendor: u.namaVendor,
          kodeVendor: u.kodeVendor,
          tipeVendor: u.tipeVendor,
          tahap: idx + 1,
          sisaVendorSaatIni: u.sisaHutang,
          totalHakVendor: u.totalTagihan,
        });
      });
    }
    const q = upahSearch.trim().toLowerCase();
    return list
      .filter((s) => !q || `${s.namaVendor || ""} ${s.kodeVendor || ""} ${s.catatan || ""} ${s.tanggal || ""}`.toLowerCase().includes(q))
      .sort((a, b) => String(b.tanggal || b.createdAt || "").localeCompare(String(a.tanggal || a.createdAt || "")));
  }, [dataUpah, upahVendorFilter, upahTipeFilter, upahSearch]);

  const filteredUpahTotals = useMemo(() => {
    return filteredUpah.reduce(
      (acc, u) => {
        acc.tagihan += Number(u.totalTagihan || 0);
        acc.dibayar += Number(u.jumlahDibayar || 0);
        acc.sisa += Math.max(0, Number(u.sisaHutang || 0));
        return acc;
      },
      { tagihan: 0, dibayar: 0, sisa: 0 }
    );
  }, [filteredUpah]);

  // CETAK / SIMPAN PDF REKAP UPAH MITRA / CMT
  const printUpahStatement = (targetVendorId: string) => {
    const w = window.open("", "_blank", "width=920,height=800");
    if (!w) {
      toast.error("Pop-up diblokir browser. Izinkan pop-up untuk mencetak / simpan PDF.");
      return;
    }
    const isSingle = targetVendorId !== "all";
    const list = dataUpah.filter((u) => !isSingle || String(u.vendorId) === targetVendorId);
    const singleInfo = isSingle ? list[0] : null;
    const totTag = list.reduce((s, u) => s + Number(u.totalTagihan || 0), 0);
    const totByr = list.reduce((s, u) => s + Number(u.jumlahDibayar || 0), 0);
    const totSisa = list.reduce((s, u) => s + Math.max(0, Number(u.sisaHutang || 0)), 0);

    const rowsHtml = list
      .map(
        (u, i) => `<tr>
          <td style="text-align:center;">${i + 1}</td>
          <td><strong>${escapeHtml(u.namaVendor)}</strong><div style="font-size:10px;color:#64748B;">${escapeHtml(u.kodeVendor)} · ${escapeHtml(String(u.tipeVendor || "").toUpperCase())}</div></td>
          <td style="text-align:right;">${Number(u.totalPcsSelesai || 0).toLocaleString("id-ID")} pcs</td>
          <td style="text-align:right;">${formatRp(u.totalTagihan)}</td>
          <td style="text-align:right; color:#047857;">${formatRp(u.jumlahDibayar)}</td>
          <td style="text-align:right; font-weight:700; color:${u.sisaHutang > 0 ? "#DC2626" : "#059669"};">${formatRp(u.sisaHutang)}</td>
          <td style="text-align:center; font-weight:700;">${escapeHtml(u.status)}</td>
        </tr>`
      )
      .join("");

    const slips: any[] = [];
    list.forEach((u) => {
      (u.officialSlips || []).forEach((sl: any, idx: number) => {
        slips.push({ ...sl, namaVendor: u.namaVendor, tahap: idx + 1 });
      });
    });
    const slipRowsHtml = slips.length
      ? slips
          .map(
            (sl) => `<tr>
            <td><strong>SLIP-${String(sl.id || sl.tahap).padStart(4, "0")}</strong></td>
            <td style="text-align:center;">Tahap ${sl.tahap}</td>
            <td>${escapeHtml(sl.tanggal || "-")}</td>
            <td>${escapeHtml(sl.namaVendor)}</td>
            <td>${escapeHtml(sl.metode || "Transfer Bank")}</td>
            <td>${escapeHtml(sl.catatan || "-")}</td>
            <td style="text-align:right; font-weight:700; color:#059669;">${formatRp(sl.totalGaji || sl.nominal || 0)}</td>
          </tr>`
          )
          .join("")
      : `<tr><td colspan="7" style="text-align:center; color:#64748B;">Belum ada riwayat pencairan upah tercatat.</td></tr>`;

    const html = `<!DOCTYPE html>
<html lang="id"><head><meta charset="UTF-8"><title>Rekap Upah Mitra ${escapeHtml(singleInfo ? singleInfo.namaVendor : "Semua Mitra")}</title>
<style>
  @page { size: A4; margin: 14mm; }
  body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif; color:#0F172A; font-size:11.5px; margin:0; padding:20px; }
  .toolbar { display:flex; justify-content:flex-end; gap:8px; margin-bottom:14px; }
  .btn { padding:8px 16px; border-radius:8px; border:none; font-weight:800; cursor:pointer; font-size:12px; }
  .btn-primary { background:#1E40AF; color:#FFF; }
  .btn-close { background:#E2E8F0; color:#334155; }
  .sheet { max-width:820px; margin:0 auto; border:1px solid #CBD5E1; border-radius:10px; padding:22px 26px; background:#FFF; }
  .head { display:flex; justify-content:space-between; border-bottom:2px solid #0F172A; padding-bottom:10px; margin-bottom:14px; }
  .summary { display:grid; grid-template-columns:1fr 1fr 1fr; gap:10px; margin-bottom:16px; }
  .card { border:1px solid #E2E8F0; border-radius:8px; padding:10px 12px; }
  table { width:100%; border-collapse:collapse; margin-bottom:16px; font-size:11px; }
  th, td { border:1px solid #CBD5E1; padding:6px 8px; }
  th { background:#F1F5F9; font-weight:800; }
  @media print { .toolbar { display:none !important; } body { padding:0; } .sheet { border:none; padding:0; } }
</style></head><body>
  <div class="toolbar">
    <button class="btn btn-primary" onclick="window.print()">🖨️ Cetak / Simpan PDF</button>
    <button class="btn btn-close" onclick="window.close()">Tutup</button>
  </div>
  <div class="sheet">
    <div class="head">
      <div>
        <div style="font-size:17px; font-weight:900; text-transform:uppercase;">${escapeHtml(pengaturan.nama_usaha || "KONVEKSI APPS")}</div>
        <div style="font-size:11px; color:#475569;">${escapeHtml(pengaturan.alamat || "")} ${pengaturan.telepon ? `· Telp: ${escapeHtml(pengaturan.telepon)}` : ""}</div>
      </div>
      <div style="text-align:right;">
        <div style="font-size:14px; font-weight:900; color:#1E3A8A;">REKAP HUTANG UPAH MITRA / CMT</div>
        <div style="font-size:11.5px; font-weight:800; margin-top:2px;">${escapeHtml(singleInfo ? singleInfo.namaVendor : "SEMUA MITRA")} · Per ${new Date().toLocaleDateString("id-ID")}</div>
      </div>
    </div>
    <div class="summary">
      <div class="card"><div style="font-size:10px; color:#64748B; font-weight:700;">TOTAL HAK UPAH</div><div style="font-size:16px; font-weight:900; margin-top:2px;">${formatRp(totTag)}</div></div>
      <div class="card" style="background:#ECFDF5; border-color:#A7F3D0;"><div style="font-size:10px; color:#047857; font-weight:700;">SUDAH DICAIRKAN</div><div style="font-size:16px; font-weight:900; color:#059669; margin-top:2px;">${formatRp(totByr)}</div></div>
      <div class="card" style="background:#FEF2F2; border-color:#FECACA;"><div style="font-size:10px; color:#B91C1C; font-weight:700;">SISA TAGIHAN UPAH</div><div style="font-size:16px; font-weight:900; color:#DC2626; margin-top:2px;">${formatRp(totSisa)}</div></div>
    </div>
    <div style="font-weight:800; margin-bottom:5px;">1. Ringkasan Hak Upah Mitra</div>
    <table>
      <thead><tr><th style="width:5%;">No</th><th>Mitra / Vendor</th><th style="text-align:right;">Output ACC</th><th style="text-align:right;">Total Hak Upah</th><th style="text-align:right;">Sudah Dicairkan</th><th style="text-align:right;">Sisa Upah</th><th style="text-align:center;">Status</th></tr></thead>
      <tbody>${rowsHtml}</tbody>
    </table>
    <div style="font-weight:800; margin-bottom:5px;">2. Riwayat Slip Pencairan Upah Bertahap</div>
    <table>
      <thead><tr><th>No Slip</th><th style="text-align:center;">Tahap</th><th>Tanggal</th><th>Mitra</th><th>Metode</th><th>Catatan</th><th style="text-align:right;">Nominal Cair</th></tr></thead>
      <tbody>${slipRowsHtml}</tbody>
    </table>
  </div>
</body></html>`;
    w.document.open();
    w.document.write(html);
    w.document.close();
  };

  // Live preview alokasi (FIFO / Sisa Terkecil / PO Terpilih) saat bayar gabungan per supplier
  const supplierUnpaidPos = useMemo(() => {
    if (!payModal || payModal.mode !== "supplier") return [];
    return dataSupplier
      .filter((h) => Number(h.supplier_id) === payModal.supplier_id && Math.max(0, Number(h.total_tagihan || 0) - Number(h.jumlah_dibayar || 0)) > 0)
      .sort((a, b) => {
        if (payModal.priority === "smallest") {
          const sa = Math.max(0, Number(a.total_tagihan || 0) - Number(a.jumlah_dibayar || 0));
          const sb = Math.max(0, Number(b.total_tagihan || 0) - Number(b.jumlah_dibayar || 0));
          if (sa !== sb) return sa - sb;
        }
        return String(a.tanggal || "").localeCompare(String(b.tanggal || "")) || Number(a.id) - Number(b.id);
      });
  }, [payModal, dataSupplier]);

  const activeMaxPayable = useMemo(() => {
    if (!payModal) return 0;
    if (payModal.mode === "po") return payModal.sisa;
    const chosen = payModal.selectedIds.length > 0
      ? supplierUnpaidPos.filter((h) => payModal.selectedIds.includes(Number(h.id)))
      : supplierUnpaidPos;
    return chosen.reduce((s, h) => s + Math.max(0, Number(h.total_tagihan || 0) - Number(h.jumlah_dibayar || 0)), 0);
  }, [payModal, supplierUnpaidPos]);

  const fifoPreview = useMemo(() => {
    if (!payModal || payModal.mode !== "supplier") return [];
    const amt = parseRibuan(payModal.bayar_amount);
    let rem = amt;
    return supplierUnpaidPos.map((h) => {
      const included = payModal.selectedIds.length === 0 || payModal.selectedIds.includes(Number(h.id));
      const sisa = Math.max(0, Number(h.total_tagihan || 0) - Number(h.jumlah_dibayar || 0));
      const pay = included ? Math.min(rem, sisa) : 0;
      rem -= pay;
      return {
        id: Number(h.id),
        included,
        po_uid: h.po_uid,
        tanggal: h.tanggal,
        kain_ringkasan: h.kain_ringkasan || "",
        sisaSebelum: sisa,
        alokasiBayar: pay,
        sisaSesudah: Math.max(0, sisa - pay),
      };
    });
  }, [payModal, supplierUnpaidPos]);

  const openPaySinglePo = (item: any) => {
    const sisa = Math.max(0, Number(item.total_tagihan || 0) - Number(item.jumlah_dibayar || 0));
    setPayModal({
      mode: "po",
      priority: "fifo",
      selectedIds: [Number(item.id)],
      id: item.id,
      po_uid: item.po_uid,
      supplier_id: Number(item.supplier_id),
      supplier_nama: item.supplier_nama,
      sisa,
      bayar_amount: String(sisa),
      tanggal: new Date().toISOString().split("T")[0],
      metode: "Transfer Bank",
      catatan: "",
    });
  };

  const openPayTotalSupplier = (sup: any) => {
    const unpaidIds = dataSupplier
      .filter((h) => Number(h.supplier_id) === Number(sup.supplier_id) && Math.max(0, Number(h.total_tagihan || 0) - Number(h.jumlah_dibayar || 0)) > 0)
      .map((h) => Number(h.id));
    setPayModal({
      mode: "supplier",
      priority: "fifo",
      selectedIds: unpaidIds,
      supplier_id: Number(sup.supplier_id),
      supplier_nama: sup.supplier_nama,
      sisa: Number(sup.sisa_hutang || 0),
      bayar_amount: String(sup.sisa_hutang || 0),
      tanggal: new Date().toISOString().split("T")[0],
      metode: "Transfer Bank",
      catatan: "",
    });
  };

  const handleVoidPayment = async (inv: any) => {
    if (
      !confirm(
        `Batalkan pembayaran ${inv.no_invoice} (${inv.supplier_nama} · ${formatRp(inv.nominal)})?\n\nSaldo sisa hutang PO terkait akan otomatis dikembalikan seperti sebelum tahap ini dibayar.`
      )
    ) {
      return;
    }
    try {
      const res = await fetch(`/api/hutang?paymentId=${inv.id}`, { method: "DELETE" });
      const json = await res.json();
      if (res.ok && json.success) {
        toast.success(json.message || "Pembayaran berhasil dibatalkan");
        fetchData();
      } else {
        toast.error(json.error || "Gagal membatalkan pembayaran");
      }
    } catch {
      toast.error("Terjadi kesalahan saat membatalkan pembayaran");
    }
  };

  // Cetak bukti untuk PO yang sudah dibayar (termasuk pembayaran terdahulu sebelum fitur Invoice Tahap)
  const printLegacyPoReceipt = (item: any) => {
    const dibayar = Number(item.jumlah_dibayar || 0);
    const total = Number(item.total_tagihan || 0);
    const sisa = Math.max(0, total - dibayar);
    printPaymentInvoice({
      no_invoice: `BUKTI-${item.po_uid}`,
      tahap: 1,
      mode: "po",
      supplier_nama: item.supplier_nama,
      supplier_kontak: item.supplier_kontak || "",
      tanggal: item.tanggal,
      metode: "Pembayaran Tercatat",
      catatan: item.catatan_po || "Bukti pembayaran faktur pembelian kain",
      total_hutang_supplier_sebelum: total,
      nominal: dibayar,
      sisa_hutang_supplier_sesudah: sisa,
      alokasi: [
        {
          po_uid: item.po_uid,
          tanggal_po: item.tanggal,
          kain_ringkasan: item.kain_ringkasan || "",
          tagihan_po: total,
          dibayar_tahap_ini: dibayar,
          sisa_po_sesudah: sisa,
          status_sesudah: sisa <= 0 ? "Lunas" : "Belum Lunas",
        },
      ],
    });
  };

  // CETAK / SIMPAN PDF INVOICE PEMBAYARAN TAHAP
  const printPaymentInvoice = (inv: any) => {
    const w = window.open("", "_blank", "width=880,height=780");
    if (!w) {
      toast.error("Pop-up diblokir browser. Izinkan pop-up untuk mencetak / simpan PDF.");
      return;
    }
    const alokasiRows = (inv.alokasi || [])
      .map(
        (a: any, i: number) => `
        <tr>
          <td style="text-align:center;">${i + 1}</td>
          <td><strong>${escapeHtml(a.po_uid)}</strong>${a.kain_ringkasan ? `<div style="font-size:10px;color:#475569;margin-top:2px;">${escapeHtml(a.kain_ringkasan)}</div>` : ""}</td>
          <td>${escapeHtml(a.tanggal_po)}</td>
          <td style="text-align:right;">${formatRp(a.tagihan_po)}</td>
          <td style="text-align:right; color:#047857; font-weight:700;">${formatRp(a.dibayar_tahap_ini)}</td>
          <td style="text-align:right; color:${a.sisa_po_sesudah > 0 ? "#DC2626" : "#64748B"}; font-weight:700;">${formatRp(a.sisa_po_sesudah)}</td>
          <td style="text-align:center;">
            <span style="display:inline-block; padding:2px 8px; border-radius:999px; font-size:10px; font-weight:800; background:${a.status_sesudah === "Lunas" ? "#DCFCE7" : "#FEF3C7"}; color:${a.status_sesudah === "Lunas" ? "#15803D" : "#B45309"};">
              ${escapeHtml(a.status_sesudah)}
            </span>
          </td>
        </tr>`
      )
      .join("");

    const printedAt = new Date().toLocaleString("id-ID");
    const html = `<!DOCTYPE html>
<html lang="id"><head><meta charset="UTF-8"><title>${escapeHtml(inv.no_invoice)} - ${escapeHtml(inv.supplier_nama)}</title>
<style>
  @page { size: A4; margin: 14mm; }
  body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif; color: #0F172A; font-size: 12px; margin: 0; padding: 20px; }
  .toolbar { display:flex; justify-content:flex-end; gap:8px; margin-bottom:14px; }
  .btn { padding:8px 16px; border-radius:8px; border:none; font-weight:800; cursor:pointer; font-size:12px; }
  .btn-primary { background:#1E40AF; color:#FFF; }
  .btn-close { background:#E2E8F0; color:#334155; }
  .sheet { max-width: 780px; margin: 0 auto; border: 1px solid #CBD5E1; border-radius: 10px; padding: 24px 28px; background: #FFF; }
  .head { display:flex; justify-content:space-between; border-bottom: 2px solid #0F172A; padding-bottom: 12px; margin-bottom: 16px; }
  .brand { font-size: 18px; font-weight: 900; text-transform: uppercase; }
  .meta { font-size: 11px; color: #475569; margin-top: 2px; }
  .doc-title { text-align:right; }
  .doc-title h1 { margin:0; font-size: 15px; font-weight: 900; color: #1E3A8A; }
  .pill { display:inline-block; margin-top:4px; padding:3px 10px; border-radius:999px; background:#DBEAFE; color:#1E40AF; font-weight:800; font-size:11px; }
  .info-grid { display:grid; grid-template-columns: 1fr 1fr; gap: 12px; margin-bottom: 16px; background:#F8FAFC; border:1px solid #E2E8F0; border-radius:8px; padding: 12px 14px; }
  .info-row { display:flex; justify-content:space-between; padding: 2px 0; font-size: 11.5px; }
  .summary-strip { display:grid; grid-template-columns: 1fr 1fr 1fr; gap: 10px; margin-bottom: 16px; }
  .sum-box { border:1px solid #E2E8F0; border-radius:8px; padding: 10px 12px; }
  .sum-lbl { font-size: 10px; font-weight: 700; color: #64748B; text-transform: uppercase; }
  .sum-val { font-size: 16px; font-weight: 900; margin-top: 3px; }
  table { width: 100%; border-collapse: collapse; margin-top: 6px; font-size: 11.5px; }
  th, td { border: 1px solid #CBD5E1; padding: 7px 9px; }
  th { background: #F1F5F9; font-weight: 800; color: #334155; }
  .sigs { display:grid; grid-template-columns: 1fr 1fr 1fr; gap: 16px; text-align:center; margin-top: 28px; }
  .sig-space { height: 54px; }
  .foot { margin-top: 18px; padding-top: 8px; border-top: 1px dashed #CBD5E1; font-size: 10px; color: #64748B; display:flex; justify-content:space-between; }
  @media print { .toolbar { display:none !important; } body { padding:0; } .sheet { border:none; padding:0; } }
</style></head><body>
  <div class="toolbar">
    <button class="btn btn-primary" onclick="window.print()">🖨️ Cetak / Simpan PDF</button>
    <button class="btn btn-close" onclick="window.close()">Tutup</button>
  </div>
  <div class="sheet">
    <div class="head">
      <div>
        <div class="brand">${escapeHtml(pengaturan.nama_usaha || "KONVEKSI APPS")}</div>
        ${pengaturan.alamat ? `<div class="meta">${escapeHtml(pengaturan.alamat)}</div>` : ""}
        ${pengaturan.telepon ? `<div class="meta">Telp: ${escapeHtml(pengaturan.telepon)}</div>` : ""}
      </div>
      <div class="doc-title">
        <h1>BUKTI PEMBAYARAN HUTANG SUPPLIER</h1>
        <div class="pill">${escapeHtml(inv.no_invoice)} · TAHAP KE-${inv.tahap}</div>
      </div>
    </div>

    <div class="info-grid">
      <div>
        <div class="info-row"><span>Supplier</span><strong>${escapeHtml(inv.supplier_nama)}</strong></div>
        <div class="info-row"><span>Kontak</span><span>${escapeHtml(inv.supplier_kontak || "-")}</span></div>
        <div class="info-row"><span>Jenis Pembayaran</span><strong>${inv.mode === "supplier" ? "Pembayaran Gabungan Supplier (FIFO)" : "Pembayaran Per PO"}</strong></div>
      </div>
      <div>
        <div class="info-row"><span>Tanggal Bayar</span><strong>${escapeHtml(inv.tanggal)}</strong></div>
        <div class="info-row"><span>Metode</span><strong>${escapeHtml(inv.metode)}</strong></div>
        <div class="info-row"><span>Catatan / Ref</span><span>${escapeHtml(inv.catatan || "-")}</span></div>
      </div>
    </div>

    <div class="summary-strip">
      <div class="sum-box" style="background:#F8FAFC;">
        <div class="sum-lbl">Total Hutang Supplier Sebelum</div>
        <div class="sum-val" style="color:#0F172A;">${formatRp(inv.total_hutang_supplier_sebelum)}</div>
      </div>
      <div class="sum-box" style="background:#ECFDF5; border-color:#A7F3D0;">
        <div class="sum-lbl" style="color:#047857;">Dibayar Tahap Ke-${inv.tahap} Ini</div>
        <div class="sum-val" style="color:#059669;">${formatRp(inv.nominal)}</div>
      </div>
      <div class="sum-box" style="background:${inv.sisa_hutang_supplier_sesudah > 0 ? "#FEF2F2" : "#ECFDF5"}; border-color:${inv.sisa_hutang_supplier_sesudah > 0 ? "#FECACA" : "#A7F3D0"};">
        <div class="sum-lbl" style="color:${inv.sisa_hutang_supplier_sesudah > 0 ? "#B91C1C" : "#047857"};">Sisa Hutang Supplier Sesudah</div>
        <div class="sum-val" style="color:${inv.sisa_hutang_supplier_sesudah > 0 ? "#DC2626" : "#059669"};">${inv.sisa_hutang_supplier_sesudah > 0 ? formatRp(inv.sisa_hutang_supplier_sesudah) : "Rp 0 (LUNAS)"}</div>
      </div>
    </div>

    <div style="font-weight:800; font-size:12px; margin-bottom:4px;">Rincian Alokasi Pembayaran ke Faktur / PO:</div>
    <table>
      <thead>
        <tr>
          <th style="width:5%;">No</th>
          <th>No PO</th>
          <th>Tgl PO</th>
          <th style="text-align:right;">Total Tagihan</th>
          <th style="text-align:right;">Dibayar Tahap Ini</th>
          <th style="text-align:right;">Sisa PO</th>
          <th style="text-align:center;">Status</th>
        </tr>
      </thead>
      <tbody>${alokasiRows}</tbody>
    </table>

    <div class="sigs">
      <div><div style="font-weight:700;">Disiapkan (Admin)</div><div class="sig-space"></div><div>( __________________ )</div></div>
      <div><div style="font-weight:700;">Disetujui (Owner)</div><div class="sig-space"></div><div>( __________________ )</div></div>
      <div><div style="font-weight:700;">Penerima (${escapeHtml(inv.supplier_nama)})</div><div class="sig-space"></div><div>( __________________ )</div></div>
    </div>

    <div class="foot">
      <span>Dokumen resmi Buku Hutang Usaha · Simpan sebagai bukti pembayaran bertahap.</span>
      <span>Dicetak: ${escapeHtml(printedAt)}</span>
    </div>
  </div>
</body></html>`;
    w.document.open();
    w.document.write(html);
    w.document.close();
  };

  // CETAK / SIMPAN PDF REKAP STATEMENT HUTANG PER SUPPLIER (ATAU HASIL FILTER)
  const printSupplierStatement = (targetSupplierId: string) => {
    const w = window.open("", "_blank", "width=920,height=800");
    if (!w) {
      toast.error("Pop-up diblokir browser. Izinkan pop-up untuk mencetak / simpan PDF.");
      return;
    }
    const isSingle = targetSupplierId !== "all";
    const supInfo = isSingle ? rekapSupplier.find((s) => String(s.supplier_id) === targetSupplierId) : null;
    const poList = dataSupplier.filter((h) => !isSingle || String(h.supplier_id) === targetSupplierId);
    const payList = riwayatPembayaran.filter((p) => !isSingle || String(p.supplier_id) === targetSupplierId);

    const totTag = poList.reduce((s, h) => s + Number(h.total_tagihan || 0), 0);
    const totByr = poList.reduce((s, h) => s + Number(h.jumlah_dibayar || 0), 0);
    const totSisa = poList.reduce((s, h) => s + Math.max(0, Number(h.total_tagihan || 0) - Number(h.jumlah_dibayar || 0)), 0);

    const poRowsHtml = poList
      .map((h, i) => {
        const sisa = Math.max(0, Number(h.total_tagihan || 0) - Number(h.jumlah_dibayar || 0));
        return `<tr>
          <td style="text-align:center;">${i + 1}</td>
          <td><strong>${escapeHtml(h.po_uid)}</strong>${h.kain_ringkasan ? `<div style="font-size:9.5px;color:#475569;margin-top:2px;">${escapeHtml(h.kain_ringkasan)}</div>` : ""}</td>
          <td>${escapeHtml(h.tanggal)}</td>
          <td>${escapeHtml(h.supplier_nama)}</td>
          <td style="text-align:right;">${formatRp(h.total_tagihan)}</td>
          <td style="text-align:right; color:#047857;">${formatRp(h.jumlah_dibayar)}</td>
          <td style="text-align:right; font-weight:700; color:${sisa > 0 ? "#DC2626" : "#64748B"};">${formatRp(sisa)}</td>
          <td style="text-align:center; font-weight:700;">${sisa <= 0 ? "LUNAS" : "BELUM LUNAS"}</td>
        </tr>`;
      })
      .join("");

    const payRowsHtml = payList.length
      ? payList
          .map(
            (p) => `<tr>
            <td><strong>${escapeHtml(p.no_invoice)}</strong></td>
            <td style="text-align:center;">Tahap ${p.tahap}</td>
            <td>${escapeHtml(p.tanggal)}</td>
            <td>${escapeHtml(p.supplier_nama)}</td>
            <td>${escapeHtml(p.metode)}</td>
            <td style="text-align:right; font-weight:700; color:#059669;">${formatRp(p.nominal)}</td>
            <td style="text-align:right; font-weight:700; color:${p.sisa_hutang_supplier_sesudah > 0 ? "#DC2626" : "#059669"};">${formatRp(p.sisa_hutang_supplier_sesudah)}</td>
          </tr>`
          )
          .join("")
      : `<tr><td colspan="7" style="text-align:center; color:#64748B;">Belum ada riwayat pembayaran bertahap tercatat.</td></tr>`;

    const html = `<!DOCTYPE html>
<html lang="id"><head><meta charset="UTF-8"><title>Rekap Hutang ${escapeHtml(supInfo ? supInfo.supplier_nama : "Semua Supplier")}</title>
<style>
  @page { size: A4; margin: 14mm; }
  body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif; color:#0F172A; font-size:11.5px; margin:0; padding:20px; }
  .toolbar { display:flex; justify-content:flex-end; gap:8px; margin-bottom:14px; }
  .btn { padding:8px 16px; border-radius:8px; border:none; font-weight:800; cursor:pointer; font-size:12px; }
  .btn-primary { background:#1E40AF; color:#FFF; }
  .btn-close { background:#E2E8F0; color:#334155; }
  .sheet { max-width: 820px; margin:0 auto; border:1px solid #CBD5E1; border-radius:10px; padding:22px 26px; background:#FFF; }
  .head { display:flex; justify-content:space-between; border-bottom:2px solid #0F172A; padding-bottom:10px; margin-bottom:14px; }
  .summary { display:grid; grid-template-columns:1fr 1fr 1fr; gap:10px; margin-bottom:16px; }
  .card { border:1px solid #E2E8F0; border-radius:8px; padding:10px 12px; }
  table { width:100%; border-collapse:collapse; margin-bottom:16px; font-size:11px; }
  th, td { border:1px solid #CBD5E1; padding:6px 8px; }
  th { background:#F1F5F9; font-weight:800; }
  @media print { .toolbar { display:none !important; } body { padding:0; } .sheet { border:none; padding:0; } }
</style></head><body>
  <div class="toolbar">
    <button class="btn btn-primary" onclick="window.print()">🖨️ Cetak / Simpan PDF</button>
    <button class="btn btn-close" onclick="window.close()">Tutup</button>
  </div>
  <div class="sheet">
    <div class="head">
      <div>
        <div style="font-size:17px; font-weight:900; text-transform:uppercase;">${escapeHtml(pengaturan.nama_usaha || "KONVEKSI APPS")}</div>
        <div style="font-size:11px; color:#475569;">${escapeHtml(pengaturan.alamat || "")} ${pengaturan.telepon ? `· Telp: ${escapeHtml(pengaturan.telepon)}` : ""}</div>
      </div>
      <div style="text-align:right;">
        <div style="font-size:14px; font-weight:900; color:#1E3A8A;">REKAP STATEMENT HUTANG SUPPLIER</div>
        <div style="font-size:11.5px; font-weight:800; margin-top:2px;">${escapeHtml(supInfo ? supInfo.supplier_nama : "SEMUA SUPPLIER")} · Per ${new Date().toLocaleDateString("id-ID")}</div>
      </div>
    </div>

    <div class="summary">
      <div class="card"><div style="font-size:10px; color:#64748B; font-weight:700;">TOTAL TAGIHAN (${poList.length} PO)</div><div style="font-size:16px; font-weight:900; margin-top:2px;">${formatRp(totTag)}</div></div>
      <div class="card" style="background:#ECFDF5; border-color:#A7F3D0;"><div style="font-size:10px; color:#047857; font-weight:700;">TOTAL SUDAH DIBAYAR</div><div style="font-size:16px; font-weight:900; color:#059669; margin-top:2px;">${formatRp(totByr)}</div></div>
      <div class="card" style="background:#FEF2F2; border-color:#FECACA;"><div style="font-size:10px; color:#B91C1C; font-weight:700;">SISA HUTANG BERJALAN</div><div style="font-size:16px; font-weight:900; color:#DC2626; margin-top:2px;">${formatRp(totSisa)}</div></div>
    </div>

    <div style="font-weight:800; margin-bottom:5px;">1. Daftar Faktur / PO Pembelian Kain</div>
    <table>
      <thead><tr><th style="width:5%;">No</th><th>No PO</th><th>Tanggal</th><th>Supplier</th><th style="text-align:right;">Total Tagihan</th><th style="text-align:right;">Sudah Dibayar</th><th style="text-align:right;">Sisa Hutang</th><th style="text-align:center;">Status</th></tr></thead>
      <tbody>${poRowsHtml}</tbody>
    </table>

    <div style="font-weight:800; margin-bottom:5px;">2. Riwayat Pembayaran Bertahap (Partial / Pelunasan)</div>
    <table>
      <thead><tr><th>No Invoice</th><th style="text-align:center;">Tahap</th><th>Tgl Bayar</th><th>Supplier</th><th>Metode</th><th style="text-align:right;">Nominal Bayar</th><th style="text-align:right;">Sisa Supplier Sesudah</th></tr></thead>
      <tbody>${payRowsHtml}</tbody>
    </table>
  </div>
</body></html>`;
    w.document.open();
    w.document.write(html);
    w.document.close();
  };

  const handleSubmitPaySupplier = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payModal) return;
    const amt = parseRibuan(payModal.bayar_amount);
    if (amt <= 0) return toast.error("Nominal bayar harus lebih dari 0");
    if (amt > activeMaxPayable) return toast.error("Nominal bayar melebihi sisa hutang PO terpilih!");
    if (payModal.mode === "supplier" && payModal.selectedIds.length === 0) {
      return toast.error("Pilih minimal 1 PO yang akan dibayar");
    }

    setIsSubmittingPay(true);
    try {
      const res = await fetch("/api/hutang", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: payModal.mode,
          priority: payModal.priority,
          selected_hutang_ids: payModal.selectedIds,
          id: payModal.id,
          supplier_id: payModal.supplier_id,
          bayar_amount: amt,
          tanggal: payModal.tanggal,
          metode: payModal.metode,
          catatan: payModal.catatan,
        }),
      });
      const json = await res.json();
      if (res.ok && json.success) {
        const inv = json.invoice;
        toast.success(
          `Pembayaran ${inv?.no_invoice || ""} (Tahap ${inv?.tahap || 1}) berhasil dicatat!`,
          {
            action: inv
              ? {
                  label: "Cetak / PDF Invoice",
                  onClick: () => printPaymentInvoice(inv),
                }
              : undefined,
            duration: 8000,
          }
        );
        setPayModal(null);
        await fetchData();
      } else {
        toast.error(json.error || "Gagal mencatat pembayaran");
      }
    } catch {
      toast.error("Terjadi kesalahan sistem");
    } finally {
      setIsSubmittingPay(false);
    }
  };

  const openPayUpah = (u: any) => {
    setPayUpahForm({
      cmtId: String(u.vendorId),
      nama: u.namaVendor,
      sisaHutang: u.sisaHutang,
      totalGaji: String(u.sisaHutang > 0 ? u.sisaHutang : u.totalTagihan),
      metode: "Transfer Bank",
      catatan: `Pelunasan upah vendor ${u.namaVendor}`,
      tanggal: new Date().toISOString().split("T")[0],
    });
    setShowPayUpah(true);
  };

  const handlePayUpah = async (e: React.FormEvent) => {
    e.preventDefault();
    const nominalUpah = parseRibuan(payUpahForm.totalGaji);
    if (!payUpahForm.cmtId || nominalUpah <= 0) {
      return toast.error("Harap isi nominal pembayaran upah yang valid.");
    }

    setIsSubmittingUpah(true);
    try {
      const res = await fetch("/api/gaji-cmt", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          cmtId: payUpahForm.cmtId,
          totalGaji: nominalUpah,
          metode: payUpahForm.metode,
          catatan: payUpahForm.catatan,
          tanggal: payUpahForm.tanggal,
          status: "Lunas",
        }),
      });
      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error || "Gagal mencatat pembayaran upah");
      }
      toast.success(
        `Pembayaran upah ${payUpahForm.nama} sebesar ${formatRp(nominalUpah)} berhasil dicairkan!`
      );
      setShowPayUpah(false);
      fetchData();
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setIsSubmittingUpah(false);
    }
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%", background: "#F1F5F9", overflow: "hidden" }}>
      {/* ─── PAGE HEADER ─────────────────────────────────────────── */}
      <div style={{ padding: "22px 32px", background: "white", borderBottom: "1px solid #E2E8F0", flexShrink: 0, display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 16 }}>
        <div>
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <h1 style={{ fontSize: 24, fontWeight: 900, color: "#0F172A", margin: 0 }}>Buku Hutang Usaha</h1>
            <span style={{ background: "#EFF6FF", color: "#1D4ED8", fontSize: 11, fontWeight: 800, padding: "3px 10px", borderRadius: 20 }}>
              SUPPLIER &amp; MITRA CMT
            </span>
          </div>
          <p style={{ fontSize: 13, color: "#64748B", marginTop: 4, margin: 0 }}>
            Rekap total hutang per supplier, pembayaran partial/bertahap otomatis (FIFO), &amp; cetak invoice PDF tiap tahap.
          </p>
        </div>

        {/* 3 KPI BADGES */}
        <div style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
          <div style={{ background: "#FEF2F2", color: "#DC2626", padding: "10px 18px", borderRadius: 12, border: "1px solid #FCA5A5" }}>
            <div style={{ fontSize: 11, fontWeight: 800, textTransform: "uppercase" }}>Total Hutang Berjalan</div>
            <div style={{ fontSize: 20, fontWeight: 900 }}>{formatRp(ringkasan.totalSisaHutang)}</div>
          </div>
          <div style={{ background: "#F8FAFC", color: "#475569", padding: "10px 16px", borderRadius: 12, border: "1px solid #CBD5E1" }}>
            <div style={{ fontSize: 11, fontWeight: 700, textTransform: "uppercase" }}>Hutang Supplier Kain</div>
            <div style={{ fontSize: 16, fontWeight: 800, color: "#0F172A" }}>{formatRp(ringkasan.sisaSupplier)}</div>
          </div>
          <div style={{ background: "#F8FAFC", color: "#475569", padding: "10px 16px", borderRadius: 12, border: "1px solid #CBD5E1" }}>
            <div style={{ fontSize: 11, fontWeight: 700, textTransform: "uppercase" }}>Hutang Upah Mitra</div>
            <div style={{ fontSize: 16, fontWeight: 800, color: ringkasan.sisaUpah > 0 ? "#DC2626" : "#059669" }}>
              {formatRp(ringkasan.sisaUpah)}
            </div>
          </div>
        </div>
      </div>

      {/* ─── TAB NAVIGATION ──────────────────────────────────────── */}
      <div style={{ background: "white", padding: "0 32px", borderBottom: "1px solid #E2E8F0", display: "flex", gap: 20 }}>
        <button
          onClick={() => setActiveTab("supplier")}
          style={{
            padding: "14px 4px",
            border: "none",
            background: "none",
            fontSize: 14,
            fontWeight: 800,
            cursor: "pointer",
            color: activeTab === "supplier" ? "#2563EB" : "#64748B",
            borderBottom: activeTab === "supplier" ? "2.5px solid #2563EB" : "2.5px solid transparent",
            display: "inline-flex",
            alignItems: "center",
            gap: 8,
          }}
        >
          <Building2 size={16} /> Hutang Supplier Bahan ({dataSupplier.filter((d: any) => d.sisa > 0).length} PO)
        </button>

        <button
          onClick={() => setActiveTab("upah")}
          style={{
            padding: "14px 4px",
            border: "none",
            background: "none",
            fontSize: 14,
            fontWeight: 800,
            cursor: "pointer",
            color: activeTab === "upah" ? "#2563EB" : "#64748B",
            borderBottom: activeTab === "upah" ? "2.5px solid #2563EB" : "2.5px solid transparent",
            display: "inline-flex",
            alignItems: "center",
            gap: 8,
          }}
        >
          <Users size={16} /> Hutang Upah Mitra / CMT ({dataUpah.filter((u: any) => u.sisaHutang > 0).length})
        </button>

        <div style={{ marginLeft: "auto", display: "flex", alignItems: "center" }}>
          <Link href="/laporan-spk" style={{ fontSize: 12, fontWeight: 700, color: "#2563EB", display: "inline-flex", alignItems: "center", gap: 4 }}>
            Buka Rekap Upah SPK <ArrowUpRight size={14} />
          </Link>
        </div>
      </div>

      <div style={{ flex: 1, padding: "20px 32px 36px", overflowY: "auto" }}>
        {/* MODAL BAYAR SUPPLIER (GABUNGAN TOTAL SUPPLIER FIFO ATAU PER PO) */}
        {payModal && (
          <div style={{ position: "fixed", inset: 0, background: "rgba(15,23,42,0.6)", backdropFilter: "blur(3px)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 1050, padding: 16 }}>
            <div style={{ background: "white", width: "100%", maxWidth: 640, maxHeight: "90vh", borderRadius: 16, overflow: "hidden", display: "flex", flexDirection: "column", boxShadow: "0 25px 50px -12px rgba(0,0,0,0.3)" }}>
              <div style={{ padding: "16px 22px", background: "#EFF6FF", borderBottom: "1px solid #BFDBFE", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <div>
                  <div style={{ fontSize: 11, fontWeight: 800, color: "#1D4ED8", textTransform: "uppercase" }}>
                    {payModal.mode === "supplier" ? "Pembayaran Gabungan Total Hutang Supplier (FIFO)" : `Pembayaran PO ${payModal.po_uid}`}
                  </div>
                  <h3 style={{ margin: "2px 0 0", fontSize: 17, fontWeight: 900, color: "#0F172A" }}>{payModal.supplier_nama}</h3>
                </div>
                <button type="button" onClick={() => setPayModal(null)} style={{ border: "none", background: "#DBEAFE", borderRadius: 8, width: 30, height: 30, display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer", color: "#1E40AF" }}>
                  <X size={16} />
                </button>
              </div>

              <form onSubmit={handleSubmitPaySupplier} style={{ padding: "18px 22px", overflowY: "auto", display: "flex", flexDirection: "column", gap: 14 }}>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1.2fr", gap: 14 }}>
                  <div style={{ background: "#FEF2F2", border: "1px solid #FECACA", borderRadius: 10, padding: "10px 14px" }}>
                    <div style={{ fontSize: 11, fontWeight: 700, color: "#991B1B" }}>
                      {payModal.mode === "supplier" ? "Total Sisa Hutang Supplier" : "Sisa Tagihan PO Ini"}
                    </div>
                    <div style={{ fontSize: 20, fontWeight: 900, color: "#DC2626", marginTop: 2 }}>{formatRp(payModal.sisa)}</div>
                  </div>
                  <div>
                    <label style={{ display: "block", fontSize: 11.5, fontWeight: 800, color: "#334155", marginBottom: 4 }}>
                      Nominal Bayar Tahap Ini (Rp) *
                    </label>
                    <div style={{ position: "relative" }}>
                      <span style={{ position: "absolute", left: 12, top: "50%", transform: "translateY(-50%)", fontSize: 15, fontWeight: 800, color: "#64748B", pointerEvents: "none" }}>
                        Rp
                      </span>
                      <input
                        type="text"
                        inputMode="numeric"
                        required
                        value={formatRibuan(payModal.bayar_amount)}
                        onChange={(e) => {
                          const rawDigits = e.target.value.replace(/\D/g, "");
                          setPayModal({ ...payModal, bayar_amount: rawDigits });
                        }}
                        placeholder="0"
                        style={{ width: "100%", padding: "9px 12px 9px 40px", borderRadius: 8, border: "2px solid #2563EB", fontSize: 17, fontWeight: 900, color: "#0F172A", fontVariantNumeric: "tabular-nums" }}
                      />
                    </div>
                    <div style={{ display: "flex", gap: 6, marginTop: 6 }}>
                      {[0.25, 0.5, 1].map((pct) => (
                        <button
                          key={pct}
                          type="button"
                          onClick={() => setPayModal({ ...payModal, bayar_amount: String(Math.round(activeMaxPayable * pct)) })}
                          style={{ border: "1px solid #CBD5E1", background: "#F8FAFC", borderRadius: 6, padding: "2px 8px", fontSize: 10.5, fontWeight: 700, cursor: "pointer", color: "#334155" }}
                        >
                          {pct === 1 ? "Lunas 100%" : `${pct * 100}%`}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1.2fr", gap: 10 }}>
                  <div>
                    <label style={{ display: "block", fontSize: 11, fontWeight: 700, color: "#475569", marginBottom: 4 }}>Tanggal Bayar</label>
                    <input type="date" value={payModal.tanggal} onChange={(e) => setPayModal({ ...payModal, tanggal: e.target.value })} style={{ width: "100%", padding: "7px 10px", borderRadius: 8, border: "1px solid #CBD5E1", fontSize: 12.5 }} />
                  </div>
                  <div>
                    <label style={{ display: "block", fontSize: 11, fontWeight: 700, color: "#475569", marginBottom: 4 }}>Metode Pembayaran</label>
                    <select value={payModal.metode} onChange={(e) => setPayModal({ ...payModal, metode: e.target.value })} style={{ width: "100%", padding: "7px 10px", borderRadius: 8, border: "1px solid #CBD5E1", fontSize: 12.5, background: "#FFF" }}>
                      <option value="Transfer Bank">Transfer Bank</option>
                      <option value="Tunai / Kas">Tunai / Kas</option>
                      <option value="Giro / Cek">Giro / Cek</option>
                    </select>
                  </div>
                  <div>
                    <label style={{ display: "block", fontSize: 11, fontWeight: 700, color: "#475569", marginBottom: 4 }}>Catatan / No Ref Transfer</label>
                    <input type="text" placeholder="Contoh: TF BCA Tahap 1" value={payModal.catatan} onChange={(e) => setPayModal({ ...payModal, catatan: e.target.value })} style={{ width: "100%", padding: "7px 10px", borderRadius: 8, border: "1px solid #CBD5E1", fontSize: 12.5 }} />
                  </div>
                </div>

                {/* LIVE PREVIEW ALOKASI + PILIH PRIORITAS (FIFO / SISA TERKECIL / CENTANG PO) */}
                {payModal.mode === "supplier" && fifoPreview.length > 0 && (
                  <div style={{ background: "#F8FAFC", border: "1px solid #E2E8F0", borderRadius: 10, padding: 12 }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 6, marginBottom: 8 }}>
                      <div style={{ fontSize: 11, fontWeight: 800, color: "#334155" }}>
                        📋 Alokasi PO (Centang PO yang dibayar):
                      </div>
                      <div style={{ display: "inline-flex", background: "#E2E8F0", padding: 2, borderRadius: 7, gap: 2 }}>
                        <button
                          type="button"
                          onClick={() => setPayModal({ ...payModal, priority: "fifo" })}
                          style={{ border: "none", borderRadius: 5, padding: "3px 8px", fontSize: 10.5, fontWeight: 800, cursor: "pointer", background: payModal.priority === "fifo" ? "#0F172A" : "transparent", color: payModal.priority === "fifo" ? "#FFF" : "#475569" }}
                        >
                          PO Terlama (FIFO)
                        </button>
                        <button
                          type="button"
                          onClick={() => setPayModal({ ...payModal, priority: "smallest" })}
                          style={{ border: "none", borderRadius: 5, padding: "3px 8px", fontSize: 10.5, fontWeight: 800, cursor: "pointer", background: payModal.priority === "smallest" ? "#0F172A" : "transparent", color: payModal.priority === "smallest" ? "#FFF" : "#475569" }}
                        >
                          Sisa Terkecil Dulu
                        </button>
                      </div>
                    </div>
                    <div style={{ display: "flex", flexDirection: "column", gap: 5, maxHeight: 180, overflowY: "auto" }}>
                      {fifoPreview.map((fp) => (
                        <label
                          key={fp.po_uid}
                          style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, fontSize: 11.5, padding: "6px 8px", borderRadius: 6, background: fp.alokasiBayar > 0 ? "#ECFDF5" : "#FFF", border: "1px solid #E2E8F0", opacity: fp.included ? 1 : 0.5, cursor: "pointer" }}
                        >
                          <span style={{ display: "flex", alignItems: "center", gap: 6, minWidth: 0 }}>
                            <input
                              type="checkbox"
                              checked={fp.included}
                              onChange={(e) => {
                                const nextIds = e.target.checked
                                  ? [...payModal.selectedIds, fp.id]
                                  : payModal.selectedIds.filter((x) => x !== fp.id);
                                setPayModal({ ...payModal, selectedIds: nextIds });
                              }}
                            />
                            <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                              <strong>{fp.po_uid}</strong> <span style={{ color: "#64748B" }}>({fp.tanggal})</span>
                              {fp.kain_ringkasan ? <span style={{ color: "#475569", fontSize: 10.5 }}> · {fp.kain_ringkasan}</span> : null}
                            </span>
                          </span>
                          <span style={{ whiteSpace: "nowrap", flexShrink: 0 }}>
                            Potong: <strong style={{ color: fp.alokasiBayar > 0 ? "#059669" : "#94A3B8" }}>{formatRp(fp.alokasiBayar)}</strong>
                            {" · "}Sisa: <strong style={{ color: fp.sisaSesudah > 0 ? "#DC2626" : "#059669" }}>{fp.sisaSesudah === 0 ? "LUNAS" : formatRp(fp.sisaSesudah)}</strong>
                          </span>
                        </label>
                      ))}
                    </div>
                  </div>
                )}

                <div style={{ display: "flex", gap: 10, justifyContent: "flex-end", marginTop: 4 }}>
                  <button type="button" onClick={() => setPayModal(null)} style={{ padding: "9px 18px", borderRadius: 8, border: "1px solid #CBD5E1", background: "#FFF", fontWeight: 700, color: "#475569", cursor: "pointer" }}>
                    Batal
                  </button>
                  <button type="submit" disabled={isSubmittingPay} style={{ padding: "9px 20px", borderRadius: 8, border: "none", background: "#2563EB", color: "#FFF", fontWeight: 800, cursor: "pointer", display: "inline-flex", alignItems: "center", gap: 6 }}>
                    <CreditCard size={16} /> {isSubmittingPay ? "Menyimpan..." : "Simpan Pembayaran & Buat Invoice Tahap"}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* MODAL BAYAR UPAH VENDOR (GAYA PROFESIONAL SAMA SEPERTI SUPPLIER) */}
        {showPayUpah && (
          <div style={{ position: "fixed", inset: 0, background: "rgba(15,23,42,0.6)", backdropFilter: "blur(3px)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 1050, padding: 16 }}>
            <div style={{ background: "white", width: "100%", maxWidth: 620, borderRadius: 16, overflow: "hidden", display: "flex", flexDirection: "column", boxShadow: "0 25px 50px -12px rgba(0,0,0,0.3)" }}>
              <div style={{ padding: "16px 22px", background: "#ECFDF5", borderBottom: "1px solid #A7F3D0", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <div>
                  <div style={{ fontSize: 11, fontWeight: 800, color: "#047857", textTransform: "uppercase" }}>
                    Pencairan Upah Mitra / CMT (Partial / Pelunasan)
                  </div>
                  <h3 style={{ margin: "2px 0 0", fontSize: 17, fontWeight: 900, color: "#0F172A" }}>{payUpahForm.nama}</h3>
                </div>
                <button type="button" onClick={() => setShowPayUpah(false)} style={{ border: "none", background: "#D1FAE5", borderRadius: 8, width: 30, height: 30, display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer", color: "#065F46" }}>
                  <X size={16} />
                </button>
              </div>

              <form onSubmit={handlePayUpah} style={{ padding: "18px 22px", display: "flex", flexDirection: "column", gap: 14 }}>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1.2fr", gap: 14 }}>
                  <div style={{ background: "#FEF2F2", border: "1px solid #FECACA", borderRadius: 10, padding: "10px 14px" }}>
                    <div style={{ fontSize: 11, fontWeight: 700, color: "#991B1B" }}>Sisa Hak Upah Mitra</div>
                    <div style={{ fontSize: 20, fontWeight: 900, color: payUpahForm.sisaHutang > 0 ? "#DC2626" : "#059669", marginTop: 2, fontVariantNumeric: "tabular-nums" }}>
                      {formatRp(payUpahForm.sisaHutang)}
                    </div>
                  </div>
                  <div>
                    <label style={{ display: "block", fontSize: 11.5, fontWeight: 800, color: "#334155", marginBottom: 4 }}>
                      Nominal Pembayaran (Rp) *
                    </label>
                    <div style={{ position: "relative" }}>
                      <span style={{ position: "absolute", left: 12, top: "50%", transform: "translateY(-50%)", fontSize: 15, fontWeight: 800, color: "#64748B", pointerEvents: "none" }}>
                        Rp
                      </span>
                      <input
                        type="text"
                        inputMode="numeric"
                        required
                        value={formatRibuan(payUpahForm.totalGaji)}
                        onChange={(e) => {
                          const rawDigits = e.target.value.replace(/\D/g, "");
                          setPayUpahForm({ ...payUpahForm, totalGaji: rawDigits });
                        }}
                        placeholder="0"
                        style={{ width: "100%", padding: "9px 12px 9px 40px", borderRadius: 8, border: "2px solid #10B981", fontSize: 17, fontWeight: 900, color: "#0F172A", fontVariantNumeric: "tabular-nums" }}
                      />
                    </div>
                    {payUpahForm.sisaHutang > 0 && (
                      <div style={{ display: "flex", gap: 6, marginTop: 6 }}>
                        {[0.25, 0.5, 1].map((pct) => (
                          <button
                            key={pct}
                            type="button"
                            onClick={() => setPayUpahForm({ ...payUpahForm, totalGaji: String(Math.round(payUpahForm.sisaHutang * pct)) })}
                            style={{ border: "1px solid #CBD5E1", background: "#F8FAFC", borderRadius: 6, padding: "2px 8px", fontSize: 10.5, fontWeight: 700, cursor: "pointer", color: "#334155" }}
                          >
                            {pct === 1 ? "Lunas 100%" : `${pct * 100}%`}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1.2fr", gap: 10 }}>
                  <div>
                    <label style={{ display: "block", fontSize: 11, fontWeight: 700, color: "#475569", marginBottom: 4 }}>Tanggal Cair</label>
                    <input type="date" value={payUpahForm.tanggal} onChange={(e) => setPayUpahForm({ ...payUpahForm, tanggal: e.target.value })} style={{ width: "100%", padding: "7px 10px", borderRadius: 8, border: "1px solid #CBD5E1", fontSize: 12.5 }} />
                  </div>
                  <div>
                    <label style={{ display: "block", fontSize: 11, fontWeight: 700, color: "#475569", marginBottom: 4 }}>Metode Transfer</label>
                    <select value={payUpahForm.metode} onChange={(e) => setPayUpahForm({ ...payUpahForm, metode: e.target.value })} style={{ width: "100%", padding: "7px 10px", borderRadius: 8, border: "1px solid #CBD5E1", fontSize: 12.5, background: "#FFF" }}>
                      <option value="Transfer Bank">Transfer Bank (BCA/Mandiri)</option>
                      <option value="Tunai / Kas">Tunai / Kas Kantor</option>
                    </select>
                  </div>
                  <div>
                    <label style={{ display: "block", fontSize: 11, fontWeight: 700, color: "#475569", marginBottom: 4 }}>Catatan / Bukti Ref</label>
                    <input value={payUpahForm.catatan} onChange={(e) => setPayUpahForm({ ...payUpahForm, catatan: e.target.value })} placeholder="Catatan transfer..." style={{ width: "100%", padding: "7px 10px", borderRadius: 8, border: "1px solid #CBD5E1", fontSize: 12.5 }} />
                  </div>
                </div>

                <div style={{ display: "flex", gap: 10, justifyContent: "flex-end", marginTop: 4 }}>
                  <button type="button" onClick={() => setShowPayUpah(false)} style={{ padding: "9px 18px", borderRadius: 8, border: "1px solid #CBD5E1", background: "#FFF", fontWeight: 700, color: "#475569", cursor: "pointer" }}>
                    Batal
                  </button>
                  <button type="submit" disabled={isSubmittingUpah} style={{ padding: "9px 20px", borderRadius: 8, border: "none", background: "#10B981", color: "#FFF", fontWeight: 800, cursor: "pointer", display: "inline-flex", alignItems: "center", gap: 6 }}>
                    <CreditCard size={16} /> {isSubmittingUpah ? "Memproses..." : "Cairkan Pembayaran Upah"}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* ─── TAB 1: SUPPLIER BAHAN ──────────────────────────────── */}
        {activeTab === "supplier" && (
          <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
            {/* KARTU REKAP PER SUPPLIER (KLIK UNTUK FILTER + BAYAR GABUNGAN + REKAP PDF) */}
            {rekapSupplier.length > 0 && (
              <div>
                <div style={{ fontSize: 11.5, fontWeight: 800, color: "#475569", letterSpacing: "0.03em", marginBottom: 10, display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <span>REKAP TOTAL HUTANG PER SUPPLIER <span style={{ fontWeight: 500, color: "#94A3B8" }}>· Klik kartu untuk filter</span></span>
                  {supplierFilter !== "all" && (
                    <button onClick={() => setSupplierFilter("all")} style={{ border: "1px solid #BFDBFE", background: "#EFF6FF", color: "#1D4ED8", fontSize: 11.5, fontWeight: 700, padding: "4px 10px", borderRadius: 999, cursor: "pointer" }}>
                      Tampilkan Semua Supplier ✕
                    </button>
                  )}
                </div>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(310px, 1fr))", gap: 14 }}>
                  {rekapSupplier.map((sup) => {
                    const isSelected = supplierFilter === String(sup.supplier_id);
                    const isLunas = sup.sisa_hutang <= 0;
                    const paidPct = sup.total_tagihan > 0 ? Math.min(100, Math.round((sup.total_dibayar / sup.total_tagihan) * 100)) : 100;
                    const initials = String(sup.supplier_nama || "S").trim().slice(0, 2).toUpperCase();
                    return (
                      <div
                        key={sup.supplier_id}
                        onClick={() => setSupplierFilter(isSelected ? "all" : String(sup.supplier_id))}
                        style={{
                          background: "#FFFFFF",
                          border: isSelected ? "2px solid #2563EB" : "1px solid #E2E8F0",
                          borderRadius: 14,
                          padding: "16px 18px",
                          cursor: "pointer",
                          boxShadow: isSelected ? "0 8px 20px rgba(37,99,235,0.12)" : "0 1px 3px rgba(15,23,42,0.05)",
                          display: "flex",
                          flexDirection: "column",
                          gap: 12,
                          transition: "all 0.15s ease",
                        }}
                      >
                        {/* Header Supplier */}
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10 }}>
                          <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0 }}>
                            <div
                              style={{
                                width: 38,
                                height: 38,
                                borderRadius: 10,
                                background: isSelected ? "#2563EB" : "#F1F5F9",
                                color: isSelected ? "#FFFFFF" : "#1E293B",
                                display: "flex",
                                alignItems: "center",
                                justifyContent: "center",
                                fontSize: 13,
                                fontWeight: 900,
                                flexShrink: 0,
                              }}
                            >
                              {initials}
                            </div>
                            <div style={{ minWidth: 0 }}>
                              <div style={{ fontSize: 15, fontWeight: 900, color: "#0F172A", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                                {sup.supplier_nama}
                              </div>
                              <div style={{ fontSize: 11.5, color: "#64748B", marginTop: 1 }}>
                                {sup.total_po} PO · {sup.po_belum_lunas} belum lunas · {sup.jumlah_tahap_bayar} tahap bayar
                              </div>
                            </div>
                          </div>
                          <span
                            style={{
                              fontSize: 10.5,
                              fontWeight: 800,
                              padding: "3px 9px",
                              borderRadius: 999,
                              flexShrink: 0,
                              background: isLunas ? "#DCFCE7" : "#FEF2F2",
                              color: isLunas ? "#15803D" : "#DC2626",
                              border: `1px solid ${isLunas ? "#BBF7D0" : "#FECACA"}`,
                            }}
                          >
                            {isLunas ? "LUNAS" : "AKTIF"}
                          </span>
                        </div>

                        {/* Hero Sisa Hutang + Progress Pelunasan */}
                        <div style={{ background: isLunas ? "#F0FDF4" : "#F8FAFC", border: `1px solid ${isLunas ? "#BBF7D0" : "#E2E8F0"}`, borderRadius: 10, padding: "11px 13px" }}>
                          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 8 }}>
                            <span style={{ fontSize: 10.5, fontWeight: 800, color: "#64748B", textTransform: "uppercase", letterSpacing: "0.04em" }}>
                              Sisa Hutang
                            </span>
                            <span style={{ fontSize: 10.5, fontWeight: 700, color: paidPct === 100 ? "#059669" : "#475569" }}>
                              {paidPct}% terbayar
                            </span>
                          </div>
                          <div style={{ fontSize: 20, fontWeight: 900, color: isLunas ? "#059669" : "#DC2626", marginTop: 2, fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" }}>
                            {formatRp(sup.sisa_hutang)}
                          </div>
                          <div style={{ height: 5, background: "#E2E8F0", borderRadius: 999, overflow: "hidden", marginTop: 8, marginBottom: 9 }}>
                            <div style={{ width: `${paidPct}%`, height: "100%", background: isLunas ? "#10B981" : "#2563EB", borderRadius: 999, transition: "width 0.3s ease" }} />
                          </div>
                          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, fontSize: 11.5, borderTop: "1px dashed #CBD5E1", paddingTop: 8 }}>
                            <div>
                              <div style={{ fontSize: 10.5, color: "#64748B" }}>Total Tagihan</div>
                              <div style={{ fontWeight: 800, color: "#0F172A", fontVariantNumeric: "tabular-nums" }}>{formatRp(sup.total_tagihan)}</div>
                            </div>
                            <div style={{ textAlign: "right" }}>
                              <div style={{ fontSize: 10.5, color: "#64748B" }}>Sudah Dibayar</div>
                              <div style={{ fontWeight: 800, color: "#059669", fontVariantNumeric: "tabular-nums" }}>{formatRp(sup.total_dibayar)}</div>
                            </div>
                          </div>
                        </div>

                        {/* Footer Tombol Aksi Full-Width (Tidak Terpotong / Tidak Turun Baris) */}
                        <div style={{ display: "grid", gridTemplateColumns: isLunas ? "1fr" : "1fr 1.35fr", gap: 8 }} onClick={(e) => e.stopPropagation()}>
                          <button
                            type="button"
                            onClick={() => printSupplierStatement(String(sup.supplier_id))}
                            style={{
                              padding: "8px 12px",
                              borderRadius: 8,
                              border: "1px solid #CBD5E1",
                              background: "#FFFFFF",
                              color: "#334155",
                              fontSize: 12,
                              fontWeight: 700,
                              cursor: "pointer",
                              display: "inline-flex",
                              alignItems: "center",
                              justifyContent: "center",
                              gap: 6,
                              whiteSpace: "nowrap",
                            }}
                            title="Cetak / Simpan PDF Rekap Statement Supplier ini"
                          >
                            <Printer size={14} /> Rekap PDF
                          </button>
                          {!isLunas && (
                            <button
                              type="button"
                              onClick={() => openPayTotalSupplier(sup)}
                              style={{
                                padding: "8px 12px",
                                borderRadius: 8,
                                border: "none",
                                background: "linear-gradient(135deg, #2563EB 0%, #1D4ED8 100%)",
                                color: "#FFFFFF",
                                fontSize: 12,
                                fontWeight: 800,
                                cursor: "pointer",
                                display: "inline-flex",
                                alignItems: "center",
                                justifyContent: "center",
                                gap: 6,
                                whiteSpace: "nowrap",
                                boxShadow: "0 2px 6px rgba(37,99,235,0.25)",
                              }}
                              title="Bayar total hutang supplier (bisa partial/cicil, otomatis potong PO terlama)"
                            >
                              <CreditCard size={14} /> Bayar Total
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* TOOLBAR FILTER PROFESIONAL + SUB-VIEW TOGGLE */}
            <div style={{ background: "white", borderRadius: 12, border: "1px solid #E2E8F0", padding: "12px 16px", display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", flex: 1 }}>
                <div style={{ position: "relative", minWidth: 220, flex: "1 1 220px", maxWidth: 320 }}>
                  <Search size={14} style={{ position: "absolute", left: 10, top: "50%", transform: "translateY(-50%)", color: "#94A3B8" }} />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Cari No PO, Supplier, No Invoice..."
                    style={{ width: "100%", padding: "7px 10px 7px 30px", borderRadius: 8, border: "1px solid #CBD5E1", fontSize: 12.5, outline: "none" }}
                  />
                </div>

                <div style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
                  <Filter size={13} color="#64748B" />
                  <select
                    value={supplierFilter}
                    onChange={(e) => setSupplierFilter(e.target.value)}
                    style={{ padding: "7px 10px", borderRadius: 8, border: "1px solid #CBD5E1", fontSize: 12.5, fontWeight: 700, background: "#FFF", color: "#0F172A" }}
                  >
                    <option value="all">Semua Supplier ({rekapSupplier.length})</option>
                    {rekapSupplier.map((s) => (
                      <option key={s.supplier_id} value={String(s.supplier_id)}>
                        {s.supplier_nama} (Sisa {formatRp(s.sisa_hutang)})
                      </option>
                    ))}
                  </select>
                </div>

                <div style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                  <input
                    type="date"
                    value={dateFrom}
                    onChange={(e) => setDateFrom(e.target.value)}
                    title="Filter dari tanggal"
                    style={{ padding: "6px 8px", borderRadius: 8, border: "1px solid #CBD5E1", fontSize: 11.5, background: "#FFF" }}
                  />
                  <span style={{ fontSize: 11, color: "#94A3B8" }}>–</span>
                  <input
                    type="date"
                    value={dateTo}
                    onChange={(e) => setDateTo(e.target.value)}
                    title="Filter sampai tanggal"
                    style={{ padding: "6px 8px", borderRadius: 8, border: "1px solid #CBD5E1", fontSize: 11.5, background: "#FFF" }}
                  />
                  {(dateFrom || dateTo) && (
                    <button
                      type="button"
                      onClick={() => {
                        setDateFrom("");
                        setDateTo("");
                      }}
                      title="Reset tanggal"
                      style={{ border: "none", background: "#E2E8F0", color: "#475569", borderRadius: 6, padding: "4px 6px", fontSize: 10.5, fontWeight: 800, cursor: "pointer" }}
                    >
                      ✕
                    </button>
                  )}
                </div>

                <div style={{ display: "inline-flex", background: "#F1F5F9", padding: 3, borderRadius: 8, gap: 2 }}>
                  {(
                    [
                      ["all", "Semua"],
                      ["belum", "Belum Lunas"],
                      ["lunas", "Lunas"],
                    ] as const
                  ).map(([k, lbl]) => (
                    <button
                      key={k}
                      onClick={() => setStatusFilter(k)}
                      style={{
                        border: "none",
                        borderRadius: 6,
                        padding: "5px 10px",
                        fontSize: 11.5,
                        fontWeight: 700,
                        cursor: "pointer",
                        background: statusFilter === k ? "#0F172A" : "transparent",
                        color: statusFilter === k ? "#FFF" : "#475569",
                      }}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
              </div>

              <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                <div style={{ display: "inline-flex", background: "#EFF6FF", padding: 3, borderRadius: 8, border: "1px solid #BFDBFE", gap: 2 }}>
                  <button
                    onClick={() => setSubView("tagihan")}
                    style={{
                      border: "none",
                      borderRadius: 6,
                      padding: "5px 11px",
                      fontSize: 12,
                      fontWeight: 800,
                      cursor: "pointer",
                      background: subView === "tagihan" ? "#2563EB" : "transparent",
                      color: subView === "tagihan" ? "#FFF" : "#1E40AF",
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 5,
                    }}
                  >
                    <FileText size={13} /> Daftar PO ({filteredTagihan.length})
                  </button>
                  <button
                    onClick={() => setSubView("riwayat")}
                    style={{
                      border: "none",
                      borderRadius: 6,
                      padding: "5px 11px",
                      fontSize: 12,
                      fontWeight: 800,
                      cursor: "pointer",
                      background: subView === "riwayat" ? "#2563EB" : "transparent",
                      color: subView === "riwayat" ? "#FFF" : "#1E40AF",
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 5,
                    }}
                  >
                    <Receipt size={13} /> Invoice Pembayaran ({filteredRiwayat.length})
                  </button>
                </div>

                <button
                  onClick={() => printSupplierStatement(supplierFilter)}
                  style={{ padding: "7px 12px", borderRadius: 8, border: "1px solid #0F172A", background: "#0F172A", color: "#FFF", fontSize: 12, fontWeight: 800, cursor: "pointer", display: "inline-flex", alignItems: "center", gap: 5 }}
                >
                  <Printer size={14} /> Cetak Rekap / PDF
                </button>
              </div>
            </div>

            {/* SUB-VIEW 1: TABEL TAGIHAN PER PO */}
            {subView === "tagihan" && (
              <div style={{ background: "white", borderRadius: 12, border: "1px solid #E2E8F0", overflow: "hidden" }}>
                <table style={{ width: "100%", borderCollapse: "collapse" }}>
                  <thead>
                    <tr style={{ background: "#F8FAFC", borderBottom: "1px solid #E2E8F0" }}>
                      <th style={{ padding: "12px 16px", textAlign: "left", fontSize: 12.5, color: "#64748B", fontWeight: 700 }}>TANGGAL / PO</th>
                      <th style={{ padding: "12px 16px", textAlign: "left", fontSize: 12.5, color: "#64748B", fontWeight: 700 }}>SUPPLIER</th>
                      <th style={{ padding: "12px 16px", textAlign: "right", fontSize: 12.5, color: "#64748B", fontWeight: 700 }}>TOTAL TAGIHAN</th>
                      <th style={{ padding: "12px 16px", textAlign: "right", fontSize: 12.5, color: "#64748B", fontWeight: 700 }}>SUDAH DIBAYAR</th>
                      <th style={{ padding: "12px 16px", textAlign: "right", fontSize: 12.5, color: "#64748B", fontWeight: 700 }}>SISA HUTANG</th>
                      <th style={{ padding: "12px 16px", textAlign: "center", fontSize: 12.5, color: "#64748B", fontWeight: 700 }}>STATUS</th>
                      <th style={{ padding: "12px 16px", textAlign: "right", fontSize: 12.5, color: "#64748B", fontWeight: 700 }}>AKSI</th>
                    </tr>
                  </thead>
                  <tbody>
                    {loading ? (
                      <tr><td colSpan={7} style={{ padding: 24, textAlign: "center", color: "#64748B" }}>Memuat data...</td></tr>
                    ) : filteredTagihan.length === 0 ? (
                      <tr><td colSpan={7} style={{ padding: 24, textAlign: "center", color: "#64748B" }}>Tidak ada data hutang sesuai filter</td></tr>
                    ) : (
                      <>
                        {filteredTagihan.map((item, idx) => {
                          const sisa = Math.max(0, Number(item.total_tagihan || 0) - Number(item.jumlah_dibayar || 0));
                          return (
                            <tr key={item.id} style={{ borderBottom: "1px solid #E2E8F0" }}>
                              <td style={{ padding: "14px 16px", fontSize: 13.5, color: "#64748B" }}>
                                <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                                  <span style={{ fontWeight: 800, color: "#0F172A" }}>{item.po_uid}</span>
                                  <span style={{ fontSize: 11.5, color: "#64748B" }}>· {item.tanggal}</span>
                                  {sisa > 0 && Number(item.umur_hari) > 0 && (
                                    <span
                                      style={{
                                        fontSize: 10,
                                        fontWeight: 800,
                                        padding: "1px 6px",
                                        borderRadius: 999,
                                        background: item.umur_hari >= 30 ? "#FEE2E2" : item.umur_hari >= 14 ? "#FEF3C7" : "#F1F5F9",
                                        color: item.umur_hari >= 30 ? "#B91C1C" : item.umur_hari >= 14 ? "#B45309" : "#475569",
                                      }}
                                    >
                                      {item.umur_hari} hari
                                    </span>
                                  )}
                                </div>
                                {item.kain_ringkasan && (
                                  <div style={{ fontSize: 11.5, color: "#475569", marginTop: 3, fontWeight: 600 }}>
                                    {item.kain_ringkasan}
                                  </div>
                                )}
                              </td>
                              <td style={{ padding: "14px 16px", fontSize: 13.5, fontWeight: 700, color: "#0F172A" }}>{item.supplier_nama}</td>
                              <td style={{ padding: "14px 16px", fontSize: 13.5, color: "#0F172A", textAlign: "right", fontVariantNumeric: "tabular-nums" }}>{formatRp(item.total_tagihan)}</td>
                              <td style={{ padding: "14px 16px", fontSize: 13.5, color: "#10B981", fontWeight: 600, textAlign: "right", fontVariantNumeric: "tabular-nums" }}>{formatRp(item.jumlah_dibayar)}</td>
                              <td style={{ padding: "14px 16px", fontSize: 13.5, color: sisa > 0 ? "#EF4444" : "#64748B", fontWeight: 800, textAlign: "right", fontVariantNumeric: "tabular-nums" }}>
                                {formatRp(sisa)}
                              </td>
                              <td style={{ padding: "14px 16px", textAlign: "center" }}>
                                {sisa <= 0 ? (
                                  <span style={{ background: "#D1FAE5", color: "#059669", padding: "4px 9px", borderRadius: 20, fontSize: 11.5, fontWeight: 800 }}>LUNAS</span>
                                ) : (
                                  <span style={{ background: "#FEE2E2", color: "#DC2626", padding: "4px 9px", borderRadius: 20, fontSize: 11.5, fontWeight: 800 }}>BELUM LUNAS</span>
                                )}
                              </td>
                              <td style={{ padding: "14px 16px", textAlign: "right" }}>
                                <div style={{ display: "inline-flex", gap: 6, alignItems: "center", justifyContent: "flex-end" }}>
                                  {Number(item.jumlah_dibayar || 0) > 0 && (
                                    <button
                                      onClick={() => printLegacyPoReceipt(item)}
                                      style={{ background: "#F8FAFC", color: "#334155", padding: "6px 9px", borderRadius: 6, fontSize: 11.5, fontWeight: 700, border: "1px solid #CBD5E1", cursor: "pointer", display: "inline-flex", alignItems: "center", gap: 4 }}
                                      title="Cetak / Simpan PDF Bukti Pembayaran PO ini"
                                    >
                                      <Printer size={12} /> Bukti
                                    </button>
                                  )}
                                  {sisa > 0 ? (
                                    <button onClick={() => openPaySinglePo(item)} style={{ background: "#2563EB", color: "white", padding: "6px 12px", borderRadius: 6, fontSize: 12, fontWeight: 700, border: "none", cursor: "pointer" }}>
                                      Bayar PO
                                    </button>
                                  ) : (
                                    <CheckCircle2 color="#059669" size={18} />
                                  )}
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                        <tr style={{ background: "#F8FAFC", fontWeight: 900 }}>
                          <td colSpan={2} style={{ padding: "13px 16px", fontSize: 13, color: "#0F172A" }}>
                            TOTAL FILTER ({filteredTagihan.length} PO)
                          </td>
                          <td style={{ padding: "13px 16px", textAlign: "right", fontSize: 13.5 }}>{formatRp(filteredTotals.tagihan)}</td>
                          <td style={{ padding: "13px 16px", textAlign: "right", fontSize: 13.5, color: "#059669" }}>{formatRp(filteredTotals.dibayar)}</td>
                          <td style={{ padding: "13px 16px", textAlign: "right", fontSize: 14, color: "#DC2626" }}>{formatRp(filteredTotals.sisa)}</td>
                          <td colSpan={2}></td>
                        </tr>
                      </>
                    )}
                  </tbody>
                </table>
              </div>
            )}

            {/* SUB-VIEW 2: RIWAYAT PEMBAYARAN BERTAHAP & INVOICE PDF */}
            {subView === "riwayat" && (
              <div style={{ background: "white", borderRadius: 12, border: "1px solid #E2E8F0", overflow: "hidden" }}>
                <table style={{ width: "100%", borderCollapse: "collapse" }}>
                  <thead>
                    <tr style={{ background: "#F8FAFC", borderBottom: "1px solid #E2E8F0" }}>
                      <th style={{ padding: "12px 16px", textAlign: "left", fontSize: 12.5, color: "#64748B", fontWeight: 700 }}>NO INVOICE / TAHAP</th>
                      <th style={{ padding: "12px 16px", textAlign: "left", fontSize: 12.5, color: "#64748B", fontWeight: 700 }}>SUPPLIER &amp; ALOKASI PO</th>
                      <th style={{ padding: "12px 16px", textAlign: "left", fontSize: 12.5, color: "#64748B", fontWeight: 700 }}>TGL &amp; METODE</th>
                      <th style={{ padding: "12px 16px", textAlign: "right", fontSize: 12.5, color: "#64748B", fontWeight: 700 }}>NOMINAL BAYAR</th>
                      <th style={{ padding: "12px 16px", textAlign: "right", fontSize: 12.5, color: "#64748B", fontWeight: 700 }}>SISA SUPPLIER SESUDAH</th>
                      <th style={{ padding: "12px 16px", textAlign: "right", fontSize: 12.5, color: "#64748B", fontWeight: 700 }}>INVOICE / PDF</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredRiwayat.length === 0 ? (
                      <tr>
                        <td colSpan={6} style={{ padding: 28, textAlign: "center", color: "#64748B" }}>
                          Belum ada riwayat invoice pembayaran bertahap. Setiap pembayaran baru (Bayar Total Supplier / Bayar PO) otomatis menghasilkan Invoice Tahap di sini.
                        </td>
                      </tr>
                    ) : (
                      filteredRiwayat.map((inv) => (
                        <tr key={inv.id} style={{ borderBottom: "1px solid #E2E8F0" }}>
                          <td style={{ padding: "14px 16px" }}>
                            <div style={{ fontWeight: 900, color: "#1E3A8A", fontFamily: "monospace", fontSize: 13 }}>{inv.no_invoice}</div>
                            <span style={{ display: "inline-block", marginTop: 3, fontSize: 10.5, fontWeight: 800, padding: "2px 8px", borderRadius: 999, background: "#DBEAFE", color: "#1D4ED8" }}>
                              Tahap ke-{inv.tahap} · {inv.mode === "supplier" ? "Gabungan" : "Per PO"}
                            </span>
                          </td>
                          <td style={{ padding: "14px 16px" }}>
                            <div style={{ fontWeight: 800, color: "#0F172A", fontSize: 13.5 }}>{inv.supplier_nama}</div>
                            <div style={{ fontSize: 11.5, color: "#475569", marginTop: 3 }}>
                              {(inv.alokasi || []).map((a: any) => `${a.po_uid} (${formatRp(a.dibayar_tahap_ini)})`).join(" · ")}
                            </div>
                            {inv.catatan && <div style={{ fontSize: 11, color: "#64748B", fontStyle: "italic", marginTop: 2 }}>Catatan: {inv.catatan}</div>}
                          </td>
                          <td style={{ padding: "14px 16px", fontSize: 12.5 }}>
                            <div style={{ fontWeight: 700, color: "#0F172A" }}>{inv.tanggal}</div>
                            <div style={{ color: "#64748B", marginTop: 2 }}>{inv.metode}</div>
                          </td>
                          <td style={{ padding: "14px 16px", textAlign: "right", fontSize: 14, fontWeight: 900, color: "#059669" }}>
                            {formatRp(inv.nominal)}
                          </td>
                          <td style={{ padding: "14px 16px", textAlign: "right", fontSize: 13.5, fontWeight: 800, color: inv.sisa_hutang_supplier_sesudah > 0 ? "#DC2626" : "#059669" }}>
                            {inv.sisa_hutang_supplier_sesudah > 0 ? formatRp(inv.sisa_hutang_supplier_sesudah) : "LUNAS"}
                          </td>
                          <td style={{ padding: "14px 16px", textAlign: "right" }}>
                            <div style={{ display: "inline-flex", gap: 6, alignItems: "center" }}>
                              <button
                                onClick={() => printPaymentInvoice(inv)}
                                style={{ padding: "6px 12px", borderRadius: 7, border: "1px solid #BFDBFE", background: "#EFF6FF", color: "#1D4ED8", fontSize: 12, fontWeight: 800, cursor: "pointer", display: "inline-flex", alignItems: "center", gap: 5 }}
                              >
                                <Printer size={13} /> Cetak / PDF
                              </button>
                              <button
                                onClick={() => handleVoidPayment(inv)}
                                style={{ padding: "6px 9px", borderRadius: 7, border: "1px solid #FECACA", background: "#FEF2F2", color: "#DC2626", fontSize: 11.5, fontWeight: 700, cursor: "pointer" }}
                                title="Batalkan pembayaran ini & kembalikan saldo hutang"
                              >
                                Batal
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {/* ─── TAB 2: UPAH MITRA (CMT & WASHING) — SERAGAM DENGAN HUTANG SUPPLIER ─── */}
        {activeTab === "upah" && (
          <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
            {/* KARTU REKAP PER MITRA / CMT */}
            {dataUpah.length > 0 && (
              <div>
                <div style={{ fontSize: 11.5, fontWeight: 800, color: "#475569", letterSpacing: "0.03em", marginBottom: 10, display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <span>REKAP TOTAL HUTANG UPAH PER MITRA / CMT <span style={{ fontWeight: 500, color: "#94A3B8" }}>· Klik kartu untuk filter</span></span>
                  {upahVendorFilter !== "all" && (
                    <button onClick={() => setUpahVendorFilter("all")} style={{ border: "1px solid #A7F3D0", background: "#ECFDF5", color: "#047857", fontSize: 11.5, fontWeight: 700, padding: "4px 10px", borderRadius: 999, cursor: "pointer" }}>
                      Tampilkan Semua Mitra ✕
                    </button>
                  )}
                </div>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(310px, 1fr))", gap: 14 }}>
                  {dataUpah.map((u) => {
                    const isSelected = upahVendorFilter === String(u.vendorId);
                    const isLunas = u.sisaHutang <= 0 && u.totalTagihan > 0;
                    const paidPct = u.totalTagihan > 0 ? Math.min(100, Math.round((u.jumlahDibayar / u.totalTagihan) * 100)) : 100;
                    const initials = String(u.namaVendor || "M").trim().slice(0, 2).toUpperCase();
                    const slipCount = (u.officialSlips || []).length;
                    return (
                      <div
                        key={u.vendorId}
                        onClick={() => setUpahVendorFilter(isSelected ? "all" : String(u.vendorId))}
                        style={{
                          background: "#FFFFFF",
                          border: isSelected ? "2px solid #10B981" : "1px solid #E2E8F0",
                          borderRadius: 14,
                          padding: "16px 18px",
                          cursor: "pointer",
                          boxShadow: isSelected ? "0 8px 20px rgba(16,185,129,0.14)" : "0 1px 3px rgba(15,23,42,0.05)",
                          display: "flex",
                          flexDirection: "column",
                          gap: 12,
                          transition: "all 0.15s ease",
                        }}
                      >
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10 }}>
                          <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0 }}>
                            <div
                              style={{
                                width: 38,
                                height: 38,
                                borderRadius: 10,
                                background: isSelected ? "#10B981" : "#F1F5F9",
                                color: isSelected ? "#FFFFFF" : "#1E293B",
                                display: "flex",
                                alignItems: "center",
                                justifyContent: "center",
                                fontSize: 13,
                                fontWeight: 900,
                                flexShrink: 0,
                              }}
                            >
                              {initials}
                            </div>
                            <div style={{ minWidth: 0 }}>
                              <div style={{ fontSize: 15, fontWeight: 900, color: "#0F172A", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                                {u.namaVendor}
                              </div>
                              <div style={{ fontSize: 11.5, color: "#64748B", marginTop: 1 }}>
                                {String(u.tipeVendor || "CMT").toUpperCase()} · {Number(u.totalPcsSelesai || 0).toLocaleString("id-ID")} pcs · {slipCount} slip cair
                              </div>
                            </div>
                          </div>
                          <span
                            style={{
                              fontSize: 10.5,
                              fontWeight: 800,
                              padding: "3px 9px",
                              borderRadius: 999,
                              flexShrink: 0,
                              background: isLunas ? "#DCFCE7" : "#FEF2F2",
                              color: isLunas ? "#15803D" : "#DC2626",
                              border: `1px solid ${isLunas ? "#BBF7D0" : "#FECACA"}`,
                            }}
                          >
                            {isLunas ? "LUNAS" : "AKTIF"}
                          </span>
                        </div>

                        <div style={{ background: isLunas ? "#F0FDF4" : "#F8FAFC", border: `1px solid ${isLunas ? "#BBF7D0" : "#E2E8F0"}`, borderRadius: 10, padding: "11px 13px" }}>
                          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 8 }}>
                            <span style={{ fontSize: 10.5, fontWeight: 800, color: "#64748B", textTransform: "uppercase", letterSpacing: "0.04em" }}>
                              Sisa Tagihan Upah
                            </span>
                            <span style={{ fontSize: 10.5, fontWeight: 700, color: paidPct === 100 ? "#059669" : "#475569" }}>
                              {paidPct}% tercairkan
                            </span>
                          </div>
                          <div style={{ fontSize: 20, fontWeight: 900, color: isLunas ? "#059669" : "#DC2626", marginTop: 2, fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" }}>
                            {formatRp(u.sisaHutang)}
                          </div>
                          <div style={{ height: 5, background: "#E2E8F0", borderRadius: 999, overflow: "hidden", marginTop: 8, marginBottom: 9 }}>
                            <div style={{ width: `${paidPct}%`, height: "100%", background: "#10B981", borderRadius: 999, transition: "width 0.3s ease" }} />
                          </div>
                          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, fontSize: 11.5, borderTop: "1px dashed #CBD5E1", paddingTop: 8 }}>
                            <div>
                              <div style={{ fontSize: 10.5, color: "#64748B" }}>Total Hak Upah</div>
                              <div style={{ fontWeight: 800, color: "#0F172A", fontVariantNumeric: "tabular-nums" }}>{formatRp(u.totalTagihan)}</div>
                            </div>
                            <div style={{ textAlign: "right" }}>
                              <div style={{ fontSize: 10.5, color: "#64748B" }}>Sudah Dicairkan</div>
                              <div style={{ fontWeight: 800, color: "#059669", fontVariantNumeric: "tabular-nums" }}>{formatRp(u.jumlahDibayar)}</div>
                            </div>
                          </div>
                        </div>

                        <div style={{ display: "grid", gridTemplateColumns: isLunas ? "1fr" : "1fr 1.35fr", gap: 8 }} onClick={(e) => e.stopPropagation()}>
                          <button
                            type="button"
                            onClick={() => printUpahStatement(String(u.vendorId))}
                            style={{
                              padding: "8px 12px",
                              borderRadius: 8,
                              border: "1px solid #CBD5E1",
                              background: "#FFFFFF",
                              color: "#334155",
                              fontSize: 12,
                              fontWeight: 700,
                              cursor: "pointer",
                              display: "inline-flex",
                              alignItems: "center",
                              justifyContent: "center",
                              gap: 6,
                              whiteSpace: "nowrap",
                            }}
                          >
                            <Printer size={14} /> Rekap PDF
                          </button>
                          {!isLunas && (
                            <button
                              type="button"
                              onClick={() => openPayUpah(u)}
                              style={{
                                padding: "8px 12px",
                                borderRadius: 8,
                                border: "none",
                                background: "linear-gradient(135deg, #10B981 0%, #059669 100%)",
                                color: "#FFFFFF",
                                fontSize: 12,
                                fontWeight: 800,
                                cursor: "pointer",
                                display: "inline-flex",
                                alignItems: "center",
                                justifyContent: "center",
                                gap: 6,
                                whiteSpace: "nowrap",
                                boxShadow: "0 2px 6px rgba(16,185,129,0.25)",
                              }}
                            >
                              <CreditCard size={14} /> Bayar Upah
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* TOOLBAR FILTER MITRA / CMT */}
            <div style={{ background: "white", borderRadius: 12, border: "1px solid #E2E8F0", padding: "12px 16px", display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", flex: 1 }}>
                <div style={{ position: "relative", minWidth: 200, flex: "1 1 200px", maxWidth: 280 }}>
                  <Search size={14} style={{ position: "absolute", left: 10, top: "50%", transform: "translateY(-50%)", color: "#94A3B8" }} />
                  <input
                    type="text"
                    value={upahSearch}
                    onChange={(e) => setUpahSearch(e.target.value)}
                    placeholder="Cari nama mitra, kode, catatan..."
                    style={{ width: "100%", padding: "7px 10px 7px 30px", borderRadius: 8, border: "1px solid #CBD5E1", fontSize: 12.5, outline: "none" }}
                  />
                </div>

                <select
                  value={upahTipeFilter}
                  onChange={(e) => setUpahTipeFilter(e.target.value)}
                  style={{ padding: "7px 10px", borderRadius: 8, border: "1px solid #CBD5E1", fontSize: 12.5, fontWeight: 700, background: "#FFF", color: "#0F172A" }}
                >
                  <option value="all">Semua Tipe</option>
                  <option value="cmt">CMT / Jahit</option>
                  <option value="washing">Washing</option>
                  <option value="finishing">Finishing</option>
                </select>

                <div style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                  <input
                    type="date"
                    value={dateFrom}
                    onChange={(e) => setDateFrom(e.target.value)}
                    title="Filter dari tanggal"
                    style={{ padding: "6px 8px", borderRadius: 8, border: "1px solid #CBD5E1", fontSize: 11.5, background: "#FFF" }}
                  />
                  <span style={{ fontSize: 11, color: "#94A3B8" }}>–</span>
                  <input
                    type="date"
                    value={dateTo}
                    onChange={(e) => setDateTo(e.target.value)}
                    title="Filter sampai tanggal"
                    style={{ padding: "6px 8px", borderRadius: 8, border: "1px solid #CBD5E1", fontSize: 11.5, background: "#FFF" }}
                  />
                  {(dateFrom || dateTo) && (
                    <button
                      type="button"
                      onClick={() => {
                        setDateFrom("");
                        setDateTo("");
                      }}
                      title="Reset tanggal"
                      style={{ border: "none", background: "#E2E8F0", color: "#475569", borderRadius: 6, padding: "4px 6px", fontSize: 10.5, fontWeight: 800, cursor: "pointer" }}
                    >
                      ✕
                    </button>
                  )}
                </div>

                <div style={{ display: "inline-flex", background: "#F1F5F9", padding: 3, borderRadius: 8, gap: 2 }}>
                  {(
                    [
                      ["all", "Semua"],
                      ["belum", "Belum Lunas"],
                      ["lunas", "Lunas"],
                    ] as const
                  ).map(([k, lbl]) => (
                    <button
                      key={k}
                      onClick={() => setUpahStatusFilter(k)}
                      style={{
                        border: "none",
                        borderRadius: 6,
                        padding: "5px 10px",
                        fontSize: 11.5,
                        fontWeight: 700,
                        cursor: "pointer",
                        background: upahStatusFilter === k ? "#0F172A" : "transparent",
                        color: upahStatusFilter === k ? "#FFF" : "#475569",
                      }}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
              </div>

              <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                <div style={{ display: "inline-flex", background: "#ECFDF5", padding: 3, borderRadius: 8, border: "1px solid #A7F3D0", gap: 2 }}>
                  <button
                    onClick={() => setUpahSubView("mitra")}
                    style={{
                      border: "none",
                      borderRadius: 6,
                      padding: "5px 11px",
                      fontSize: 12,
                      fontWeight: 800,
                      cursor: "pointer",
                      background: upahSubView === "mitra" ? "#059669" : "transparent",
                      color: upahSubView === "mitra" ? "#FFF" : "#065F46",
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 5,
                    }}
                  >
                    <Users size={13} /> Daftar Mitra ({filteredUpah.length})
                  </button>
                  <button
                    onClick={() => setUpahSubView("slip")}
                    style={{
                      border: "none",
                      borderRadius: 6,
                      padding: "5px 11px",
                      fontSize: 12,
                      fontWeight: 800,
                      cursor: "pointer",
                      background: upahSubView === "slip" ? "#059669" : "transparent",
                      color: upahSubView === "slip" ? "#FFF" : "#065F46",
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 5,
                    }}
                  >
                    <Receipt size={13} /> Riwayat Slip ({allUpahSlips.length})
                  </button>
                </div>

                <button
                  onClick={() => printUpahStatement(upahVendorFilter)}
                  style={{ padding: "7px 12px", borderRadius: 8, border: "1px solid #0F172A", background: "#0F172A", color: "#FFF", fontSize: 12, fontWeight: 800, cursor: "pointer", display: "inline-flex", alignItems: "center", gap: 5 }}
                >
                  <Printer size={14} /> Cetak Rekap / PDF
                </button>
              </div>
            </div>

            {/* SUB-VIEW 1: DAFTAR MITRA */}
            {upahSubView === "mitra" && (
              <div style={{ background: "white", borderRadius: 12, border: "1px solid #E2E8F0", overflow: "hidden" }}>
                <table style={{ width: "100%", borderCollapse: "collapse" }}>
                  <thead>
                    <tr style={{ background: "#F8FAFC", borderBottom: "1px solid #E2E8F0" }}>
                      <th style={{ padding: "12px 16px", textAlign: "left", fontSize: 12.5, color: "#64748B", fontWeight: 700 }}>MITRA / VENDOR</th>
                      <th style={{ padding: "12px 16px", textAlign: "left", fontSize: 12.5, color: "#64748B", fontWeight: 700 }}>TIPE &amp; OUTPUT ACC</th>
                      <th style={{ padding: "12px 16px", textAlign: "right", fontSize: 12.5, color: "#64748B", fontWeight: 700 }}>TOTAL HAK UPAH</th>
                      <th style={{ padding: "12px 16px", textAlign: "right", fontSize: 12.5, color: "#64748B", fontWeight: 700 }}>SUDAH DICAIRKAN</th>
                      <th style={{ padding: "12px 16px", textAlign: "right", fontSize: 12.5, color: "#64748B", fontWeight: 700 }}>SISA TAGIHAN UPAH</th>
                      <th style={{ padding: "12px 16px", textAlign: "center", fontSize: 12.5, color: "#64748B", fontWeight: 700 }}>STATUS</th>
                      <th style={{ padding: "12px 16px", textAlign: "right", fontSize: 12.5, color: "#64748B", fontWeight: 700 }}>AKSI</th>
                    </tr>
                  </thead>
                  <tbody>
                    {loading ? (
                      <tr><td colSpan={7} style={{ padding: 24, textAlign: "center", color: "#64748B" }}>Memuat data upah mitra...</td></tr>
                    ) : filteredUpah.length === 0 ? (
                      <tr><td colSpan={7} style={{ padding: 24, textAlign: "center", color: "#64748B" }}>Tidak ada data upah mitra sesuai filter</td></tr>
                    ) : (
                      <>
                        {filteredUpah.map((item) => {
                          const isLunas = item.sisaHutang === 0 && item.totalTagihan > 0;
                          return (
                            <tr key={item.vendorId} style={{ borderBottom: "1px solid #E2E8F0" }}>
                              <td style={{ padding: "14px 16px", fontSize: 13.5 }}>
                                <div style={{ fontWeight: 800, color: "#0F172A" }}>{item.namaVendor}</div>
                                <div style={{ fontSize: 11, color: "#64748B", fontFamily: "monospace" }}>{item.kodeVendor || `ID-${item.vendorId}`}</div>
                              </td>
                              <td style={{ padding: "14px 16px", fontSize: 13 }}>
                                <span style={{ textTransform: "uppercase", background: "#F1F5F9", padding: "2px 6px", borderRadius: 4, fontWeight: 700, fontSize: 11 }}>
                                  {item.tipeVendor}
                                </span>
                                <div style={{ fontSize: 12, color: "#2563EB", fontWeight: 700, marginTop: 3 }}>
                                  {item.totalPcsSelesai.toLocaleString("id-ID")} pcs selesai
                                </div>
                              </td>
                              <td style={{ padding: "14px 16px", fontSize: 13.5, color: "#0F172A", textAlign: "right", fontWeight: 700, fontVariantNumeric: "tabular-nums" }}>
                                {formatRp(item.totalTagihan)}
                              </td>
                              <td style={{ padding: "14px 16px", fontSize: 13.5, color: "#10B981", textAlign: "right", fontWeight: 700, fontVariantNumeric: "tabular-nums" }}>
                                {formatRp(item.jumlahDibayar)}
                              </td>
                              <td style={{ padding: "14px 16px", fontSize: 13.5, color: item.sisaHutang > 0 ? "#DC2626" : "#10B981", fontWeight: 900, textAlign: "right", fontVariantNumeric: "tabular-nums" }}>
                                {formatRp(item.sisaHutang)}
                              </td>
                              <td style={{ padding: "14px 16px", textAlign: "center" }}>
                                <span
                                  style={{
                                    background: isLunas ? "#DCFCE7" : item.sisaHutang > 0 ? "#FEE2E2" : "#F1F5F9",
                                    color: isLunas ? "#166534" : item.sisaHutang > 0 ? "#991B1B" : "#64748B",
                                    padding: "4px 9px",
                                    borderRadius: 20,
                                    fontSize: 11,
                                    fontWeight: 800,
                                    display: "inline-block",
                                  }}
                                >
                                  {item.status}
                                </span>
                              </td>
                              <td style={{ padding: "14px 16px", textAlign: "right" }}>
                                <div style={{ display: "inline-flex", gap: 8, alignItems: "center" }}>
                                  {item.sisaHutang > 0 ? (
                                    <button
                                      onClick={() => openPayUpah(item)}
                                      style={{ background: "#10B981", color: "white", padding: "6px 12px", borderRadius: 6, fontSize: 12, fontWeight: 700, border: "none", cursor: "pointer" }}
                                    >
                                      Bayar Upah
                                    </button>
                                  ) : (
                                    <CheckCircle2 color="#059669" size={20} />
                                  )}
                                  <Link
                                    href={`/laporan-spk?search=${encodeURIComponent(item.namaVendor)}`}
                                    style={{ color: "#2563EB", fontSize: 12, fontWeight: 700, textDecoration: "underline" }}
                                  >
                                    Rincian
                                  </Link>
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                        <tr style={{ background: "#F8FAFC", fontWeight: 900 }}>
                          <td colSpan={2} style={{ padding: "13px 16px", fontSize: 13, color: "#0F172A" }}>
                            TOTAL FILTER ({filteredUpah.length} Mitra)
                          </td>
                          <td style={{ padding: "13px 16px", textAlign: "right", fontSize: 13.5, fontVariantNumeric: "tabular-nums" }}>{formatRp(filteredUpahTotals.tagihan)}</td>
                          <td style={{ padding: "13px 16px", textAlign: "right", fontSize: 13.5, color: "#059669", fontVariantNumeric: "tabular-nums" }}>{formatRp(filteredUpahTotals.dibayar)}</td>
                          <td style={{ padding: "13px 16px", textAlign: "right", fontSize: 14, color: "#DC2626", fontVariantNumeric: "tabular-nums" }}>{formatRp(filteredUpahTotals.sisa)}</td>
                          <td colSpan={2}></td>
                        </tr>
                      </>
                    )}
                  </tbody>
                </table>
              </div>
            )}

            {/* SUB-VIEW 2: RIWAYAT SLIP PENCAIRAN UPAH */}
            {upahSubView === "slip" && (
              <div style={{ background: "white", borderRadius: 12, border: "1px solid #E2E8F0", overflow: "hidden" }}>
                <table style={{ width: "100%", borderCollapse: "collapse" }}>
                  <thead>
                    <tr style={{ background: "#F8FAFC", borderBottom: "1px solid #E2E8F0" }}>
                      <th style={{ padding: "12px 16px", textAlign: "left", fontSize: 12.5, color: "#64748B", fontWeight: 700 }}>TAHAP / TANGGAL</th>
                      <th style={{ padding: "12px 16px", textAlign: "left", fontSize: 12.5, color: "#64748B", fontWeight: 700 }}>MITRA / VENDOR</th>
                      <th style={{ padding: "12px 16px", textAlign: "left", fontSize: 12.5, color: "#64748B", fontWeight: 700 }}>METODE &amp; CATATAN</th>
                      <th style={{ padding: "12px 16px", textAlign: "right", fontSize: 12.5, color: "#64748B", fontWeight: 700 }}>NOMINAL CAIR</th>
                      <th style={{ padding: "12px 16px", textAlign: "right", fontSize: 12.5, color: "#64748B", fontWeight: 700 }}>AKSI</th>
                    </tr>
                  </thead>
                  <tbody>
                    {allUpahSlips.length === 0 ? (
                      <tr><td colSpan={5} style={{ padding: 28, textAlign: "center", color: "#64748B" }}>Belum ada riwayat slip pencairan upah.</td></tr>
                    ) : (
                      allUpahSlips.map((sl, i) => (
                        <tr key={`${sl.vendorId}-${sl.id || i}`} style={{ borderBottom: "1px solid #E2E8F0" }}>
                          <td style={{ padding: "14px 16px" }}>
                            <div style={{ fontWeight: 800, color: "#0F172A", fontSize: 13 }}>{sl.tanggal || "-"}</div>
                            <span style={{ display: "inline-block", marginTop: 2, fontSize: 10.5, fontWeight: 800, padding: "2px 8px", borderRadius: 999, background: "#DCFCE7", color: "#15803D" }}>
                              Tahap ke-{sl.tahap}
                            </span>
                          </td>
                          <td style={{ padding: "14px 16px" }}>
                            <div style={{ fontWeight: 800, color: "#0F172A" }}>{sl.namaVendor}</div>
                            <div style={{ fontSize: 11, color: "#64748B" }}>{String(sl.tipeVendor || "CMT").toUpperCase()} · {sl.kodeVendor}</div>
                          </td>
                          <td style={{ padding: "14px 16px", fontSize: 12.5 }}>
                            <div style={{ fontWeight: 700, color: "#334155" }}>{sl.metode || "Transfer Bank"}</div>
                            {sl.catatan && <div style={{ fontSize: 11.5, color: "#64748B", marginTop: 2 }}>{sl.catatan}</div>}
                          </td>
                          <td style={{ padding: "14px 16px", textAlign: "right", fontSize: 14, fontWeight: 900, color: "#059669", fontVariantNumeric: "tabular-nums" }}>
                            {formatRp(sl.totalGaji || sl.nominal || 0)}
                          </td>
                          <td style={{ padding: "14px 16px", textAlign: "right" }}>
                            <button
                              onClick={() => printUpahStatement(String(sl.vendorId))}
                              style={{ padding: "6px 12px", borderRadius: 7, border: "1px solid #A7F3D0", background: "#ECFDF5", color: "#047857", fontSize: 12, fontWeight: 800, cursor: "pointer", display: "inline-flex", alignItems: "center", gap: 5 }}
                            >
                              <Printer size={13} /> Rekap PDF
                            </button>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
