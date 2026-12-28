"use client";
import React, { useEffect, useState, useRef } from "react";
import { Plus, Edit2, Trash2, Save, X, ShoppingCart, Eye, Package, Scissors, Sparkles, AlertCircle, ArrowUpRight, Search, CheckCircle2, Printer } from "lucide-react";
import Link from "next/link";
import { toast } from "sonner";

function parseSmartRollInput(raw: string): string[] {
  const cleaned = String(raw || "")
    .replace(/[\r\n;|]+/g, " ")
    .replace(/,\s+/g, " ")
    .replace(/(^,+|,+$)/g, "")
    .trim();
  if (!cleaned) return [];
  const results: string[] = [];
  for (const token of cleaned.split(/\s+/)) {
    const commas = (token.match(/,/g) || []).length;
    if (commas > 1) {
      for (const part of token.split(",")) {
        const n = Number(part.trim().replace(",", "."));
        if (Number.isFinite(n) && n > 0) results.push(String(Math.round(n * 1000) / 1000));
      }
    } else if (commas === 1) {
      const [left, right] = token.split(",");
      if (right.length <= 2 && /^\d+$/.test(left) && /^\d+$/.test(right)) {
        const n = Number(`${left}.${right}`);
        if (Number.isFinite(n) && n > 0) results.push(String(Math.round(n * 1000) / 1000));
      } else {
        for (const part of [left, right]) {
          const n = Number(part.trim());
          if (Number.isFinite(n) && n > 0) results.push(String(Math.round(n * 1000) / 1000));
        }
      }
    } else {
      const n = Number(token.trim());
      if (Number.isFinite(n) && n > 0) results.push(String(Math.round(n * 1000) / 1000));
    }
  }
  return results;
}

const parseRupiahInput = (val: string | number) => {
  const digits = String(val ?? "").replace(/[^\d]/g, "");
  return digits ? Number(digits) : 0;
};

const formatRupiahInput = (val: string | number) => {
  const num = typeof val === "number" ? Math.round(val) : parseRupiahInput(val);
  return num > 0 ? num.toLocaleString("id-ID") : "";
};

const formatMeterID = (val: number | string) => {
  const n = Number(val) || 0;
  return n.toLocaleString("id-ID", { minimumFractionDigits: 0, maximumFractionDigits: 2 });
};

export default function DataKainPage() {
  const [activeTab, setActiveTab] = useState<"kain" | "pendukung">("kain");
  const [data, setData] = useState<any[]>([]);
  const [itemPendukung, setItemPendukung] = useState<any[]>([]);
  const _bgRefresh = useRef(false);
  const [supplierList, setSupplierList] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  
  // Filter & Search untuk Kain & Item Pendukung
  const [searchKain, setSearchKain] = useState("");
  const [kategoriFilter, setKategoriFilter] = useState("Semua");
  const [searchPendukung, setSearchPendukung] = useState("");

  // Form Master Kain
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState({ id: 0, nama_kain: "", warna: "", harga_beli: "" });

  // Form Pembelian Kain Masuk
  const [showBeli, setShowBeli] = useState(false);
  const [isSubmittingBeli, setIsSubmittingBeli] = useState(false);
  const [beliConfirmModal, setBeliConfirmModal] = useState<{ step: "choose" | "confirm"; mode?: "draft" | "final" } | null>(null);
  const [lastSavedPo, setLastSavedPo] = useState<{ uid: string; total: number } | null>(null);
  const [pembelianDrafts, setPembelianDrafts] = useState<any[]>([]);
  const [activeDraftId, setActiveDraftId] = useState<string | null>(null);
  const [beliForm, setBeliForm] = useState({
    tanggal: new Date().toISOString().split("T")[0],
    supplier_id: "",
    metode_pembayaran: "Tempo",
    status: "Diterima",
    catatan: "",
    items: [{ nama_kain: "", warna: "", roll: "", meter: "", harga_meter: "", subtotal: 0, roll_details: [] as string[], roll_batch_text: "" }]
  });

  const DRAFT_STORAGE_KEY = "konveksi_pembelian_kain_drafts_v1";

  useEffect(() => {
    try {
      const raw = localStorage.getItem(DRAFT_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) setPembelianDrafts(parsed);
      }
    } catch {}
  }, []);

  const persistDrafts = (next: any[]) => {
    setPembelianDrafts(next);
    try {
      localStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(next));
    } catch {}
  };

  const handleSaveBeliDraft = () => {
    const hasAnyInput = beliForm.items.some((i) => i.nama_kain.trim() || i.roll_details.length > 0 || Number(String(i.meter).replace(",", ".")) > 0);
    if (!hasAnyInput) {
      toast.error("Isi minimal nama kain atau panjang roll sebelum menyimpan draft.");
      return;
    }
    const supName = supplierList.find((s) => String(s.id) === String(beliForm.supplier_id))?.nama_supplier || "Belum pilih supplier";
    const id = activeDraftId || `DRF-${Date.now()}`;
    const draftObj = {
      id,
      savedAt: new Date().toISOString(),
      supplier_nama: supName,
      totalRoll: totalRollBeli,
      totalMeter: totalMeterBeli,
      totalRp: totalBeli,
      summaryKain: beliForm.items.map((i) => i.nama_kain.trim()).filter(Boolean).join(", ") || "Kain Baru",
      form: beliForm,
    };
    const next = [draftObj, ...pembelianDrafts.filter((d) => d.id !== id)];
    persistDrafts(next);
    setActiveDraftId(null);
    setShowBeli(false);
    toast.success(`Draft pembelian (${totalRollBeli} Roll · ${formatMeterID(totalMeterBeli)} m) disimpan! Anda bisa melanjutkannya kapan saja.`);
  };

  const handleResumeBeliDraft = (draft: any) => {
    setBeliForm(draft.form);
    setActiveDraftId(draft.id);
    setShowBeli(true);
    setShowForm(false);
  };

  const handleDeleteBeliDraft = (draftId: string) => {
    const next = pembelianDrafts.filter((d) => d.id !== draftId);
    persistDrafts(next);
    if (activeDraftId === draftId) setActiveDraftId(null);
    toast.success("Draft pembelian dihapus.");
  };

  // Modal Detail Roll Kain
  const [viewRolls, setViewRolls] = useState<any>(null);

  // Form Master Item Pendukung (Tambah / Edit)
  const [showFormPendukung, setShowFormPendukung] = useState(false);
  const [formPendukung, setFormPendukung] = useState({
    id: 0,
    nama: "",
    kategori: "Benang",
    tipe: "",
    warna: "",
    satuan: "Cones",
    stok: "",
    harga_beli: "",
    supplier_id: "",
    catatan: ""
  });

  // Modal Restock / Pembelian Masuk Item Pendukung
  const [showRestockModal, setShowRestockModal] = useState(false);
  const [restockTarget, setRestockTarget] = useState<any>(null);
  const [restockForm, setRestockForm] = useState({
    tambah_stok: "",
    harga_beli_baru: "",
    supplier_id: "",
    catatan: ""
  });

  const fetchData = async () => {
    if (!_bgRefresh.current) setLoading(true);
    try {
      const [resKain, resSup, resPendukung] = await Promise.all([
        fetch("/api/kain").then(r => r.json()),
        fetch("/api/supplier").then(r => r.json()),
        fetch("/api/item-pendukung").then(r => r.json())
      ]);
      setData(Array.isArray(resKain) ? resKain : []);
      setSupplierList(Array.isArray(resSup) ? resSup : []);
      setItemPendukung(Array.isArray(resPendukung) ? resPendukung : []);
    } catch (e) {
      toast.error("Gagal mengambil data");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, []);

  // Real-time sync: refresh data when another admin makes changes
  useEffect(() => {
    window.addEventListener("konveksi-sync", fetchData);
    return () => window.removeEventListener("konveksi-sync", fetchData);
  }, [fetchData]);

  // ================= KAIN LOGIC =================
  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const payload = {
        ...form,
        stok_meter: 0
      };
      const res = await fetch("/api/kain", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });
      if (res.ok) {
        toast.success("Berhasil mendaftarkan kain");
        setShowForm(false);
        fetchData();
      } else {
        const err = await res.json();
        toast.error(err.error || "Gagal menyimpan");
      }
    } catch (e) {
      toast.error("Terjadi kesalahan");
    }
  };

  const handleDelete = async (id: number) => {
    if (!confirm("Yakin ingin menghapus master kain ini?")) return;
    try {
      const res = await fetch(`/api/kain?id=${id}`, { method: "DELETE" });
      if (res.ok) {
        toast.success("Berhasil dihapus");
        fetchData();
      }
    } catch (e) {
      toast.error("Gagal menghapus");
    }
  };

  const openEdit = (item: any) => {
    setForm({ id: item.id, nama_kain: item.nama_kain, warna: item.warna, harga_beli: item.harga_beli });
    setShowForm(true);
  };

  // PEMBELIAN KAIN
  const totalBeli = Math.round(beliForm.items.reduce((sum, item) => sum + (Number(item.subtotal) || 0), 0));
  const totalRollBeli = beliForm.items.reduce((sum, item) => sum + (item.roll_details.length > 0 ? item.roll_details.length : (parseInt(String(item.roll)) || 0)), 0);
  const totalMeterBeli = Math.round(beliForm.items.reduce((sum, item) => sum + (Number(String(item.meter).replace(",", ".")) || 0), 0) * 100) / 100;

  const recalcBeliItem = (it: any) => {
    const meterNum = Number(String(it.meter ?? "").replace(",", ".")) || 0;
    const hargaNum = parseRupiahInput(it.harga_meter);
    it.subtotal = Math.round(meterNum * hargaNum);
    return it;
  };

  const handleSelectCatalogKain = (idx: number, kainIdStr: string) => {
    if (!kainIdStr) return;
    const found = data.find((d) => String(d.id) === kainIdStr);
    if (!found) return;
    const newItems = [...beliForm.items];
    newItems[idx] = recalcBeliItem({
      ...newItems[idx],
      nama_kain: found.nama_kain || "",
      warna: found.warna || "",
      harga_meter: found.harga_beli ? String(Math.round(Number(found.harga_beli))) : newItems[idx].harga_meter,
    });
    setBeliForm({ ...beliForm, items: newItems });
  };

  const handleBeliItemChange = (idx: number, field: string, value: string) => {
    const newItems = [...beliForm.items];
    const target: any = { ...newItems[idx] };

    if (field === "harga_meter") {
      const digits = parseRupiahInput(value);
      target.harga_meter = digits > 0 ? String(digits) : "";
    } else {
      target[field] = value;
    }

    if (field === "nama_kain") {
      const matches = data.filter(d => d.nama_kain.toLowerCase() === value.trim().toLowerCase());
      if (matches.length === 1) {
        const existing = matches[0];
        target.warna = existing.warna || "";
        if (existing.harga_beli > 0 && !target.harga_meter) {
          target.harga_meter = String(Math.round(Number(existing.harga_beli)));
        }
      }
    }

    if (field === "roll") {
      const numRolls = parseInt(value) || 0;
      if (numRolls > 0 && numRolls <= 100) {
        const currentDetails = target.roll_details || [];
        const newDetails = Array(numRolls).fill("").map((_, i) => currentDetails[i] || "");
        target.roll_details = newDetails;
      } else {
        target.roll_details = [];
      }
      const total = target.roll_details.reduce((sum: number, val: string) => {
        const n = Number(String(val).replace(",", "."));
        return sum + (isNaN(n) ? 0 : n);
      }, 0);
      target.meter = total > 0 ? String(Math.round(total * 1000) / 1000) : "";
    }

    newItems[idx] = recalcBeliItem(target);
    setBeliForm({ ...beliForm, items: newItems });
  };

  const handleApplyBatchRolls = (idx: number, mode: "replace" | "append" = "replace") => {
    const newItems = [...beliForm.items];
    const target = { ...newItems[idx] };
    const parsed = parseSmartRollInput(target.roll_batch_text || "");
    if (parsed.length === 0) {
      toast.error("Tidak ada angka panjang roll yang valid. Contoh: 120, 130,8, 110,2");
      return;
    }
    const merged = mode === "append" ? [...(target.roll_details || []), ...parsed] : parsed;
    if (merged.length > 200) {
      toast.error("Maksimal 200 roll per item kain.");
      return;
    }
    target.roll_details = merged;
    target.roll = String(merged.length);
    const total = merged.reduce((sum, val) => {
      const n = Number(String(val).replace(",", "."));
      return sum + (isNaN(n) ? 0 : n);
    }, 0);
    target.meter = String(Math.round(total * 1000) / 1000);
    target.roll_batch_text = "";
    newItems[idx] = recalcBeliItem(target);
    setBeliForm({ ...beliForm, items: newItems });
    toast.success(`${parsed.length} roll (${formatMeterID(total)} m total) berhasil diterapkan!`);
  };

  const handleAddSingleRoll = (idx: number) => {
    const newItems = [...beliForm.items];
    const target = { ...newItems[idx] };
    target.roll_details = [...(target.roll_details || []), ""];
    target.roll = String(target.roll_details.length);
    newItems[idx] = recalcBeliItem(target);
    setBeliForm({ ...beliForm, items: newItems });
  };

  const handleRollDetailChange = (itemIdx: number, rollIdx: number, value: string) => {
    const newItems = [...beliForm.items];
    const target = { ...newItems[itemIdx], roll_details: [...newItems[itemIdx].roll_details] };
    target.roll_details[rollIdx] = value;

    const totalMeter = target.roll_details.reduce((sum, val) => {
      const n = Number(String(val).replace(",", "."));
      return sum + (isNaN(n) ? 0 : n);
    }, 0);
    target.meter = totalMeter > 0 ? String(Math.round(totalMeter * 1000) / 1000) : "";
    newItems[itemIdx] = recalcBeliItem(target);
    setBeliForm({ ...beliForm, items: newItems });
  };

  const handleRemoveRollDetail = (itemIdx: number, rollIdx: number) => {
    const newItems = [...beliForm.items];
    const target = { ...newItems[itemIdx] };
    target.roll_details = target.roll_details.filter((_, i) => i !== rollIdx);
    target.roll = target.roll_details.length > 0 ? String(target.roll_details.length) : "";

    const totalMeter = target.roll_details.reduce((sum, val) => {
      const n = Number(String(val).replace(",", "."));
      return sum + (isNaN(n) ? 0 : n);
    }, 0);
    target.meter = totalMeter > 0 ? String(Math.round(totalMeter * 1000) / 1000) : "";
    newItems[itemIdx] = recalcBeliItem(target);
    setBeliForm({ ...beliForm, items: newItems });
  };

  const validateBeliFinal = (): boolean => {
    if (!beliForm.supplier_id) {
      toast.error("Harap pilih Supplier terlebih dahulu.");
      return false;
    }
    for (let i = 0; i < beliForm.items.length; i++) {
      const it = beliForm.items[i];
      const meterNum = Number(String(it.meter ?? "").replace(",", ".")) || 0;
      const hargaNum = parseRupiahInput(it.harga_meter);
      if (!it.nama_kain.trim()) {
        toast.error(`Item #${i + 1}: Nama kain wajib diisi.`);
        return false;
      }
      if (it.roll_details.length > 0) {
        const emptyIdx = it.roll_details.findIndex((rd) => {
          const v = Number(String(rd ?? "").trim().replace(",", "."));
          return !Number.isFinite(v) || v <= 0;
        });
        if (emptyIdx !== -1) {
          toast.error(`Item #${i + 1} (${it.nama_kain}): Roll #${emptyIdx + 1} masih kosong atau 0 m. Harap isi atau hapus roll tersebut.`);
          return false;
        }
      }
      if (meterNum <= 0) {
        toast.error(`Item #${i + 1} (${it.nama_kain}): Total meter harus lebih dari 0.`);
        return false;
      }
      if (hargaNum <= 0) {
        toast.error(`Item #${i + 1} (${it.nama_kain}): Harga per meter harus lebih dari Rp 0.`);
        return false;
      }
    }
    return true;
  };

  const handleOpenBeliSaveModal = (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmittingBeli) return;
    const hasAnyInput = beliForm.items.some((i) => i.nama_kain.trim() || i.roll_details.length > 0 || Number(String(i.meter).replace(",", ".")) > 0);
    if (!hasAnyInput) {
      toast.error("Isi minimal nama kain atau panjang roll terlebih dahulu.");
      return;
    }
    setBeliConfirmModal({ step: "choose" });
  };

  const executeSubmitBeliFinal = async () => {
    if (isSubmittingBeli) return;
    if (!validateBeliFinal()) return;

    setIsSubmittingBeli(true);
    try {
      const normalizedPayload = {
        ...beliForm,
        items: beliForm.items.map((it) => {
          const meterNum = Number(String(it.meter ?? "").replace(",", ".")) || 0;
          const hargaNum = parseRupiahInput(it.harga_meter);
          return {
            nama_kain: it.nama_kain.trim(),
            warna: it.warna.trim(),
            roll: it.roll_details.length > 0 ? it.roll_details.length : (parseInt(String(it.roll)) || 0),
            meter: Math.round(meterNum * 1000) / 1000,
            harga_meter: hargaNum,
            subtotal: Math.round(meterNum * hargaNum),
            roll_details: (it.roll_details || []).map((rd) => String(rd ?? "").trim().replace(",", ".")),
          };
        }),
      };
      const res = await fetch("/api/pembelian", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(normalizedPayload),
      });
      if (res.ok) {
        const resJson = await res.json().catch(() => ({}));
        const poUid = resJson?.uid || `POK-${String(resJson?.id || "").padStart(4, "0")}`;
        toast.success(`Pembelian ${poUid} berhasil disimpan! Stok kain & Buku Hutang otomatis disinkronkan.`);
        if (activeDraftId) {
          persistDrafts(pembelianDrafts.filter((d) => d.id !== activeDraftId));
          setActiveDraftId(null);
        }
        setLastSavedPo({ uid: poUid, total: Number(resJson?.total || totalBeli) });
        setBeliConfirmModal(null);
        setShowBeli(false);
        setBeliForm({
          tanggal: new Date().toISOString().split("T")[0],
          supplier_id: "",
          metode_pembayaran: "Tempo",
          status: "Diterima",
          catatan: "",
          items: [{ nama_kain: "", warna: "", roll: "", meter: "", harga_meter: "", subtotal: 0, roll_details: [], roll_batch_text: "" }],
        });
        fetchData();
      } else {
        const err = await res.json().catch(() => ({}));
        toast.error(err.error || "Gagal memproses pembelian");
      }
    } catch (e) {
      toast.error("Terjadi kesalahan sistem");
    } finally {
      setIsSubmittingBeli(false);
    }
  };

  // ================= ITEM PENDUKUNG LOGIC =================
  const handleSavePendukung = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formPendukung.nama || !formPendukung.kategori) {
      return toast.error("Nama dan kategori wajib diisi");
    }

    try {
      const res = await fetch("/api/item-pendukung", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(formPendukung)
      });
      if (res.ok) {
        toast.success(formPendukung.id ? "Item pendukung berhasil diupdate" : "Item pendukung baru berhasil ditambahkan!");
        setShowFormPendukung(false);
        fetchData();
      } else {
        const err = await res.json();
        toast.error(err.error || "Gagal menyimpan");
      }
    } catch (e) {
      toast.error("Terjadi kesalahan");
    }
  };

  const handleDeletePendukung = async (id: number) => {
    if (!confirm("Yakin ingin menghapus item pendukung ini?")) return;
    try {
      const res = await fetch(`/api/item-pendukung?id=${id}`, { method: "DELETE" });
      if (res.ok) {
        toast.success("Item pendukung berhasil dihapus");
        fetchData();
      }
    } catch (e) {
      toast.error("Gagal menghapus item");
    }
  };

  const handleQuickRestockSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!restockTarget || !restockForm.tambah_stok || Number(restockForm.tambah_stok) <= 0) {
      return toast.error("Masukkan jumlah stok yang valid");
    }

    try {
      const res = await fetch("/api/item-pendukung", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: restockTarget.id,
          tambah_stok: Number(restockForm.tambah_stok),
          harga_beli_baru: restockForm.harga_beli_baru ? Number(restockForm.harga_beli_baru) : undefined,
          supplier_id: restockForm.supplier_id || undefined,
          catatan: restockForm.catatan
        })
      });

      if (res.ok) {
        toast.success(`Stok ${restockTarget.nama} berhasil ditambah +${restockForm.tambah_stok} ${restockTarget.satuan}!`);
        setShowRestockModal(false);
        fetchData();
      } else {
        const err = await res.json();
        toast.error(err.error || "Gagal menambah stok");
      }
    } catch (e) {
      toast.error("Terjadi kesalahan");
    }
  };

  // Filter list kain mentah
  const filteredKain = data.filter(k => {
    if (!searchKain.trim()) return true;
    const q = searchKain.trim().toLowerCase();
    return (
      String(k.nama_kain || "").toLowerCase().includes(q) ||
      String(k.warna || "").toLowerCase().includes(q)
    );
  });

  // Filter list item pendukung
  const filteredPendukung = itemPendukung.filter(it => {
    const matchKat = kategoriFilter === "Semua" || it.kategori.toLowerCase() === kategoriFilter.toLowerCase();
    const matchSearch = !searchPendukung || 
      it.nama.toLowerCase().includes(searchPendukung.toLowerCase()) ||
      (it.tipe && it.tipe.toLowerCase().includes(searchPendukung.toLowerCase())) ||
      (it.warna && it.warna.toLowerCase().includes(searchPendukung.toLowerCase()));
    return matchKat && matchSearch;
  });

  // Kategori badge color mapping
  const getKategoriBadge = (kat: string) => {
    switch (kat) {
      case "Benang":
        return { bg: "#EEF2FF", color: "#4F46E5", border: "#C7D2FE" };
      case "Resleting":
        return { bg: "#F0F9FF", color: "#0284C7", border: "#BAE6FD" };
      case "Kancing":
        return { bg: "#FAF5FF", color: "#9333EA", border: "#E9D5FF" };
      case "Rivet":
        return { bg: "#ECFDF5", color: "#059669", border: "#A7F3D0" };
      case "Label & Hangtag":
        return { bg: "#FFFBEB", color: "#D97706", border: "#FDE68A" };
      default:
        return { bg: "#F1F5F9", color: "#475569", border: "#CBD5E1" };
    }
  };

  const [rollModalFilter, setRollModalFilter] = useState<"all" | "available" | "booked" | "used">("all");
  const [rollModalSearch, setRollModalSearch] = useState("");
  const totalKainMeter = data.reduce((sum, k) => sum + (Number(k.stok_meter) || 0), 0);
  const totalKainRoll = data.reduce(
    (sum, k) => sum + (k.rolls || []).filter((r: any) => !r?.used && !r?.booked && Number(r?.meter || 0) > 0).length,
    0
  );
  const totalBookedRoll = data.reduce(
    (sum, k) => sum + (k.rolls || []).filter((r: any) => !r?.used && r?.booked === true).length,
    0
  );
  const totalUsedRoll = data.reduce(
    (sum, k) => sum + (k.rolls || []).filter((r: any) => r?.used === true).length,
    0
  );
  const kritisCount = itemPendukung.filter(i => (Number(i.stok) || 0) < 10).length;

  return (
    <div className="dk-page" style={{ padding: "clamp(16px, 2.4vw, 32px)", background: "var(--bg-app)", minHeight: "100%" }}>
      <style>{`
        .dk-po-card {
          background: #FFFFFF;
          border-radius: 20px;
          border: 1px solid #E2E8F0;
          box-shadow: 0 14px 36px rgba(15, 23, 42, 0.07);
          overflow: hidden;
          margin-bottom: 24px;
        }
        .dk-po-header {
          padding: 18px 24px;
          background: linear-gradient(135deg, #0F172A 0%, #1E3A8A 100%);
          display: flex;
          justify-content: space-between;
          align-items: center;
          gap: 12px;
        }
        .dk-po-meta-grid {
          display: grid;
          grid-template-columns: repeat(4, minmax(0, 1fr));
          gap: 14px;
          margin-bottom: 20px;
        }
        .dk-po-item-card {
          background: #FFFFFF;
          border: 1px solid #E2E8F0;
          border-radius: 16px;
          padding: 18px;
          margin-bottom: 14px;
          box-shadow: 0 2px 8px rgba(15, 23, 42, 0.03);
        }
        .dk-po-item-grid {
          display: grid;
          grid-template-columns: minmax(180px, 2.2fr) minmax(110px, 1.1fr) minmax(76px, 0.7fr) minmax(96px, 0.9fr) minmax(145px, 1.3fr) minmax(145px, 1.3fr);
          gap: 12px;
          align-items: end;
        }
        .dk-po-input {
          width: 100%;
          height: 42px;
          padding: 0 12px;
          border-radius: 10px;
          border: 1.5px solid #E2E8F0;
          background: #FFFFFF;
          font-size: 13.5px;
          font-weight: 600;
          color: #0F172A;
          outline: none;
          transition: border-color 0.15s, box-shadow 0.15s;
          box-sizing: border-box;
        }
        .dk-po-input:focus {
          border-color: #2563EB;
          box-shadow: 0 0 0 3px rgba(37, 99, 235, 0.12);
        }
        .dk-po-label {
          display: block;
          font-size: 11.5px;
          font-weight: 700;
          color: #475569;
          margin-bottom: 6px;
          letter-spacing: 0.01em;
        }
        .dk-po-roll-grid {
          display: grid;
          grid-template-columns: repeat(auto-fill, minmax(112px, 1fr));
          gap: 8px;
        }
        .dk-po-impact-grid {
          display: grid;
          grid-template-columns: repeat(2, minmax(0, 1fr));
          gap: 12px;
          margin-bottom: 16px;
        }
        .dk-po-footer {
          display: flex;
          justify-content: space-between;
          align-items: center;
          gap: 16px;
          flex-wrap: wrap;
          padding: 16px 20px;
          border-radius: 14px;
          background: linear-gradient(135deg, #F8FAFC 0%, #EFF6FF 100%);
          border: 1px solid #DBEAFE;
        }
        .dk-table-wrap {
          width: 100%;
          overflow-x: auto;
          -webkit-overflow-scrolling: touch;
        }
        @media (max-width: 1100px) {
          .dk-po-meta-grid {
            grid-template-columns: repeat(2, minmax(0, 1fr));
          }
          .dk-po-item-grid {
            grid-template-columns: repeat(3, minmax(0, 1fr));
          }
        }
        @media (max-width: 680px) {
          .dk-po-header {
            padding: 16px;
          }
          .dk-po-meta-grid,
          .dk-po-item-grid,
          .dk-po-impact-grid {
            grid-template-columns: 1fr;
          }
          .dk-po-footer {
            flex-direction: column;
            align-items: stretch;
          }
          .dk-po-footer-actions {
            width: 100%;
            display: grid !important;
            grid-template-columns: 1fr 1.6fr;
          }
        }
      `}</style>
      {/* HEADER UTAMA */}
      <div className="page-header" style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end", flexWrap: "wrap", gap: 16 }}>
        <div>
          <h1 className="page-title">Data Kain & Gudang Aksesoris</h1>
          <p className="page-subtitle">Kelola stok kain mentah per-roll dan bahan pendukung produksi (benang, resleting, kancing, dll).</p>
        </div>
        
        {/* ACTION BUTTONS HEADER */}
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
          {activeTab === "kain" ? (
            <>
              <Link
                href="/cetak-ceklist-kain"
                className="btn btn-secondary"
                style={{ background: "#ECFDF5", color: "#047857", border: "1px solid #6EE7B7", display: "flex", alignItems: "center", gap: 6, fontWeight: 700, textDecoration: "none" }}
                title="Cetak Form Ceklist Roll Kain & Hasil Potong S-XXXL ke Epson LQ-310"
              >
                <Printer size={16} /> Cetak Ceklist Potong (LQ-310)
              </Link>
              <button 
                className="btn btn-secondary" 
                style={{ background: "white", display: "flex", alignItems: "center", gap: 6 }}
                onClick={() => { setForm({ id: 0, nama_kain: "", warna: "", harga_beli: "" }); setShowForm(true); setShowBeli(false); }}
              >
                <Plus size={16} /> Tambah Master Kain
              </button>
              <button 
                className="btn btn-primary" 
                style={{ display: "flex", alignItems: "center", gap: 6 }}
                onClick={() => { 
                  setActiveDraftId(null);
                  setBeliForm({
                    tanggal: new Date().toISOString().split("T")[0], supplier_id: "", metode_pembayaran: "Tempo", status: "Diterima", catatan: "",
                    items: [{ nama_kain: "", warna: "", roll: "", meter: "", harga_meter: "", subtotal: 0, roll_details: [], roll_batch_text: "" }]
                  });
                  setShowBeli(true); 
                  setShowForm(false);
                }}
              >
                <ShoppingCart size={16} /> Pembelian Kain Masuk
              </button>
            </>
          ) : (
            <>
              <button 
                className="btn btn-secondary" 
                style={{ background: "white", display: "flex", alignItems: "center", gap: 6 }}
                onClick={() => {
                  setFormPendukung({ id: 0, nama: "", kategori: "Benang", tipe: "", warna: "", satuan: "Cones", stok: "", harga_beli: "", supplier_id: "", catatan: "" });
                  setShowFormPendukung(true);
                }}
              >
                <Plus size={16} /> Tambah Master Aksesoris
              </button>
              <button 
                className="btn btn-primary" 
                style={{ display: "flex", alignItems: "center", gap: 6 }}
                onClick={() => {
                  if (itemPendukung.length > 0) {
                    setRestockTarget(itemPendukung[0]);
                    setRestockForm({ tambah_stok: "", harga_beli_baru: itemPendukung[0].harga_beli || "", supplier_id: itemPendukung[0].supplier_id || "", catatan: "" });
                    setShowRestockModal(true);
                  } else {
                    toast.error("Tambahkan master item terlebih dahulu");
                  }
                }}
              >
                <ArrowUpRight size={16} /> Restock / Beli Dari Supplier
              </button>
            </>
          )}
        </div>
      </div>

      {/* METRIC STATS CARDS */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 16, marginBottom: 24 }}>
        <div style={{ background: "white", padding: "18px 20px", borderRadius: 16, border: "1px solid #E2E8F0", boxShadow: "0 2px 4px rgba(0,0,0,0.02)" }}>
          <div style={{ fontSize: 12, color: "#64748B", fontWeight: 700, textTransform: "uppercase" }}>Total Stok Kain Mentah</div>
          <div style={{ fontSize: 24, fontWeight: 900, color: "#0F172A", marginTop: 4 }}>
            {formatMeterID(totalKainMeter)} <span style={{ fontSize: 14, fontWeight: 600, color: "#64748B" }}>Meter</span>
          </div>
          <div style={{ fontSize: 12, color: "#059669", fontWeight: 700, marginTop: 4 }}>
            {totalKainRoll} Roll Tersedia
            {totalBookedRoll > 0 ? <span style={{ color: "#7C3AED" }}> · {totalBookedRoll} Booked (Draft)</span> : ""}
            {totalUsedRoll > 0 ? <span style={{ color: "#B45309" }}> · {totalUsedRoll} Terpakai</span> : " di Gudang"}
          </div>
        </div>

        <div style={{ background: "white", padding: "18px 20px", borderRadius: 16, border: "1px solid #E2E8F0", boxShadow: "0 2px 4px rgba(0,0,0,0.02)" }}>
          <div style={{ fontSize: 12, color: "#64748B", fontWeight: 700, textTransform: "uppercase" }}>Varian Item Pendukung</div>
          <div style={{ fontSize: 24, fontWeight: 900, color: "#2563EB", marginTop: 4 }}>
            {itemPendukung.length} <span style={{ fontSize: 14, fontWeight: 600, color: "#64748B" }}>Item Terdaftar</span>
          </div>
          <div style={{ fontSize: 12, color: "#64748B", marginTop: 4 }}>
            Benang, Resleting, Kancing & Rivet
          </div>
        </div>

        <div style={{ background: "white", padding: "18px 20px", borderRadius: 16, border: "1px solid #E2E8F0", boxShadow: "0 2px 4px rgba(0,0,0,0.02)" }}>
          <div style={{ fontSize: 12, color: "#64748B", fontWeight: 700, textTransform: "uppercase" }}>Peringatan Stok Kritis</div>
          <div style={{ fontSize: 24, fontWeight: 900, color: kritisCount > 0 ? "#DC2626" : "#059669", marginTop: 4 }}>
            {kritisCount} <span style={{ fontSize: 14, fontWeight: 600, color: "#64748B" }}>Item</span>
          </div>
          <div style={{ fontSize: 12, color: kritisCount > 0 ? "#DC2626" : "#059669", fontWeight: 600, marginTop: 4 }}>
            {kritisCount > 0 ? "Stok di bawah 10 unit! Segera restock" : "Semua stok aksesoris aman"}
          </div>
        </div>
      </div>

      {/* NAVIGATION TABS */}
      <div style={{ display: "flex", gap: 12, marginBottom: 20, borderBottom: "2px solid #E2E8F0", paddingBottom: 2 }}>
        <button
          onClick={() => setActiveTab("kain")}
          style={{
            padding: "10px 20px",
            background: "none",
            border: "none",
            borderBottom: activeTab === "kain" ? "3px solid #2563EB" : "3px solid transparent",
            color: activeTab === "kain" ? "#2563EB" : "#64748B",
            fontWeight: 800,
            fontSize: 15,
            cursor: "pointer",
            display: "flex",
            alignItems: "center",
            gap: 8,
            transition: "all 0.2s"
          }}
        >
          <Scissors size={18} />
          Katalog Kain Mentah (Gudang Roll)
          <span style={{ fontSize: 12, background: activeTab === "kain" ? "#EFF6FF" : "#F1F5F9", color: activeTab === "kain" ? "#2563EB" : "#64748B", padding: "2px 8px", borderRadius: 10 }}>
            {data.length}
          </span>
        </button>

        <button
          onClick={() => setActiveTab("pendukung")}
          style={{
            padding: "10px 20px",
            background: "none",
            border: "none",
            borderBottom: activeTab === "pendukung" ? "3px solid #2563EB" : "3px solid transparent",
            color: activeTab === "pendukung" ? "#2563EB" : "#64748B",
            fontWeight: 800,
            fontSize: 15,
            cursor: "pointer",
            display: "flex",
            alignItems: "center",
            gap: 8,
            transition: "all 0.2s"
          }}
        >
          <Package size={18} />
          Bahan Pendukung & Aksesoris (Benang, Resleting, dll)
          <span style={{ fontSize: 12, background: activeTab === "pendukung" ? "#EFF6FF" : "#F1F5F9", color: activeTab === "pendukung" ? "#2563EB" : "#64748B", padding: "2px 8px", borderRadius: 10 }}>
            {itemPendukung.length}
          </span>
        </button>
      </div>

      {/* ========================================================
          TAB 1: KAIN MENTAH (GUDANG ROLL)
         ======================================================== */}
      {activeTab === "kain" && (
        <>
          {/* MODAL LIHAT DETAIL ROLL */}
          {viewRolls && (
            <div style={{ position: "fixed", inset: 0, background: "rgba(15, 23, 42, 0.7)", backdropFilter: "blur(4px)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 9999, padding: "clamp(12px, 2vw, 24px)" }}>
              <div style={{ background: "white", width: "100%", maxWidth: 880, borderRadius: 20, overflow: "hidden", boxShadow: "0 24px 60px rgba(0,0,0,0.28)", display: "flex", flexDirection: "column", maxHeight: "90vh" }}>
                <div style={{ padding: "18px 24px", borderBottom: "1px solid #1E293B", display: "flex", justifyContent: "space-between", alignItems: "center", background: "linear-gradient(135deg, #0F172A 0%, #1E3A8A 100%)" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                    <div style={{ width: 40, height: 40, borderRadius: 12, background: "rgba(255,255,255,0.14)", border: "1px solid rgba(255,255,255,0.2)", display: "flex", alignItems: "center", justifyContent: "center" }}>
                      <ShoppingCart size={19} color="#93C5FD" />
                    </div>
                    <div>
                      <h2 style={{ fontSize: 17, fontWeight: 900, color: "white", margin: 0 }}>Rincian Roll Kain</h2>
                      <div style={{ fontSize: 12.5, color: "#BFDBFE", marginTop: 2 }}>{viewRolls.nama_kain} ({viewRolls.warna || "Tanpa Warna"})</div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => { setViewRolls(null); setRollModalSearch(""); }}
                    style={{ background: "rgba(255,255,255,0.12)", border: "1px solid rgba(255,255,255,0.2)", width: 34, height: 34, borderRadius: "50%", cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", color: "white" }}
                  >
                    <X size={16} />
                  </button>
                </div>

                <div style={{ display: "flex", flexDirection: "column", flex: 1, minHeight: 0, overflow: "hidden", background: "#F8FAFC" }}>
                  {(!viewRolls.rolls || viewRolls.rolls.length === 0) ? (
                    <div style={{ textAlign: "center", color: "#64748B", padding: "40px 20px" }}>
                      <ShoppingCart size={32} color="#CBD5E1" style={{ margin: "0 auto 12px" }} />
                      <div style={{ fontSize: 15, fontWeight: 700 }}>Tidak ada rincian roll</div>
                      <div style={{ fontSize: 13, marginTop: 4 }}>Data roll tidak tersedia untuk item ini.</div>
                    </div>
                  ) : (
                    (() => {
                      const allR = Array.isArray(viewRolls.rolls) ? viewRolls.rolls : [];
                      const availR = allR.filter((r: any) => !r?.used && !r?.booked && Number(typeof r === "object" ? (r.meter || 0) : (r || 0)) > 0);
                      const bookedR = allR.filter((r: any) => !r?.used && r?.booked === true);
                      const usedR = allR.filter((r: any) => r?.used === true);
                      const availMeter = Math.round(availR.reduce((s: number, r: any) => s + Number(typeof r === "object" ? (r.meter || 0) : (r || 0)), 0) * 100) / 100;
                      const bookedMeter = Math.round(bookedR.reduce((s: number, r: any) => s + Number(typeof r === "object" ? (r.meter || 0) : (r || 0)), 0) * 100) / 100;
                      const usedMeter = Math.round(usedR.reduce((s: number, r: any) => s + Number(typeof r === "object" ? (r.meter || 0) : (r || 0)), 0) * 100) / 100;
                      const indexed: { r: any; idx: number }[] = allR.map((r: any, i: number) => ({ r, idx: i }));

                      const statusFiltered =
                        rollModalFilter === "available"
                          ? indexed.filter(({ r }) => !r?.used && !r?.booked)
                          : rollModalFilter === "booked"
                            ? indexed.filter(({ r }) => !r?.used && r?.booked === true)
                            : rollModalFilter === "used"
                              ? indexed.filter(({ r }) => r?.used === true)
                              : indexed;

                      const qRaw = rollModalSearch.trim().toLowerCase();
                      const qDot = qRaw.replace(",", ".");
                      const qNoHash = qRaw.replace(/^#/, "");
                      const visible = !qRaw
                        ? statusFiltered
                        : statusFiltered.filter(({ r, idx }) => {
                            const meterVal = typeof r === "object" ? (r.meter || 0) : (r || 0);
                            const meterStr = String(meterVal);
                            const meterComma = meterStr.replace(".", ",");
                            const rollNo = String(idx + 1);
                            const poCut = String(r?.used_in_po_code || "").toLowerCase();
                            const poBooked = String(r?.booked_in_po_code || "").toLowerCase();
                            const poBuy = String(r?.po_uid || "").toLowerCase();
                            const isBk = Boolean(r && !r.used && r.booked);
                            return (
                              rollNo === qNoHash ||
                              `#${rollNo}` === qRaw ||
                              `roll ${rollNo}`.includes(qRaw) ||
                              meterStr.includes(qDot) ||
                              meterComma.includes(qRaw) ||
                              poCut.includes(qRaw) ||
                              poBooked.includes(qRaw) ||
                              poBuy.includes(qRaw) ||
                              (isBk && ("booked".includes(qRaw) || "draft".includes(qRaw)))
                            );
                          });

                      const visibleMeter = Math.round(
                        visible.reduce((s, { r }) => s + Number(typeof r === "object" ? (r.meter || 0) : (r || 0)), 0) * 100
                      ) / 100;

                      return (
                        <>
                          {/* PINNED TOOLBAR RINGKASAN + FILTER + SEARCH (TIDAK IKUT TERSCROLL) */}
                          <div style={{ flexShrink: 0, background: "white", padding: "14px 22px", borderBottom: "1px solid #E2E8F0", boxShadow: "0 2px 8px rgba(15,23,42,0.04)", display: "flex", flexDirection: "column", gap: 10, zIndex: 2 }}>
                            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
                              <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                                <span style={{ fontSize: 12, fontWeight: 800, color: "#059669", background: "#D1FAE5", padding: "4px 10px", borderRadius: 8 }}>
                                  Tersedia: {availR.length} Roll ({formatMeterID(availMeter)} m)
                                </span>
                                {bookedR.length > 0 && (
                                  <span style={{ fontSize: 12, fontWeight: 800, color: "#6D28D9", background: "#EDE9FE", padding: "4px 10px", borderRadius: 8 }}>
                                    Booked (Draft): {bookedR.length} Roll ({formatMeterID(bookedMeter)} m)
                                  </span>
                                )}
                                <span style={{ fontSize: 12, fontWeight: 800, color: "#B45309", background: "#FEF3C7", padding: "4px 10px", borderRadius: 8 }}>
                                  Terpakai: {usedR.length} Roll ({formatMeterID(usedMeter)} m)
                                </span>
                              </div>
                              <div style={{ display: "flex", gap: 4, background: "#F1F5F9", padding: 3, borderRadius: 9 }}>
                                {(
                                  [
                                    ["all", `Semua (${allR.length})`],
                                    ["available", `Tersedia (${availR.length})`],
                                    ["booked", `Booked (${bookedR.length})`],
                                    ["used", `Terpakai (${usedR.length})`],
                                  ] as const
                                ).map(([key, label]) => (
                                  <button
                                    key={key}
                                    type="button"
                                    onClick={() => setRollModalFilter(key)}
                                    style={{
                                      border: "none",
                                      borderRadius: 7,
                                      padding: "5px 10px",
                                      fontSize: 11.5,
                                      fontWeight: 800,
                                      cursor: "pointer",
                                      background: rollModalFilter === key ? (key === "booked" ? "#6D28D9" : "#0F172A") : "transparent",
                                      color: rollModalFilter === key ? "#FFFFFF" : "#475569",
                                      transition: "all 0.15s",
                                    }}
                                  >
                                    {label}
                                  </button>
                                ))}
                              </div>
                            </div>

                            {/* SEARCH INPUT ROLL */}
                            <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                              <div style={{ flex: "1 1 260px", display: "flex", alignItems: "center", background: "#F8FAFC", border: "1.5px solid #CBD5E1", borderRadius: 10, padding: "0 12px", height: 38 }}>
                                <Search size={15} color="#64748B" style={{ marginRight: 8, flexShrink: 0 }} />
                                <input
                                  type="text"
                                  placeholder="Cari nomor roll (#12), panjang meter (144 / 110,2), atau kode PO..."
                                  value={rollModalSearch}
                                  onChange={(e) => setRollModalSearch(e.target.value)}
                                  style={{ border: "none", outline: "none", background: "transparent", width: "100%", fontSize: 13, color: "#0F172A", fontWeight: 600 }}
                                />
                                {rollModalSearch && (
                                  <button
                                    type="button"
                                    onClick={() => setRollModalSearch("")}
                                    style={{ background: "#E2E8F0", border: "none", borderRadius: "50%", width: 20, height: 20, display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer", color: "#475569", flexShrink: 0 }}
                                    title="Hapus pencarian"
                                  >
                                    <X size={12} />
                                  </button>
                                )}
                              </div>
                              {qRaw && (
                                <span style={{ fontSize: 12, fontWeight: 700, color: "#2563EB", background: "#EFF6FF", padding: "6px 10px", borderRadius: 8, whiteSpace: "nowrap" }}>
                                  Hasil: {visible.length} Roll ({formatMeterID(visibleMeter)} m)
                                </span>
                              )}
                            </div>
                          </div>

                          {/* SCROLLABLE AREA: COMPACT ROLL GRID */}
                          <div style={{ flex: 1, overflowY: "auto", padding: "16px 22px 22px" }}>
                          {visible.length === 0 ? (
                            <div style={{ textAlign: "center", padding: "36px 16px", background: "white", borderRadius: 14, border: "1px dashed #CBD5E1", color: "#64748B" }}>
                              <div style={{ fontSize: 14, fontWeight: 700 }}>Tidak ada roll yang cocok dengan &quot;{rollModalSearch}&quot;</div>
                              <button
                                type="button"
                                onClick={() => { setRollModalSearch(""); setRollModalFilter("all"); }}
                                style={{ marginTop: 10, background: "#EFF6FF", color: "#2563EB", border: "1px solid #BFDBFE", borderRadius: 8, padding: "6px 12px", fontSize: 12, fontWeight: 700, cursor: "pointer" }}
                              >
                                Tampilkan Semua Roll
                              </button>
                            </div>
                          ) : (
                            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(136px, 1fr))", gap: 8 }}>
                              {visible.map(({ r, idx }) => {
                                const meter = typeof r === "object" ? (r.meter || 0) : (r || 0);
                                const isUsed = Boolean(r && typeof r === "object" && r.used === true);
                                const isBooked = Boolean(!isUsed && r && typeof r === "object" && r.booked === true);
                                const poCut = r && typeof r === "object" ? r.used_in_po_code : "";
                                const poBooked = r && typeof r === "object" ? r.booked_in_po_code : "";
                                const poBuy = r && typeof r === "object" ? r.po_uid : "";
                                return (
                                  <div
                                    key={r?.id || idx}
                                    title={
                                      isUsed
                                        ? `Roll #${idx + 1} (${meter} m) — Terpakai di ${poCut || "Pemotongan"}`
                                        : isBooked
                                          ? `Roll #${idx + 1} (${meter} m) — Dibooked Draft di ${poBooked || "Draft PO"}`
                                          : `Roll #${idx + 1} (${meter} m) — Tersedia${poBuy ? ` (${poBuy})` : ""}`
                                    }
                                    style={{
                                      background: isUsed ? "#FFFBEB" : isBooked ? "#F5F3FF" : "#FFFFFF",
                                      borderRadius: 10,
                                      border: isUsed ? "1px dashed #F59E0B" : isBooked ? "1.5px dashed #8B5CF6" : "1px solid #E2E8F0",
                                      padding: "7px 10px",
                                      display: "flex",
                                      flexDirection: "column",
                                      gap: 3,
                                      boxShadow: isUsed || isBooked ? "none" : "0 1px 2px rgba(15,23,42,0.03)",
                                    }}
                                  >
                                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6 }}>
                                      <span style={{ fontSize: 11, fontWeight: 800, color: isUsed ? "#B45309" : isBooked ? "#6D28D9" : "#64748B", flexShrink: 0 }}>
                                        #{idx + 1}
                                      </span>
                                      <span
                                        style={{
                                          fontSize: 14,
                                          fontWeight: 900,
                                          color: isUsed ? "#94A3B8" : isBooked ? "#5B21B6" : "#0F172A",
                                          textDecoration: isUsed ? "line-through" : "none",
                                          flex: 1,
                                          textAlign: "left",
                                        }}
                                      >
                                        {formatMeterID(meter)}
                                        <span style={{ fontSize: 11, fontWeight: 600, color: "#94A3B8", marginLeft: 2 }}>m</span>
                                      </span>
                                      {isUsed ? (
                                        <span style={{ fontSize: 9, fontWeight: 900, color: "#B45309", background: "#FEF3C7", padding: "1px 5px", borderRadius: 4, flexShrink: 0 }}>
                                          HABIS
                                        </span>
                                      ) : isBooked ? (
                                        <span style={{ fontSize: 9, fontWeight: 900, color: "#6D28D9", background: "#EDE9FE", padding: "1px 5px", borderRadius: 4, flexShrink: 0 }}>
                                          BOOKED
                                        </span>
                                      ) : (
                                        <span style={{ width: 7, height: 7, borderRadius: "50%", background: "#10B981", flexShrink: 0 }} />
                                      )}
                                    </div>
                                    {(isUsed || isBooked || poBuy) && (
                                      <div style={{ fontSize: 10, fontWeight: 700, color: isUsed ? "#B45309" : isBooked ? "#6D28D9" : "#64748B", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                                        {isUsed ? `✓ ${poCut || "Sudah Dipotong"}` : isBooked ? `📌 ${poBooked || "Draft"} (Draft)` : poBuy}
                                      </div>
                                    )}
                                  </div>
                                );
                              })}
                            </div>
                          )}
                          </div>
                        </>
                      );
                    })()
                  )}
                </div>
              </div>
            </div>
          )}

          {/* BANNER DRAFT PEMBELIAN TERSIMPAN */}
          {pembelianDrafts.length > 0 && !showBeli && (
            <div style={{ marginBottom: 18, padding: "14px 18px", borderRadius: 14, background: "#FFFBEB", border: "1.5px solid #FDE68A", display: "flex", flexDirection: "column", gap: 10 }}>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 8 }}>
                <div style={{ fontSize: 13, fontWeight: 800, color: "#92400E", display: "flex", alignItems: "center", gap: 7 }}>
                  <AlertCircle size={16} color="#D97706" />
                  <span>Draft Pembelian Kain Belum Selesai ({pembelianDrafts.length}) — belum masuk stok &amp; Buku Hutang</span>
                </div>
              </div>
              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                {pembelianDrafts.map((d) => (
                  <div
                    key={d.id}
                    style={{ background: "#FFFFFF", border: "1px solid #FDE68A", borderRadius: 10, padding: "10px 14px", display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10 }}
                  >
                    <div>
                      <div style={{ fontSize: 13, fontWeight: 800, color: "#0F172A" }}>
                        {d.summaryKain} <span style={{ fontWeight: 600, color: "#64748B" }}>· {d.supplier_nama}</span>
                      </div>
                      <div style={{ fontSize: 11.5, color: "#475569", marginTop: 2 }}>
                        <strong>{d.totalRoll} Roll</strong> ({formatMeterID(d.totalMeter)} m) · Est. <strong>Rp {Number(d.totalRp || 0).toLocaleString("id-ID")}</strong>
                        {d.savedAt && ` · Disimpan ${new Date(d.savedAt).toLocaleString("id-ID", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })}`}
                      </div>
                    </div>
                    <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                      <button
                        type="button"
                        onClick={() => handleResumeBeliDraft(d)}
                        style={{ padding: "6px 13px", borderRadius: 8, border: "none", background: "#2563EB", color: "#FFFFFF", fontSize: 12, fontWeight: 800, cursor: "pointer" }}
                      >
                        Lanjutkan Input Roll
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteBeliDraft(d.id)}
                        style={{ padding: "6px 10px", borderRadius: 8, border: "1px solid #FECACA", background: "#FEF2F2", color: "#DC2626", fontSize: 12, fontWeight: 700, cursor: "pointer" }}
                        title="Hapus draft ini"
                      >
                        Hapus
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* BANNER NOTIFIKASI PO BARU TERSIMPAN */}
          {lastSavedPo && !showBeli && (
            <div style={{ marginBottom: 18, padding: "12px 18px", borderRadius: 12, background: "#ECFDF5", border: "1px solid #A7F3D0", display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 10, color: "#065F46", fontSize: 13.5, fontWeight: 700 }}>
                <CheckCircle2 size={18} color="#059669" />
                <span>
                  PO <strong>{lastSavedPo.uid}</strong> (Rp {lastSavedPo.total.toLocaleString("id-ID")}) berhasil disimpan & disinkronkan ke stok gudang!
                </span>
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <Link href="/pembelian" className="btn btn-secondary" style={{ padding: "6px 12px", fontSize: 12, fontWeight: 700, background: "white", textDecoration: "none", display: "inline-flex", alignItems: "center", gap: 5 }}>
                  Lihat Riwayat PO <ArrowUpRight size={14} />
                </Link>
                <button type="button" onClick={() => setLastSavedPo(null)} style={{ background: "none", border: "none", cursor: "pointer", color: "#047857", padding: 4 }}>
                  <X size={16} />
                </button>
              </div>
            </div>
          )}

          {/* FORM PEMBELIAN KAIN MASUK */}
          {showBeli && (
            <div className="dk-po-card">
              <div className="dk-po-header">
                <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
                  <div style={{ width: 42, height: 42, borderRadius: 12, background: "rgba(255,255,255,0.14)", border: "1px solid rgba(255,255,255,0.2)", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                    <ShoppingCart size={20} color="#93C5FD" />
                  </div>
                  <div>
                    <h2 style={{ color: "#FFFFFF", margin: 0, fontSize: 17, fontWeight: 800, letterSpacing: "-0.01em" }}>
                      Form Pembelian Kain Baru (Barang Masuk)
                    </h2>
                    <div style={{ fontSize: 12.5, color: "#BFDBFE", marginTop: 2 }}>
                      Input roll satuan atau tempel daftar panjang roll sekaligus dari nota supplier.
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setShowBeli(false)}
                  style={{ background: "rgba(255,255,255,0.12)", border: "1px solid rgba(255,255,255,0.2)", width: 34, height: 34, borderRadius: "50%", cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", color: "#FFFFFF", flexShrink: 0 }}
                  title="Tutup Form"
                >
                  <X size={16} />
                </button>
              </div>

              <form onSubmit={handleOpenBeliSaveModal} noValidate style={{ padding: "clamp(16px, 2.2vw, 24px)" }}>
                {/* SECTION 1: METADATA PO */}
                <div className="dk-po-meta-grid">
                  <div>
                    <label className="dk-po-label">Tanggal PO / Masuk</label>
                    <input type="date" required className="dk-po-input" value={beliForm.tanggal} onChange={e => setBeliForm({...beliForm, tanggal: e.target.value})} />
                    <div style={{ fontSize: 11, color: "#64748B", marginTop: 4 }}>Acuan umur hutang (aging) di Buku Hutang.</div>
                  </div>
                  <div>
                    <label className="dk-po-label">Supplier *</label>
                    <select required className="dk-po-input" value={beliForm.supplier_id} onChange={e => setBeliForm({...beliForm, supplier_id: e.target.value})}>
                      <option value="">-- Pilih Supplier --</option>
                      {supplierList.map(s => <option key={s.id} value={s.id}>{s.nama_supplier}</option>)}
                    </select>
                  </div>
                  <div>
                    <label className="dk-po-label">Metode Pembayaran</label>
                    <select required className="dk-po-input" value={beliForm.metode_pembayaran} onChange={e => setBeliForm({...beliForm, metode_pembayaran: e.target.value})}>
                      <option value="Tempo">Tempo (Hutang)</option>
                      <option value="Cash">Cash / Lunas</option>
                      <option value="Transfer">Transfer Bank</option>
                    </select>
                  </div>
                  <div>
                    <label className="dk-po-label">Status Penerimaan</label>
                    <select required className="dk-po-input" value={beliForm.status} onChange={e => setBeliForm({...beliForm, status: e.target.value})}>
                      <option value="Diterima">Diterima (Langsung Masuk Gudang)</option>
                      <option value="Dikirim">Dalam Pengiriman</option>
                      <option value="PO">PO / Pesan</option>
                    </select>
                  </div>
                </div>

                {/* SECTION 2: DETAIL ITEM KAIN */}
                <div style={{ marginBottom: 18 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10, flexWrap: "wrap", gap: 8 }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                      <span style={{ fontSize: 13, fontWeight: 800, color: "#0F172A" }}>Detail Item Kain</span>
                      <span style={{ fontSize: 11.5, fontWeight: 800, background: "#EFF6FF", color: "#2563EB", padding: "2px 9px", borderRadius: 999 }}>
                        {beliForm.items.length} Item
                      </span>
                    </div>
                    <span style={{ fontSize: 11.5, color: "#64748B" }}>Pilih cepat dari katalog atau ketik kain baru langsung</span>
                  </div>

                  {beliForm.items.map((item, idx) => (
                    <div key={idx} className="dk-po-item-card">
                      {/* TOP BAR ITEM CARD */}
                      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, marginBottom: 14, paddingBottom: 12, borderBottom: "1px solid #F1F5F9", flexWrap: "wrap" }}>
                        <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", flex: 1 }}>
                          <span style={{ fontSize: 11, fontWeight: 800, color: "#1E40AF", background: "#DBEAFE", padding: "4px 10px", borderRadius: 8, letterSpacing: "0.03em" }}>
                            ITEM #{idx + 1}
                          </span>
                          {data.length > 0 && (
                            <select
                              className="dk-po-input"
                              style={{ width: "auto", minWidth: 220, maxWidth: "100%", height: 34, fontSize: 12.5, background: "#F8FAFC", borderRadius: 8, flex: "0 1 340px" }}
                              value=""
                              onChange={(e) => handleSelectCatalogKain(idx, e.target.value)}
                            >
                              <option value="">⚡ Pilih Cepat dari Katalog Kain...</option>
                              {data.map((k) => (
                                <option key={k.id} value={k.id}>
                                  {k.nama_kain} — {k.warna || "Tanpa Warna"} (Stok {formatMeterID(k.stok_meter)} m · Rp {Number(k.harga_beli || 0).toLocaleString("id-ID")}/m)
                                </option>
                              ))}
                            </select>
                          )}
                        </div>
                        {beliForm.items.length > 1 && (
                          <button
                            type="button"
                            style={{ background: "#FEF2F2", border: "1px solid #FECACA", borderRadius: 8, padding: "5px 10px", cursor: "pointer", color: "#DC2626", fontSize: 12, fontWeight: 700, display: "inline-flex", alignItems: "center", gap: 5 }}
                            onClick={() => setBeliForm({ ...beliForm, items: beliForm.items.filter((_, i) => i !== idx) })}
                          >
                            <Trash2 size={13} /> Hapus
                          </button>
                        )}
                      </div>

                      {/* MAIN INPUTS GRID */}
                      <div className="dk-po-item-grid">
                        <div>
                          <label className="dk-po-label">Nama Kain *</label>
                          <input required className="dk-po-input" placeholder="Contoh: MK 1297 MTH" value={item.nama_kain} onChange={e => handleBeliItemChange(idx, "nama_kain", e.target.value)} />
                        </div>
                        <div>
                          <label className="dk-po-label">Warna</label>
                          <input className="dk-po-input" placeholder="Contoh: GREY" value={item.warna} onChange={e => handleBeliItemChange(idx, "warna", e.target.value)} />
                        </div>
                        <div>
                          <label className="dk-po-label">Jml Roll</label>
                          <input type="number" min="0" max="200" className="dk-po-input" style={{ textAlign: "center" }} placeholder="0" value={item.roll} onChange={e => handleBeliItemChange(idx, "roll", e.target.value)} />
                        </div>
                        <div>
                          <label className="dk-po-label">Total (m) *</label>
                          <input
                            type="text"
                            inputMode="decimal"
                            readOnly={item.roll_details.length > 0}
                            className="dk-po-input"
                            style={{ background: item.roll_details.length > 0 ? "#F1F5F9" : "#FFFFFF", fontWeight: 800, color: "#1D4ED8", textAlign: "right" }}
                            placeholder="0"
                            value={item.meter}
                            onChange={e => handleBeliItemChange(idx, "meter", e.target.value)}
                          />
                        </div>
                        <div>
                          <label className="dk-po-label">Harga/m (Rp) *</label>
                          <div style={{ position: "relative" }}>
                            <span style={{ position: "absolute", left: 12, top: "50%", transform: "translateY(-50%)", fontSize: 12, fontWeight: 700, color: "#64748B", pointerEvents: "none" }}>Rp</span>
                            <input
                              type="text"
                              inputMode="numeric"
                              required
                              className="dk-po-input"
                              style={{ paddingLeft: 34, fontWeight: 800 }}
                              placeholder="17.500"
                              value={formatRupiahInput(item.harga_meter)}
                              onChange={e => handleBeliItemChange(idx, "harga_meter", e.target.value)}
                            />
                          </div>
                        </div>
                        <div>
                          <label className="dk-po-label">Subtotal</label>
                          <div style={{ height: 42, padding: "0 12px", background: "#F8FAFC", borderRadius: 10, fontWeight: 900, fontSize: 14, display: "flex", alignItems: "center", justifyContent: "flex-end", border: "1.5px solid #E2E8F0", color: "#0F172A", whiteSpace: "nowrap" }}>
                            Rp {Math.round(Number(item.subtotal) || 0).toLocaleString("id-ID")}
                          </div>
                        </div>
                      </div>

                      {/* INPUT PINTAR BATCH ROLL */}
                      <div style={{ marginTop: 14, padding: "12px 14px", background: "linear-gradient(135deg, #F0F9FF 0%, #EFF6FF 100%)", borderRadius: 12, border: "1px solid #BAE6FD" }}>
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8, flexWrap: "wrap", gap: 6 }}>
                          <span style={{ fontSize: 12, fontWeight: 800, color: "#0369A1", display: "inline-flex", alignItems: "center", gap: 6 }}>
                            <Sparkles size={14} /> Input Cepat Roll Sekaligus
                          </span>
                          <span style={{ fontSize: 11, color: "#0284C7", fontWeight: 600 }}>
                            Otomatis pisah desimal (<code>130,8</code>) vs pemisah roll (<code>, </code>)
                          </span>
                        </div>
                        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                          <input
                            type="text"
                            className="dk-po-input"
                            style={{ flex: "1 1 240px", height: 38, fontSize: 13, borderColor: "#93C5FD" }}
                            placeholder="Contoh: 120, 130,8, 110,2, 95,5 (tekan Enter)"
                            value={item.roll_batch_text || ""}
                            onChange={(e) => handleBeliItemChange(idx, "roll_batch_text", e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") {
                                e.preventDefault();
                                handleApplyBatchRolls(idx, item.roll_details.length > 0 ? "append" : "replace");
                              }
                            }}
                          />
                          <button
                            type="button"
                            className="btn btn-primary"
                            disabled={item.roll_details.length > 0}
                            title={
                              item.roll_details.length > 0
                                ? "Dinonaktifkan agar daftar roll yang sudah diinput tidak terhapus. Gunakan '+ Tambah ke Daftar' atau klik 'Kosongkan' terlebih dahulu."
                                : "Terapkan daftar panjang roll"
                            }
                            style={{
                              height: 38,
                              padding: "0 16px",
                              fontSize: 12.5,
                              borderRadius: 10,
                              fontWeight: 700,
                              whiteSpace: "nowrap",
                              opacity: item.roll_details.length > 0 ? 0.45 : 1,
                              cursor: item.roll_details.length > 0 ? "not-allowed" : "pointer",
                              background: item.roll_details.length > 0 ? "#94A3B8" : undefined,
                              borderColor: item.roll_details.length > 0 ? "#94A3B8" : undefined,
                            }}
                            onClick={() => {
                              if (item.roll_details.length > 0) return;
                              handleApplyBatchRolls(idx, "replace");
                            }}
                          >
                            Terapkan Roll
                          </button>
                          {item.roll_details.length > 0 && (
                            <button
                              type="button"
                              className="btn btn-primary"
                              style={{ height: 38, padding: "0 16px", fontSize: 12.5, borderRadius: 10, fontWeight: 800, whiteSpace: "nowrap" }}
                              onClick={() => handleApplyBatchRolls(idx, "append")}
                            >
                              + Tambah ke Daftar
                            </button>
                          )}
                        </div>
                      </div>

                      {/* CHIPS RINCIAN ROLL */}
                      {item.roll_details.length > 0 && (
                        <div style={{ marginTop: 12, paddingTop: 12, borderTop: "1px dashed #E2E8F0" }}>
                          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10, flexWrap: "wrap", gap: 8 }}>
                            <span style={{ fontSize: 12, fontWeight: 700, color: "#334155" }}>
                              Rincian Roll: <strong style={{ color: "#0F172A" }}>{item.roll_details.length} Roll</strong> · Total <strong style={{ color: "#2563EB" }}>{formatMeterID(item.meter)} m</strong>
                            </span>
                            <div style={{ display: "flex", gap: 6 }}>
                              <button
                                type="button"
                                onClick={() => handleAddSingleRoll(idx)}
                                style={{ background: "#EFF6FF", border: "1px solid #BFDBFE", borderRadius: 8, padding: "4px 10px", fontSize: 11.5, fontWeight: 700, cursor: "pointer", color: "#2563EB" }}
                              >
                                +1 Roll
                              </button>
                              <button
                                type="button"
                                onClick={() => handleBeliItemChange(idx, "roll", "0")}
                                style={{ background: "#FEF2F2", border: "1px solid #FECACA", borderRadius: 8, padding: "4px 10px", fontSize: 11.5, fontWeight: 700, cursor: "pointer", color: "#DC2626" }}
                              >
                                Kosongkan
                              </button>
                            </div>
                          </div>
                          <div className="dk-po-roll-grid">
                            {item.roll_details.map((rd, rIdx) => {
                              const parsedVal = Number(String(rd ?? "").trim().replace(",", "."));
                              const isInvalid = !Number.isFinite(parsedVal) || parsedVal <= 0;
                              return (
                                <div
                                  key={rIdx}
                                  style={{
                                    display: "flex",
                                    alignItems: "center",
                                    background: isInvalid ? "#FEF2F2" : "#F8FAFC",
                                    border: isInvalid ? "1.5px solid #FCA5A5" : "1px solid #E2E8F0",
                                    borderRadius: 10,
                                    padding: "5px 8px",
                                    gap: 4,
                                  }}
                                >
                                  <span style={{ fontSize: 10.5, fontWeight: 800, color: isInvalid ? "#DC2626" : "#64748B", background: isInvalid ? "#FEE2E2" : "#E2E8F0", borderRadius: 6, padding: "2px 5px", flexShrink: 0 }}>
                                    #{rIdx + 1}
                                  </span>
                                  <input
                                    type="text"
                                    inputMode="decimal"
                                    placeholder="0"
                                    value={rd}
                                    onChange={(e) => handleRollDetailChange(idx, rIdx, e.target.value)}
                                    style={{ border: "none", outline: "none", width: "100%", minWidth: 0, fontSize: 13.5, fontWeight: 800, color: "#0F172A", background: "transparent", textAlign: "right" }}
                                    required
                                  />
                                  <span style={{ fontSize: 11, color: "#94A3B8", fontWeight: 600 }}>m</span>
                                  <button
                                    type="button"
                                    onClick={() => handleRemoveRollDetail(idx, rIdx)}
                                    style={{ background: "none", border: "none", cursor: "pointer", color: "#94A3B8", padding: 2, display: "flex", alignItems: "center" }}
                                    title="Hapus roll ini"
                                  >
                                    <X size={13} />
                                  </button>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </div>
                  ))}

                  <button
                    type="button"
                    className="btn btn-secondary"
                    style={{ background: "#FFFFFF", border: "1.5px dashed #94A3B8", borderRadius: 12, padding: "9px 16px", fontWeight: 700, fontSize: 13, color: "#334155", display: "inline-flex", alignItems: "center", gap: 6 }}
                    onClick={() => setBeliForm({ ...beliForm, items: [...beliForm.items, { nama_kain: "", warna: "", roll: "", meter: "", harga_meter: "", subtotal: 0, roll_details: [], roll_batch_text: "" }] })}
                  >
                    <Plus size={15} /> Tambah Item Kain
                  </button>
                </div>

                {/* SECTION 3: RINGKASAN DAMPAK OTOMATIS */}
                {(() => {
                  const supName = supplierList.find((s) => String(s.id) === String(beliForm.supplier_id))?.nama_supplier || "Supplier terpilih";
                  const isReceived = beliForm.status === "Diterima";
                  const isTempo = beliForm.metode_pembayaran === "Tempo";
                  return (
                    <div className="dk-po-impact-grid">
                      <div style={{ display: "flex", alignItems: "flex-start", gap: 10, padding: "12px 14px", borderRadius: 12, background: isReceived ? "#ECFDF5" : "#FFFBEB", border: `1px solid ${isReceived ? "#A7F3D0" : "#FDE68A"}`, color: isReceived ? "#065F46" : "#92400E", fontSize: 12.5 }}>
                        <CheckCircle2 size={17} style={{ flexShrink: 0, marginTop: 1 }} />
                        <div>
                          <div style={{ fontWeight: 800, marginBottom: 2 }}>Dampak Gudang Kain</div>
                          {isReceived
                            ? `+${totalRollBeli} Roll (${formatMeterID(totalMeterBeli)} m) akan langsung masuk ke Katalog Kain.`
                            : `Status "${beliForm.status}" — stok masuk gudang saat diubah ke Diterima di Riwayat PO.`}
                        </div>
                      </div>
                      <div style={{ display: "flex", alignItems: "flex-start", gap: 10, padding: "12px 14px", borderRadius: 12, background: isTempo ? "#EFF6FF" : "#ECFDF5", border: `1px solid ${isTempo ? "#BFDBFE" : "#A7F3D0"}`, color: isTempo ? "#1E40AF" : "#065F46", fontSize: 12.5 }}>
                        <AlertCircle size={17} style={{ flexShrink: 0, marginTop: 1 }} />
                        <div>
                          <div style={{ fontWeight: 800, marginBottom: 2 }}>Dampak Buku Hutang</div>
                          {isTempo
                            ? `Tagihan Rp ${totalBeli.toLocaleString("id-ID")} otomatis dicatat ke Hutang ${supName}.`
                            : `Pembayaran ${beliForm.metode_pembayaran} (Lunas) — tidak menambah saldo Buku Hutang.`}
                        </div>
                      </div>
                    </div>
                  );
                })()}

                {/* SECTION 4: FOOTER CHECKOUT BAR */}
                <div className="dk-po-footer">
                  <div style={{ flex: "1 1 280px" }}>
                    <label className="dk-po-label" style={{ marginBottom: 4 }}>Catatan Tambahan (Opsional)</label>
                    <input
                      className="dk-po-input"
                      placeholder="Contoh: No Surat Jalan SJ-012 / Jatuh Tempo 30 Hari..."
                      value={beliForm.catatan}
                      onChange={e => setBeliForm({...beliForm, catatan: e.target.value})}
                    />
                  </div>
                  <div style={{ display: "flex", alignItems: "center", gap: 20, flexWrap: "wrap", justifyContent: "flex-end" }}>
                    <div style={{ textAlign: "right" }}>
                      <div style={{ fontSize: 11.5, color: "#475569", fontWeight: 700 }}>
                        {totalRollBeli} Roll · {formatMeterID(totalMeterBeli)} Meter
                      </div>
                      <div style={{ fontSize: 23, fontWeight: 900, color: "#0F172A", lineHeight: 1.15 }}>
                        Rp {totalBeli.toLocaleString("id-ID")}
                      </div>
                    </div>
                    <div className="dk-po-footer-actions" style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
                      <button
                        type="button"
                        className="btn btn-secondary"
                        style={{ height: 44, padding: "0 18px", borderRadius: 12, fontWeight: 700, background: "#FFFFFF" }}
                        onClick={() => setShowBeli(false)}
                        disabled={isSubmittingBeli}
                      >
                        Batal
                      </button>
                      <button
                        type="submit"
                        className="btn btn-primary"
                        disabled={isSubmittingBeli}
                        style={{ height: 44, padding: "0 24px", borderRadius: 12, fontSize: 14.5, fontWeight: 800, background: "linear-gradient(135deg, #2563EB 0%, #1D4ED8 100%)", boxShadow: "0 6px 16px rgba(37, 99, 235, 0.28)", opacity: isSubmittingBeli ? 0.7 : 1, cursor: isSubmittingBeli ? "not-allowed" : "pointer", display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 8 }}
                      >
                        <Save size={17} /> {isSubmittingBeli ? "Menyimpan..." : "Simpan"}
                      </button>
                    </div>
                  </div>
                </div>
              </form>
            </div>
          )}

          {/* MODAL KONFIRMASI 2-TAHAP SIMPAN PEMBELIAN KAIN */}
          {beliConfirmModal && (() => {
            const supName = supplierList.find((s) => String(s.id) === String(beliForm.supplier_id))?.nama_supplier || "Belum dipilih";
            const isDraftMode = beliConfirmModal.mode === "draft";
            return (
              <div
                style={{ position: "fixed", inset: 0, background: "rgba(15, 23, 42, 0.72)", backdropFilter: "blur(4px)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 10000, padding: 16 }}
                onClick={() => !isSubmittingBeli && setBeliConfirmModal(null)}
              >
                <div
                  style={{ background: "#FFFFFF", width: "100%", maxWidth: 560, borderRadius: 20, overflow: "hidden", boxShadow: "0 25px 60px rgba(0,0,0,0.3)" }}
                  onClick={(e) => e.stopPropagation()}
                >
                  <div style={{ padding: "18px 22px", background: beliConfirmModal.step === "confirm" ? (isDraftMode ? "linear-gradient(135deg, #B45309, #D97706)" : "linear-gradient(135deg, #047857, #059669)") : "linear-gradient(135deg, #0F172A, #1E3A8A)", color: "white", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                    <div>
                      <h3 style={{ margin: 0, fontSize: 16.5, fontWeight: 900 }}>
                        {beliConfirmModal.step === "choose"
                          ? "Pilih Metode Penyimpanan Pembelian Kain"
                          : isDraftMode
                            ? "Konfirmasi Simpan sebagai Draft"
                            : "Konfirmasi Simpan Data Permanen"}
                      </h3>
                      <div style={{ fontSize: 12, color: "rgba(255,255,255,0.82)", marginTop: 2 }}>
                        {beliConfirmModal.step === "choose"
                          ? "Periksa detail di bawah sebelum menentukan apakah disimpan sebagai Draft atau Permanen."
                          : "Pastikan seluruh data di bawah sudah benar sebelum melanjutkan."}
                      </div>
                    </div>
                    <button type="button" onClick={() => !isSubmittingBeli && setBeliConfirmModal(null)} style={{ background: "rgba(255,255,255,0.15)", border: "none", width: 32, height: 32, borderRadius: "50%", color: "white", cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center" }}>
                      <X size={16} />
                    </button>
                  </div>

                  <div style={{ padding: "18px 22px", display: "flex", flexDirection: "column", gap: 14, maxHeight: "75vh", overflowY: "auto" }}>
                    {/* RINGKASAN DETAIL LENGKAP */}
                    <div style={{ background: "#F8FAFC", border: "1px solid #E2E8F0", borderRadius: 12, padding: "12px 14px", fontSize: 12.5 }}>
                      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, marginBottom: 10 }}>
                        <div><span style={{ color: "#64748B" }}>Tanggal PO:</span> <strong style={{ color: "#0F172A" }}>{beliForm.tanggal}</strong></div>
                        <div><span style={{ color: "#64748B" }}>Supplier:</span> <strong style={{ color: "#0F172A" }}>{supName}</strong></div>
                        <div><span style={{ color: "#64748B" }}>Pembayaran:</span> <strong style={{ color: "#0F172A" }}>{beliForm.metode_pembayaran}</strong></div>
                        <div><span style={{ color: "#64748B" }}>Penerimaan:</span> <strong style={{ color: "#0F172A" }}>{beliForm.status}</strong></div>
                      </div>
                      <div style={{ borderTop: "1px dashed #CBD5E1", paddingTop: 8, display: "flex", flexDirection: "column", gap: 5 }}>
                        {beliForm.items.map((it, i) => (
                          <div key={i} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                            <div>
                              <strong style={{ color: "#0F172A" }}>{it.nama_kain || "(Nama kain kosong)"}</strong>
                              {it.warna ? <span style={{ color: "#64748B" }}> ({it.warna})</span> : null}
                              <span style={{ color: "#475569" }}> · {it.roll_details.length || it.roll || 0} Roll · {formatMeterID(it.meter)} m</span>
                            </div>
                            <strong style={{ color: "#1D4ED8", whiteSpace: "nowrap" }}>Rp {Math.round(Number(it.subtotal) || 0).toLocaleString("id-ID")}</strong>
                          </div>
                        ))}
                      </div>
                      <div style={{ borderTop: "1px solid #CBD5E1", marginTop: 8, paddingTop: 8, display: "flex", justifyContent: "space-between", alignItems: "center", fontWeight: 900, fontSize: 14 }}>
                        <span>Total ({totalRollBeli} Roll · {formatMeterID(totalMeterBeli)} m)</span>
                        <span style={{ color: "#1D4ED8" }}>Rp {totalBeli.toLocaleString("id-ID")}</span>
                      </div>
                    </div>

                    {beliConfirmModal.step === "choose" ? (
                      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
                        <button
                          type="button"
                          onClick={() => setBeliConfirmModal({ step: "confirm", mode: "draft" })}
                          style={{ textAlign: "left", padding: "14px 16px", borderRadius: 12, border: "1.5px solid #FCD34D", background: "#FFFBEB", cursor: "pointer", display: "flex", flexDirection: "column", gap: 4 }}
                        >
                          <div style={{ fontSize: 14, fontWeight: 900, color: "#B45309" }}>📝 Simpan sebagai Draft</div>
                          <div style={{ fontSize: 11.5, color: "#92400E", lineHeight: 1.4 }}>
                            Belum masuk stok gudang &amp; belum menambah Buku Hutang. Bisa dilanjutkan input roll kapan saja.
                          </div>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            if (!validateBeliFinal()) return;
                            setBeliConfirmModal({ step: "confirm", mode: "final" });
                          }}
                          style={{ textAlign: "left", padding: "14px 16px", borderRadius: 12, border: "1.5px solid #93C5FD", background: "#EFF6FF", cursor: "pointer", display: "flex", flexDirection: "column", gap: 4 }}
                        >
                          <div style={{ fontSize: 14, fontWeight: 900, color: "#1D4ED8" }}>✅ Simpan Data Permanen</div>
                          <div style={{ fontSize: 11.5, color: "#1E40AF", lineHeight: 1.4 }}>
                            Stok roll langsung masuk Katalog Kain &amp; tagihan otomatis dicatat ke Buku Hutang Supplier.
                          </div>
                        </button>
                      </div>
                    ) : (
                      <>
                        <div style={{ padding: "12px 14px", borderRadius: 10, background: isDraftMode ? "#FFFBEB" : "#ECFDF5", border: `1px solid ${isDraftMode ? "#FDE68A" : "#A7F3D0"}`, color: isDraftMode ? "#92400E" : "#065F46", fontSize: 12.5, lineHeight: 1.5 }}>
                          {isDraftMode
                            ? `Data pembelian (${totalRollBeli} Roll · ${formatMeterID(totalMeterBeli)} m) akan disimpan sementara sebagai Draft. Stok gudang & Buku Hutang belum berubah.`
                            : `Data pembelian (${totalRollBeli} Roll · ${formatMeterID(totalMeterBeli)} m · Rp ${totalBeli.toLocaleString("id-ID")}) akan disimpan PERMANEN ke sistem, menambah stok gudang, dan mencatat hutang ke ${supName}.`}
                        </div>
                        <div style={{ display: "flex", justifyContent: "flex-end", gap: 10 }}>
                          <button
                            type="button"
                            disabled={isSubmittingBeli}
                            onClick={() => setBeliConfirmModal({ step: "choose" })}
                            style={{ padding: "10px 18px", borderRadius: 10, border: "1px solid #CBD5E1", background: "#FFFFFF", color: "#475569", fontSize: 13, fontWeight: 700, cursor: "pointer" }}
                          >
                            Tidak (Kembali)
                          </button>
                          <button
                            type="button"
                            disabled={isSubmittingBeli}
                            onClick={() => {
                              if (isDraftMode) {
                                handleSaveBeliDraft();
                                setBeliConfirmModal(null);
                              } else {
                                executeSubmitBeliFinal();
                              }
                            }}
                            style={{ padding: "10px 22px", borderRadius: 10, border: "none", background: isDraftMode ? "#D97706" : "#059669", color: "#FFFFFF", fontSize: 13, fontWeight: 800, cursor: isSubmittingBeli ? "not-allowed" : "pointer", opacity: isSubmittingBeli ? 0.7 : 1 }}
                          >
                            {isSubmittingBeli ? "Memproses..." : "Ya, Lanjutkan"}
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                </div>
              </div>
            );
          })()}

          {/* FORM MASTER MANUAL KAIN */}
          {showForm && (
            <div className="card" style={{ marginBottom: 24 }}>
              <div className="card-header" style={{ display: "flex", justifyContent: "space-between" }}>
                <h2 className="card-title">{form.id ? "Edit Katalog Kain" : "Tambah Katalog Master Kain (Tanpa Stok)"}</h2>
                <button className="btn btn-secondary" onClick={() => setShowForm(false)} style={{ padding: 8 }}><X size={18} /></button>
              </div>
              <form onSubmit={handleSave} style={{ padding: 24 }}>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 16 }}>
                  <div>
                    <label className="label">Nama Kain</label>
                    <input required className="form-control" value={form.nama_kain || ""} onChange={e => setForm({...form, nama_kain: e.target.value})} placeholder="Contoh: Denim 12oz Hitam" />
                  </div>
                  <div>
                    <label className="label">Warna / Kode</label>
                    <input className="form-control" value={form.warna || ""} onChange={e => setForm({...form, warna: e.target.value})} placeholder="Contoh: Hitam Pekat" />
                  </div>
                  <div>
                    <label className="label">Harga Beli Standar (Rp/Meter)</label>
                    <div style={{ position: "relative" }}>
                      <span style={{ position: "absolute", left: 10, top: "50%", transform: "translateY(-50%)", fontSize: 12, fontWeight: 700, color: "#64748B", pointerEvents: "none" }}>Rp</span>
                      <input
                        type="text"
                        inputMode="numeric"
                        className="form-control"
                        style={{ paddingLeft: 32, fontWeight: 700 }}
                        value={formatRupiahInput(form.harga_beli)}
                        onChange={e => {
                          const d = parseRupiahInput(e.target.value);
                          setForm({ ...form, harga_beli: d > 0 ? String(d) : "" });
                        }}
                        placeholder="Sebagai referensi saat form PO"
                      />
                    </div>
                  </div>
                </div>
                <div style={{ marginTop: 24, display: "flex", justifyContent: "flex-end" }}>
                  <button type="submit" className="btn btn-primary"><Save size={18} /> Simpan Data</button>
                </div>
              </form>
            </div>
          )}

          {/* SEARCH & TOOLBAR KATALOG KAIN */}
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 14, flexWrap: "wrap", gap: 12 }}>
            <div style={{ display: "flex", alignItems: "center", background: "white", padding: "7px 12px", borderRadius: 10, border: "1px solid #CBD5E1", width: 320, maxWidth: "100%" }}>
              <Search size={16} color="#94A3B8" style={{ marginRight: 8 }} />
              <input
                type="text"
                placeholder="Cari nama kain atau warna..."
                value={searchKain}
                onChange={e => setSearchKain(e.target.value)}
                style={{ border: "none", outline: "none", width: "100%", fontSize: 13 }}
              />
              {searchKain && (
                <button type="button" onClick={() => setSearchKain("")} style={{ background: "none", border: "none", cursor: "pointer", color: "#94A3B8" }}>
                  <X size={14} />
                </button>
              )}
            </div>
            <Link
              href="/pembelian"
              style={{ fontSize: 12.5, fontWeight: 700, color: "#2563EB", textDecoration: "none", display: "inline-flex", alignItems: "center", gap: 4 }}
            >
              Lihat Riwayat PO Pembelian <ArrowUpRight size={14} />
            </Link>
          </div>

          {/* TABEL MASTER KAIN */}
          <div className="card" style={{ borderRadius: 16, overflow: "hidden" }}>
            <div className="dk-table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Nama Kain</th>
                  <th>Warna / Keterangan</th>
                  <th>Stok Saat Ini (Meter)</th>
                  <th>Harga Rata-Rata (Rp/m)</th>
                  <th style={{ width: 180, textAlign: "right" }}>Aksi</th>
                </tr>
              </thead>
              <tbody>
                {filteredKain.map(item => (
                  <tr key={item.id}>
                    <td style={{ fontWeight: 600, color: "#0F172A" }}>{item.nama_kain}</td>
                    <td>{item.warna || "-"}</td>
                    <td>
                      {(() => {
                        const allR = Array.isArray(item.rolls) ? item.rolls : [];
                        const availCount = allR.filter((r: any) => !r?.used && !r?.booked && Number(r?.meter || 0) > 0).length;
                        const bookedCount = allR.filter((r: any) => !r?.used && r?.booked === true).length;
                        const usedCount = allR.filter((r: any) => r?.used === true).length;
                        return (
                          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                            <div className={`badge ${item.stok_meter > 0 ? "success" : "danger"}`} style={{ fontSize: 14 }}>
                              {formatMeterID(item.stok_meter)} m
                            </div>
                            {allR.length > 0 && (
                              <span style={{ fontSize: 12, color: "#334155", fontWeight: 700 }}>
                                ({availCount} Roll Tersedia)
                              </span>
                            )}
                            {bookedCount > 0 && (
                              <span style={{ fontSize: 11, color: "#6D28D9", background: "#EDE9FE", border: "1px solid #C4B5FD", padding: "2px 7px", borderRadius: 999, fontWeight: 800 }}>
                                {bookedCount} Booked (Draft)
                              </span>
                            )}
                            {usedCount > 0 && (
                              <span style={{ fontSize: 11, color: "#B45309", background: "#FEF3C7", border: "1px solid #FDE68A", padding: "2px 7px", borderRadius: 999, fontWeight: 800 }}>
                                {usedCount} Terpakai
                              </span>
                            )}
                          </div>
                        );
                      })()}
                    </td>
                    <td>
                      <span style={{ color: "var(--text-secondary)", fontWeight: 600 }}>
                        Rp {Number(item.harga_beli || 0).toLocaleString("id-ID")}
                      </span>
                    </td>
                    <td style={{ textAlign: "right" }}>
                      <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
                        {Number(item.stok_meter) > 0 && (
                          <Link
                            href={`/cetak-ceklist-kain?kainId=${item.id}`}
                            className="btn btn-secondary"
                            style={{ padding: "6px 12px", background: "#ECFDF5", color: "#059669", border: "none", display: "inline-flex", alignItems: "center" }}
                            title="Cetak Form Ceklist Roll & Hasil Potong untuk kain ini (LQ-310)"
                          >
                            <Printer size={16} />
                          </Link>
                        )}
                        <button className="btn btn-secondary" onClick={() => { setRollModalFilter("all"); setRollModalSearch(""); setViewRolls(item); }} style={{ padding: "6px 12px", background: "#EFF6FF", color: "#3B82F6", border: "none" }} title="Lihat Detail Roll">
                          <Eye size={16} />
                        </button>
                        <button className="btn btn-secondary" onClick={() => openEdit(item)} style={{ padding: "6px 12px", border: "none" }}>
                          <Edit2 size={16} />
                        </button>
                        <button className="btn btn-danger" onClick={() => handleDelete(item.id)} style={{ padding: "6px 12px", border: "none" }}>
                          <Trash2 size={16} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
                {filteredKain.length === 0 && (
                  <tr>
                    <td colSpan={5} style={{ textAlign: "center", padding: 32, color: "var(--text-secondary)" }}>
                      {searchKain ? `Tidak ada kain yang cocok dengan "${searchKain}".` : "Belum ada data Kain di Gudang."}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
            </div>
          </div>
        </>
      )}

      {/* ========================================================
          TAB 2: BAHAN PENDUKUNG & AKSESORIS (BENANG, RESLETING, DLL)
         ======================================================== */}
      {activeTab === "pendukung" && (
        <>
          {/* SEARCH & CATEGORY FILTER */}
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 20, flexWrap: "wrap", gap: 12 }}>
            {/* Category Pills */}
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap", background: "white", padding: 4, borderRadius: 10, border: "1px solid #E2E8F0" }}>
              {["Semua", "Benang", "Resleting", "Kancing", "Rivet", "Label & Hangtag", "Lainnya"].map(kat => (
                <button
                  key={kat}
                  onClick={() => setKategoriFilter(kat)}
                  style={{
                    padding: "6px 14px",
                    borderRadius: 8,
                    border: "none",
                    fontSize: 13,
                    fontWeight: 700,
                    cursor: "pointer",
                    background: kategoriFilter === kat ? "#2563EB" : "transparent",
                    color: kategoriFilter === kat ? "white" : "#64748B",
                    transition: "all 0.15s"
                  }}
                >
                  {kat}
                </button>
              ))}
            </div>

            {/* Search Box */}
            <div style={{ display: "flex", alignItems: "center", background: "white", padding: "6px 12px", borderRadius: 8, border: "1px solid #CBD5E1", width: 280 }}>
              <Search size={16} color="#94A3B8" style={{ marginRight: 8 }} />
              <input
                type="text"
                placeholder="Cari benang, resleting, kancing..."
                value={searchPendukung}
                onChange={e => setSearchPendukung(e.target.value)}
                style={{ border: "none", outline: "none", width: "100%", fontSize: 13 }}
              />
              {searchPendukung && (
                <button onClick={() => setSearchPendukung("")} style={{ background: "none", border: "none", cursor: "pointer", color: "#94A3B8" }}>
                  <X size={14} />
                </button>
              )}
            </div>
          </div>

          {/* FORM MASTER ITEM PENDUKUNG (MODAL) */}
          {showFormPendukung && (
            <div style={{ position: "fixed", inset: 0, background: "rgba(15, 23, 42, 0.75)", backdropFilter: "blur(6px)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 9999, padding: "24px 16px" }}>
              <div style={{ background: "white", width: "95vw", maxWidth: 920, borderRadius: 20, overflow: "hidden", boxShadow: "0 25px 70px rgba(0,0,0,0.3)", display: "flex", flexDirection: "column", maxHeight: "92vh" }}>
                {/* MODAL HEADER */}
                <div style={{ padding: "22px 32px", borderBottom: "1px solid #E2E8F0", display: "flex", justifyContent: "space-between", alignItems: "center", background: "linear-gradient(135deg, #F8FAFC, #EFF6FF)" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
                    <div style={{ width: 44, height: 44, borderRadius: 12, background: "#DBEAFE", display: "flex", alignItems: "center", justifyContent: "center", color: "#2563EB", boxShadow: "0 2px 6px rgba(37,99,235,0.15)" }}>
                      <Package size={24} />
                    </div>
                    <div>
                      <h2 style={{ fontSize: 20, fontWeight: 900, color: "#0F172A", margin: 0 }}>
                        {formPendukung.id ? "Edit Item Pendukung & Aksesoris" : "Tambah Master Item Pendukung Baru"}
                      </h2>
                      <div style={{ fontSize: 13, color: "#64748B", marginTop: 3 }}>
                        Kelola spesifikasi benang, resleting, kancing, atau bahan pelengkap produksi
                      </div>
                    </div>
                  </div>
                  <button 
                    type="button" 
                    onClick={() => setShowFormPendukung(false)} 
                    style={{ background: "white", border: "1px solid #E2E8F0", width: 36, height: 36, borderRadius: "50%", cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", color: "#64748B", transition: "all 0.2s" }}
                    onMouseOver={e => e.currentTarget.style.background = "#F1F5F9"}
                    onMouseOut={e => e.currentTarget.style.background = "white"}
                  >
                    <X size={18} />
                  </button>
                </div>

                {/* MODAL FORM BODY */}
                <div style={{ overflowY: "auto", flex: 1, padding: "28px 32px" }}>
                  <form id="form-pendukung" onSubmit={handleSavePendukung}>
                    {/* SECTION 1: IDENTITAS ITEM & KATEGORI */}
                    <div style={{ background: "#F8FAFC", padding: "20px 24px", borderRadius: 14, border: "1px solid #E2E8F0", marginBottom: 20 }}>
                      <div style={{ fontSize: 13, fontWeight: 800, color: "#1E293B", textTransform: "uppercase", letterSpacing: 0.5, marginBottom: 16, display: "flex", alignItems: "center", gap: 6 }}>
                        <span style={{ width: 8, height: 8, borderRadius: "50%", background: "#2563EB" }}></span>
                        Informasi Utama Item
                      </div>
                      <div style={{ display: "grid", gridTemplateColumns: "1.8fr 1fr", gap: 20 }}>
                        <div>
                          <label className="label" style={{ fontWeight: 700, fontSize: 13, marginBottom: 6 }}>
                            Nama Item / Merk <span style={{ color: "#EF4444" }}>*</span>
                          </label>
                          <input 
                            required 
                            className="form-control" 
                            style={{ padding: "12px 16px", fontSize: 14, borderRadius: 10 }}
                            placeholder="Contoh: Benang Astra Jeans 20/2, Resleting YKK Metal Brass 5 Inch" 
                            value={formPendukung.nama} 
                            onChange={e => setFormPendukung({...formPendukung, nama: e.target.value})} 
                          />
                        </div>
                        <div>
                          <label className="label" style={{ fontWeight: 700, fontSize: 13, marginBottom: 6 }}>
                            Kategori Item <span style={{ color: "#EF4444" }}>*</span>
                          </label>
                          <select 
                            required 
                            className="form-control" 
                            style={{ padding: "12px 16px", fontSize: 14, borderRadius: 10 }}
                            value={formPendukung.kategori} 
                            onChange={e => setFormPendukung({...formPendukung, kategori: e.target.value})}
                          >
                            <option value="Benang">Benang</option>
                            <option value="Resleting">Resleting</option>
                            <option value="Kancing">Kancing</option>
                            <option value="Rivet">Rivet Saku</option>
                            <option value="Label & Hangtag">Label & Hangtag</option>
                            <option value="Lainnya">Lainnya / Bahan Pendukung</option>
                          </select>
                        </div>
                      </div>
                    </div>

                    {/* SECTION 2: SPESIFIKASI TEKNIS & SATUAN */}
                    <div style={{ background: "#F8FAFC", padding: "20px 24px", borderRadius: 14, border: "1px solid #E2E8F0", marginBottom: 20 }}>
                      <div style={{ fontSize: 13, fontWeight: 800, color: "#1E293B", textTransform: "uppercase", letterSpacing: 0.5, marginBottom: 16, display: "flex", alignItems: "center", gap: 6 }}>
                        <span style={{ width: 8, height: 8, borderRadius: "50%", background: "#0284C7" }}></span>
                        Spesifikasi Teknis & Satuan
                      </div>
                      <div style={{ display: "grid", gridTemplateColumns: "1.2fr 1.2fr 1fr", gap: 20 }}>
                        <div>
                          <label className="label" style={{ fontWeight: 700, fontSize: 13, marginBottom: 6 }}>
                            Tipe / Ukuran
                          </label>
                          <input 
                            className="form-control" 
                            style={{ padding: "12px 16px", fontSize: 14, borderRadius: 10 }}
                            placeholder="Contoh: 20/2, Gigi 5 Inci, 17mm" 
                            value={formPendukung.tipe} 
                            onChange={e => setFormPendukung({...formPendukung, tipe: e.target.value})} 
                          />
                        </div>
                        <div>
                          <label className="label" style={{ fontWeight: 700, fontSize: 13, marginBottom: 6 }}>
                            Warna / Finishing
                          </label>
                          <input 
                            className="form-control" 
                            style={{ padding: "12px 16px", fontSize: 14, borderRadius: 10 }}
                            placeholder="Contoh: Kuning Emas (Gold), Tembaga Bakar" 
                            value={formPendukung.warna} 
                            onChange={e => setFormPendukung({...formPendukung, warna: e.target.value})} 
                          />
                        </div>
                        <div>
                          <label className="label" style={{ fontWeight: 700, fontSize: 13, marginBottom: 6 }}>
                            Satuan Ukur <span style={{ color: "#EF4444" }}>*</span>
                          </label>
                          <select 
                            className="form-control" 
                            style={{ padding: "12px 16px", fontSize: 14, borderRadius: 10 }}
                            value={formPendukung.satuan} 
                            onChange={e => setFormPendukung({...formPendukung, satuan: e.target.value})}
                          >
                            <option value="Cones">Cones (Gulung)</option>
                            <option value="Pcs">Pcs (Biji/Buah)</option>
                            <option value="Lusin">Lusin (12 pcs)</option>
                            <option value="Gross">Gross (144 pcs)</option>
                            <option value="Roll">Roll</option>
                            <option value="Yard">Yard</option>
                            <option value="Meter">Meter</option>
                            <option value="Pack">Pack</option>
                          </select>
                        </div>
                      </div>
                    </div>

                    {/* SECTION 3: STOK & HARGA */}
                    <div style={{ background: "#F8FAFC", padding: "20px 24px", borderRadius: 14, border: "1px solid #E2E8F0", marginBottom: 20 }}>
                      <div style={{ fontSize: 13, fontWeight: 800, color: "#1E293B", textTransform: "uppercase", letterSpacing: 0.5, marginBottom: 16, display: "flex", alignItems: "center", gap: 6 }}>
                        <span style={{ width: 8, height: 8, borderRadius: "50%", background: "#059669" }}></span>
                        Stok Awal & Harga Beli
                      </div>
                      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 20 }}>
                        <div>
                          <label className="label" style={{ fontWeight: 700, fontSize: 13, marginBottom: 6 }}>
                            Stok Awal di Gudang ({formPendukung.satuan})
                          </label>
                          <input 
                            type="number" 
                            className="form-control" 
                            style={{ padding: "12px 16px", fontSize: 14, borderRadius: 10 }}
                            placeholder="0" 
                            value={formPendukung.stok} 
                            onChange={e => setFormPendukung({...formPendukung, stok: e.target.value})} 
                          />
                        </div>
                        <div>
                          <label className="label" style={{ fontWeight: 700, fontSize: 13, marginBottom: 6 }}>
                            Harga Beli Satuan Rata-Rata (Rp)
                          </label>
                          <input 
                            type="number" 
                            className="form-control" 
                            style={{ padding: "12px 16px", fontSize: 14, borderRadius: 10 }}
                            placeholder="Contoh: 28000" 
                            value={formPendukung.harga_beli} 
                            onChange={e => setFormPendukung({...formPendukung, harga_beli: e.target.value})} 
                          />
                        </div>
                      </div>
                    </div>

                    {/* SECTION 4: SUPPLIER & CATATAN */}
                    <div style={{ background: "#F8FAFC", padding: "20px 24px", borderRadius: 14, border: "1px solid #E2E8F0" }}>
                      <div style={{ fontSize: 13, fontWeight: 800, color: "#1E293B", textTransform: "uppercase", letterSpacing: 0.5, marginBottom: 16, display: "flex", alignItems: "center", gap: 6 }}>
                        <span style={{ width: 8, height: 8, borderRadius: "50%", background: "#9333EA" }}></span>
                        Pemasok (Supplier) & Catatan
                      </div>
                      <div style={{ display: "grid", gridTemplateColumns: "1fr 1.4fr", gap: 20 }}>
                        <div>
                          <label className="label" style={{ fontWeight: 700, fontSize: 13, marginBottom: 6 }}>
                            Supplier Langganan
                          </label>
                          <select 
                            className="form-control" 
                            style={{ padding: "12px 16px", fontSize: 14, borderRadius: 10 }}
                            value={formPendukung.supplier_id} 
                            onChange={e => setFormPendukung({...formPendukung, supplier_id: e.target.value})}
                          >
                            <option value="">-- Pilih Supplier --</option>
                            {supplierList.map(s => <option key={s.id} value={s.id}>{s.nama_supplier}</option>)}
                          </select>
                        </div>
                        <div>
                          <label className="label" style={{ fontWeight: 700, fontSize: 13, marginBottom: 6 }}>
                            Catatan Tambahan
                          </label>
                          <input 
                            className="form-control" 
                            style={{ padding: "12px 16px", fontSize: 14, borderRadius: 10 }}
                            placeholder="Contoh: khusus jahitan keliling saku depan, obras warna senada" 
                            value={formPendukung.catatan} 
                            onChange={e => setFormPendukung({...formPendukung, catatan: e.target.value})} 
                          />
                        </div>
                      </div>
                    </div>
                  </form>
                </div>

                {/* MODAL FOOTER */}
                <div style={{ padding: "20px 32px", borderTop: "1px solid #E2E8F0", background: "#F8FAFC", display: "flex", justifyContent: "flex-end", gap: 14 }}>
                  <button 
                    type="button" 
                    className="btn btn-secondary" 
                    style={{ padding: "12px 24px", fontSize: 15, borderRadius: 10 }}
                    onClick={() => setShowFormPendukung(false)}
                  >
                    Batal
                  </button>
                  <button 
                    type="submit" 
                    form="form-pendukung"
                    className="btn btn-primary"
                    style={{ padding: "12px 28px", fontSize: 15, borderRadius: 10, display: "flex", alignItems: "center", gap: 8, fontWeight: 800 }}
                  >
                    <Save size={18} /> Simpan Data Aksesoris
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* MODAL QUICK RESTOCK / PEMBELIAN DARI SUPPLIER */}
          {showRestockModal && restockTarget && (
            <div style={{ position: "fixed", inset: 0, background: "rgba(15, 23, 42, 0.75)", backdropFilter: "blur(6px)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 9999, padding: "24px 16px" }}>
              <div style={{ background: "white", width: "92vw", maxWidth: 660, borderRadius: 20, overflow: "hidden", boxShadow: "0 25px 70px rgba(0,0,0,0.3)", display: "flex", flexDirection: "column", maxHeight: "90vh" }}>
                {/* MODAL HEADER */}
                <div style={{ padding: "20px 28px", borderBottom: "1px solid #E2E8F0", display: "flex", justifyContent: "space-between", alignItems: "center", background: "#EFF6FF" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                    <div style={{ width: 42, height: 42, borderRadius: 10, background: "#DBEAFE", display: "flex", alignItems: "center", justifyContent: "center", color: "#2563EB" }}>
                      <ArrowUpRight size={22} />
                    </div>
                    <div>
                      <h2 style={{ fontSize: 18, fontWeight: 900, color: "#1E3A8A", margin: 0 }}>Restock Pembelian Masuk</h2>
                      <div style={{ fontSize: 13, color: "#64748B", marginTop: 2 }}>Tambah stok item pendukung dari supplier</div>
                    </div>
                  </div>
                  <button 
                    type="button"
                    onClick={() => setShowRestockModal(false)} 
                    style={{ background: "white", border: "1px solid #E2E8F0", width: 34, height: 34, borderRadius: "50%", cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", color: "#64748B" }}
                  >
                    <X size={16} />
                  </button>
                </div>

                {/* MODAL FORM BODY */}
                <form id="form-restock" onSubmit={handleQuickRestockSubmit} style={{ padding: "24px 28px", overflowY: "auto", flex: 1 }}>
                  <div style={{ background: "#F8FAFC", padding: "16px 20px", borderRadius: 12, border: "1px solid #E2E8F0", marginBottom: 20 }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                      <div>
                        <div style={{ fontSize: 16, fontWeight: 800, color: "#0F172A" }}>{restockTarget.nama}</div>
                        <div style={{ fontSize: 13, color: "#64748B", marginTop: 2 }}>
                          Tipe: {restockTarget.tipe || "-"} | Warna: {restockTarget.warna || "-"}
                        </div>
                      </div>
                      <div style={{ textAlign: "right", background: "#EFF6FF", padding: "8px 14px", borderRadius: 10, border: "1px solid #BFDBFE" }}>
                        <div style={{ fontSize: 11, color: "#1E40AF", fontWeight: 700, textTransform: "uppercase" }}>Stok Saat Ini</div>
                        <div style={{ fontSize: 20, fontWeight: 900, color: "#2563EB" }}>
                          {restockTarget.stok} <span style={{ fontSize: 13 }}>{restockTarget.satuan}</span>
                        </div>
                      </div>
                    </div>
                  </div>

                  <div style={{ display: "grid", gridTemplateColumns: "1.2fr 1fr", gap: 18, marginBottom: 18 }}>
                    <div>
                      <label className="label" style={{ fontWeight: 700, fontSize: 13, marginBottom: 6 }}>
                        Jumlah Tambah Stok ({restockTarget.satuan}) <span style={{ color: "#EF4444" }}>*</span>
                      </label>
                      <input 
                        type="number" 
                        required 
                        min="1" 
                        className="form-control" 
                        style={{ padding: "12px 16px", fontSize: 14, borderRadius: 10, fontWeight: 700 }}
                        placeholder="Contoh: 100" 
                        value={restockForm.tambah_stok} 
                        onChange={e => setRestockForm({...restockForm, tambah_stok: e.target.value})} 
                      />
                    </div>
                    <div>
                      <label className="label" style={{ fontWeight: 700, fontSize: 13, marginBottom: 6 }}>
                        Harga Beli Satuan Baru (Rp)
                      </label>
                      <input 
                        type="number" 
                        className="form-control" 
                        style={{ padding: "12px 16px", fontSize: 14, borderRadius: 10 }}
                        placeholder={restockTarget.harga_beli ? String(restockTarget.harga_beli) : "0"} 
                        value={restockForm.harga_beli_baru} 
                        onChange={e => setRestockForm({...restockForm, harga_beli_baru: e.target.value})} 
                      />
                    </div>
                  </div>

                  <div style={{ marginBottom: 18 }}>
                    <label className="label" style={{ fontWeight: 700, fontSize: 13, marginBottom: 6 }}>
                      Supplier Pembelian
                    </label>
                    <select 
                      className="form-control" 
                      style={{ padding: "12px 16px", fontSize: 14, borderRadius: 10 }}
                      value={restockForm.supplier_id} 
                      onChange={e => setRestockForm({...restockForm, supplier_id: e.target.value})}
                    >
                      <option value="">-- Pilih Supplier --</option>
                      {supplierList.map(s => <option key={s.id} value={s.id}>{s.nama_supplier}</option>)}
                    </select>
                  </div>

                  <div style={{ marginBottom: 20 }}>
                    <label className="label" style={{ fontWeight: 700, fontSize: 13, marginBottom: 6 }}>
                      Catatan Nota / Pembelian
                    </label>
                    <input 
                      className="form-control" 
                      style={{ padding: "12px 16px", fontSize: 14, borderRadius: 10 }}
                      placeholder="Nomor faktur / tanggal barang sampai..." 
                      value={restockForm.catatan} 
                      onChange={e => setRestockForm({...restockForm, catatan: e.target.value})} 
                    />
                  </div>

                  {restockForm.tambah_stok && (
                    <div style={{ padding: "14px 18px", background: "#ECFDF5", borderRadius: 10, border: "1px solid #A7F3D0", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                      <span style={{ fontSize: 14, color: "#065F46", fontWeight: 700 }}>Estimasi Total Stok Baru di Gudang:</span>
                      <span style={{ fontSize: 18, fontWeight: 900, color: "#059669" }}>
                        {(Number(restockTarget.stok) || 0) + Number(restockForm.tambah_stok)} {restockTarget.satuan}
                      </span>
                    </div>
                  )}
                </form>

                {/* MODAL FOOTER */}
                <div style={{ padding: "18px 28px", borderTop: "1px solid #E2E8F0", background: "#F8FAFC", display: "flex", justifyContent: "flex-end", gap: 12 }}>
                  <button 
                    type="button" 
                    className="btn btn-secondary" 
                    style={{ padding: "10px 20px", fontSize: 14, borderRadius: 8 }}
                    onClick={() => setShowRestockModal(false)}
                  >
                    Batal
                  </button>
                  <button 
                    type="submit" 
                    form="form-restock"
                    className="btn btn-primary" 
                    style={{ padding: "10px 24px", fontSize: 14, borderRadius: 8, display: "flex", alignItems: "center", gap: 6, fontWeight: 800 }}
                  >
                    <CheckCircle2 size={16} /> Konfirmasi Masuk Stok
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* TABEL ITEM PENDUKUNG */}
          <div className="card" style={{ borderRadius: 16, overflow: "hidden" }}>
            <div className="dk-table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Nama Item & Kategori</th>
                  <th>Tipe & Warna</th>
                  <th>Satuan</th>
                  <th>Stok Tersedia</th>
                  <th>Harga Beli (Rp)</th>
                  <th>Supplier</th>
                  <th style={{ width: 190, textAlign: "right" }}>Aksi</th>
                </tr>
              </thead>
              <tbody>
                {filteredPendukung.map(item => {
                  const badgeStyle = getKategoriBadge(item.kategori);
                  const stokNum = Number(item.stok) || 0;
                  const isKritis = stokNum < 10;
                  const isHabis = stokNum <= 0;

                  return (
                    <tr key={item.id}>
                      <td>
                        <div style={{ fontWeight: 800, color: "#0F172A", fontSize: 14 }}>{item.nama}</div>
                        <div style={{ marginTop: 4 }}>
                          <span style={{ 
                            fontSize: 10, 
                            fontWeight: 800, 
                            background: badgeStyle.bg, 
                            color: badgeStyle.color, 
                            border: `1px solid ${badgeStyle.border}`, 
                            padding: "2px 8px", 
                            borderRadius: 6,
                            textTransform: "uppercase"
                          }}>
                            {item.kategori}
                          </span>
                        </div>
                      </td>
                      <td>
                        <div style={{ fontSize: 13, fontWeight: 600 }}>{item.tipe || "-"}</div>
                        <div style={{ fontSize: 11, color: "#64748B", marginTop: 2 }}>{item.warna || "-"}</div>
                      </td>
                      <td>
                        <span style={{ background: "#F1F5F9", padding: "4px 8px", borderRadius: 6, fontSize: 12, fontWeight: 700 }}>
                          {item.satuan}
                        </span>
                      </td>
                      <td>
                        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                          <span style={{ 
                            fontSize: 15, 
                            fontWeight: 900,
                            color: isHabis ? "#DC2626" : isKritis ? "#D97706" : "#059669"
                          }}>
                            {stokNum}
                          </span>
                          {isHabis ? (
                            <span style={{ fontSize: 10, background: "#FEE2E2", color: "#DC2626", padding: "2px 6px", borderRadius: 4, fontWeight: 800 }}>
                              HABIS
                            </span>
                          ) : isKritis ? (
                            <span style={{ fontSize: 10, background: "#FEF3C7", color: "#D97706", padding: "2px 6px", borderRadius: 4, fontWeight: 800 }}>
                              MENIPIS
                            </span>
                          ) : (
                            <span style={{ fontSize: 10, background: "#D1FAE5", color: "#059669", padding: "2px 6px", borderRadius: 4, fontWeight: 800 }}>
                              AMAN
                            </span>
                          )}
                        </div>
                      </td>
                      <td>
                        <span style={{ fontWeight: 700, color: "#334155" }}>
                          Rp {Number(item.harga_beli || 0).toLocaleString("id-ID")}
                        </span>
                      </td>
                      <td>
                        <span style={{ fontSize: 12, color: "#475569" }}>
                          {item.supplier_nama || "-"}
                        </span>
                      </td>
                      <td style={{ textAlign: "right" }}>
                        <div style={{ display: "flex", gap: 6, justifyContent: "flex-end" }}>
                          <button 
                            className="btn btn-secondary" 
                            onClick={() => {
                              setRestockTarget(item);
                              setRestockForm({ tambah_stok: "", harga_beli_baru: item.harga_beli || "", supplier_id: item.supplier_id || "", catatan: "" });
                              setShowRestockModal(true);
                            }}
                            style={{ padding: "6px 10px", fontSize: 12, background: "#EFF6FF", color: "#2563EB", border: "1px solid #BFDBFE" }}
                            title="Restock / Tambah Stok"
                          >
                            + Restock
                          </button>
                          <button 
                            className="btn btn-secondary" 
                            onClick={() => {
                              setFormPendukung({
                                id: item.id,
                                nama: item.nama,
                                kategori: item.kategori,
                                tipe: item.tipe || "",
                                warna: item.warna || "",
                                satuan: item.satuan || "Pcs",
                                stok: String(item.stok || 0),
                                harga_beli: String(item.harga_beli || 0),
                                supplier_id: item.supplier_id ? String(item.supplier_id) : "",
                                catatan: item.catatan || ""
                              });
                              setShowFormPendukung(true);
                            }} 
                            style={{ padding: "6px 8px" }}
                            title="Edit"
                          >
                            <Edit2 size={14} />
                          </button>
                          <button 
                            className="btn btn-danger" 
                            onClick={() => handleDeletePendukung(item.id)} 
                            style={{ padding: "6px 8px" }}
                            title="Hapus"
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
                {filteredPendukung.length === 0 && (
                  <tr>
                    <td colSpan={7} style={{ textAlign: "center", padding: 40, color: "var(--text-secondary)" }}>
                      Tidak ada item pendukung yang sesuai. Klik <strong>+ Tambah Master Aksesoris</strong> untuk menambahkan.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
