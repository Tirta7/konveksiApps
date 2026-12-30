"use client";
import React, { useEffect, useState, useMemo } from "react";
import {
  Plus,
  Scissors,
  Save,
  X,
  Trash2,
  Printer,
  Package,
  ChevronRight,
  AlertTriangle,
  Layers,
  Search,
  FileText,
  UserCheck,
  CheckCircle2,
  Clock,
  ArrowUpRight,
  Sparkles,
  RefreshCw,
  Eye,
  Check,
  AlertCircle
} from "lucide-react";
import { toast } from "sonner";
import Link from "next/link";

export default function PemotonganKainPage() {
  const [data, setData] = useState<any[]>([]);
  const [tukangPotong, setTukangPotong] = useState<any[]>([]);
  const [dataKainList, setDataKainList] = useState<any[]>([]);
  const [kategoriList, setKategoriList] = useState<any[]>([]);
  const [itemPendukungList, setItemPendukungList] = useState<any[]>([]);
  const [vendorList, setVendorList] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [expandedId, setExpandedId] = useState<number | null>(null);

  // Search & Filter state
  const [searchQuery, setSearchQuery] = useState("");
  const [filterTukang, setFilterTukang] = useState("all");
  const [filterModel, setFilterModel] = useState("all");
  const [filterPrint, setFilterPrint] = useState<"all" | "belum_cetak" | "sudah_cetak">("all");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [filterStatus, setFilterStatus] = useState<"all" | "ready" | "done" | "draft" | "belum_terbit" | "sudah_terbit">("all");
  const [sortBy, setSortBy] = useState<"newest" | "oldest" | "most_pcs" | "most_meter">("newest");

  const [submitStatus, setSubmitStatus] = useState("Selesai");
  const [saveConfirmModal, setSaveConfirmModal] = useState<{ step: "choose" | "confirm"; mode?: "Draft" | "Selesai" } | null>(null);
  const [isSavingForm, setIsSavingForm] = useState(false);
  const [publishModal, setPublishModal] = useState<{ item: any; confirmedCheck: boolean; isPublishing: boolean } | null>(null);
  const [supirList, setSupirList] = useState<any[]>([]);
  const [roundSmartToBundle, setRoundSmartToBundle] = useState<boolean>(true);
  const [autoRebalanceSizes, setAutoRebalanceSizes] = useState<boolean>(true);
  const [pinnedSizes, setPinnedSizes] = useState<Record<number, boolean>>({});
  const [autoRebalanceColors, setAutoRebalanceColors] = useState<boolean>(true);
  const [pinnedColors, setPinnedColors] = useState<Record<string, boolean>>({});
  const [ikatMode, setIkatMode] = useState<"per_roll" | "per_size">("per_roll");
  const [printedNotaQueue, setPrintedNotaQueue] = useState<
    { poNum: number; code: string; tukangId: number | null; tukangNama: string; modelNama: string; kainNama: string; printedAt: string }[]
  >([]);
  const [serverLastPrintedNum, setServerLastPrintedNum] = useState<number>(0);

  const loadPrintedQueue = async (existingData: any[] = data) => {
    const usedIds = new Set((existingData || []).map((p: any) => Number(p.id)));
    let serverList: any[] = [];
    try {
      const res = await fetch(`/api/nota-potong-queue?_t=${Date.now()}`, { cache: "no-store" });
      if (res.ok) {
        const qd = await res.json();
        if (Array.isArray(qd?.queue)) serverList = qd.queue;
        if (Number(qd?.lastPrintedNum || 0) > 0) {
          setServerLastPrintedNum(Number(qd.lastPrintedNum));
        }
      }
    } catch { }

    let localList: any[] = [];
    try {
      const raw = localStorage.getItem("ceklist_kain_printed_queue_v1");
      const arr = raw ? JSON.parse(raw) : [];
      if (Array.isArray(arr)) localList = arr;
    } catch { }

    const mapByNum = new Map<number, any>();
    for (const item of [...localList, ...serverList]) {
      const num = Number(item?.poNum || 0);
      if (num > 0 && !usedIds.has(num)) mapByNum.set(num, item);
    }
    const merged = Array.from(mapByNum.values()).sort((a, b) => Number(a.poNum) - Number(b.poNum));
    try {
      localStorage.setItem("ceklist_kain_printed_queue_v1", JSON.stringify(merged));
    } catch { }
    setPrintedNotaQueue(merged);
  };

  const removePrintedQueueItem = (poNum: number) => {
    fetch("/api/nota-potong-queue", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "remove", poNum }),
    }).catch(() => { });
    setPrintedNotaQueue((prev) => {
      const next = prev.filter((x) => Number(x.poNum) !== Number(poNum));
      try {
        localStorage.setItem("ceklist_kain_printed_queue_v1", JSON.stringify(next));
      } catch { }
      return next;
    });
  };
  const [rollSearch, setRollSearch] = useState("");
  const [faktorKonsumsi, setFaktorKonsumsi] = useState<string>("90");
  const [manualKonsumsiOverride, setManualKonsumsiOverride] = useState<boolean>(false);
  const [isSavingWarnaTemplate, setIsSavingWarnaTemplate] = useState<boolean>(false);
  const [showWarnaAlloc, setShowWarnaAlloc] = useState<boolean>(false);
  const [form, setForm] = useState<{
    id?: number;
    custom_po_number?: string;
    tanggal: string;
    nama_barang: string;
    meter_kain: number;
    pemakaian_cm: string;
    tukang_potong_id: string;
    supir_id: string;
    model: string;
    target_warna: string;
    target_warna_breakdown?: { warna: string; jumlah: number }[];
    selectedRolls: any[];
    roll_breakdown?: { roll_id?: string; meter: number; tikel: number | ""; pcs_per_tikel: number; total_pcs: number; sizes: Record<string, number> }[];
    seri_per_tikel?: Record<string, number>;
    sizeBreakdown: any[];
    target_selesai: string;
    jenis_jahitan: string;
    tipe_benang: string;
    tipe_resleting: string;
    catatan_jahitan: string;
    isi_per_bundle: number;
    item_pendukung_used: { item_id: number; nama_item: string; kategori: string; qty: number | ""; satuan: string; sumber?: "beli_order" | "cmt" | "gudang" }[];
  }>({
    custom_po_number: "",
    tanggal: new Date().toISOString().split("T")[0],
    nama_barang: "",
    meter_kain: 0,
    pemakaian_cm: "",
    tukang_potong_id: "",
    supir_id: "",
    model: "",
    target_warna: "",
    target_warna_breakdown: [],
    selectedRolls: [],
    roll_breakdown: [],
    seri_per_tikel: { M: 2, L: 2, XL: 4, XXL: 4, XXXL: 2 },
    sizeBreakdown: [{ size: "M", jumlah: "" }],
    target_selesai: "",
    jenis_jahitan: "",
    tipe_benang: "",
    tipe_resleting: "",
    catatan_jahitan: "",
    isi_per_bundle: 20,
    item_pendukung_used: []
  });

  const fetchData = async () => {
    try {
      const [resPemotongan, resTukang, resKain, resKategori, resPendukung, resSupir, resVendors] = await Promise.all([
        fetch("/api/pemotongan").then(r => r.json()),
        fetch("/api/tukang-potong").then(r => r.json()),
        fetch("/api/kain").then(r => r.json()),
        fetch("/api/kategori").then(r => r.json()),
        fetch("/api/item-pendukung").then(r => r.json()),
        fetch("/api/supir").then(r => r.json()).catch(() => []),
        fetch("/api/vendors").then(r => r.json()).catch(() => [])
      ]);
      setData(Array.isArray(resPemotongan) ? resPemotongan : []);
      setTukangPotong(Array.isArray(resTukang) ? resTukang : []);
      setDataKainList(Array.isArray(resKain) ? resKain : []);
      setKategoriList(Array.isArray(resKategori) ? resKategori : []);
      setItemPendukungList(Array.isArray(resPendukung) ? resPendukung : []);
      setSupirList(Array.isArray(resSupir) ? resSupir : []);
      setVendorList(Array.isArray(resVendors) ? resVendors : []);
    } catch (e) {
      toast.error("Gagal mengambil data");
    } finally {
      setLoading(false);
    }
  };

  // Helper hitung estimasi tarif CMT & Washing per pcs secara dinamis dari data vendor
  const getStageTariffPerPcs = (modelName: string, tipe: "cmt" | "washing", preferredVendorNama?: string): { tarif: number; label: string } => {
    const modelNorm = String(modelName || "").trim().toUpperCase();
    const activeVendors = vendorList.filter((v: any) => v.aktif !== false && String(v.tipe || "").toLowerCase() === tipe);
    const getVendorRate = (v: any): number => {
      if (modelNorm && v.tarifPotongan && typeof v.tarifPotongan === "object") {
        const key = Object.keys(v.tarifPotongan).find((k) => k.trim().toUpperCase() === modelNorm);
        if (key && Number(v.tarifPotongan[key]) > 0) return Number(v.tarifPotongan[key]);
      }
      return Number(v.hargaPerPcs || 0);
    };
    if (preferredVendorNama) {
      const pref = activeVendors.find((v: any) => String(v.nama || "").trim().toLowerCase() === preferredVendorNama.trim().toLowerCase());
      if (pref) {
        const r = getVendorRate(pref);
        if (r > 0) return { tarif: r, label: pref.nama };
      }
    }
    const rates = activeVendors.map((v: any) => getVendorRate(v)).filter((r: number) => r > 0);
    if (rates.length === 0) return { tarif: 0, label: "" };
    const avg = Math.round(rates.reduce((a: number, b: number) => a + b, 0) / rates.length);
    return { tarif: avg, label: rates.length === 1 ? activeVendors.find((v: any) => getVendorRate(v) > 0)?.nama || "" : `Rata-rata ${rates.length} vendor` };
  };

  useEffect(() => {
    fetchData();
    const interval = setInterval(() => { if (!document.hidden) fetchData(); }, 30000);
    return () => clearInterval(interval);
  }, []);

  useEffect(() => {
    if (showForm && !form.id) {
      loadPrintedQueue();
    }
  }, [showForm]);

  const totalPcs = form.sizeBreakdown.reduce((sum, item) => sum + (Number(item.jumlah) || 0), 0);

  // Load faktor konsumsi terakhir dari localStorage (default 90, dinamis bisa 80/90/100)
  useEffect(() => {
    try {
      const saved = localStorage.getItem("konveksi_faktor_konsumsi");
      if (saved && Number(saved) > 0) setFaktorKonsumsi(saved);
    } catch { }
  }, []);

  // Hitung otomatis Estimasi Konsumsi = (Total Panjang Kain × Faktor) ÷ Jumlah PCS
  const activeFaktorKonsumsi = Number(String(faktorKonsumsi).replace(",", ".")) > 0
    ? Number(String(faktorKonsumsi).replace(",", "."))
    : 90;

  useEffect(() => {
    if (manualKonsumsiOverride) return;
    const meterVal = Number(form.meter_kain) || 0;
    if (meterVal > 0 && totalPcs > 0 && activeFaktorKonsumsi > 0) {
      const computed = Math.round(((meterVal * activeFaktorKonsumsi) / totalPcs) * 10) / 10;
      const computedStr = String(computed);
      if (String(form.pemakaian_cm) !== computedStr) {
        setForm((prev) => ({ ...prev, pemakaian_cm: computedStr }));
      }
    }
  }, [form.meter_kain, totalPcs, activeFaktorKonsumsi, manualKonsumsiOverride]);

  const handleSaveWarnaTemplate = async () => {
    const matchedKat = kategoriList.find((k) => k.nama === form.model);
    if (!matchedKat) {
      toast.error("Pilih Model Pola terlebih dahulu untuk menyimpan template warna.");
      return;
    }
    const colors = (form.target_warna || "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    if (colors.length === 0) {
      toast.error("Isi minimal 1 varian warna terlebih dahulu.");
      return;
    }
    setIsSavingWarnaTemplate(true);
    try {
      const res = await fetch("/api/kategori", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: matchedKat.id, template_warna: colors }),
      });
      if (res.ok) {
        setKategoriList((prev) =>
          prev.map((k) =>
            k.id === matchedKat.id
              ? {
                ...k,
                template_warna: colors,
                warna_options: Array.from(new Set([...colors, ...(k.warna_options || [])])),
              }
              : k
          )
        );
        toast.success(`Template warna untuk model ${matchedKat.nama} berhasil disimpan! Lain kali otomatis terisi.`);
      } else {
        toast.error("Gagal menyimpan template warna");
      }
    } catch {
      toast.error("Gagal menghubungi server saat menyimpan template warna");
    } finally {
      setIsSavingWarnaTemplate(false);
    }
  };

  // Derive available rolls based on selected kain — HANYA tampilkan roll yang BELUM terpakai (atau roll milik PO ini saat Edit)
  const normKainName = (s: any) => String(s ?? "").trim().replace(/\s+/g, " ").toUpperCase();
  const selectedKainData = dataKainList.find(k => normKainName(k.nama_kain) === normKainName(form.nama_barang));
  let availableRolls = (selectedKainData?.rolls ? [...selectedKainData.rolls] : []).filter((r: any) => {
    const used = Boolean(r && (r.used === true || r.used_in_po_id));
    if (!used) return true;
    // Saat Edit PO pemotongan tertentu, tetap tampilkan roll milik PO ini saja
    return Boolean(form.id && Number(r.used_in_po_id) === Number(form.id));
  });

  // Ensure previously selected rolls (from DB) are visible when editing
  if (form.selectedRolls && form.selectedRolls.length > 0) {
    const existingIds = availableRolls.map((r: any) => r.id);
    const toAdd = form.selectedRolls.filter((r: any) => !existingIds.includes(r.id));
    availableRolls = [...availableRolls, ...toAdd];
  }

  const handleRollToggle = (roll: any) => {
    const isSelected = form.selectedRolls.some(r => r.id === roll.id);
    let newSelected;
    if (isSelected) {
      newSelected = form.selectedRolls.filter(r => r.id !== roll.id);
    } else {
      newSelected = [...form.selectedRolls, roll];
    }

    const totalMeter = newSelected.reduce((sum, r) => sum + r.meter, 0);
    const roundedTotal = Math.round(totalMeter * 1000) / 1000;
    setForm({ ...form, selectedRolls: newSelected, meter_kain: roundedTotal });
  };

  const handleSelectAllRolls = () => {
    const selectableRolls = availableRolls.filter((r: any) => {
      const bookedOther = Boolean(r?.booked && (!form.id || Number(r.booked_in_po_id) !== Number(form.id)));
      return !bookedOther && Number(r?.meter || 0) > 0;
    });
    if (!selectableRolls.length) return;
    const totalMeter = selectableRolls.reduce((sum, r) => sum + (Number(r.meter) || 0), 0);
    const roundedTotal = Math.round(totalMeter * 1000) / 1000;
    setForm({ ...form, selectedRolls: [...selectableRolls], meter_kain: roundedTotal });
  };

  const handleClearAllRolls = () => {
    setForm({ ...form, selectedRolls: [], meter_kain: 0 });
  };

  const handleAddItemPendukung = () => {
    if (itemPendukungList.length === 0) {
      return toast.error("Belum ada data item pendukung di Data Kain & Gudang");
    }
    const defaultItem = itemPendukungList[0];
    const isBenang = /benang/i.test(String(defaultItem.kategori || defaultItem.nama || ""));
    const defaultQty = !isBenang && totalPcs > 0 ? totalPcs : "";
    setForm({
      ...form,
      item_pendukung_used: [
        ...form.item_pendukung_used,
        {
          item_id: defaultItem.id,
          nama_item: defaultItem.nama,
          kategori: defaultItem.kategori,
          qty: defaultQty,
          satuan: defaultItem.satuan || "Pcs",
          sumber: isBenang ? "cmt" : "beli_order"
        }
      ]
    });
  };

  const handleItemPendukungChange = (index: number, field: string, value: any) => {
    const updated = [...form.item_pendukung_used];
    if (field === "item_id") {
      const selected = itemPendukungList.find(it => it.id === Number(value));
      if (selected) {
        const isBenang = /benang/i.test(String(selected.kategori || selected.nama || ""));
        updated[index] = {
          ...updated[index],
          item_id: selected.id,
          nama_item: selected.nama,
          kategori: selected.kategori,
          satuan: selected.satuan || "Pcs",
          sumber: isBenang ? "cmt" : (updated[index].sumber === "gudang" ? "gudang" : "beli_order")
        };
      }
    } else {
      (updated[index] as any)[field] = value;
    }
    setForm({ ...form, item_pendukung_used: updated });
  };

  const handleRemoveItemPendukung = (index: number) => {
    const updated = form.item_pendukung_used.filter((_, i) => i !== index);
    setForm({ ...form, item_pendukung_used: updated });
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.tukang_potong_id) return toast.error("Harap pilih Tukang Potong terlebih dahulu.");
    if (!form.model) return toast.error("Harap pilih Model Pola / Kategori terlebih dahulu.");
    if (!form.nama_barang) return toast.error("Harap pilih Kain Mentah terlebih dahulu.");
    if (form.meter_kain <= 0) return toast.error("Total kain (meter) tidak valid. Harap pilih minimal 1 Roll kain.");
    if (totalPcs <= 0) return toast.error("Total potongan (PCS) harus lebih dari 0.");
    setSaveConfirmModal({ step: "choose" });
  };

  const executeSavePemotongan = async (targetStatus: "Draft" | "Selesai") => {
    if (isSavingForm) return;
    if (totalPcs <= 0) return toast.error("Total potongan tidak valid");
    if (form.meter_kain <= 0) return toast.error("Total kain (meter) tidak valid. Harap pilih minimal 1 Roll kain.");

    setIsSavingForm(true);
    try {
      // PILAR 6: TITIK AKSI POTONG KUOTA TRANSAKSI (VOC ML)
      // HANYA memotong 1 kuota saat Terbitkan SPK (targetStatus !== "Draft")
      if (targetStatus !== "Draft") {
        try {
          const consumeRes = await fetch("/api/license/consume", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ quantity: 1 })
          });
          const consumeData = await consumeRes.json().catch(() => ({}));

          if (consumeRes.status === 403 || consumeData.allowed === false) {
            toast.error("⚠️ Kuota Transaksi Anda Telah Habis! Silakan perpanjang lisensi untuk melanjutkan operasional.", {
              duration: 8000
            });
            window.dispatchEvent(new CustomEvent("open-license-modal"));
            return;
          }
        } catch (err) {
          console.warn("[VOCML] Pengecekan kuota lisensi dilewati:", err);
        }
      }

      const payload = {
        ...form,
        total_pcs: totalPcs,
        status: targetStatus,
        item_pendukung_used: form.item_pendukung_used.filter(it => Number(it.qty) > 0 || it.sumber === "cmt")
      };
      const url = form.id ? `/api/pemotongan/${form.id}` : "/api/pemotongan";
      const method = form.id ? "PUT" : "POST";
      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });
      if (res.ok) {
        const resJson = await res.json().catch(() => ({}));
        const ds = resJson?.deadlineSync;
        if (ds && (ds.updatedPos > 0 || ds.updatedTransfers > 0)) {
          const poListTxt = Array.isArray(ds.affectedPoNos) && ds.affectedPoNos.length ? ` (${ds.affectedPoNos.join(", ")})` : "";
          toast.success(
            `Data disimpan & Target Selesai otomatis disinkronkan ke ${ds.updatedPos} PO CMT${poListTxt}${ds.updatedTransfers > 0 ? ` + ${ds.updatedTransfers} transfer` : ""}!`
          );
        } else {
          toast.success(targetStatus === "Draft" ? "Order pemotongan disimpan sebagai Draft (Roll status BOOKED)!" : "Data pemotongan berhasil disimpan & SPK diterbitkan!");
        }
        if (!form.id && form.custom_po_number) {
          const usedNum = Number(form.custom_po_number);
          if (usedNum > 0) removePrintedQueueItem(usedNum);
        }
        setSaveConfirmModal(null);
        setShowForm(false);
        fetchData();
      } else {
        const err = await res.json();
        toast.error(err.error || "Gagal menyimpan");
      }
    } catch (e) {
      toast.error("Terjadi kesalahan");
    } finally {
      setIsSavingForm(false);
    }
  };

  const handleDelete = async (id: number) => {
    if (!confirm("Yakin ingin menghapus data pemotongan ini? (Stok kain dan aksesoris akan dikembalikan)")) return;
    try {
      const res = await fetch(`/api/pemotongan/${id}`, { method: "DELETE" });
      if (res.ok) {
        toast.success("Data pemotongan berhasil dihapus, stok dikembalikan");
        fetchData();
      } else {
        const err = await res.json();
        toast.error(err.error || "Gagal menghapus");
      }
    } catch (e) {
      toast.error("Terjadi kesalahan");
    }
  };

  // Real-time sync: refresh data when another admin makes changes
  useEffect(() => {
    const handleSync = () => fetchData();
    window.addEventListener("konveksi-sync", handleSync);
    return () => window.removeEventListener("konveksi-sync", handleSync);
  }, []);

  const jahitanPresets = [
    "Rantai (Chainstitch)", "Obras 5 Benang", "Make-up Jeans", "Double Stitch", "Bartack", "Jarum 1", "Overdeck"
  ];

  const benangPresets = [
    "Benang Astra Jeans 20/2 (Gold / Kuning Emas)",
    "Benang Astra Jeans 20/2 (Navy Senada)",
    "Benang Astra Jeans 20/2 (Hitam Pekat)",
    "Benang Astra Jeans 20/3 (Gold Heavy)",
    "Spun 40/2 (Senada Kain)"
  ];

  const resletingPresets = [
    "Resleting YKK Metal Brass No. 5 (Gigi Kuningan 5\")",
    "Resleting YKK Gigi Bakar No. 5 (Antique 5\")",
    "Resleting YKK Nylon Coil No. 5 (5\")",
    "Kancing Jeans Saja (Tanpa Zipper)"
  ];

  const applySizePreset = (preset: "jeans" | "standard" | "anak") => {
    if (preset === "jeans") {
      setForm(prev => ({
        ...prev,
        sizeBreakdown: [
          { size: "28", jumlah: "" },
          { size: "29", jumlah: "" },
          { size: "30", jumlah: "" },
          { size: "31", jumlah: "" },
          { size: "32", jumlah: "" },
          { size: "33", jumlah: "" },
          { size: "34", jumlah: "" },
          { size: "36", jumlah: "" }
        ]
      }));
    } else if (preset === "anak") {
      setForm(prev => ({
        ...prev,
        sizeBreakdown: [
          { size: "4", jumlah: "" },
          { size: "6", jumlah: "" },
          { size: "8", jumlah: "" },
          { size: "10", jumlah: "" },
          { size: "12", jumlah: "" }
        ]
      }));
    } else {
      setForm(prev => ({
        ...prev,
        sizeBreakdown: [
          { size: "S", jumlah: "" },
          { size: "M", jumlah: "" },
          { size: "L", jumlah: "" },
          { size: "XL", jumlah: "" },
          { size: "XXL", jumlah: "" }
        ]
      }));
    }
  };

  const handlePublishDraft = (item: any) => {
    setPublishModal({ item, confirmedCheck: false, isPublishing: false });
  };

  const executePublishDraft = async () => {
    if (!publishModal || publishModal.isPublishing) return;
    const { item } = publishModal;
    const docNo = `PO-POT-${String(item.id).padStart(4, "0")}`;
    setPublishModal((prev) => (prev ? { ...prev, isPublishing: true } : null));
    try {
      const res = await fetch(`/api/pemotongan/${item.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...item,
          status: "Selesai",
        }),
      });
      if (res.ok) {
        toast.success(`${docNo} berhasil diterbitkan! Stok potongan kini siap dibuatkan PO Jahit ke CMT.`);
        setPublishModal(null);
        fetchData();
      } else {
        const err = await res.json().catch(() => ({}));
        toast.error(err.error || "Gagal menerbitkan Draft");
        setPublishModal((prev) => (prev ? { ...prev, isPublishing: false } : null));
      }
    } catch {
      toast.error("Terjadi kesalahan saat menerbitkan Draft");
      setPublishModal((prev) => (prev ? { ...prev, isPublishing: false } : null));
    }
  };

  // KPI Calculations
  const stats = useMemo(() => {
    const totalPcsTerpotong = data.reduce((sum, d) => sum + (Number(d.total_pcs) || 0), 0);
    const totalMeterKain = data.reduce((sum, d) => sum + (Number(d.meter_kain) || 0), 0);
    const totalRolls = data.reduce((sum, d) => sum + (d.selectedRolls ? d.selectedRolls.length : 0), 0);
    const totalBatch = data.length;
    // Sisa siap terbit: hanya batch yang BUKAN Draft (karena Draft belum terbit / belum dipotong final)
    const totalSisaReady = data.filter(d => d.status !== "Draft").reduce((sum, d) => {
      const sisa = (d.sizeBreakdown || []).reduce((sSum: number, s: any) => sSum + (s.sisa !== undefined ? s.sisa : (Number(s.jumlah) || 0)), 0);
      return sum + sisa;
    }, 0);
    const totalDraftPcs = data.filter(d => d.status === "Draft").reduce((sum, d) => sum + (Number(d.total_pcs) || 0), 0);
    const draftCount = data.filter(d => d.status === "Draft").length;
    const selesaiCount = data.filter(d => d.status !== "Draft").length;

    // PO Issuance Calculations
    const totalIssuedPcs = data.reduce((sum, d) => {
      return sum + ((d.distribusi || []).reduce((pSum: number, po: any) => pSum + (Number(po.jumlahTerbit) || 0), 0));
    }, 0);
    const belumTerbitCount = data.filter(d => (d.distribusi || []).length === 0 && d.status !== "Draft").length;
    const sudahTerbitCount = data.filter(d => (d.distribusi || []).length > 0).length;

    return {
      totalPcsTerpotong,
      totalMeterKain,
      totalRolls,
      totalBatch,
      totalSisaReady,
      totalDraftPcs,
      draftCount,
      selesaiCount,
      totalIssuedPcs,
      belumTerbitCount,
      sudahTerbitCount
    };
  }, [data]);

  // Unique model list for filter dropdown
  const uniqueModels = useMemo(() => {
    const set = new Set<string>();
    data.forEach((d) => {
      if (d.model && String(d.model).trim()) set.add(String(d.model).trim());
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [data]);

  const belumCetakCount = useMemo(() => data.filter((d) => Number(d.print_count || 0) === 0).length, [data]);
  const sudahCetakCount = useMemo(() => data.filter((d) => Number(d.print_count || 0) > 0).length, [data]);

  // Filtered & Sorted Data
  const filteredData = useMemo(() => {
    return data.filter(item => {
      const sisa = (item.sizeBreakdown || []).reduce((sum: number, s: any) => sum + (s.sisa !== undefined ? s.sisa : (Number(s.jumlah) || 0)), 0);
      const q = searchQuery.toLowerCase().trim();
      const docNo = `po-pot-${String(item.id).padStart(4, "0")}`;

      const matchPo = (item.distribusi || []).some((po: any) =>
        (po.noPo || "").toLowerCase().includes(q) ||
        (po.vendor_nama || "").toLowerCase().includes(q)
      );

      const matchQuery = !q || (
        docNo.includes(q) ||
        String(item.id).includes(q) ||
        (item.nama_barang || "").toLowerCase().includes(q) ||
        (item.model || "").toLowerCase().includes(q) ||
        (item.tukang_potong_nama || "").toLowerCase().includes(q) ||
        (item.tukang_potong_kode || "").toLowerCase().includes(q) ||
        (item.tipe_benang || "").toLowerCase().includes(q) ||
        (item.tipe_resleting || "").toLowerCase().includes(q) ||
        (item.tanggal || "").toLowerCase().includes(q) ||
        matchPo
      );

      const matchTukang = filterTukang === "all" || String(item.tukang_potong_id) === String(filterTukang);
      const matchModel = filterModel === "all" || String(item.model || "").trim() === filterModel;

      const printCount = Number(item.print_count || 0);
      const matchPrint =
        filterPrint === "all" ||
        (filterPrint === "belum_cetak" && printCount === 0) ||
        (filterPrint === "sudah_cetak" && printCount > 0);

      const itemDate = String(item.tanggal || "").slice(0, 10);
      const matchDateFrom = !dateFrom || (itemDate && itemDate >= dateFrom);
      const matchDateTo = !dateTo || (itemDate && itemDate <= dateTo);

      let matchStatus = true;
      if (filterStatus === "draft") {
        matchStatus = item.status === "Draft";
      } else if (filterStatus === "ready") {
        matchStatus = sisa > 0 && item.status !== "Draft";
      } else if (filterStatus === "done") {
        matchStatus = sisa <= 0 && item.status !== "Draft";
      } else if (filterStatus === "belum_terbit") {
        matchStatus = (item.distribusi || []).length === 0 && item.status !== "Draft";
      } else if (filterStatus === "sudah_terbit") {
        matchStatus = (item.distribusi || []).length > 0;
      }

      return matchQuery && matchTukang && matchModel && matchPrint && matchDateFrom && matchDateTo && matchStatus;
    }).sort((a, b) => {
      if (sortBy === "oldest") return new Date(a.tanggal).getTime() - new Date(b.tanggal).getTime();
      if (sortBy === "most_pcs") return (Number(b.total_pcs) || 0) - (Number(a.total_pcs) || 0);
      if (sortBy === "most_meter") return (Number(b.meter_kain) || 0) - (Number(a.meter_kain) || 0);
      return new Date(b.tanggal).getTime() - new Date(a.tanggal).getTime();
    });
  }, [data, searchQuery, filterTukang, filterModel, filterPrint, dateFrom, dateTo, filterStatus, sortBy]);

  const filteredSummary = useMemo(() => {
    const totalMeter = filteredData.reduce((s, d) => s + (Number(d.meter_kain) || 0), 0);
    const totalRoll = filteredData.reduce((s, d) => s + (d.selectedRolls || []).length, 0);
    const totalPcs = filteredData.reduce((s, d) => s + (Number(d.total_pcs) || 0), 0);
    const totalSisa = filteredData.reduce((s, d) => {
      if (d.status === "Draft") return s;
      return s + (d.sizeBreakdown || []).reduce((ss: number, x: any) => ss + (x.sisa !== undefined ? x.sisa : (Number(x.jumlah) || 0)), 0);
    }, 0);
    return { totalMeter, totalRoll, totalPcs, totalSisa };
  }, [filteredData]);

  const hasActiveFilter = Boolean(
    searchQuery || filterTukang !== "all" || filterModel !== "all" || filterPrint !== "all" || filterStatus !== "all" || dateFrom || dateTo
  );

  return (
    <div style={{ padding: "32px 32px 48px 32px", background: "var(--bg-app)", minHeight: "100%", overflowY: "auto" }}>
      {/* PAGE HEADER */}
      <div className="page-header" style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end", flexWrap: "wrap", gap: 16, marginBottom: 24 }}>
        <div>
          <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 6 }}>
            <h1 className="page-title" style={{ margin: 0 }}>Pemotongan Kain & SPK Potong</h1>
            <span style={{ fontSize: 11, fontWeight: 800, background: "rgba(37,99,235,0.1)", color: "#2563EB", padding: "3px 10px", borderRadius: 20 }}>
              Divisi Cutting & Spreading Core
            </span>
          </div>
          <p className="page-subtitle" style={{ margin: 0 }}>
            Catat hasil potong roll kain gudang, spesifikasi jahitan & aksesoris, serta alokasi ke PO Produksi CMT.
          </p>
        </div>

        {/* QUICK NAVIGATION HUB & ACTION */}
        <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
          <Link
            href="/data-kain"
            className="btn btn-secondary"
            style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 13, textDecoration: "none" }}
          >
            <Layers size={16} /> Data Kain & Roll
          </Link>
          <Link
            href="/atur-tukang-potong"
            className="btn btn-secondary"
            style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 13, textDecoration: "none" }}
          >
            <UserCheck size={16} /> Atur Tukang Potong
          </Link>
          <Link
            href="/buat-spk"
            className="btn btn-secondary"
            style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 13, textDecoration: "none" }}
          >
            <ArrowUpRight size={16} /> Buat PO Jahit
          </Link>
          <button
            className="btn btn-primary"
            onClick={() => {
              setForm({
                id: undefined,
                tanggal: new Date().toISOString().split("T")[0],
                nama_barang: "",
                meter_kain: 0,
                pemakaian_cm: "",
                tukang_potong_id: "",
                supir_id: "",
                model: "",
                target_warna: "",
                target_warna_breakdown: [],
                selectedRolls: [],
                sizeBreakdown: [{ size: "M", jumlah: "" }],
                target_selesai: "",
                jenis_jahitan: "",
                tipe_benang: "",
                tipe_resleting: "",
                catatan_jahitan: "",
                isi_per_bundle: 20,
                item_pendukung_used: [],
                custom_po_number: ""
              });
              loadPrintedQueue(data);
              setShowForm(true);
            }}
            style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 13, padding: "10px 18px", fontWeight: 800 }}
          >
            <Plus size={18} /> Catat Potongan Baru
          </button>
        </div>
      </div>

      {/* 4 STAT SUMMARY KPI CARDS */}
      <div className="stat-grid" style={{ marginBottom: 24 }}>
        <div className="stat-card">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 10 }}>
            <span style={{ fontSize: 13, fontWeight: 700, color: "var(--text-secondary)" }}>Total Pcs Terpotong</span>
            <div style={{ width: 40, height: 40, borderRadius: 10, background: "rgba(37, 99, 235, 0.1)", display: "flex", alignItems: "center", justifyContent: "center", color: "#2563EB" }}>
              <Scissors size={20} />
            </div>
          </div>
          <div style={{ fontSize: 28, fontWeight: 900, color: "var(--text-primary)", letterSpacing: "-0.5px" }}>
            {stats.totalPcsTerpotong.toLocaleString("id-ID")} <span style={{ fontSize: 14, fontWeight: 600, color: "var(--text-secondary)" }}>pcs</span>
          </div>
          <div style={{ fontSize: 12, color: "var(--text-secondary)", marginTop: 4 }}>
            <strong style={{ color: "#059669" }}>{stats.totalIssuedPcs.toLocaleString("id-ID")} pcs</strong> sudah terbit PO • <strong style={{ color: "#2563EB" }}>{stats.totalSisaReady.toLocaleString("id-ID")} pcs</strong> siap PO
            {stats.totalDraftPcs > 0 && <span style={{ color: "#D97706" }}> • {stats.totalDraftPcs.toLocaleString("id-ID")} pcs draft</span>}
          </div>
        </div>

        <div className="stat-card">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 10 }}>
            <span style={{ fontSize: 13, fontWeight: 700, color: "var(--text-secondary)" }}>Kain Roll Terpakai</span>
            <div style={{ width: 40, height: 40, borderRadius: 10, background: "rgba(16, 185, 129, 0.1)", display: "flex", alignItems: "center", justifyContent: "center", color: "#10B981" }}>
              <Layers size={20} />
            </div>
          </div>
          <div style={{ fontSize: 28, fontWeight: 900, color: "var(--text-primary)", letterSpacing: "-0.5px" }}>
            {stats.totalMeterKain.toLocaleString("id-ID", { maximumFractionDigits: 1 })} <span style={{ fontSize: 14, fontWeight: 600, color: "var(--text-secondary)" }}>m</span>
          </div>
          <div style={{ fontSize: 12, color: "var(--text-secondary)", marginTop: 4 }}>
            Dari total {stats.totalRolls} roll kain mentah gudang
          </div>
        </div>

        <div className="stat-card">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 10 }}>
            <span style={{ fontSize: 13, fontWeight: 700, color: "var(--text-secondary)" }}>Batch SPK Potong</span>
            <div style={{ width: 40, height: 40, borderRadius: 10, background: "rgba(139, 92, 246, 0.1)", display: "flex", alignItems: "center", justifyContent: "center", color: "#8B5CF6" }}>
              <FileText size={20} />
            </div>
          </div>
          <div style={{ fontSize: 28, fontWeight: 900, color: "var(--text-primary)", letterSpacing: "-0.5px" }}>
            {stats.totalBatch} <span style={{ fontSize: 14, fontWeight: 600, color: "var(--text-secondary)" }}>batch</span>
          </div>
          <div style={{ fontSize: 12, color: "var(--text-secondary)", marginTop: 4 }}>
            <span style={{ color: "#059669", fontWeight: 700 }}>{stats.sudahTerbitCount} Ada PO</span> • <span style={{ color: "#2563EB", fontWeight: 700 }}>{stats.belumTerbitCount} Belum Ada PO</span> • {stats.draftCount} Draft
          </div>
        </div>

        <div className="stat-card">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 10 }}>
            <span style={{ fontSize: 13, fontWeight: 700, color: "var(--text-secondary)" }}>Sisa Stok Siap Jahit</span>
            <div style={{ width: 40, height: 40, borderRadius: 10, background: "rgba(245, 158, 11, 0.1)", display: "flex", alignItems: "center", justifyContent: "center", color: "#F59E0B" }}>
              <Package size={20} />
            </div>
          </div>
          <div style={{ fontSize: 28, fontWeight: 900, color: "#D97706", letterSpacing: "-0.5px" }}>
            {stats.totalSisaReady.toLocaleString("id-ID")} <span style={{ fontSize: 14, fontWeight: 600, color: "var(--text-secondary)" }}>pcs</span>
          </div>
          <div style={{ fontSize: 12, color: "var(--text-secondary)", marginTop: 4 }}>
            Tersedia untuk SPK Jahit / CMT {stats.totalDraftPcs > 0 ? `(${stats.totalDraftPcs.toLocaleString("id-ID")} pcs masih draft)` : ""}
          </div>
        </div>
      </div>

      {/* TOOLBAR SEARCH & FILTERS */}
      <div className="card" style={{ marginBottom: 20, padding: "16px 20px", display: "flex", flexDirection: "column", gap: 12 }}>
        {/* BARIS 1: SEARCH + DROPDOWN FILTER + TANGGAL */}
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
          {/* SEARCH INPUT */}
          <div style={{ position: "relative", flex: "1 1 260px", minWidth: 220 }}>
            <Search size={16} style={{ position: "absolute", left: 12, top: "50%", transform: "translateY(-50%)", color: "var(--text-muted)" }} />
            <input
              type="text"
              placeholder="Cari No SPK, kain, model, CMT, atau tukang potong..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              style={{
                width: "100%",
                height: 38,
                padding: "0 32px 0 36px",
                borderRadius: 9,
                border: "1px solid #CBD5E1",
                background: "#F8FAFC",
                fontSize: 13,
                color: "#0F172A",
                outline: "none",
                boxSizing: "border-box",
              }}
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                style={{ position: "absolute", right: 10, top: "50%", transform: "translateY(-50%)", background: "none", border: "none", cursor: "pointer", color: "var(--text-muted)" }}
              >
                <X size={14} />
              </button>
            )}
          </div>

          {/* TUKANG POTONG SELECT */}
          <select
            value={filterTukang}
            onChange={(e) => setFilterTukang(e.target.value)}
            style={{
              height: 38,
              padding: "0 12px",
              borderRadius: 9,
              border: "1px solid #CBD5E1",
              background: "#FFFFFF",
              fontSize: 12.5,
              fontWeight: 600,
              color: "#0F172A",
              minWidth: 165,
              outline: "none",
              cursor: "pointer",
            }}
          >
            <option value="all">Semua Tukang Potong</option>
            {tukangPotong.map(tp => (
              <option key={tp.id} value={tp.id}>{tp.nama} ({tp.kode})</option>
            ))}
          </select>

          {/* MODEL POLA SELECT */}
          <select
            value={filterModel}
            onChange={(e) => setFilterModel(e.target.value)}
            style={{
              height: 38,
              padding: "0 12px",
              borderRadius: 9,
              border: "1px solid #CBD5E1",
              background: "#FFFFFF",
              fontSize: 12.5,
              fontWeight: 600,
              color: "#0F172A",
              minWidth: 145,
              maxWidth: 210,
              outline: "none",
              cursor: "pointer",
            }}
          >
            <option value="all">Semua Model ({uniqueModels.length})</option>
            {uniqueModels.map(m => (
              <option key={m} value={m}>{m}</option>
            ))}
          </select>

          {/* RENTANG TANGGAL */}
          <div style={{ display: "inline-flex", alignItems: "center", gap: 6, background: "#F8FAFC", border: "1px solid #CBD5E1", borderRadius: 9, padding: "0 10px", height: 38 }}>
            <span style={{ fontSize: 11, fontWeight: 700, color: "#64748B" }}>Tgl:</span>
            <input
              type="date"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              title="Dari Tanggal"
              style={{ border: "none", background: "transparent", fontSize: 12, fontWeight: 600, color: "#0F172A", outline: "none" }}
            />
            <span style={{ fontSize: 11, color: "#94A3B8" }}>–</span>
            <input
              type="date"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              title="Sampai Tanggal"
              style={{ border: "none", background: "transparent", fontSize: 12, fontWeight: 600, color: "#0F172A", outline: "none" }}
            />
          </div>

          {/* SORT SELECT */}
          <select
            value={sortBy}
            onChange={(e: any) => setSortBy(e.target.value)}
            style={{
              height: 38,
              padding: "0 12px",
              borderRadius: 9,
              border: "1px solid #CBD5E1",
              background: "#FFFFFF",
              fontSize: 12.5,
              fontWeight: 600,
              color: "#0F172A",
              minWidth: 150,
              outline: "none",
              cursor: "pointer",
            }}
          >
            <option value="newest">Terbaru (Tanggal)</option>
            <option value="oldest">Terlama</option>
            <option value="most_pcs">Pcs Terbanyak</option>
            <option value="most_meter">Meter Terbanyak</option>
          </select>
        </div>

        {/* BARIS 2: STATUS PO PILLS + STATUS CETAK PILLS */}
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10 }}>
          {/* STATUS FILTER PILLS */}
          <div style={{ display: "flex", background: "#F1F5F9", padding: 3, borderRadius: 9, gap: 2, flexWrap: "wrap" }}>
            <button
              type="button"
              onClick={() => setFilterStatus("all")}
              className={`btn ${filterStatus === "all" ? "btn-primary" : ""}`}
              style={{ padding: "5px 11px", fontSize: 12, borderRadius: 7, height: 32, ...(filterStatus !== "all" ? { background: "transparent", border: "none", color: "var(--text-secondary)" } : {}) }}
            >
              Semua ({data.length})
            </button>
            <button
              type="button"
              onClick={() => setFilterStatus("belum_terbit")}
              className={`btn ${filterStatus === "belum_terbit" ? "btn-primary" : ""}`}
              style={{ padding: "5px 11px", fontSize: 12, borderRadius: 7, height: 32, ...(filterStatus !== "belum_terbit" ? { background: "transparent", border: "none", color: "var(--text-secondary)" } : {}) }}
            >
              Belum Terbit PO ({stats.belumTerbitCount})
            </button>
            <button
              type="button"
              onClick={() => setFilterStatus("sudah_terbit")}
              className={`btn ${filterStatus === "sudah_terbit" ? "btn-primary" : ""}`}
              style={{ padding: "5px 11px", fontSize: 12, borderRadius: 7, height: 32, ...(filterStatus !== "sudah_terbit" ? { background: "transparent", border: "none", color: "var(--text-secondary)" } : {}) }}
            >
              Sudah Ada PO ({stats.sudahTerbitCount})
            </button>
            <button
              type="button"
              onClick={() => setFilterStatus("ready")}
              className={`btn ${filterStatus === "ready" ? "btn-primary" : ""}`}
              style={{ padding: "5px 11px", fontSize: 12, borderRadius: 7, height: 32, ...(filterStatus !== "ready" ? { background: "transparent", border: "none", color: "var(--text-secondary)" } : {}) }}
            >
              Siap Jahit ({data.filter(d => (d.sizeBreakdown || []).reduce((sum: number, s: any) => sum + (s.sisa !== undefined ? s.sisa : (Number(s.jumlah) || 0)), 0) > 0 && d.status !== "Draft").length})
            </button>
            <button
              type="button"
              onClick={() => setFilterStatus("done")}
              className={`btn ${filterStatus === "done" ? "btn-primary" : ""}`}
              style={{ padding: "5px 11px", fontSize: 12, borderRadius: 7, height: 32, ...(filterStatus !== "done" ? { background: "transparent", border: "none", color: "var(--text-secondary)" } : {}) }}
            >
              Selesai Dibagi
            </button>
            <button
              type="button"
              onClick={() => setFilterStatus("draft")}
              className={`btn ${filterStatus === "draft" ? "btn-primary" : ""}`}
              style={{ padding: "5px 11px", fontSize: 12, borderRadius: 7, height: 32, ...(filterStatus !== "draft" ? { background: "transparent", border: "none", color: "var(--text-secondary)" } : {}) }}
            >
              Draft ({stats.draftCount})
            </button>
          </div>

          {/* STATUS CETAK FILTER + RESET */}
          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            <div style={{ display: "flex", background: "#F1F5F9", padding: 3, borderRadius: 9, gap: 2 }}>
              {(
                [
                  ["all", "Semua Cetak"],
                  ["belum_cetak", `Belum Dicetak (${belumCetakCount})`],
                  ["sudah_cetak", `Sudah Dicetak (${sudahCetakCount})`],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setFilterPrint(key)}
                  style={{
                    border: "none",
                    borderRadius: 7,
                    padding: "5px 10px",
                    height: 32,
                    fontSize: 11.5,
                    fontWeight: 700,
                    cursor: "pointer",
                    background: filterPrint === key ? (key === "belum_cetak" ? "#D97706" : "#0F172A") : "transparent",
                    color: filterPrint === key ? "#FFFFFF" : "#475569",
                  }}
                >
                  {label}
                </button>
              ))}
            </div>
            {hasActiveFilter && (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery("");
                  setFilterTukang("all");
                  setFilterModel("all");
                  setFilterPrint("all");
                  setFilterStatus("all");
                  setDateFrom("");
                  setDateTo("");
                }}
                style={{
                  border: "1px solid #FECACA",
                  background: "#FEF2F2",
                  color: "#DC2626",
                  borderRadius: 8,
                  padding: "6px 10px",
                  fontSize: 11.5,
                  fontWeight: 700,
                  cursor: "pointer",
                }}
              >
                Reset Filter
              </button>
            )}
          </div>
        </div>
      </div>

      {/* TABLE DAFTAR PEMOTONGAN KAIN */}
      {loading ? (
        <div className="card" style={{ padding: 48, textAlign: "center", color: "var(--text-secondary)" }}>
          Memuat data pemotongan kain...
        </div>
      ) : (
        <div className="card" style={{ overflowX: "auto" }}>
          <table className="table" style={{ width: "100%", borderCollapse: "collapse", minWidth: 1080 }}>
            <thead>
              <tr style={{ background: "var(--bg-app)", borderBottom: "1px solid var(--border-color)" }}>
                <th style={{ padding: "14px 16px", textAlign: "left", fontSize: 12, fontWeight: 700, color: "var(--text-secondary)" }}>NO & TANGGAL</th>
                <th style={{ padding: "14px 16px", textAlign: "left", fontSize: 12, fontWeight: 700, color: "var(--text-secondary)" }}>TUKANG POTONG</th>
                <th style={{ padding: "14px 16px", textAlign: "left", fontSize: 12, fontWeight: 700, color: "var(--text-secondary)" }}>KAIN & MODEL</th>
                <th style={{ padding: "14px 16px", textAlign: "left", fontSize: 12, fontWeight: 700, color: "var(--text-secondary)" }}>SPESIFIKASI JAHITAN & AKSESORIS</th>
                <th style={{ padding: "14px 16px", textAlign: "left", fontSize: 12, fontWeight: 700, color: "var(--text-secondary)" }}>HASIL POTONGAN (STOCK)</th>
                <th style={{ padding: "14px 16px", textAlign: "left", fontSize: 12, fontWeight: 700, color: "var(--text-secondary)", minWidth: 200 }}>STATUS PENERBITAN PO</th>
                <th style={{ padding: "14px 16px", textAlign: "right", fontSize: 12, fontWeight: 700, color: "var(--text-secondary)", minWidth: 230 }}>AKSI</th>
              </tr>
            </thead>
            <tbody>
              {filteredData.map(item => {
                const sisa = (item.sizeBreakdown || []).reduce((sum: number, s: any) => sum + (s.sisa !== undefined ? s.sisa : (Number(s.jumlah) || 0)), 0);
                const isHabis = sisa <= 0 && item.status !== "Draft";
                const aksesorisCount = (item.item_pendukung_used || []).length;
                const docNo = `PO-POT-${String(item.id).padStart(4, "0")}`;
                const poList = item.distribusi || [];
                const poCount = poList.length;
                const totalPcsTerbit = poList.reduce((sum: number, d: any) => sum + (Number(d.jumlahTerbit) || 0), 0);

                return (
                  <React.Fragment key={item.id}>
                    <tr
                      onClick={() => setExpandedId(expandedId === item.id ? null : item.id)}
                      style={{
                        opacity: isHabis ? 0.75 : 1,
                        cursor: "pointer",
                        background: expandedId === item.id ? "rgba(37, 99, 235, 0.04)" : "transparent",
                        transition: "all 0.15s ease",
                        borderBottom: "1px solid var(--border-color)"
                      }}
                    >
                      {/* NO & TANGGAL */}
                      <td style={{ padding: "14px 16px", whiteSpace: "nowrap" }}>
                        <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 3 }}>
                          <ChevronRight
                            size={14}
                            color="#64748B"
                            style={{ transform: expandedId === item.id ? "rotate(90deg)" : "rotate(0deg)", transition: "transform 0.15s", flexShrink: 0 }}
                          />
                          <span style={{ fontSize: 11, fontWeight: 800, fontFamily: "monospace", background: "#F1F5F9", color: "#334155", padding: "2px 7px", borderRadius: 5 }}>
                            {docNo}
                          </span>
                        </div>
                        <div style={{ fontWeight: 800, color: "var(--text-primary)", fontSize: 13, paddingLeft: 20 }}>{item.tanggal}</div>
                        {item.target_selesai && (() => {
                          const targetTime = new Date(item.target_selesai + "T00:00:00").getTime();
                          const todayTime = new Date(new Date().toISOString().slice(0, 10) + "T00:00:00").getTime();
                          const diffDays = Number.isFinite(targetTime) ? Math.round((targetTime - todayTime) / 86400000) : null;
                          const isOverdue = !isHabis && diffDays !== null && diffDays < 0;
                          const isNear = !isHabis && diffDays !== null && diffDays >= 0 && diffDays <= 3;
                          return (
                            <div style={{ fontSize: 11, color: isOverdue ? "#DC2626" : isNear ? "#D97706" : "#059669", marginTop: 3, paddingLeft: 20, display: "flex", alignItems: "center", gap: 4, whiteSpace: "nowrap", fontWeight: 700 }}>
                              <Clock size={11} style={{ flexShrink: 0 }} />
                              <span>Target: {item.target_selesai}</span>
                              {!isHabis && diffDays !== null && (
                                <span style={{ fontSize: 10, padding: "1px 5px", borderRadius: 4, background: isOverdue ? "#FEE2E2" : isNear ? "#FEF3C7" : "#ECFDF5" }}>
                                  {diffDays < 0 ? `Lewat ${Math.abs(diffDays)} hr` : diffDays === 0 ? "Hari ini" : `${diffDays} hr`}
                                </span>
                              )}
                            </div>
                          );
                        })()}
                      </td>

                      {/* TUKANG POTONG */}
                      <td style={{ padding: "14px 16px" }}>
                        <div style={{ fontWeight: 800, color: "var(--text-primary)", fontSize: 14 }}>{item.tukang_potong_nama}</div>
                        <div style={{ display: "inline-block", fontSize: 10, fontWeight: 800, background: "#EFF6FF", color: "#2563EB", border: "1px solid #DBEAFE", padding: "2px 8px", borderRadius: 4, marginTop: 4 }}>
                          Kode: {item.tukang_potong_kode}
                        </div>
                        {(() => {
                          const supirObj = item.supir_nama
                            ? { nama: item.supir_nama }
                            : supirList.find((s: any) => String(s.id) === String(item.supir_id));
                          return supirObj?.nama ? (
                            <div style={{ fontSize: 11, color: "#64748B", marginTop: 4, fontWeight: 600 }}>
                              Kurir: <strong style={{ color: "#334155" }}>{supirObj.nama}</strong>
                            </div>
                          ) : null;
                        })()}
                      </td>

                      {/* KAIN & MODEL */}
                      <td style={{ padding: "14px 16px" }}>
                        <div style={{ fontWeight: 700, color: "var(--text-primary)" }}>{item.nama_barang}</div>
                        <div style={{ marginTop: 2, color: "#0F172A", fontWeight: 800, fontSize: 13 }}>
                          Pola: <span style={{ color: "#2563EB" }}>{item.model}</span>
                        </div>
                        {(item.target_warna || item.warna) && (() => {
                          const breakdownMap = new Map<string, number>();
                          if (Array.isArray(item.target_warna_breakdown)) {
                            item.target_warna_breakdown.forEach((wb: any) => {
                              const k = String(wb?.warna || "").trim().toLowerCase();
                              const q = Number(wb?.jumlah || 0);
                              if (k && q > 0) breakdownMap.set(k, q);
                            });
                          }
                          return (
                            <div style={{ display: "flex", gap: 4, flexWrap: "wrap", marginTop: 4 }}>
                              {String(item.target_warna || item.warna).split(",").map((w: string) => w.trim()).filter(Boolean).map((w: string, widx: number) => {
                                const qty = breakdownMap.get(w.toLowerCase());
                                return (
                                  <span key={widx} style={{ fontSize: 10, fontWeight: 800, color: "#1D4ED8", background: "#EFF6FF", border: "1px solid #BFDBFE", padding: "1px 6px", borderRadius: 4 }}>
                                    {w}{qty ? ` (${qty})` : ""}
                                  </span>
                                );
                              })}
                            </div>
                          );
                        })()}
                        {(() => {
                          const rollCount = (item.selectedRolls || []).length;
                          const ikatCount = Array.isArray(item.roll_breakdown) && item.roll_breakdown.length > 0 ? item.roll_breakdown.length : 0;
                          const cmVal = Number(item.pemakaian_cm || 0);
                          const effStyle = cmVal <= 0
                            ? { bg: "#F1F5F9", color: "#64748B" }
                            : cmVal <= 115
                              ? { bg: "#ECFDF5", color: "#047857" }
                              : cmVal <= 130
                                ? { bg: "#FFFBEB", color: "#B45309" }
                                : { bg: "#FEF2F2", color: "#DC2626" };
                          return (
                            <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap", fontSize: 11, color: "var(--text-secondary)", marginTop: 5 }}>
                              <span style={{ fontWeight: 700, color: "#334155" }}>
                                {Number(item.meter_kain || 0).toLocaleString("id-ID", { maximumFractionDigits: 2 })} m
                              </span>
                              <span>•</span>
                              <span>{rollCount} Roll{ikatCount > 0 ? ` (${ikatCount} Ikat)` : ""}</span>
                              {cmVal > 0 && (
                                <span style={{ fontSize: 10.5, fontWeight: 800, padding: "1px 6px", borderRadius: 5, background: effStyle.bg, color: effStyle.color }}>
                                  {cmVal} cm/pcs
                                </span>
                              )}
                            </div>
                          );
                        })()}
                      </td>

                      {/* SPESIFIKASI JAHITAN */}
                      <td style={{ padding: "14px 16px" }}>
                        <div style={{ fontSize: 12 }}>
                          {item.jenis_jahitan ? (
                            <div style={{ color: "var(--text-primary)" }}><strong>Jahit:</strong> {item.jenis_jahitan}</div>
                          ) : (!item.tipe_benang && !item.tipe_resleting && aksesorisCount === 0) ? (
                            <div style={{ color: "var(--text-muted)" }}>Standar</div>
                          ) : null}
                          {item.tipe_benang && (
                            <div style={{ color: "#4F46E5", marginTop: 2 }}><strong>Benang:</strong> {item.tipe_benang}</div>
                          )}
                          {item.tipe_resleting && (
                            <div style={{ color: "#0284C7", marginTop: 2 }}><strong>Resleting:</strong> {item.tipe_resleting}</div>
                          )}
                          {aksesorisCount > 0 && (
                            <div style={{ marginTop: 4, display: "flex", flexWrap: "wrap", gap: 4 }}>
                              {(item.item_pendukung_used || []).slice(0, 2).map((ak: any, akIdx: number) => (
                                <span key={akIdx} style={{ fontSize: 10.5, background: "#ECFDF5", color: "#065F46", border: "1px solid #A7F3D0", padding: "1px 6px", borderRadius: 4, fontWeight: 700 }}>
                                  {ak.nama_item} ({ak.qty} {ak.satuan || "pcs"})
                                </span>
                              ))}
                              {aksesorisCount > 2 && (
                                <span style={{ fontSize: 10, background: "#F1F5F9", color: "#475569", padding: "1px 6px", borderRadius: 4, fontWeight: 700 }}>
                                  +{aksesorisCount - 2} lainnya
                                </span>
                              )}
                            </div>
                          )}
                        </div>
                      </td>

                      {/* HASIL POTONGAN STOCK */}
                      <td style={{ padding: "14px 16px" }}>
                        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                          <div style={{ fontWeight: 900, fontSize: 17, color: "var(--color-primary)" }}>
                            {item.total_pcs} <span style={{ fontSize: 12, fontWeight: 600 }}>pcs</span>
                          </div>
                          {item.status === "Draft" ? (
                            <span style={{ fontSize: 10, fontWeight: 800, background: "#FEF3C7", color: "#B45309", padding: "2px 8px", borderRadius: 12, border: "1px solid #FDE68A" }}>
                              Draft
                            </span>
                          ) : isHabis ? (
                            <span style={{ fontSize: 10, fontWeight: 800, background: "#ECFDF5", color: "#059669", padding: "2px 8px", borderRadius: 12, border: "1px solid #A7F3D0" }}>
                              Selesai Dibagi
                            </span>
                          ) : (
                            <span style={{ fontSize: 10, fontWeight: 800, background: "#EFF6FF", color: "#1D4ED8", padding: "2px 8px", borderRadius: 12, border: "1px solid #BFDBFE" }}>
                              Sisa: {sisa} pcs
                            </span>
                          )}
                        </div>
                        <div style={{ display: "flex", gap: 4, marginTop: 6, flexWrap: "wrap" }}>
                          {(item.sizeBreakdown || []).map((s: any, idx: number) => (
                            <div key={idx} style={{ padding: "2px 6px", background: "var(--bg-app)", borderRadius: 4, fontSize: 11, fontWeight: 700, border: "1px solid var(--border-color)" }}>
                              {s.size}: <span style={{ color: "#2563EB" }}>{s.jumlah}</span>
                            </div>
                          ))}
                        </div>
                      </td>

                      {/* STATUS PENERBITAN PO */}
                      <td style={{ padding: "14px 16px" }}>
                        {item.status === "Draft" ? (
                          <div>
                            <div style={{ display: "inline-flex", alignItems: "center", gap: 5, padding: "3px 8px", borderRadius: 6, fontSize: 11, fontWeight: 800, background: "#FEF3C7", color: "#B45309", border: "1px solid #FDE68A" }}>
                              <Clock size={12} /> Belum Terbit PO (Draft)
                            </div>
                            <div style={{ fontSize: 11, color: "var(--text-muted)", marginTop: 4, lineHeight: 1.3 }}>
                              SPK potong masih draft. Simpan permanen untuk terbitkan PO.
                            </div>
                          </div>
                        ) : poCount === 0 ? (
                          <div>
                            <div style={{ display: "inline-flex", alignItems: "center", gap: 5, padding: "3px 8px", borderRadius: 6, fontSize: 11, fontWeight: 800, background: "#F1F5F9", color: "#475569", border: "1px solid #E2E8F0" }}>
                              <AlertCircle size={12} color="#64748B" /> Belum Diterbitkan PO
                            </div>
                            <div style={{ fontSize: 11, color: "#2563EB", fontWeight: 700, marginTop: 4, lineHeight: 1.3 }}>
                              Utuh 100% ({sisa.toLocaleString("id-ID")} pcs)
                            </div>
                            <div style={{ fontSize: 10, color: "var(--text-secondary)", marginTop: 1 }}>
                              Siap dialokasikan ke CMT
                            </div>
                          </div>
                        ) : sisa > 0 ? (
                          <div>
                            <div style={{ display: "inline-flex", alignItems: "center", gap: 5, padding: "3px 8px", borderRadius: 6, fontSize: 11, fontWeight: 800, background: "#F5F3FF", color: "#6D28D9", border: "1px solid #DDD6FE" }}>
                              <CheckCircle2 size={12} color="#7C3AED" /> Sebagian Terbit ({poCount} PO)
                            </div>
                            <div style={{ fontSize: 11, fontWeight: 800, color: "var(--text-primary)", marginTop: 4 }}>
                              Terbit: <span style={{ color: "#7C3AED" }}>{totalPcsTerbit.toLocaleString("id-ID")} pcs</span> • Sisa: <span style={{ color: "#2563EB" }}>{sisa.toLocaleString("id-ID")} pcs</span>
                            </div>
                            <div style={{ display: "flex", gap: 4, flexWrap: "wrap", marginTop: 4 }}>
                              {poList.map((po: any, pIdx: number) => (
                                <Link
                                  key={pIdx}
                                  href="/daftar-spk"
                                  onClick={(e) => e.stopPropagation()}
                                  style={{
                                    fontSize: 10,
                                    fontWeight: 800,
                                    background: "#EDE9FE",
                                    color: "#5B21B6",
                                    padding: "2px 6px",
                                    borderRadius: 4,
                                    textDecoration: "none",
                                    display: "inline-flex",
                                    alignItems: "center",
                                    gap: 3
                                  }}
                                  title={`No PO: ${po.noPo} - CMT: ${po.vendor_nama} (${po.jumlahTerbit} pcs)`}
                                >
                                  <span>{po.noPo}</span>
                                  {po.vendor_nama && <span style={{ fontWeight: 700, opacity: 0.9 }}>• {po.vendor_nama}</span>}
                                  <span style={{ opacity: 0.75 }}>({po.jumlahTerbit} pcs)</span>
                                </Link>
                              ))}
                            </div>
                          </div>
                        ) : (
                          <div>
                            <div style={{ display: "inline-flex", alignItems: "center", gap: 5, padding: "3px 8px", borderRadius: 6, fontSize: 11, fontWeight: 800, background: "#ECFDF5", color: "#065F46", border: "1px solid #A7F3D0" }}>
                              <CheckCircle2 size={12} color="#059669" /> Sudah Terbit Penuh ({poCount} PO)
                            </div>
                            <div style={{ fontSize: 11, fontWeight: 800, color: "#059669", marginTop: 4 }}>
                              Semua {item.total_pcs.toLocaleString("id-ID")} pcs terbit ke CMT
                            </div>
                            <div style={{ display: "flex", gap: 4, flexWrap: "wrap", marginTop: 4 }}>
                              {poList.map((po: any, pIdx: number) => (
                                <Link
                                  key={pIdx}
                                  href="/daftar-spk"
                                  onClick={(e) => e.stopPropagation()}
                                  style={{
                                    fontSize: 10,
                                    fontWeight: 800,
                                    background: "#D1FAE5",
                                    color: "#047857",
                                    padding: "2px 6px",
                                    borderRadius: 4,
                                    textDecoration: "none",
                                    display: "inline-flex",
                                    alignItems: "center",
                                    gap: 3
                                  }}
                                  title={`No PO: ${po.noPo} - CMT: ${po.vendor_nama} (${po.jumlahTerbit} pcs)`}
                                >
                                  <span>{po.noPo}</span>
                                  {po.vendor_nama && <span style={{ fontWeight: 700, opacity: 0.9 }}>• {po.vendor_nama}</span>}
                                  <span style={{ opacity: 0.75 }}>({po.jumlahTerbit} pcs)</span>
                                </Link>
                              ))}
                            </div>
                          </div>
                        )}
                      </td>

                      {/* AKSI */}
                      <td style={{ padding: "14px 16px", textAlign: "right", whiteSpace: "nowrap" }}>
                        <div style={{ display: "inline-flex", gap: 6, justifyContent: "flex-end", alignItems: "center", flexWrap: "nowrap" }} onClick={(e) => e.stopPropagation()}>
                          {/* CETAK PO DOT MATRIX 3-PLY */}
                          <Link
                            href={`/cetak-po-potongan/${item.id}`}
                            className="btn btn-secondary"
                            style={{
                              padding: "6px 10px",
                              fontSize: 12,
                              background: Number(item.print_count) > 0 ? "#ECFDF5" : "#EFF6FF",
                              color: Number(item.print_count) > 0 ? "#047857" : "#2563EB",
                              border: Number(item.print_count) > 0 ? "1px solid #A7F3D0" : "1px solid #BFDBFE",
                              display: "inline-flex",
                              alignItems: "center",
                              gap: 4,
                              textDecoration: "none",
                              fontWeight: 700,
                              borderRadius: 7,
                              whiteSpace: "nowrap",
                            }}
                            title={
                              Number(item.print_count) > 0
                                ? `Sudah dicetak ${item.print_count}x${item.last_printed_at ? ` · Terakhir ${new Date(item.last_printed_at).toLocaleString("id-ID")}` : ""}`
                                : "Belum pernah dicetak — klik untuk cetak SPK Potong 3-Ply"
                            }
                          >
                            <Printer size={14} /> {Number(item.print_count) > 0 ? `Dicetak (${item.print_count}×)` : "Cetak (3-Ply)"}
                          </Link>

                          {/* SHORTCUT TERBITKAN DRAFT 1-KLIK */}
                          {item.status === "Draft" && (
                            <button
                              type="button"
                              onClick={() => handlePublishDraft(item)}
                              className="btn btn-secondary"
                              style={{
                                padding: "6px 10px",
                                fontSize: 12,
                                background: "#ECFDF5",
                                color: "#047857",
                                border: "1px solid #6EE7B7",
                                display: "inline-flex",
                                alignItems: "center",
                                gap: 4,
                                fontWeight: 800,
                                borderRadius: 7,
                                cursor: "pointer",
                                whiteSpace: "nowrap",
                              }}
                              title="Ubah status Draft menjadi Siap Jahit (permanen)"
                            >
                              <Check size={14} /> Terbitkan
                            </button>
                          )}

                          {/* SHORTCUT BUAT PO JAHIT DARI SISA POTONGAN */}
                          {sisa > 0 && item.status !== "Draft" && (
                            <Link
                              href={`/buat-spk`}
                              className="btn btn-secondary"
                              style={{
                                padding: "6px 10px",
                                fontSize: 12,
                                background: "#ECFDF5",
                                color: "#065F46",
                                border: "1px solid #A7F3D0",
                                display: "inline-flex",
                                alignItems: "center",
                                gap: 4,
                                textDecoration: "none",
                                fontWeight: 700,
                                borderRadius: 6
                              }}
                              title={poCount > 0 ? "Terbitkan PO Tambahan untuk sisa potongan" : "Terbitkan SPK Jahit ke CMT"}
                            >
                              <ArrowUpRight size={14} /> {poCount > 0 ? "+ PO Sisa" : "Buat PO"}
                            </Link>
                          )}

                          {/* EDIT */}
                          <button
                            className="btn btn-secondary"
                            style={{ padding: "6px 10px", fontSize: 12, borderRadius: 6, fontWeight: 700 }}
                            onClick={() => {
                              setForm({
                                id: item.id,
                                tanggal: item.tanggal,
                                nama_barang: item.nama_barang,
                                meter_kain: item.meter_kain,
                                pemakaian_cm: item.pemakaian_cm,
                                tukang_potong_id: String(item.tukang_potong_id),
                                supir_id: item.supir_id ? String(item.supir_id) : "",
                                model: item.model,
                                target_warna: item.target_warna || item.warna || "",
                                target_warna_breakdown: item.target_warna_breakdown || [],
                                selectedRolls: item.selectedRolls || [],
                                roll_breakdown: item.roll_breakdown || [],
                                seri_per_tikel: item.seri_per_tikel || { M: 2, L: 2, XL: 4, XXL: 4, XXXL: 2 },
                                sizeBreakdown: item.sizeBreakdown || [{ size: "M", jumlah: "" }],
                                target_selesai: item.target_selesai || "",
                                jenis_jahitan: item.jenis_jahitan || "",
                                tipe_benang: item.tipe_benang || "",
                                tipe_resleting: item.tipe_resleting || "",
                                catatan_jahitan: item.catatan_jahitan || "",
                                isi_per_bundle: item.isi_per_bundle || 20,
                                item_pendukung_used: item.item_pendukung_used || []
                              });
                              setSubmitStatus(item.status || "Selesai");
                              setShowForm(true);
                            }}
                          >
                            Edit
                          </button>

                          {/* HAPUS */}
                          <button
                            className="btn"
                            style={{
                              padding: "6px 10px",
                              fontSize: 12,
                              borderRadius: 6,
                              background: sisa < item.total_pcs ? "#F1F5F9" : "#FEE2E2",
                              color: sisa < item.total_pcs ? "#94A3B8" : "#991B1B",
                              cursor: sisa < item.total_pcs ? "not-allowed" : "pointer",
                              border: "none",
                              fontWeight: 700
                            }}
                            onClick={() => {
                              if (sisa < item.total_pcs) {
                                alert("TIDAK DIIZINKAN: Sebagian/seluruh potongan kain ini sudah didistribusikan ke CMT (Sudah ada PO).");
                                return;
                              }
                              handleDelete(item.id);
                            }}
                            title={sisa < item.total_pcs ? "Tidak dapat dihapus karena sudah ada PO" : "Hapus pemotongan"}
                          >
                            Hapus
                          </button>
                        </div>
                      </td>
                    </tr>

                    {/* EXPANDED ROW UNTUK DETAIL HISTORI & AKSESORIS */}
                    {expandedId === item.id && (
                      <tr style={{ background: "var(--bg-app)" }}>
                        <td colSpan={7} style={{ padding: "16px 20px" }}>
                          <div style={{ background: "white", borderRadius: 12, padding: "20px 24px", border: "1px solid var(--border-color)", boxShadow: "0 2px 8px rgba(0,0,0,0.04)" }}>

                            {/* RINCIAN ROLL KAIN TERPAKAI & ESTIMASI HPP FULL (KAIN + AKSESORIS + POTONG + CMT + WASHING) */}
                            {(() => {
                              const matchedKain = dataKainList.find(
                                (k: any) => String(k.nama_kain || "").trim().toLowerCase() === String(item.nama_barang || "").trim().toLowerCase()
                              );
                              const hargaPerM = Number(matchedKain?.harga_beli || 0);
                              const totalNilaiKain = hargaPerM > 0 ? Math.round((Number(item.meter_kain) || 0) * hargaPerM) : 0;
                              const totalBiayaPendukung = (item.item_pendukung_used || []).reduce((sum: number, ak: any) => {
                                if (ak.sumber === "cmt") return sum;
                                const master = itemPendukungList.find((ip: any) => Number(ip.id) === Number(ak.item_id));
                                const h = Number(master?.harga_beli || ak.harga_beli || 0);
                                return sum + Math.round(h * (Number(ak.qty) || 0));
                              }, 0);
                              const pcsItem = Number(item.total_pcs || 0);
                              const hppKainPcs = totalNilaiKain > 0 && pcsItem > 0 ? Math.round(totalNilaiKain / pcsItem) : 0;
                              const hppAksPcs = totalBiayaPendukung > 0 && pcsItem > 0 ? Math.round(totalBiayaPendukung / pcsItem) : 0;
                              const matchedTp = tukangPotong.find((t: any) => Number(t.id) === Number(item.tukang_potong_id));
                              const upahPotongPcs = Number(matchedTp?.tarif_per_pcs || 0);
                              const firstCmtNama = Array.isArray(item.distribusi) && item.distribusi[0]?.vendor_nama ? item.distribusi[0].vendor_nama : undefined;
                              const cmtEst = getStageTariffPerPcs(item.model, "cmt", firstCmtNama);
                              const washEst = getStageTariffPerPcs(item.model, "washing");
                              const hppFullPerPcs = hppKainPcs + hppAksPcs + upahPotongPcs + cmtEst.tarif + washEst.tarif;
                              const totalModalFull = pcsItem > 0 ? hppFullPerPcs * pcsItem : totalNilaiKain + totalBiayaPendukung;
                              return (
                                <div style={{ marginBottom: 16, borderBottom: "1px solid var(--border-color)", paddingBottom: 14 }}>
                                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8, marginBottom: 10 }}>
                                    <h4 style={{ fontSize: 13, fontWeight: 800, color: "var(--text-primary)", margin: 0, display: "flex", alignItems: "center", gap: 6 }}>
                                      <Layers size={16} color="#2563EB" /> Rincian Roll Kain yang Dipotong ({(item.selectedRolls || []).length} Roll · {Number(item.meter_kain || 0).toLocaleString("id-ID", { maximumFractionDigits: 2 })} m):
                                    </h4>
                                    {hppFullPerPcs > 0 && (
                                      <div style={{ display: "inline-flex", alignItems: "center", gap: 8, flexWrap: "wrap", fontSize: 11, background: "#F0FDF4", border: "1px solid #BBF7D0", color: "#065F46", padding: "5px 11px", borderRadius: 8, fontWeight: 700 }}>
                                        <span>Est. HPP Full: <strong style={{ fontSize: 12, color: "#047857" }}>Rp {hppFullPerPcs.toLocaleString("id-ID")}/pcs</strong></span>
                                        <span style={{ opacity: 0.4 }}>|</span>
                                        <span style={{ color: "#334155", fontWeight: 600 }}>
                                          Kain Rp {hppKainPcs.toLocaleString("id-ID")}
                                          {hppAksPcs > 0 ? ` + Aks Rp ${hppAksPcs.toLocaleString("id-ID")}` : ""}
                                          {upahPotongPcs > 0 ? ` + Potong Rp ${upahPotongPcs.toLocaleString("id-ID")}` : ""}
                                          {cmtEst.tarif > 0 ? ` + CMT Rp ${cmtEst.tarif.toLocaleString("id-ID")}` : ""}
                                          {washEst.tarif > 0 ? ` + Wash Rp ${washEst.tarif.toLocaleString("id-ID")}` : ""}
                                        </span>
                                        <span style={{ opacity: 0.4 }}>|</span>
                                        <span>Total: <strong>Rp {totalModalFull.toLocaleString("id-ID")}</strong></span>
                                      </div>
                                    )}
                                  </div>
                                  {Array.isArray(item.roll_breakdown) && item.roll_breakdown.length > 0 ? (
                                    <div style={{ overflowX: "auto" }}>
                                      <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12 }}>
                                        <thead>
                                          <tr style={{ background: "#F8FAFC", borderBottom: "1px solid #E2E8F0", textAlign: "left", color: "#64748B" }}>
                                            <th style={{ padding: "7px 10px" }}>Roll / Ikat</th>
                                            <th style={{ padding: "7px 10px" }}>Panjang</th>
                                            <th style={{ padding: "7px 10px" }}>Tikel</th>
                                            <th style={{ padding: "7px 10px" }}>Hasil (pcs)</th>
                                            <th style={{ padding: "7px 10px" }}>Rincian Size</th>
                                          </tr>
                                        </thead>
                                        <tbody>
                                          {item.roll_breakdown.map((rb: any, rIdx: number) => (
                                            <tr key={rIdx} style={{ borderBottom: "1px solid #F1F5F9" }}>
                                              <td style={{ padding: "7px 10px", fontWeight: 800, color: "#1D4ED8" }}>Roll #{rIdx + 1}</td>
                                              <td style={{ padding: "7px 10px", fontWeight: 700 }}>{Number(rb.meter || 0).toLocaleString("id-ID", { maximumFractionDigits: 2 })} m</td>
                                              <td style={{ padding: "7px 10px", color: "#475569", fontWeight: 600 }}>
                                                {rb.tikel ? `${rb.tikel} × ${rb.pcs_per_tikel || 0}` : "-"}
                                              </td>
                                              <td style={{ padding: "7px 10px", fontWeight: 800, color: "#0F172A" }}>{rb.total_pcs || 0} pcs</td>
                                              <td style={{ padding: "7px 10px" }}>
                                                <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
                                                  {Object.entries(rb.sizes || {}).filter(([, v]) => Number(v) > 0).map(([sz, qty]) => (
                                                    <span key={sz} style={{ fontSize: 11, fontWeight: 700, background: "#EFF6FF", color: "#1D4ED8", padding: "1px 6px", borderRadius: 4 }}>
                                                      {sz}: {String(qty)}
                                                    </span>
                                                  ))}
                                                </div>
                                              </td>
                                            </tr>
                                          ))}
                                        </tbody>
                                      </table>
                                    </div>
                                  ) : (
                                    <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                                      {(item.selectedRolls || []).map((r: any, idx: number) => (
                                        <div key={idx} style={{ background: "#F8FAFC", border: "1px solid #E2E8F0", borderRadius: 8, padding: "6px 12px", fontSize: 12, display: "inline-flex", alignItems: "center", gap: 6 }}>
                                          <span style={{ fontWeight: 800, color: "#2563EB" }}>Roll #{idx + 1}</span>
                                          <span style={{ fontWeight: 800, color: "#0F172A" }}>{Number(r.meter || 0).toLocaleString("id-ID", { maximumFractionDigits: 2 })} m</span>
                                        </div>
                                      ))}
                                      {(item.selectedRolls || []).length === 0 && (
                                        <span style={{ fontSize: 12, color: "var(--text-muted)" }}>Data roll spesifik tidak tercatat (manual meter).</span>
                                      )}
                                    </div>
                                  )}
                                </div>
                              );
                            })()}

                            {/* RINCIAN BAHAN PENDUKUNG */}
                            {item.item_pendukung_used && item.item_pendukung_used.length > 0 && (
                              <div style={{ marginBottom: 16, borderBottom: "1px solid var(--border-color)", paddingBottom: 14 }}>
                                <h4 style={{ fontSize: 13, fontWeight: 800, color: "var(--text-primary)", marginBottom: 8, display: "flex", alignItems: "center", gap: 6 }}>
                                  <Package size={16} color="#059669" /> Bahan Pendukung / Aksesoris yang Dikeluarkan dari Gudang:
                                </h4>
                                <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                                  {item.item_pendukung_used.map((it: any, idx: number) => (
                                    <div key={idx} style={{ background: "var(--bg-app)", border: "1px solid var(--border-color)", borderRadius: 6, padding: "6px 10px", fontSize: 12 }}>
                                      <div style={{ fontWeight: 700, color: "var(--text-primary)" }}>{it.nama_item}</div>
                                      <div style={{ color: "#059669", fontWeight: 800, marginTop: 2 }}>
                                        {it.qty} {it.satuan} <span style={{ color: "var(--text-secondary)", fontWeight: "normal" }}>({it.kategori})</span>
                                      </div>
                                    </div>
                                  ))}
                                </div>
                              </div>
                            )}

                            {/* HISTORI DISTRIBUSI KE CMT */}
                            <h4 style={{ marginBottom: 10, fontSize: 13, fontWeight: 800, color: "var(--text-primary)", display: "flex", alignItems: "center", gap: 6 }}>
                              <CheckCircle2 size={16} color="#10B981" /> Histori Distribusi ke CMT / SPK Jahit
                            </h4>
                            {item.distribusi && item.distribusi.length > 0 ? (
                              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12 }}>
                                <thead>
                                  <tr style={{ borderBottom: "1px solid var(--border-color)", textAlign: "left", color: "var(--text-secondary)" }}>
                                    <th style={{ padding: "8px 12px" }}>No PO (Induk)</th>
                                    <th style={{ padding: "8px 12px" }}>Tanggal Terbit</th>
                                    <th style={{ padding: "8px 12px" }}>CMT Tujuan</th>
                                    <th style={{ padding: "8px 12px" }}>Total (pcs)</th>
                                    <th style={{ padding: "8px 12px" }}>Rincian Size</th>
                                  </tr>
                                </thead>
                                <tbody>
                                  {item.distribusi.map((d: any, idx: number) => (
                                    <tr key={idx} style={{ borderBottom: "1px solid var(--border-color)" }}>
                                      <td style={{ padding: "10px 12px" }}>
                                        <Link href="/daftar-spk" style={{ fontWeight: 800, color: "#2563EB", textDecoration: "none" }}>
                                          {d.noPo}
                                        </Link>
                                      </td>
                                      <td style={{ padding: "10px 12px", color: "var(--text-secondary)" }}>
                                        {d.tanggal ? new Date(d.tanggal).toLocaleDateString("id-ID") : "-"}
                                      </td>
                                      <td style={{ padding: "10px 12px", color: "var(--text-primary)", fontWeight: 700 }}>{d.vendor_nama}</td>
                                      <td style={{ padding: "10px 12px", color: "#10B981", fontWeight: 800 }}>{d.jumlahTerbit} pcs</td>
                                      <td style={{ padding: "10px 12px" }}>
                                        {(d.sizeBreakdown || []).map((s: any, i: number) => (
                                          <span key={i} style={{ marginRight: 6, background: "#EFF6FF", color: "#1D4ED8", padding: "2px 6px", borderRadius: 4, fontWeight: 700, fontSize: 11 }}>
                                            {s.size}: {s.jumlah}
                                          </span>
                                        ))}
                                      </td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            ) : (
                              <div style={{ color: "var(--text-muted)", fontSize: 12 }}>Belum ada PO Produksi yang mengambil stok kain ini.</div>
                            )}
                          </div>
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              })}
              {filteredData.length === 0 && (
                <tr>
                  <td colSpan={7} style={{ textAlign: "center", padding: 48, color: "var(--text-secondary)" }}>
                    Tidak ada data pemotongan kain yang cocok dengan pencarian / filter.
                  </td>
                </tr>
              )}
            </tbody>
            {filteredData.length > 0 && (
              <tfoot>
                <tr style={{ background: "#F8FAFC", borderTop: "2px solid #E2E8F0", fontWeight: 800, fontSize: 12.5, color: "#0F172A" }}>
                  <td colSpan={2} style={{ padding: "12px 16px" }}>
                    TOTAL FILTER ({filteredData.length} Batch)
                  </td>
                  <td style={{ padding: "12px 16px", color: "#2563EB" }}>
                    {filteredSummary.totalMeter.toLocaleString("id-ID", { maximumFractionDigits: 2 })} m • {filteredSummary.totalRoll} Roll
                  </td>
                  <td style={{ padding: "12px 16px", color: "#64748B", fontWeight: 600 }}>
                    Rata-rata: {filteredSummary.totalPcs > 0 ? Math.round((filteredSummary.totalMeter * 100) / filteredSummary.totalPcs * 10) / 10 : 0} cm/pcs
                  </td>
                  <td style={{ padding: "12px 16px", color: "#0F172A" }}>
                    {filteredSummary.totalPcs.toLocaleString("id-ID")} pcs
                    {filteredSummary.totalSisa > 0 && (
                      <span style={{ marginLeft: 6, fontSize: 11, color: "#D97706" }}>
                        (Sisa {filteredSummary.totalSisa.toLocaleString("id-ID")} pcs)
                      </span>
                    )}
                  </td>
                  <td colSpan={2} style={{ padding: "12px 16px", textAlign: "right", color: "#64748B", fontWeight: 600 }}>
                    Klik baris mana saja untuk melihat detail Roll, Tikel & Distribusi CMT
                  </td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      )}

      {/* MODAL INPUT / EDIT HASIL POTONGAN & SPK POTONG (MODERN WORKSPACE) */}
      {showForm && (() => {
        const modalMeterKain = Number(form.meter_kain) || 0;
        const modalEstimasiCm = Number(form.pemakaian_cm) || 0;
        const modalKonsumsiAktualCm = totalPcs > 0 ? (modalMeterKain * activeFaktorKonsumsi) / totalPcs : 0;
        const hasTargetPolaPembanding = manualKonsumsiOverride && modalEstimasiCm > 0;
        const modalPotensiPcsTeoritis = hasTargetPolaPembanding
          ? Math.floor((modalMeterKain * activeFaktorKonsumsi) / modalEstimasiCm)
          : (modalMeterKain > 0 ? Math.floor((modalMeterKain * activeFaktorKonsumsi) / 115) : 0);
        const modalSelisihOutput = totalPcs - modalPotensiPcsTeoritis;

        const modalRasioEfisiensi = hasTargetPolaPembanding && modalKonsumsiAktualCm > 0
          ? (modalKonsumsiAktualCm / modalEstimasiCm) * 100
          : 0;

        let efisiensiLabel = "Normal / Standar";
        let efisiensiColor = "#2563EB";
        let efisiensiBg = "#EFF6FF";
        let efisiensiBorder = "#BFDBFE";
        let efisiensiDesc = "Konsumsi kain sesuai dengan kisaran wajar pola celana konveksi (95–130 cm/pcs).";

        if (modalKonsumsiAktualCm > 140) {
          efisiensiLabel = "⚠️ Konsumsi Terlalu Tinggi (Cek Tikel / PCS)";
          efisiensiColor = "#DC2626";
          efisiensiBg = "#FEF2F2";
          efisiensiBorder = "#FECACA";
          efisiensiDesc = `Realisasi ${modalKonsumsiAktualCm.toFixed(1)} cm/pcs jauh di atas batas wajar celana (95–130 cm/pcs). Cek kembali jumlah Tikel atau total PCS pada Langkah 5.`;
        } else if (modalKonsumsiAktualCm > 0 && modalKonsumsiAktualCm < 65) {
          efisiensiLabel = "⚠️ Konsumsi Terlalu Rendah (Cek Meter / PCS)";
          efisiensiColor = "#D97706";
          efisiensiBg = "#FFFBEB";
          efisiensiBorder = "#FDE68A";
          efisiensiDesc = `Realisasi ${modalKonsumsiAktualCm.toFixed(1)} cm/pcs sangat rendah — pastikan panjang kain atau jumlah pcs sudah sesuai.`;
        } else if (hasTargetPolaPembanding && modalKonsumsiAktualCm > 0) {
          if (modalRasioEfisiensi < 98) {
            efisiensiLabel = "Sangat Hemat Kain";
            efisiensiColor = "#059669";
            efisiensiBg = "#ECFDF5";
            efisiensiBorder = "#A7F3D0";
            efisiensiDesc = `Realisasi ${modalKonsumsiAktualCm.toFixed(1)} cm/pcs lebih hemat daripada target pola ${modalEstimasiCm} cm/pcs.`;
          } else if (modalRasioEfisiensi <= 112) {
            efisiensiLabel = "Standar & Optimal";
            efisiensiColor = "#2563EB";
            efisiensiBg = "#EFF6FF";
            efisiensiBorder = "#BFDBFE";
            efisiensiDesc = `Realisasi ${modalKonsumsiAktualCm.toFixed(1)} cm/pcs sangat presisi mendekati target pola ${modalEstimasiCm} cm/pcs.`;
          } else if (modalRasioEfisiensi <= 135) {
            efisiensiLabel = "Pola Rumit / Variasi Pecah Pola";
            efisiensiColor = "#D97706";
            efisiensiBg = "#FFFBEB";
            efisiensiBorder = "#FDE68A";
            efisiensiDesc = `Realisasi ${modalKonsumsiAktualCm.toFixed(1)} cm/pcs wajar untuk pola bertingkat, variasi saku, & limbah perca.`;
          } else {
            efisiensiLabel = "Konsumsi Tinggi (Perlu Review)";
            efisiensiColor = "#DC2626";
            efisiensiBg = "#FEF2F2";
            efisiensiBorder = "#FECACA";
            efisiensiDesc = `Konsumsi ${modalKonsumsiAktualCm.toFixed(1)} cm/pcs melebihi estimasi standar (+${(modalRasioEfisiensi - 100).toFixed(0)}%). Cek susunan mal potong.`;
          }
        } else if (modalKonsumsiAktualCm > 0) {
          if (modalKonsumsiAktualCm < 95) {
            efisiensiLabel = "Hemat Kain";
            efisiensiColor = "#059669";
            efisiensiBg = "#ECFDF5";
            efisiensiBorder = "#A7F3D0";
            efisiensiDesc = `Realisasi ${modalKonsumsiAktualCm.toFixed(1)} cm/pcs lebih hemat dari rata-rata standar celana (95–130 cm/pcs).`;
          } else if (modalKonsumsiAktualCm <= 130) {
            efisiensiLabel = "Wajar & Optimal";
            efisiensiColor = "#2563EB";
            efisiensiBg = "#EFF6FF";
            efisiensiBorder = "#BFDBFE";
            efisiensiDesc = `Realisasi ${modalKonsumsiAktualCm.toFixed(1)} cm/pcs berada dalam kisaran wajar celana (95–130 cm/pcs).`;
          } else {
            efisiensiLabel = "Pola Rumit / Konsumsi Agak Tinggi";
            efisiensiColor = "#D97706";
            efisiensiBg = "#FFFBEB";
            efisiensiBorder = "#FDE68A";
            efisiensiDesc = `Realisasi ${modalKonsumsiAktualCm.toFixed(1)} cm/pcs sedikit di atas rata-rata (95–130 cm/pcs); wajar untuk model longgar / pecah pola.`;
          }
        }

        const modalMatchedKain = dataKainList.find(
          (k: any) => String(k.nama_kain || "").trim().toLowerCase() === String(form.nama_barang || "").trim().toLowerCase()
        );
        const modalHargaKainPerM = Number(modalMatchedKain?.harga_beli || 0);
        const modalTotalNilaiKain = modalHargaKainPerM > 0 ? Math.round(modalMeterKain * modalHargaKainPerM) : 0;
        const modalBiayaPendukung = (form.item_pendukung_used || []).reduce((sum, it: any) => {
          if (it.sumber === "cmt") return sum;
          const master = itemPendukungList.find((ip: any) => Number(ip.id) === Number(it.item_id));
          const h = Number(master?.harga_beli || 0);
          return sum + Math.round(h * (Number(it.qty) || 0));
        }, 0);
        const modalBiayaBeliOrder = (form.item_pendukung_used || []).reduce((sum, it: any) => {
          const isBenang = /benang/i.test(String(it.kategori || it.nama_item || ""));
          const sumber = it.sumber || (isBenang ? "cmt" : "beli_order");
          if (sumber !== "beli_order") return sum;
          const master = itemPendukungList.find((ip: any) => Number(ip.id) === Number(it.item_id));
          const h = Number(master?.harga_beli || 0);
          return sum + Math.round(h * (Number(it.qty) || 0));
        }, 0);
        const modalTotalModalBahan = modalTotalNilaiKain + modalBiayaPendukung;
        const modalHppKainPerPcs = modalTotalNilaiKain > 0 && totalPcs > 0 ? Math.round(modalTotalNilaiKain / totalPcs) : 0;
        const modalHppPendukungPerPcs = modalBiayaPendukung > 0 && totalPcs > 0 ? Math.round(modalBiayaPendukung / totalPcs) : 0;
        const modalHppBahanPerPcs = modalTotalModalBahan > 0 && totalPcs > 0 ? Math.round(modalTotalModalBahan / totalPcs) : 0;

        // Upah Tukang Potong, CMT, & Washing untuk Full HPP per Pcs
        const modalTukangObj = tukangPotong.find((t: any) => String(t.id) === String(form.tukang_potong_id));
        const modalUpahPotongPcs = Number(modalTukangObj?.tarif_per_pcs || 0);
        const modalUpahPotongTotal = totalPcs > 0 ? modalUpahPotongPcs * totalPcs : 0;
        const editingRecord = form.id ? data.find((d: any) => Number(d.id) === Number(form.id)) : null;
        const editingCmtNama = editingRecord?.distribusi?.[0]?.vendor_nama;
        const modalCmtEst = getStageTariffPerPcs(form.model, "cmt", editingCmtNama);
        const modalWashEst = getStageTariffPerPcs(form.model, "washing");
        const modalFullHppPerPcs = modalHppKainPerPcs + modalHppPendukungPerPcs + modalUpahPotongPcs + modalCmtEst.tarif + modalWashEst.tarif;
        const modalTotalBiayaFull = totalPcs > 0
          ? modalTotalModalBahan + modalUpahPotongTotal + (modalCmtEst.tarif * totalPcs) + (modalWashEst.tarif * totalPcs)
          : modalTotalModalBahan;

        const modalIsiPerBundle = Number(form.isi_per_bundle) || 20;
        const modalTotalBundle = Math.floor(totalPcs / modalIsiPerBundle);
        const modalSisaBundlePcs = totalPcs % modalIsiPerBundle;
        const modalActiveBundleCount =
          ikatMode === "per_roll" && Array.isArray(form.roll_breakdown) && form.roll_breakdown.length > 0
            ? form.roll_breakdown.length
            : modalTotalBundle;
        const modalSelectedTukang = tukangPotong.find(tp => String(tp.id) === String(form.tukang_potong_id));

        // Indikator kelengkapan langkah 1-6
        const step1Ok = Boolean(form.tanggal && form.tukang_potong_id && form.model);
        const step2Ok = Boolean(form.nama_barang && modalMeterKain > 0);
        const step3Ok = Boolean(form.jenis_jahitan || form.tipe_benang || form.tipe_resleting);
        const step4EmptyQtyCount = (form.item_pendukung_used || []).filter((it: any) => {
          const isBenang = /benang/i.test(String(it.kategori || it.nama_item || ""));
          const smb = it.sumber || (isBenang ? "cmt" : "beli_order");
          return smb !== "cmt" && !(Number(it.qty) > 0);
        }).length;
        const step5Ok = totalPcs > 0;

        // ── REKOMENDASI CERDAS PEMBAGIAN UKURAN (SMART SIZE ALLOCATOR) ──
        const SIZE_WEIGHTS: Record<string, number> = {
          XS: 5, S: 8, M: 24, L: 30, XL: 26, XXL: 12, "2XL": 12, "3XL": 7, "4XL": 4,
          "27": 5, "28": 8, "29": 12, "30": 18, "31": 18, "32": 18, "33": 12, "34": 8, "35": 6, "36": 6, "38": 5,
          "2": 10, "4": 15, "6": 20, "8": 25, "10": 25, "12": 15,
        };

        const computeSmartSizeDistribution = (mode: "laris" | "rata") => {
          const rows = form.sizeBreakdown.length > 0 ? form.sizeBreakdown : [{ size: "M", jumlah: "" }];
          const n = rows.length;
          if (modalPotensiPcsTeoritis <= 0 || n === 0) return [];

          const weights = rows.map((r, i) => {
            if (mode === "rata") return 1;
            const key = String(r.size || "").trim().toUpperCase();
            if (SIZE_WEIGHTS[key] !== undefined) return SIZE_WEIGHTS[key];
            // Fallback kurva lonceng otomatis untuk ukuran custom
            const mid = (n - 1) / 2;
            const dist = Math.abs(i - mid);
            return Math.max(1, Math.round((n - dist) * 10));
          });
          const weightSum = weights.reduce((a, b) => a + b, 0) || 1;

          const unit = roundSmartToBundle ? modalIsiPerBundle : 1;
          const totalUnits = Math.floor(modalPotensiPcsTeoritis / unit);
          if (totalUnits <= 0) {
            return rows.map((r) => ({ size: r.size, jumlah: 0 }));
          }

          // Largest Remainder Method agar jumlah tepat pas dengan totalUnits
          const raw = weights.map((w) => (w / weightSum) * totalUnits);
          const floors = raw.map((v) => Math.floor(v));
          let rem = totalUnits - floors.reduce((a, b) => a + b, 0);
          const order = raw
            .map((v, idx) => ({ idx, frac: v - floors[idx] }))
            .sort((a, b) => b.frac - a.frac);
          for (let k = 0; k < rem; k++) {
            floors[order[k % order.length].idx] += 1;
          }

          return rows.map((r, idx) => ({
            size: r.size,
            jumlah: floors[idx] * unit,
          }));
        };

        const smartPreviewLaris = computeSmartSizeDistribution("laris");
        const smartPreviewLarisTotal = smartPreviewLaris.reduce((s, r) => s + r.jumlah, 0);

        const applySmartDistribution = (mode: "laris" | "rata") => {
          const allocated = computeSmartSizeDistribution(mode);
          if (!allocated.length) return;
          const newTotal = allocated.reduce((s, r) => s + r.jumlah, 0);
          // Jika ada varian warna yang sudah dipilih dan jumlahnya masih 0, sekalian bantu bagi rata ke warna
          let updatedWarna = form.target_warna_breakdown || [];
          if (updatedWarna.length > 0 && updatedWarna.every((w) => !w.jumlah)) {
            const perColor = Math.floor(newTotal / updatedWarna.length);
            let remColor = newTotal - perColor * updatedWarna.length;
            updatedWarna = updatedWarna.map((w) => {
              const extra = remColor > 0 ? 1 : 0;
              if (remColor > 0) remColor--;
              return { ...w, jumlah: perColor + extra };
            });
          }
          setPinnedSizes({});
          setForm({
            ...form,
            sizeBreakdown: allocated.map((a) => ({ size: a.size, jumlah: String(a.jumlah) })),
            target_warna_breakdown: updatedWarna,
          });
          toast.success(
            mode === "laris"
              ? `Pembagian ukuran Proporsi Laris diterapkan (${newTotal.toLocaleString("id-ID")} pcs)!`
              : `Pembagian ukuran Bagi Rata diterapkan (${newTotal.toLocaleString("id-ID")} pcs)!`
          );
        };

        // ── AUTO-SEIMBANGKAN UKURAN LAIN SAAT 1 UKURAN DIUBAH ──
        const handleSizeQtyChange = (editedIdx: number, rawValue: string) => {
          const updated = form.sizeBreakdown.map((r) => ({ ...r }));
          updated[editedIdx].jumlah = rawValue;

          if (!autoRebalanceSizes || modalPotensiPcsTeoritis <= 0 || updated.length <= 1) {
            setForm({ ...form, sizeBreakdown: updated });
            return;
          }

          // Baris yang sedang diedit + baris yang dikunci (🔒) dipertahankan nilainya
          const isLocked = (i: number) => i === editedIdx || !!pinnedSizes[i];
          const lockedSum = updated.reduce((sum, r, i) => (isLocked(i) ? sum + (Number(r.jumlah) || 0) : sum), 0);
          const otherIndices = updated.map((_, i) => i).filter((i) => !isLocked(i));

          if (otherIndices.length === 0) {
            setForm({ ...form, sizeBreakdown: updated });
            return;
          }

          const remainingPcs = Math.max(0, modalPotensiPcsTeoritis - lockedSum);
          const unit = roundSmartToBundle ? modalIsiPerBundle : 1;
          const totalUnits = Math.floor(remainingPcs / unit);

          if (totalUnits <= 0) {
            otherIndices.forEach((i) => {
              updated[i].jumlah = "0";
            });
            setForm({ ...form, sizeBreakdown: updated });
            return;
          }

          // Hitung bobot proporsional ukuran lain agar tetap realistis
          const weights = otherIndices.map((i) => {
            const key = String(updated[i].size || "").trim().toUpperCase();
            if (SIZE_WEIGHTS[key] !== undefined) return SIZE_WEIGHTS[key];
            return 10;
          });
          const weightSum = weights.reduce((a, b) => a + b, 0) || 1;
          const raw = weights.map((w) => (w / weightSum) * totalUnits);
          const floors = raw.map((v) => Math.floor(v));
          let rem = totalUnits - floors.reduce((a, b) => a + b, 0);
          const order = raw
            .map((v, idx) => ({ idx, frac: v - floors[idx] }))
            .sort((a, b) => b.frac - a.frac);
          for (let k = 0; k < rem; k++) {
            floors[order[k % order.length].idx] += 1;
          }

          otherIndices.forEach((rowIdx, pos) => {
            updated[rowIdx].jumlah = String(floors[pos] * unit);
          });

          setForm({ ...form, sizeBreakdown: updated });
        };

        return (
          <div className="spk-modal-backdrop" style={{ position: "fixed", inset: 0, background: "rgba(15, 23, 42, 0.75)", backdropFilter: "blur(8px)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 9999 }}>
            <style>{`
              .spk-modal-backdrop { padding: 16px; }
              .spk-modal-shell { background: white; width: 98vw; max-width: 1600px; border-radius: 20px; overflow: hidden; box-shadow: 0 25px 80px rgba(0,0,0,0.35); display: flex; flex-direction: column; max-height: 95vh; }
              .spk-modal-header { padding: 18px 28px; display: flex; justify-content: space-between; align-items: center; gap: 14px; background: linear-gradient(135deg, #0F172A 0%, #1E293B 100%); color: white; position: relative; flex-shrink: 0; }
              .spk-modal-title-row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
              .spk-modal-metrics-wrap { display: flex; align-items: center; gap: 12px; flex-shrink: 0; }
              .spk-modal-metrics { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; background: rgba(255, 255, 255, 0.08); backdrop-filter: blur(10px); border-radius: 10px; padding: 6px 14px; }
              .spk-modal-body { overflow-y: auto; overflow-x: hidden; flex: 1; padding: 20px 28px; background: #F1F5F9; -webkit-overflow-scrolling: touch; }
              .spk-modal-grid { display: grid; grid-template-columns: 1.08fr 1fr 1.15fr; gap: 20px; align-items: start; }
              .spk-modal-grid > div { min-width: 0; }
              .spk-date-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin-bottom: 12px; align-items: end; }
              .spk-modal-footer { padding: 14px 28px; display: flex; justify-content: space-between; align-items: center; gap: 12px; background: white; border-top: 1px solid #E2E8F0; flex-shrink: 0; }
              .spk-confirm-choices { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
              @media (max-width: 1179px) {
                .spk-modal-grid { grid-template-columns: 1fr 1fr; gap: 14px; }
                .spk-modal-header { flex-direction: column; align-items: stretch; padding: 14px 18px; gap: 10px; }
                .spk-modal-title-row { padding-right: 40px; }
                .spk-modal-close { position: absolute !important; top: 12px; right: 12px; }
                .spk-modal-metrics-wrap { width: 100%; }
                .spk-modal-metrics { width: 100%; padding: 7px 10px; gap: 7px; }
              }
              @media (max-width: 767px) {
                .spk-modal-backdrop { padding: 0; }
                .spk-modal-shell { width: 100vw; max-width: 100vw; border-radius: 0; height: 100dvh; max-height: 100dvh; }
                .spk-modal-header { padding: 12px 14px; gap: 8px; }
                .spk-modal-header h2 { font-size: 15px !important; line-height: 1.25 !important; }
                .spk-modal-sub { display: none; }
                .spk-modal-icon { width: 34px !important; height: 34px !important; border-radius: 9px !important; flex-shrink: 0; }
                .spk-modal-body { padding: 10px 10px 16px; }
                .spk-modal-grid { grid-template-columns: 1fr; gap: 12px; }
                .spk-modal-grid > div > div { padding: 14px 14px !important; border-radius: 14px !important; }
                .spk-modal-footer { padding: 10px 12px; gap: 8px; }
                .spk-modal-footer-status { font-size: 10.5px !important; line-height: 1.3; }
                .spk-confirm-choices { grid-template-columns: 1fr; }
              }
              @media (max-width: 420px) {
                .spk-date-grid { grid-template-columns: 1fr; gap: 10px; }
              }
            `}</style>
            <div className="spk-modal-shell">

              {/* MODAL HEADER */}
              <div className="spk-modal-header">
                <div style={{ display: "flex", alignItems: "center", gap: 12, minWidth: 0 }}>
                  <div className="spk-modal-icon" style={{ width: 44, height: 44, borderRadius: 12, background: "linear-gradient(135deg, #3B82F6 0%, #1D4ED8 100%)", display: "flex", alignItems: "center", justifyContent: "center", color: "white", boxShadow: "0 4px 14px rgba(37,99,235,0.45)", flexShrink: 0 }}>
                    <Scissors size={20} />
                  </div>
                  <div style={{ minWidth: 0 }}>
                    <div className="spk-modal-title-row">
                      <h2 style={{ color: "white", margin: 0, fontSize: 18, fontWeight: 900, letterSpacing: "-0.3px" }}>
                        {form.id ? "Edit Data Pemotongan & SPK Potong" : "Form Order Pemotongan Kain & Alokasi Bahan (SPK Potong)"}
                      </h2>
                      <span style={{ background: "rgba(59, 130, 246, 0.25)", color: "#93C5FD", padding: "2px 8px", borderRadius: 6, fontSize: 10.5, fontWeight: 800, letterSpacing: "0.4px", whiteSpace: "nowrap" }}>
                        {form.id ? `PO-POT-${String(form.id).padStart(4, "0")}` : "DRAFT BARU"}
                      </span>
                      <span style={{
                        background: submitStatus === "Draft" ? "rgba(245, 158, 11, 0.25)" : "rgba(16, 185, 129, 0.25)",
                        color: submitStatus === "Draft" ? "#FCD34D" : "#6EE7B7",
                        padding: "2px 8px",
                        borderRadius: 6,
                        fontSize: 10,
                        fontWeight: 800,
                        whiteSpace: "nowrap"
                      }}>
                        {submitStatus === "Draft" ? "STATUS: DRAFT" : "STATUS: SIAP JAHIT"}
                      </span>
                    </div>
                    <div className="spk-modal-sub" style={{ fontSize: 12, color: "#94A3B8", marginTop: 4 }}>
                      Konfigurasi alokasi kain roll gudang, spesifikasi jahitan &amp; benang/resleting, target hasil potongan, dan bahan pendukung.
                    </div>
                  </div>
                </div>

                {/* HEADER METRICS STRIP & CLOSE BUTTON */}
                <div className="spk-modal-metrics-wrap">
                  <div className="spk-modal-metrics">
                    <div style={{ fontSize: 11, color: "#94A3B8", whiteSpace: "nowrap" }}>
                      Roll: <strong style={{ color: "white" }}>{form.selectedRolls.length}</strong>
                    </div>
                    <div style={{ color: "rgba(255,255,255,0.2)" }}>|</div>
                    <div style={{ fontSize: 11, color: "#94A3B8", whiteSpace: "nowrap" }}>
                      Kain: <strong style={{ color: "#60A5FA" }}>{form.meter_kain.toLocaleString("id-ID")}m</strong>
                    </div>
                    <div style={{ color: "rgba(255,255,255,0.2)" }}>|</div>
                    <div style={{ fontSize: 11, color: "#94A3B8", whiteSpace: "nowrap" }}>
                      Target: <strong style={{ color: "#34D399" }}>{totalPcs.toLocaleString("id-ID")} pcs</strong>
                    </div>
                    <div style={{ color: "rgba(255,255,255,0.2)" }}>|</div>
                    <div style={{ fontSize: 11, color: "#94A3B8", whiteSpace: "nowrap" }}>
                      Bundle: <strong style={{ color: "#FBBF24" }}>{modalActiveBundleCount} Ikat</strong>
                    </div>
                    {modalKonsumsiAktualCm > 0 && (
                      <>
                        <div style={{ color: "rgba(255,255,255,0.2)" }}>|</div>
                        <div style={{ fontSize: 11, color: "#94A3B8", whiteSpace: "nowrap" }}>
                          Aktual: <strong style={{ color: "#F472B6" }}>{modalKonsumsiAktualCm.toFixed(1)} cm</strong>
                        </div>
                      </>
                    )}
                  </div>

                  <button
                    type="button"
                    className="spk-modal-close"
                    onClick={() => setShowForm(false)}
                    style={{ background: "rgba(255, 255, 255, 0.14)", border: "none", width: 34, height: 34, borderRadius: "50%", cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", color: "white", transition: "all 0.2s", flexShrink: 0 }}
                    onMouseOver={e => e.currentTarget.style.background = "rgba(255, 255, 255, 0.25)"}
                    onMouseOut={e => e.currentTarget.style.background = "rgba(255, 255, 255, 0.14)"}
                  >
                    <X size={16} />
                  </button>
                </div>
              </div>

              {/* MODAL BODY (RESPONSIVE 3-COL DESKTOP / 2-COL TABLET / 1-COL MOBILE) */}
              <div className="spk-modal-body">
                <form id="form-pemotongan" onSubmit={handleSave}>
                  <div className="spk-modal-grid">

                    {/* KOLOM 1: INFORMASI ORDER & ALOKASI KAIN */}
                    <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>

                      {/* CARD 1: DOKUMEN & TUKANG POTONG */}
                      <div style={{ background: "white", padding: "20px 22px", borderRadius: 16, border: "none", boxShadow: "0 4px 20px rgba(0,0,0,0.04)" }}>
                        <div style={{ fontSize: 12, fontWeight: 900, color: "#1E293B", textTransform: "uppercase", letterSpacing: 0.6, marginBottom: 14, display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                            <span style={{ width: 8, height: 8, borderRadius: "50%", background: step1Ok ? "#10B981" : "#2563EB" }}></span>
                            1. Informasi Dokumen &amp; Penanggung Jawab
                          </div>
                          <span style={{ fontSize: 10, background: step1Ok ? "#DCFCE7" : "#EFF6FF", color: step1Ok ? "#15803D" : "#2563EB", padding: "2px 8px", borderRadius: 6, fontWeight: 800 }}>
                            {step1Ok ? "✓ 1/6 Lengkap" : "Langkah 1/6"}
                          </span>
                        </div>

                        {/* NOMOR PO POTONG CUSTOM + ANTREAN NOTA KAIN TERCETAK (1-KLIK ISI) */}
                        {!form.id && (
                          <div style={{ marginBottom: 12, padding: "10px 12px", borderRadius: 10, background: "#EFF6FF", border: "1px solid #BFDBFE", display: "flex", flexDirection: "column", gap: 8 }}>
                            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, flexWrap: "wrap" }}>
                              <div>
                                <div style={{ fontSize: 11, fontWeight: 800, color: "#1E3A8A" }}>
                                  Nomor PO Pemotongan (Custom / Sinkron Cetak Kain)
                                </div>
                                <div style={{ fontSize: 10, color: "#3B82F6", marginTop: 1 }}>
                                  Pilih dari nota tercetak di bawah, atau ketik nomor manual (misal <b>535</b>).
                                </div>
                              </div>
                              <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                                <span style={{ fontSize: 11.5, fontWeight: 900, fontFamily: "monospace", color: "#1E40AF", background: "#DBEAFE", padding: "5px 8px", borderRadius: 6 }}>
                                  PO-POT-{String(
                                    Number(form.custom_po_number) > 0
                                      ? Number(form.custom_po_number)
                                      : (Math.max(
                                          data.reduce((mx: number, p: any) => Math.max(mx, Number(p.id) || 0), 0),
                                          serverLastPrintedNum
                                        ) + 1)
                                  ).padStart(4, "0")}
                                </span>
                                <input
                                  type="number"
                                  min={1}
                                  placeholder="Auto"
                                  value={form.custom_po_number || ""}
                                  onChange={(e) => setForm({ ...form, custom_po_number: e.target.value.replace(/[^0-9]/g, "") })}
                                  style={{ width: 80, padding: "6px 8px", fontSize: 12, fontWeight: 800, borderRadius: 7, border: "1px solid #93C5FD", background: "white", textAlign: "center", fontFamily: "monospace" }}
                                />
                                <button
                                  type="button"
                                  onClick={() => loadPrintedQueue()}
                                  title="Sinkronkan ulang antrean nota cetak dari Cetak Kain & Bot Telegram"
                                  style={{ padding: "5px 8px", fontSize: 11, fontWeight: 800, borderRadius: 7, border: "1px solid #93C5FD", background: "white", color: "#1D4ED8", cursor: "pointer" }}
                                >
                                  ↻
                                </button>
                              </div>
                            </div>

                            {printedNotaQueue.length > 0 && (
                              <div style={{ borderTop: "1px dashed #93C5FD", paddingTop: 7 }}>
                                <div style={{ fontSize: 10, fontWeight: 800, color: "#1E40AF", marginBottom: 5 }}>
                                  📋 Nota Kain Sudah Dicetak &amp; Belum Diinput ({printedNotaQueue.length} lembar) — Klik untuk isi otomatis:
                                </div>
                                <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                                  {printedNotaQueue.map((item) => {
                                    const isSelected = String(form.custom_po_number || "") === String(item.poNum);
                                    const shortTukang = item.tukangNama ? item.tukangNama.split("[")[0].trim() : "";
                                    return (
                                      <div
                                        key={item.poNum}
                                        style={{
                                          display: "inline-flex",
                                          alignItems: "center",
                                          borderRadius: 7,
                                          border: isSelected ? "1.5px solid #1D4ED8" : "1px solid #93C5FD",
                                          background: isSelected ? "#1D4ED8" : "#FFFFFF",
                                          color: isSelected ? "#FFFFFF" : "#1E3A8A",
                                          overflow: "hidden",
                                        }}
                                      >
                                        <button
                                          type="button"
                                          onClick={() => {
                                            const matchedTukang = item.tukangId
                                              ? tukangPotong.find((t: any) => Number(t.id) === Number(item.tukangId))
                                              : null;
                                            const matchedKain = item.kainNama
                                              ? dataKainList.find((k: any) => k.nama_kain === item.kainNama)
                                              : null;
                                            const chosenModel = item.modelNama || "";
                                            const matchedKat = chosenModel
                                              ? kategoriList.find((k: any) => String(k.nama || "").trim().toUpperCase() === chosenModel.trim().toUpperCase())
                                              : null;
                                            const templateColors: string[] =
                                              matchedKat?.template_warna?.length > 0
                                                ? matchedKat.template_warna
                                                : matchedKat?.warna_options || [];
                                            setForm((prev) => ({
                                              ...prev,
                                              custom_po_number: String(item.poNum),
                                              tukang_potong_id: matchedTukang ? String(matchedTukang.id) : prev.tukang_potong_id,
                                              model: matchedKat ? matchedKat.nama : (chosenModel || prev.model),
                                              nama_barang: matchedKain ? matchedKain.nama_kain : prev.nama_barang,
                                              target_warna: templateColors.length > 0 ? templateColors.join(", ") : prev.target_warna,
                                              jenis_jahitan: matchedKat ? (matchedKat.default_jenis_jahitan || "") : prev.jenis_jahitan,
                                              tipe_benang: matchedKat ? (matchedKat.default_tipe_benang || "") : prev.tipe_benang,
                                              tipe_resleting: matchedKat ? (matchedKat.default_tipe_resleting || "") : prev.tipe_resleting,
                                              catatan_jahitan: matchedKat ? (matchedKat.default_catatan_jahitan || "") : prev.catatan_jahitan,
                                            }));
                                            if (matchedKat) {
                                              toast.success(`Data ${item.code} & spesifikasi kategori ${matchedKat.nama} otomatis terisi!`);
                                            }
                                          }}
                                          style={{
                                            border: "none",
                                            background: "transparent",
                                            color: "inherit",
                                            padding: "4px 8px",
                                            fontSize: 11,
                                            fontWeight: 800,
                                            cursor: "pointer",
                                            fontFamily: "monospace",
                                          }}
                                          title={`Isi otomatis: ${item.code}${shortTukang ? ` (${shortTukang})` : ""}${item.modelNama ? ` · ${item.modelNama}` : ""}${item.kainNama ? ` · ${item.kainNama}` : ""}`}
                                        >
                                          {item.code}{shortTukang ? ` · ${shortTukang}` : ""}
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => removePrintedQueueItem(item.poNum)}
                                          title="Hapus dari daftar antrean nota tercetak"
                                          style={{
                                            border: "none",
                                            borderLeft: isSelected ? "1px solid rgba(255,255,255,0.3)" : "1px solid #DBEAFE",
                                            background: "transparent",
                                            color: isSelected ? "#BFDBFE" : "#94A3B8",
                                            padding: "4px 6px",
                                            fontSize: 11,
                                            fontWeight: 900,
                                            cursor: "pointer",
                                          }}
                                        >
                                          ×
                                        </button>
                                      </div>
                                    );
                                  })}
                                </div>
                              </div>
                            )}
                          </div>
                        )}

                        <div className="spk-date-grid">
                          <div>
                            <label className="label" style={{ fontWeight: 700, fontSize: 11, marginBottom: 5, color: "#475569" }}>
                              Tanggal Kirim / Potong <span style={{ color: "#EF4444" }}>*</span>
                            </label>
                            <input
                              required
                              type="date"
                              className="form-control"
                              style={{ padding: "8px 12px", fontSize: 12, borderRadius: 8, border: "1px solid #CBD5E1" }}
                              value={form.tanggal}
                              onChange={e => setForm({ ...form, tanggal: e.target.value })}
                            />
                          </div>
                          <div>
                            <label className="label" style={{ fontWeight: 700, fontSize: 11, marginBottom: 5, color: "#475569", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                              <span>Target Selesai Jahit</span>
                              <span style={{ fontSize: 9, background: "#FEF3C7", color: "#92400E", padding: "1px 5px", borderRadius: 4, fontWeight: 800 }}>Wajib</span>
                            </label>
                            <input
                              required
                              type="date"
                              className="form-control"
                              style={{ padding: "8px 12px", fontSize: 12, borderRadius: 8, border: form.target_selesai ? "1.5px solid #10B981" : "1px solid #CBD5E1" }}
                              value={form.target_selesai}
                              onChange={e => setForm({ ...form, target_selesai: e.target.value })}
                              min={form.tanggal}
                            />
                          </div>
                        </div>

                        {form.tanggal && form.target_selesai && (
                          <div style={{ fontSize: 11, color: "#059669", marginBottom: 12, fontWeight: 700, background: "#ECFDF5", padding: "8px 12px", borderRadius: 8, border: "none", display: "flex", alignItems: "center", gap: 6 }}>
                            <Clock size={13} />
                            Estimasi Durasi Pengerjaan: {Math.ceil((new Date(form.target_selesai).getTime() - new Date(form.tanggal).getTime()) / (1000 * 60 * 60 * 24))} Hari Kalender
                          </div>
                        )}

                        <div style={{ marginBottom: 12 }}>
                          <label className="label" style={{ fontWeight: 700, fontSize: 11, marginBottom: 5, color: "#475569" }}>
                            Tukang Potong Penanggung Jawab <span style={{ color: "#EF4444" }}>*</span>
                          </label>
                          <select
                            required
                            className="form-control"
                            style={{ padding: "8px 12px", fontSize: 12, borderRadius: 8, border: "1px solid #CBD5E1" }}
                            value={form.tukang_potong_id}
                            onChange={e => setForm({ ...form, tukang_potong_id: e.target.value })}
                          >
                            <option value="">-- Pilih Tukang Potong --</option>
                            {tukangPotong.map(tp => (
                              <option key={tp.id} value={tp.id}>{tp.nama} (Kode: {tp.kode})</option>
                            ))}
                          </select>

                          {modalSelectedTukang && (
                            <div style={{ display: "flex", alignItems: "center", gap: 10, background: "#F8FAFC", border: "none", borderRadius: 8, padding: "8px 12px", marginTop: 6 }}>
                              <div style={{ width: 26, height: 26, borderRadius: "50%", background: "#2563EB", color: "white", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 10, fontWeight: 900 }}>
                                {modalSelectedTukang.kode || "TP"}
                              </div>
                              <div style={{ fontSize: 11, color: "#334155", display: "flex", alignItems: "center", gap: 8 }}>
                                <strong style={{ color: "#0F172A" }}>{modalSelectedTukang.nama}</strong>
                                <span style={{ color: "#64748B" }}>· Kode: <strong style={{ color: "#2563EB" }}>{modalSelectedTukang.kode}</strong></span>
                                <span style={{ fontSize: 9, background: "#DCFCE7", color: "#166534", padding: "2px 6px", borderRadius: 4, fontWeight: 700 }}>Aktif Potong</span>
                              </div>
                            </div>
                          )}
                        </div>

                        <div style={{ marginBottom: 12 }}>
                          <label className="label" style={{ fontWeight: 700, fontSize: 11, marginBottom: 5, color: "#475569", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                            <span>Supir Pengantar (Karyawan Internal)</span>
                            <Link href="/atur-vendor" style={{ fontSize: 10, color: "#059669", fontWeight: 700, textDecoration: "none" }}>
                              + Kelola Supir
                            </Link>
                          </label>
                          <select
                            className="form-control"
                            style={{ padding: "8px 12px", fontSize: 12, borderRadius: 8, border: "1px solid #CBD5E1" }}
                            value={form.supir_id}
                            onChange={e => setForm({ ...form, supir_id: e.target.value })}
                          >
                            <option value="">-- Pilih Supir Penanggung Jawab (Opsional) --</option>
                            {supirList.filter(s => s.aktif !== false).map(s => (
                              <option key={s.id} value={s.id}>
                                {s.nama}{s.kendaraan ? ` (${s.kendaraan})` : ""}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div>
                          <label className="label" style={{ fontWeight: 700, fontSize: 11, marginBottom: 5, color: "#475569" }}>
                            Model Pola / Kategori Produk <span style={{ color: "#EF4444" }}>*</span>
                          </label>
                          <select
                            required
                            className="form-control"
                            style={{ padding: "8px 12px", fontSize: 12, borderRadius: 8, border: "1px solid #CBD5E1" }}
                            value={form.model}
                            onChange={e => {
                              const chosenModel = e.target.value;
                              const matchedKat = kategoriList.find(k => k.nama === chosenModel);
                              const templateColors: string[] =
                                matchedKat?.template_warna?.length > 0
                                  ? matchedKat.template_warna
                                  : matchedKat?.warna_options || [];
                              const newTargetWarna = templateColors.length > 0 ? templateColors.join(", ") : form.target_warna;
                              const nextJenisJahitan = matchedKat?.default_jenis_jahitan || "";
                              const nextTipeBenang = matchedKat?.default_tipe_benang || "";
                              const nextTipeResleting = matchedKat?.default_tipe_resleting || "";
                              const nextCatatanJahitan = matchedKat?.default_catatan_jahitan || "";
                              const hasAutoSpecs = Boolean(
                                nextJenisJahitan || nextTipeBenang || nextTipeResleting || nextCatatanJahitan
                              );
                              setForm({
                                ...form,
                                model: chosenModel,
                                target_warna: newTargetWarna,
                                jenis_jahitan: nextJenisJahitan,
                                tipe_benang: nextTipeBenang,
                                tipe_resleting: nextTipeResleting,
                                catatan_jahitan: nextCatatanJahitan,
                              });
                              if (hasAutoSpecs) {
                                toast.success(`Spesifikasi jahitan & benang kategori ${chosenModel} otomatis diterapkan!`);
                              }
                            }}
                          >
                            <option value="">-- Pilih Model Pola --</option>
                            {kategoriList.map(k => (
                              <option key={k.id} value={k.nama}>
                                {k.nama} {k.is_marketplace ? `· 🛒 Online Shop (${k.total_barang || 0} Barang)` : ""}
                              </option>
                            ))}
                          </select>

                          {/* Info Banner jika kategori berasal dari toko online */}
                          {(() => {
                            const matchedKat = kategoriList.find(k => k.nama === form.model);
                            if (!matchedKat) return null;
                            return (
                              <div style={{ marginTop: 8, background: matchedKat.is_marketplace ? "#ECFDF5" : "#EFF6FF", border: `1px solid ${matchedKat.is_marketplace ? "#A7F3D0" : "#BFDBFE"}`, borderRadius: 8, padding: "8px 10px" }}>
                                <div style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 11, fontWeight: 800, color: matchedKat.is_marketplace ? "#065F46" : "#1E40AF" }}>
                                  <span>{matchedKat.is_marketplace ? "🛒" : "📐"}</span>
                                  <span>{matchedKat.is_marketplace ? "Kategori Terhubung dengan Online Shop API" : "Model Pola Konveksi"}</span>
                                </div>
                                <div style={{ fontSize: 11, color: matchedKat.is_marketplace ? "#047857" : "#3B82F6", marginTop: 2, lineHeight: 1.4 }}>
                                  {matchedKat.deskripsi || `Kategori ${matchedKat.nama}`}
                                  {matchedKat.linked_barang?.length > 0 && (
                                    <div style={{ marginTop: 4, fontWeight: 600 }}>
                                      📦 Produk: {matchedKat.linked_barang.map((b: any) => `${b.nama} (${b.kode || b.warna || "SKU"})`).join(", ")}
                                    </div>
                                  )}
                                </div>
                              </div>
                            );
                          })()}
                        </div>

                        <div style={{ marginTop: 12 }}>
                          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 6, marginBottom: 4 }}>
                            <label className="label" style={{ fontWeight: 700, fontSize: 11, color: "#475569", margin: 0 }}>
                              Rencana Warna Washing <span style={{ fontWeight: 600, color: "#64748B" }}>(Otomatis dari Kategori · Final diatur saat masuk Washing)</span>
                            </label>
                            <Link
                              href="/kategori"
                              style={{
                                border: "1px solid #93C5FD",
                                background: "#EFF6FF",
                                color: "#1D4ED8",
                                borderRadius: 6,
                                padding: "2px 8px",
                                fontSize: 10,
                                fontWeight: 800,
                                textDecoration: "none",
                              }}
                              title="Atur daftar variasi warna master langsung di halaman Kategori Produk"
                            >
                              ⚙️ Atur Warna di Kategori →
                            </Link>
                          </div>

                          {/* Quick Preset Buttons (Multi-Select Toggle) */}
                          <div style={{ display: "flex", gap: 5, flexWrap: "wrap", marginBottom: 8 }}>
                            {(() => {
                              const matchedKat = kategoriList.find(k => k.nama === form.model);
                              const presets = Array.from(new Set([
                                ...(matchedKat?.warna_options || []),
                                "Retro Fold", "Raw Denim Fold", "Medium Blue", "Snow Black", "Light Blue", "Biowash", "Dark Indigo"
                              ]));
                              return presets.map(w => {
                                const currentList = (form.target_warna || "").split(",").map(s => s.trim()).filter(Boolean);
                                const isSelected = currentList.some(item => item.toLowerCase() === w.toLowerCase());
                                return (
                                  <button
                                    key={w}
                                    type="button"
                                    onClick={() => {
                                      let nextList: string[];
                                      if (isSelected) {
                                        nextList = currentList.filter(item => item.toLowerCase() !== w.toLowerCase());
                                      } else {
                                        nextList = [...currentList, w];
                                      }
                                      setForm({ ...form, target_warna: nextList.join(", ") });
                                    }}
                                    style={{
                                      padding: "3px 8px",
                                      borderRadius: 6,
                                      fontSize: 10.5,
                                      fontWeight: 700,
                                      border: isSelected ? "1.5px solid #2563EB" : "1px solid #CBD5E1",
                                      background: isSelected ? "#2563EB" : "white",
                                      color: isSelected ? "white" : "#475569",
                                      cursor: "pointer",
                                      display: "inline-flex",
                                      alignItems: "center",
                                      gap: 3,
                                      transition: "all 0.15s ease"
                                    }}
                                  >
                                    {isSelected ? "✓" : "+"} {w}
                                  </button>
                                );
                              });
                            })()}
                          </div>

                          <input
                            type="text"
                            className="form-control"
                            placeholder="Contoh: Retro Fold, Raw Denim, Medium Blue (klik tombol atau ketik bebas)..."
                            style={{ padding: "8px 12px", fontSize: 12, borderRadius: 8, border: "1px solid #CBD5E1", width: "100%", background: "#F8FAFC" }}
                            value={form.target_warna}
                            onChange={e => setForm({ ...form, target_warna: e.target.value })}
                          />

                          {/* Selected Tags Display */}
                          {form.target_warna && (
                            <div style={{ display: "flex", gap: 5, flexWrap: "wrap", marginTop: 6 }}>
                              {form.target_warna.split(",").map(s => s.trim()).filter(Boolean).map((w, idx) => (
                                <span
                                  key={idx}
                                  style={{
                                    display: "inline-flex",
                                    alignItems: "center",
                                    gap: 4,
                                    fontSize: 10.5,
                                    fontWeight: 800,
                                    padding: "2px 8px",
                                    borderRadius: 5,
                                    background: "#EFF6FF",
                                    color: "#1D4ED8",
                                    border: "1px solid #BFDBFE"
                                  }}
                                >
                                  {w}
                                  <button
                                    type="button"
                                    onClick={() => {
                                      const currentList = form.target_warna.split(",").map(s => s.trim()).filter(Boolean);
                                      const nextList = currentList.filter((_, i) => i !== idx);
                                      const nextBd = (form.target_warna_breakdown || []).filter(b => b.warna.toLowerCase() !== w.toLowerCase());
                                      setForm({ ...form, target_warna: nextList.join(", "), target_warna_breakdown: nextBd });
                                    }}
                                    style={{ background: "none", border: "none", color: "#64748B", cursor: "pointer", padding: 0, marginLeft: 2, fontSize: 11, fontWeight: 800, lineHeight: 1 }}
                                  >
                                    ✕
                                  </button>
                                </span>
                              ))}
                            </div>
                          )}

                          {/* Alokasi Jumlah Pcs per Varian Warna (SMART AUTO-REBALANCE) */}
                          {(() => {
                            const colors = (form.target_warna || "").split(",").map(s => s.trim()).filter(Boolean);
                            if (colors.length === 0) return null;
                            const breakdown = form.target_warna_breakdown || [];
                            const colorTargetTotal = totalPcs > 0 ? totalPcs : modalPotensiPcsTeoritis;
                            const getQty = (w: string) => {
                              const found = breakdown.find(b => b.warna.toLowerCase() === w.toLowerCase());
                              return found ? Number(found.jumlah) || 0 : 0;
                            };
                            const allocated = colors.reduce((s, c) => s + getQty(c), 0);
                            const isMatch = allocated === colorTargetTotal && colorTargetTotal > 0;

                            const handleAutoDistribute = (mode: "rata" | "prioritas") => {
                              if (!colors.length || colorTargetTotal <= 0) return;
                              setPinnedColors({});
                              const weights = colors.map((_, i) => {
                                if (mode === "rata" || colors.length === 1) return 1;
                                if (colors.length === 2) return i === 0 ? 60 : 40;
                                return i === 0 ? 50 : Math.round(50 / (colors.length - 1));
                              });
                              const wSum = weights.reduce((a, b) => a + b, 0) || 1;
                              const raw = weights.map(w => (w / wSum) * colorTargetTotal);
                              const floors = raw.map(v => Math.floor(v));
                              let rem = colorTargetTotal - floors.reduce((a, b) => a + b, 0);
                              const order = raw.map((v, i) => ({ i, frac: v - floors[i] })).sort((a, b) => b.frac - a.frac);
                              for (let k = 0; k < rem; k++) floors[order[k % order.length].i] += 1;
                              const newBd = colors.map((c, i) => ({ warna: c, jumlah: floors[i] }));
                              setForm({ ...form, target_warna_breakdown: newBd });
                            };

                            const handleUpdateQty = (w: string, val: number) => {
                              const nextMap = new Map<string, number>();
                              colors.forEach(c => nextMap.set(c.toLowerCase(), getQty(c)));
                              nextMap.set(w.toLowerCase(), Math.max(0, val));

                              if (autoRebalanceColors && colorTargetTotal > 0 && colors.length > 1) {
                                const isLocked = (c: string) => c.toLowerCase() === w.toLowerCase() || !!pinnedColors[c.toLowerCase()];
                                const lockedSum = colors.reduce((s, c) => (isLocked(c) ? s + (nextMap.get(c.toLowerCase()) || 0) : s), 0);
                                const unlocked = colors.filter(c => !isLocked(c));
                                if (unlocked.length > 0) {
                                  const remaining = Math.max(0, colorTargetTotal - lockedSum);
                                  const perCol = Math.floor(remaining / unlocked.length);
                                  let rem = remaining - perCol * unlocked.length;
                                  unlocked.forEach((c) => {
                                    const extra = rem > 0 ? 1 : 0;
                                    if (rem > 0) rem--;
                                    nextMap.set(c.toLowerCase(), perCol + extra);
                                  });
                                }
                              }

                              const newBd = colors.map(c => ({ warna: c, jumlah: nextMap.get(c.toLowerCase()) || 0 }));
                              setForm({ ...form, target_warna_breakdown: newBd });
                            };

                            const isWarnaAllocOpen = showWarnaAlloc || allocated > 0;
                            return (
                              <div style={{ marginTop: 10, background: "#F8FAFC", border: "1px solid #CBD5E1", borderRadius: 10, padding: "9px 12px" }}>
                                <div
                                  onClick={() => setShowWarnaAlloc(!isWarnaAllocOpen)}
                                  style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 6, cursor: "pointer" }}
                                >
                                  <div style={{ fontSize: 11, fontWeight: 800, color: "#1E293B", display: "flex", alignItems: "center", gap: 5 }}>
                                    <span>{isWarnaAllocOpen ? "▾" : "▸"}</span>
                                    <span>📊 Pembagian Pcs per Warna</span>
                                    <span style={{ fontSize: 9.5, fontWeight: 700, color: "#64748B" }}>(Opsional)</span>
                                  </div>
                                  {allocated === 0 ? (
                                    <span style={{ fontSize: 10, fontWeight: 700, padding: "2px 8px", borderRadius: 5, background: "#EFF6FF", color: "#1D4ED8", border: "1px solid #BFDBFE" }}>
                                      Atur nanti di Washing · Klik untuk isi
                                    </span>
                                  ) : colorTargetTotal > 0 ? (
                                    <span style={{
                                      fontSize: 10.5,
                                      fontWeight: 800,
                                      padding: "2px 8px",
                                      borderRadius: 5,
                                      background: isMatch ? "#DCFCE7" : allocated > colorTargetTotal ? "#FEE2E2" : "#FEF3C7",
                                      color: isMatch ? "#166534" : allocated > colorTargetTotal ? "#991B1B" : "#92400E",
                                      border: `1px solid ${isMatch ? "#BBF7D0" : allocated > colorTargetTotal ? "#FECACA" : "#FDE68A"}`
                                    }}>
                                      {isMatch
                                        ? `✅ Alokasi Pas: ${allocated.toLocaleString("id-ID")} pcs`
                                        : allocated > colorTargetTotal
                                          ? `⚠️ Lebih +${(allocated - colorTargetTotal).toLocaleString("id-ID")} pcs`
                                          : `Alokasi: ${allocated.toLocaleString("id-ID")} / ${colorTargetTotal.toLocaleString("id-ID")} pcs`}
                                    </span>
                                  ) : null}
                                </div>

                                {isWarnaAllocOpen && (
                                  <div style={{ marginTop: 8 }}>
                                    {colors.length > 1 && colorTargetTotal > 0 && (
                                      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 6, marginBottom: 8 }}>
                                        <div style={{ display: "flex", gap: 5, flexWrap: "wrap" }}>
                                          <button
                                            type="button"
                                            onClick={() => handleAutoDistribute("rata")}
                                            style={{ fontSize: 10, fontWeight: 800, padding: "3px 8px", borderRadius: 5, background: "#EEF2FF", color: "#4F46E5", border: "1px solid #C7D2FE", cursor: "pointer" }}
                                          >
                                            ⚡ Bagi Rata
                                          </button>
                                          <button
                                            type="button"
                                            onClick={() => handleAutoDistribute("prioritas")}
                                            style={{ fontSize: 10, fontWeight: 800, padding: "3px 8px", borderRadius: 5, background: "#EFF6FF", color: "#1D4ED8", border: "1px solid #BFDBFE", cursor: "pointer" }}
                                          >
                                            🔥 Prioritas #1 ({colors.length === 2 ? "60/40" : "50%"})
                                          </button>
                                        </div>
                                        <label
                                          title="Saat Anda mengubah jumlah 1 warna, warna lain otomatis menyesuaikan dari sisa total pcs"
                                          style={{ display: "inline-flex", alignItems: "center", gap: 4, fontSize: 10, fontWeight: 700, color: "#047857", cursor: "pointer" }}
                                        >
                                          <input
                                            type="checkbox"
                                            checked={autoRebalanceColors}
                                            onChange={(e) => setAutoRebalanceColors(e.target.checked)}
                                          />
                                          ⚖️ Auto-Seimbangkan
                                        </label>
                                      </div>
                                    )}

                                    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                                      {colors.map((w, idx) => {
                                        const qty = getQty(w);
                                        const cKey = w.toLowerCase();
                                        const isPinned = !!pinnedColors[cKey];
                                        const cPct = colorTargetTotal > 0 ? Math.round((qty / colorTargetTotal) * 100) : 0;
                                        const cIkat = modalIsiPerBundle > 0 ? Math.floor(qty / modalIsiPerBundle) : 0;
                                        const cSisa = modalIsiPerBundle > 0 ? qty % modalIsiPerBundle : 0;
                                        return (
                                          <div key={idx} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", background: "white", padding: "6px 10px", borderRadius: 8, border: isPinned ? "1.5px solid #2563EB" : "1px solid #E2E8F0", gap: 6 }}>
                                            <span style={{ fontSize: 12, fontWeight: 800, color: "#0F172A" }}>
                                              {idx + 1}. {w}
                                            </span>
                                            <div style={{ display: "flex", alignItems: "center", gap: 5 }}>
                                              {qty > 0 && (
                                                <span style={{ fontSize: 10, fontWeight: 700, color: "#475569", background: "#F1F5F9", padding: "2px 6px", borderRadius: 5, whiteSpace: "nowrap" }}>
                                                  {cIkat} ikt{cSisa > 0 ? `+${cSisa}` : ""} · {cPct}%
                                                </span>
                                              )}
                                              <input
                                                type="number"
                                                min="0"
                                                placeholder="0"
                                                value={qty === 0 ? "" : qty}
                                                onChange={e => handleUpdateQty(w, Number(e.target.value) || 0)}
                                                style={{
                                                  width: 72,
                                                  padding: "4px 7px",
                                                  borderRadius: 6,
                                                  border: isPinned ? "1.5px solid #2563EB" : "1.5px solid #CBD5E1",
                                                  fontSize: 12,
                                                  fontWeight: 800,
                                                  textAlign: "right",
                                                  outline: "none",
                                                  background: isPinned ? "#EFF6FF" : "#F8FAFC"
                                                }}
                                              />
                                              <span style={{ fontSize: 10.5, color: "#64748B", fontWeight: 700 }}>pcs</span>
                                              {autoRebalanceColors && colors.length > 1 && (
                                                <button
                                                  type="button"
                                                  title={isPinned ? "Buka kunci warna ini" : "Kunci jumlah warna ini agar tidak berubah saat warna lain diedit"}
                                                  onClick={() => setPinnedColors(prev => ({ ...prev, [cKey]: !prev[cKey] }))}
                                                  style={{ border: "none", background: isPinned ? "#DBEAFE" : "transparent", borderRadius: 5, padding: "2px 4px", cursor: "pointer", fontSize: 11 }}
                                                >
                                                  {isPinned ? "🔒" : "🔓"}
                                                </button>
                                              )}
                                            </div>
                                          </div>
                                        );
                                      })}
                                    </div>
                                  </div>
                                )}
                              </div>
                            );
                          })()}
                        </div>
                      </div>

                      {/* CARD 2: ALOKASI KAIN MENTAH & ROLL SELECTION */}
                      <div style={{ background: "white", padding: "20px 22px", borderRadius: 16, border: "none", boxShadow: "0 4px 20px rgba(0,0,0,0.04)" }}>
                        <div style={{ fontSize: 12, fontWeight: 900, color: "#1E293B", textTransform: "uppercase", letterSpacing: 0.6, marginBottom: step2Ok ? 8 : 14, display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 6 }}>
                          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                            <span style={{ width: 8, height: 8, borderRadius: "50%", background: step2Ok ? "#10B981" : "#0284C7" }}></span>
                            2. Alokasi Kain Mentah dari Gudang
                          </div>
                          <span style={{ fontSize: 10, background: step2Ok ? "#DCFCE7" : "#E0F2FE", color: step2Ok ? "#15803D" : "#0284C7", padding: "2px 8px", borderRadius: 6, fontWeight: 800 }}>
                            {step2Ok ? `✓ 2/6 · ${form.selectedRolls.length} Roll (${modalMeterKain}m)` : "Langkah 2/6"}
                          </span>
                        </div>
                        {step2Ok && (
                          <div style={{ fontSize: 11, color: "#0369A1", background: "#F0F9FF", border: "1px solid #BAE6FD", borderRadius: 8, padding: "5px 10px", marginBottom: 10, fontWeight: 700 }}>
                            🧵 {form.nama_barang} · {form.selectedRolls.length} Roll terpilih · Total {modalMeterKain.toLocaleString("id-ID")} m
                          </div>
                        )}

                        <div style={{ marginBottom: 12 }}>
                          <label className="label" style={{ fontWeight: 700, fontSize: 11, marginBottom: 5, color: "#475569" }}>
                            Pilih Kain Mentah <span style={{ color: "#EF4444" }}>*</span>
                          </label>
                          <select
                            required
                            className="form-control"
                            style={{ padding: "8px 12px", fontSize: 12, borderRadius: 8, border: "1px solid #CBD5E1" }}
                            value={form.nama_barang}
                            onChange={e => {
                              setRollSearch("");
                              setForm({ ...form, nama_barang: e.target.value, selectedRolls: [], meter_kain: 0 });
                            }}
                          >
                            <option value="">-- Pilih Kain Mentah di Gudang --</option>
                            {dataKainList.map(k => {
                              const availRollCount = (k.rolls || []).filter((r: any) => !r?.used && !r?.booked && Number(r?.meter || 0) > 0).length;
                              const bookedRollCount = (k.rolls || []).filter((r: any) => !r?.used && r?.booked === true).length;
                              return (
                                <option key={k.id} value={k.nama_kain}>
                                  {k.nama_kain} ({k.warna || "-"}) | Sisa: {Number(k.stok_meter).toFixed(2)} m ({availRollCount} Tersedia{bookedRollCount > 0 ? ` · ${bookedRollCount} Booked` : ""})
                                </option>
                              );
                            })}
                          </select>
                        </div>

                        {/* ROLL SELECTION CHIPS & QUICK ACTIONS */}
                        {form.nama_barang && (
                          <div style={{ background: "#F8FAFC", padding: 12, borderRadius: 12, border: "none", marginBottom: 12 }}>
                            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8, flexWrap: "wrap", gap: 6 }}>
                              <span style={{ fontSize: 11, fontWeight: 800, color: "#334155" }}>
                                Roll Kain Dipotong ({form.selectedRolls.length} Roll · {form.meter_kain}m):
                              </span>
                              <div style={{ display: "flex", gap: 6 }}>
                                <button
                                  type="button"
                                  onClick={handleSelectAllRolls}
                                  style={{ background: "#EFF6FF", border: "none", color: "#2563EB", padding: "4px 9px", borderRadius: 6, fontSize: 10, fontWeight: 800, cursor: "pointer" }}
                                >
                                  Pilih Semua
                                </button>
                                <button
                                  type="button"
                                  onClick={handleClearAllRolls}
                                  style={{ background: "#E2E8F0", border: "none", color: "#475569", padding: "4px 9px", borderRadius: 6, fontSize: 10, fontWeight: 800, cursor: "pointer" }}
                                >
                                  Kosongkan
                                </button>
                              </div>
                            </div>

                            {availableRolls.length > 0 ? (() => {
                              const q = rollSearch.trim().toLowerCase();
                              const qDot = q.replace(/,/g, ".");
                              const indexedRolls = availableRolls.map((roll, i) => {
                                const rollMeter = typeof roll === "object" ? Number(roll.meter || 0) : Number(roll || 0);
                                const isSelected = form.selectedRolls.some(r => r.id === roll.id);
                                const isBookedOther = Boolean(roll?.booked && (!form.id || Number(roll.booked_in_po_id) !== Number(form.id)));
                                const bookedCode = roll?.booked_in_po_code || "";
                                return { roll, idx: i, rollMeter, isSelected, isBookedOther, bookedCode };
                              });
                              const nonEmptyRolls = indexedRolls.filter(x => x.rollMeter > 0 || x.isSelected);
                              const hiddenZeroCount = indexedRolls.length - nonEmptyRolls.length;

                              // Parser pintar: bedakan koma desimal ("130,8") vs koma pemisah roll ("120, 130,8, 110,2")
                              const parseBatchRollMeters = (input: string): number[] => {
                                const raw = input.trim();
                                if (!raw || raw.startsWith("#")) return [];
                                const roughTokens = raw
                                  .split(/(?:\s*,\s+|\s*[;\n]+\s*|\s+)/)
                                  .map(t => t.replace(/^,+|,+$/g, "").trim())
                                  .filter(Boolean);
                                const out: number[] = [];
                                for (const tok of roughTokens) {
                                  const parts = tok.split(/,(?=\d{2,}(?:[.,]\d+)?(?:$|,))/);
                                  for (const part of parts) {
                                    const cleaned = part.trim().replace(/m$/i, "").replace(",", ".");
                                    if (!/^\d+(?:\.\d+)?$/.test(cleaned)) continue;
                                    const n = Number(cleaned);
                                    if (Number.isFinite(n) && n > 0) out.push(n);
                                  }
                                }
                                return out;
                              };

                              const batchTargets = parseBatchRollMeters(rollSearch);
                              const isBatchMode = batchTargets.length >= 2;

                              // Simulasi pencocokan batch terhadap roll yang belum terpilih (duplikat meter misal "120, 120" ambil 2 roll berbeda)
                              const claimedIds = new Set(form.selectedRolls.map(r => String(r.id)));
                              const batchMatches = batchTargets.map(target => {
                                const found = nonEmptyRolls.find(
                                  x => !x.isBookedOther && !claimedIds.has(String(x.roll.id)) && Math.abs(x.rollMeter - target) < 0.01
                                );
                                if (found) claimedIds.add(String(found.roll.id));
                                return { target, matched: found || null };
                              });
                              const matchedRollsToAdd = batchMatches.filter(m => m.matched).map(m => m.matched!.roll);
                              const missingMeters = batchMatches.filter(m => !m.matched).map(m => m.target);

                              const handleApplyBatchSelect = () => {
                                if (matchedRollsToAdd.length === 0) {
                                  toast.error("Tidak ada roll tersedia yang cocok dengan angka meter tersebut.");
                                  return;
                                }
                                const nextSelected = [...form.selectedRolls, ...matchedRollsToAdd];
                                const totalMeter = Math.round(nextSelected.reduce((s, r) => s + (Number(r.meter) || 0), 0) * 1000) / 1000;
                                setForm({ ...form, selectedRolls: nextSelected, meter_kain: totalMeter });
                                setRollSearch("");
                                if (missingMeters.length > 0) {
                                  toast.success(
                                    `${matchedRollsToAdd.length} roll dipilih otomatis · ${missingMeters.length} tidak ditemukan: ${missingMeters.map(m => `${m}m`).join(", ")}`
                                  );
                                } else {
                                  toast.success(`${matchedRollsToAdd.length} roll berhasil dipilih otomatis!`);
                                }
                              };

                              const filteredRolls = q
                                ? isBatchMode
                                  ? nonEmptyRolls.filter(({ rollMeter }) =>
                                    batchTargets.some(t => Math.abs(rollMeter - t) < 0.01)
                                  )
                                  : nonEmptyRolls.filter(({ roll, idx, rollMeter }) => {
                                    const numStr = String(idx + 1);
                                    const meterStr = String(rollMeter);
                                    const labelStr = `roll #${numStr} ${meterStr}m ${roll?.id || ""}`.toLowerCase();
                                    return (
                                      labelStr.includes(qDot) ||
                                      meterStr.includes(qDot.replace(/m$/i, "")) ||
                                      numStr === q.replace(/^#/, "")
                                    );
                                  })
                                : nonEmptyRolls;

                              return (
                                <>
                                  <div style={{ position: "relative", marginBottom: 6 }}>
                                    <Search size={13} style={{ position: "absolute", left: 9, top: "50%", transform: "translateY(-50%)", color: "#64748B", pointerEvents: "none" }} />
                                    <input
                                      type="text"
                                      value={rollSearch}
                                      onChange={e => setRollSearch(e.target.value)}
                                      onKeyDown={e => {
                                        if (e.key === "Enter" && batchTargets.length >= 1) {
                                          e.preventDefault();
                                          handleApplyBatchSelect();
                                        }
                                      }}
                                      placeholder="Cari atau pilih cepat sekaligus (misal: 120, 130,8, 110,2 lalu Enter)..."
                                      style={{
                                        width: "100%",
                                        padding: "6px 28px 6px 28px",
                                        borderRadius: 8,
                                        border: isBatchMode ? "1.5px solid #2563EB" : "1px solid #CBD5E1",
                                        background: "#FFFFFF",
                                        fontSize: 11.5,
                                        color: "#0F172A",
                                        outline: "none",
                                      }}
                                    />
                                    {rollSearch && (
                                      <button
                                        type="button"
                                        onClick={() => setRollSearch("")}
                                        title="Hapus pencarian"
                                        style={{
                                          position: "absolute",
                                          right: 6,
                                          top: "50%",
                                          transform: "translateY(-50%)",
                                          border: "none",
                                          background: "#E2E8F0",
                                          color: "#475569",
                                          borderRadius: "50%",
                                          width: 18,
                                          height: 18,
                                          display: "flex",
                                          alignItems: "center",
                                          justifyContent: "center",
                                          fontSize: 10,
                                          fontWeight: 800,
                                          cursor: "pointer",
                                        }}
                                      >
                                        ✕
                                      </button>
                                    )}
                                  </div>

                                  {/* BAR PILIH CEPAT BATCH / ENTER (PINTAR BEDAKAN KOMA DESIMAL VS PEMISAH) */}
                                  {batchTargets.length >= 1 && (
                                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 6, background: "#EFF6FF", border: "1px solid #BFDBFE", borderRadius: 8, padding: "6px 8px", marginBottom: 6 }}>
                                      <div style={{ display: "flex", flexWrap: "wrap", gap: 4, alignItems: "center" }}>
                                        {batchMatches.map((m, mi) => (
                                          <span
                                            key={mi}
                                            style={{
                                              fontSize: 10,
                                              fontWeight: 800,
                                              padding: "2px 6px",
                                              borderRadius: 5,
                                              background: m.matched ? "#DCFCE7" : "#FEE2E2",
                                              color: m.matched ? "#15803D" : "#B91C1C",
                                              border: m.matched ? "1px solid #86EFAC" : "1px solid #FECACA",
                                            }}
                                            title={m.matched ? `Cocok dengan Roll #${m.matched.idx + 1} (${m.matched.rollMeter}m)` : "Tidak ada roll sisa dengan panjang ini"}
                                          >
                                            {m.matched ? "✓" : "✕"} {m.target}m
                                          </span>
                                        ))}
                                      </div>
                                      <button
                                        type="button"
                                        onClick={handleApplyBatchSelect}
                                        disabled={matchedRollsToAdd.length === 0}
                                        style={{
                                          border: "none",
                                          borderRadius: 6,
                                          padding: "4px 10px",
                                          fontSize: 10.5,
                                          fontWeight: 800,
                                          cursor: matchedRollsToAdd.length > 0 ? "pointer" : "not-allowed",
                                          background: matchedRollsToAdd.length > 0 ? "#2563EB" : "#CBD5E1",
                                          color: "#FFFFFF",
                                          whiteSpace: "nowrap",
                                        }}
                                      >
                                        ⚡ Pilih {matchedRollsToAdd.length} Roll (Enter)
                                      </button>
                                    </div>
                                  )}

                                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: 10, color: "#64748B", marginBottom: 6 }}>
                                    <span>
                                      {q
                                        ? `Ditemukan ${filteredRolls.length} dari ${nonEmptyRolls.length} roll tersedia`
                                        : `${nonEmptyRolls.length} roll tersedia${hiddenZeroCount > 0 ? ` (${hiddenZeroCount} roll 0m disembunyikan)` : ""}`}
                                    </span>
                                  </div>

                                  {filteredRolls.length > 0 ? (
                                    <div style={{ display: "flex", flexWrap: "wrap", gap: 6, maxHeight: 165, overflowY: "auto", padding: 2 }}>
                                      {filteredRolls.map(({ roll, idx, rollMeter, isSelected, isBookedOther, bookedCode }) => (
                                        <button
                                          key={roll.id || idx}
                                          type="button"
                                          disabled={isBookedOther}
                                          onClick={() => {
                                            if (isBookedOther) return;
                                            handleRollToggle(roll);
                                          }}
                                          style={{
                                            padding: "6px 10px",
                                            borderRadius: 8,
                                            border: isBookedOther ? "1px dashed #A78BFA" : "none",
                                            background: isBookedOther ? "#F5F3FF" : isSelected ? "#2563EB" : "#FFFFFF",
                                            color: isBookedOther ? "#6D28D9" : isSelected ? "#FFFFFF" : "#475569",
                                            fontSize: 11,
                                            fontWeight: isSelected || isBookedOther ? 800 : 600,
                                            cursor: isBookedOther ? "not-allowed" : "pointer",
                                            display: "flex",
                                            alignItems: "center",
                                            gap: 6,
                                            opacity: isBookedOther ? 0.9 : 1,
                                            boxShadow: isSelected ? "0 2px 6px rgba(37,99,235,0.3)" : isBookedOther ? "none" : "0 1px 3px rgba(0,0,0,0.06)",
                                            transition: "all 0.15s"
                                          }}
                                          title={
                                            isBookedOther
                                              ? `Dibooked oleh Draft ${bookedCode} — tidak bisa dipakai di PO lain`
                                              : `ID Roll: ${roll.id || `Roll-${idx + 1}`}`
                                          }
                                        >
                                          <span style={{ width: 6, height: 6, borderRadius: "50%", background: isBookedOther ? "#7C3AED" : isSelected ? "#FFFFFF" : "#10B981" }}></span>
                                          <span>Roll #{idx + 1} · {rollMeter}m</span>
                                          {isBookedOther && (
                                            <span style={{ fontSize: 9.5, fontWeight: 900, background: "#EDE9FE", color: "#5B21B6", padding: "1px 5px", borderRadius: 4 }}>
                                              BOOKED {bookedCode}
                                            </span>
                                          )}
                                        </button>
                                      ))}
                                    </div>
                                  ) : (
                                    <div style={{ fontSize: 11, color: "#64748B", fontStyle: "italic", padding: "6px 2px" }}>
                                      Tidak ada roll yang cocok dengan &quot;{rollSearch}&quot;.
                                    </div>
                                  )}
                                </>
                              );
                            })() : (
                              <div style={{ fontSize: 11, color: "#DC2626", fontStyle: "italic", padding: "4px 0" }}>
                                Perhatian: Tidak ada rincian roll terdaftar pada kain ini.
                              </div>
                            )}
                          </div>
                        )}

                        <div style={{ display: "grid", gridTemplateColumns: "1fr 0.75fr 1.15fr", gap: 8 }}>
                          <div>
                            <label className="label" style={{ fontWeight: 700, fontSize: 11, marginBottom: 4, color: "#475569" }}>
                              Panjang Kain (m)
                            </label>
                            <input
                              required
                              type="number"
                              step="0.01"
                              className="form-control"
                              style={{ padding: "8px 10px", fontSize: 13, borderRadius: 8, fontWeight: 900, color: "#2563EB", border: "1px solid #CBD5E1" }}
                              value={form.meter_kain || ""}
                              onChange={e => setForm({ ...form, meter_kain: Number(e.target.value) })}
                            />
                          </div>
                          <div>
                            <label className="label" style={{ fontWeight: 700, fontSize: 11, marginBottom: 4, color: "#475569" }}>
                              Faktor (×)
                            </label>
                            <input
                              type="number"
                              step="0.1"
                              min="1"
                              className="form-control"
                              style={{ padding: "8px 8px", fontSize: 12.5, borderRadius: 8, fontWeight: 800, color: "#7C3AED", border: "1px solid #C4B5FD", background: "#F5F3FF", textAlign: "center" }}
                              value={faktorKonsumsi}
                              onChange={e => {
                                const val = e.target.value;
                                setFaktorKonsumsi(val);
                                setManualKonsumsiOverride(false);
                                try {
                                  if (Number(val) > 0) localStorage.setItem("konveksi_faktor_konsumsi", val);
                                } catch { }
                              }}
                              placeholder="90"
                              title="Faktor pengali dinamis (misal 90 atau 80): Total Panjang Kain × Faktor ÷ Jumlah PCS"
                            />
                          </div>
                          <div>
                            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 4 }}>
                              <label className="label" style={{ fontWeight: 700, fontSize: 11, color: "#475569", margin: 0 }}>
                                Estimasi (cm/pcs)
                              </label>
                              {manualKonsumsiOverride && (
                                <button
                                  type="button"
                                  onClick={() => setManualKonsumsiOverride(false)}
                                  style={{ border: "none", background: "transparent", color: "#2563EB", fontSize: 9.5, fontWeight: 800, cursor: "pointer", padding: 0 }}
                                  title="Hitung ulang otomatis dari rumus"
                                >
                                  ↻ Auto
                                </button>
                              )}
                            </div>
                            <input
                              type="number"
                              step="0.1"
                              className="form-control"
                              style={{ padding: "8px 10px", fontSize: 12.5, borderRadius: 8, fontWeight: 800, border: "1px solid #CBD5E1" }}
                              value={form.pemakaian_cm}
                              onChange={e => {
                                setManualKonsumsiOverride(true);
                                setForm({ ...form, pemakaian_cm: e.target.value });
                              }}
                              placeholder="Otomatis"
                            />
                          </div>
                        </div>
                        <div style={{ marginTop: 6, fontSize: 10.5, color: "#64748B", background: "#F8FAFC", border: "1px dashed #CBD5E1", borderRadius: 7, padding: "5px 9px", display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 4 }}>
                          <span>
                            Rumus: <strong>{Number(form.meter_kain || 0)}m × {activeFaktorKonsumsi} ÷ {totalPcs || "PCS"}</strong>
                          </span>
                          <strong style={{ color: "#2563EB" }}>
                            {Number(form.meter_kain || 0) > 0 && totalPcs > 0
                              ? `= ${(Math.round(((Number(form.meter_kain) * activeFaktorKonsumsi) / totalPcs) * 10) / 10)} cm/pcs`
                              : "Isi PCS di Langkah 5"}
                          </strong>
                        </div>
                      </div>
                    </div>

                    {/* KOLOM 2: SPESIFIKASI JAHITAN & AKSESORIS */}
                    <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>

                      {/* CARD 3: SPESIFIKASI TEKNIS JAHITAN & BENANG (HANYA DARI KATEGORI TERPILIH) */}
                      {(() => {
                        const matchedKatSpec = kategoriList.find((k: any) => k.nama === form.model);
                        const katJahitanOpts = String(matchedKatSpec?.default_jenis_jahitan || "").split(",").map((s) => s.trim()).filter(Boolean);
                        const katBenangOpts = String(matchedKatSpec?.default_tipe_benang || "").split(",").map((s) => s.trim()).filter(Boolean);
                        const katResletingOpts = String(matchedKatSpec?.default_tipe_resleting || "").split(",").map((s) => s.trim()).filter(Boolean);

                        const toggleFieldChip = (field: "jenis_jahitan" | "tipe_benang" | "tipe_resleting", val: string) => {
                          const cur = String(form[field] || "").split(",").map((s) => s.trim()).filter(Boolean);
                          const exists = cur.some((s) => s.toLowerCase() === val.toLowerCase());
                          const next = exists ? cur.filter((s) => s.toLowerCase() !== val.toLowerCase()) : [...cur, val];
                          setForm({ ...form, [field]: next.join(", ") });
                        };

                        return (
                          <div style={{ background: "white", padding: "20px 22px", borderRadius: 16, border: "none", boxShadow: "0 4px 20px rgba(0,0,0,0.04)" }}>
                            <div style={{ fontSize: 12, fontWeight: 900, color: "#1E293B", textTransform: "uppercase", letterSpacing: 0.6, marginBottom: 10, display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 6 }}>
                              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                                <span style={{ width: 8, height: 8, borderRadius: "50%", background: step3Ok ? "#10B981" : "#6366F1" }}></span>
                                3. Spesifikasi Teknis Jahitan &amp; Benang
                              </div>
                              <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                                <span style={{ fontSize: 10, background: step3Ok ? "#DCFCE7" : "#EEF2FF", color: step3Ok ? "#15803D" : "#4F46E5", padding: "2px 8px", borderRadius: 6, fontWeight: 800 }}>
                                  {step3Ok ? "✓ 3/6 Terisi" : "Langkah 3/6"}
                                </span>
                                <Link
                                  href="/kategori"
                                  style={{ fontSize: 10, background: "#EEF2FF", color: "#4F46E5", padding: "2px 8px", borderRadius: 6, fontWeight: 800, textDecoration: "none" }}
                                  title="Atur standar Jahitan, Benang & Resleting di Kategori Produk"
                                >
                                  ⚙️ Atur Kategori →
                                </Link>
                              </div>
                            </div>

                            {!form.model && (
                              <div style={{ marginBottom: 10, padding: "7px 10px", borderRadius: 8, background: "#F8FAFC", border: "1px dashed #CBD5E1", fontSize: 11, color: "#64748B" }}>
                                Pilih <strong>Model Pola / Kategori</strong> di Langkah 1 agar standar jahitan, benang &amp; resleting kategori tersebut otomatis tampil di sini.
                              </div>
                            )}

                            {/* JENIS JAHITAN */}
                            <div style={{ marginBottom: 12 }}>
                              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 4 }}>
                                <label className="label" style={{ fontWeight: 700, fontSize: 11, margin: 0, color: "#475569" }}>
                                  Jenis Jahitan yang Digunakan
                                </label>
                                {form.model && katJahitanOpts.length === 0 && (
                                  <span style={{ fontSize: 9.5, color: "#94A3B8", fontStyle: "italic" }}>
                                    Belum diatur di Kategori {form.model}
                                  </span>
                                )}
                              </div>
                              <textarea
                                rows={form.jenis_jahitan.length > 42 ? 2 : 1}
                                className="form-control"
                                style={{ padding: "7px 10px", fontSize: 12, borderRadius: 8, marginBottom: katJahitanOpts.length > 0 ? 6 : 0, border: "1px solid #CBD5E1", resize: "vertical", lineHeight: 1.4 }}
                                value={form.jenis_jahitan}
                                onChange={e => setForm({ ...form, jenis_jahitan: e.target.value })}
                                placeholder="Otomatis dari kategori (atau ketik manual)..."
                              />
                              {katJahitanOpts.length > 0 && (
                                <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
                                  {katJahitanOpts.map((j, idx) => {
                                    const active = String(form.jenis_jahitan || "").split(",").map((s) => s.trim().toLowerCase()).includes(j.toLowerCase());
                                    return (
                                      <button
                                        key={idx}
                                        type="button"
                                        onClick={() => toggleFieldChip("jenis_jahitan", j)}
                                        style={{
                                          fontSize: 10,
                                          padding: "3px 8px",
                                          borderRadius: 6,
                                          border: active ? "1px solid #818CF8" : "1px solid #E2E8F0",
                                          background: active ? "#EEF2FF" : "#F8FAFC",
                                          cursor: "pointer",
                                          color: active ? "#4338CA" : "#475569",
                                          fontWeight: active ? 800 : 600
                                        }}
                                      >
                                        {active ? "✓ " : "+ "}{j}
                                      </button>
                                    );
                                  })}
                                </div>
                              )}
                            </div>

                            {/* TIPE BENANG */}
                            <div style={{ marginBottom: 12 }}>
                              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 4 }}>
                                <label className="label" style={{ fontWeight: 700, fontSize: 11, margin: 0, color: "#475569" }}>
                                  Type / Warna Benang
                                </label>
                                {form.model && katBenangOpts.length === 0 && (
                                  <span style={{ fontSize: 9.5, color: "#94A3B8", fontStyle: "italic" }}>
                                    Belum diatur di Kategori {form.model}
                                  </span>
                                )}
                              </div>
                              <textarea
                                rows={form.tipe_benang.length > 42 ? 2 : 1}
                                className="form-control"
                                style={{ padding: "7px 10px", fontSize: 12, borderRadius: 8, marginBottom: katBenangOpts.length > 0 ? 6 : 0, border: "1px solid #CBD5E1", resize: "vertical", lineHeight: 1.4 }}
                                value={form.tipe_benang}
                                onChange={e => setForm({ ...form, tipe_benang: e.target.value })}
                                placeholder="Otomatis dari kategori (atau ketik manual)..."
                              />
                              {katBenangOpts.length > 0 && (
                                <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
                                  {katBenangOpts.map((b, idx) => {
                                    const active = String(form.tipe_benang || "").split(",").map((s) => s.trim().toLowerCase()).includes(b.toLowerCase());
                                    return (
                                      <button
                                        key={idx}
                                        type="button"
                                        onClick={() => toggleFieldChip("tipe_benang", b)}
                                        style={{
                                          fontSize: 10,
                                          padding: "3px 8px",
                                          borderRadius: 6,
                                          border: active ? "1px solid #818CF8" : "1px solid #E2E8F0",
                                          background: active ? "#EEF2FF" : "#F8FAFC",
                                          cursor: "pointer",
                                          color: active ? "#4338CA" : "#475569",
                                          fontWeight: active ? 800 : 600
                                        }}
                                      >
                                        {active ? "✓ " : "+ "}{b}
                                      </button>
                                    );
                                  })}
                                </div>
                              )}
                            </div>

                            {/* TIPE RESLETING */}
                            <div style={{ marginBottom: 12 }}>
                              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 4 }}>
                                <label className="label" style={{ fontWeight: 700, fontSize: 11, margin: 0, color: "#475569" }}>
                                  Type Resleting
                                </label>
                                {form.model && katResletingOpts.length === 0 && (
                                  <span style={{ fontSize: 9.5, color: "#94A3B8", fontStyle: "italic" }}>
                                    Belum diatur di Kategori {form.model}
                                  </span>
                                )}
                              </div>
                              <textarea
                                rows={form.tipe_resleting.length > 42 ? 2 : 1}
                                className="form-control"
                                style={{ padding: "7px 10px", fontSize: 12, borderRadius: 8, marginBottom: katResletingOpts.length > 0 ? 6 : 0, border: "1px solid #CBD5E1", resize: "vertical", lineHeight: 1.4 }}
                                value={form.tipe_resleting}
                                onChange={e => setForm({ ...form, tipe_resleting: e.target.value })}
                                placeholder="Otomatis dari kategori (atau ketik manual)..."
                              />
                              {katResletingOpts.length > 0 && (
                                <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
                                  {katResletingOpts.map((r, idx) => {
                                    const active = String(form.tipe_resleting || "").split(",").map((s) => s.trim().toLowerCase()).includes(r.toLowerCase());
                                    return (
                                      <button
                                        key={idx}
                                        type="button"
                                        onClick={() => toggleFieldChip("tipe_resleting", r)}
                                        style={{
                                          fontSize: 10,
                                          padding: "3px 8px",
                                          borderRadius: 6,
                                          border: active ? "1px solid #38BDF8" : "1px solid #E2E8F0",
                                          background: active ? "#F0F9FF" : "#F8FAFC",
                                          cursor: "pointer",
                                          color: active ? "#0369A1" : "#475569",
                                          fontWeight: active ? 800 : 600
                                        }}
                                      >
                                        {active ? "✓ " : "+ "}{r}
                                      </button>
                                    );
                                  })}
                                </div>
                              )}
                            </div>

                            {/* CATATAN JAHIT */}
                            <div>
                              <label className="label" style={{ fontWeight: 700, fontSize: 11, marginBottom: 5, color: "#475569" }}>
                                Catatan Khusus Penjahitan
                              </label>
                              <textarea
                                className="form-control"
                                rows={2}
                                style={{ padding: "8px 12px", fontSize: 12, borderRadius: 8, border: "1px solid #CBD5E1" }}
                                value={form.catatan_jahitan}
                                onChange={e => setForm({ ...form, catatan_jahitan: e.target.value })}
                                placeholder="Catatan untuk operator potong & CMT..."
                              />
                            </div>
                          </div>
                        );
                      })()}

                      {/* CARD 4: ALOKASI BAHAN PENDUKUNG & AKSESORIS */}
                      <div style={{ background: "white", padding: "20px 22px", borderRadius: 16, border: "none", boxShadow: "0 4px 20px rgba(0,0,0,0.04)" }}>
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12, flexWrap: "wrap", gap: 6 }}>
                          <div style={{ fontSize: 12, fontWeight: 900, color: "#1E293B", textTransform: "uppercase", letterSpacing: 0.6, display: "flex", alignItems: "center", gap: 8 }}>
                            <span style={{ width: 8, height: 8, borderRadius: "50%", background: step4EmptyQtyCount > 0 ? "#F59E0B" : "#10B981" }}></span>
                            4. Bahan Pendukung (Surat Jalan Gudang)
                          </div>
                          <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                            <span style={{
                              fontSize: 10,
                              background: step4EmptyQtyCount > 0 ? "#FEF3C7" : form.item_pendukung_used.length > 0 ? "#DCFCE7" : "#F1F5F9",
                              color: step4EmptyQtyCount > 0 ? "#B45309" : form.item_pendukung_used.length > 0 ? "#15803D" : "#64748B",
                              padding: "2px 8px",
                              borderRadius: 6,
                              fontWeight: 800
                            }}>
                              {step4EmptyQtyCount > 0
                                ? `⚠️ 4/6 · ${step4EmptyQtyCount} Jml Kosong`
                                : form.item_pendukung_used.length > 0
                                  ? `✓ 4/6 · ${form.item_pendukung_used.length} Item`
                                  : "Langkah 4/6"}
                            </span>
                            <button
                              type="button"
                              onClick={handleAddItemPendukung}
                              className="btn btn-secondary"
                              style={{ fontSize: 11, padding: "4px 9px", borderRadius: 6, display: "flex", alignItems: "center", gap: 4, background: "#ECFDF5", color: "#059669", border: "none", fontWeight: 700 }}
                            >
                              <Plus size={12} /> Tambah Item
                            </button>
                          </div>
                        </div>

                        {form.item_pendukung_used.length > 0 ? (
                          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                            {form.item_pendukung_used.map((it, idx) => {
                              const matchedItem = itemPendukungList.find((ip: any) => Number(ip.id) === Number(it.item_id));
                              const isBenangItem = /benang/i.test(String(it.kategori || it.nama_item || ""));
                              const sumber: "beli_order" | "cmt" | "gudang" = it.sumber || (isBenangItem ? "cmt" : "beli_order");
                              const maxStok = matchedItem ? Number(matchedItem.stok) || 0 : null;
                              const isOverStok = sumber === "gudang" && maxStok !== null && Number(it.qty) > maxStok;
                              const isMissingQty = sumber !== "cmt" && !(Number(it.qty) > 0);
                              const hargaSatuan = Number(matchedItem?.harga_beli || 0);
                              const estHarga = sumber !== "cmt" && hargaSatuan > 0 && Number(it.qty) > 0
                                ? Math.round(hargaSatuan * Number(it.qty))
                                : 0;
                              return (
                                <div key={idx} style={{ background: isOverStok ? "#FEF2F2" : isMissingQty ? "#FFFBEB" : sumber === "cmt" ? "#F5F3FF" : "#F8FAFC", padding: "7px 10px", borderRadius: 8, border: isOverStok ? "1px solid #FCA5A5" : isMissingQty ? "1px solid #FCD34D" : sumber === "cmt" ? "1px solid #DDD6FE" : "1px solid #E2E8F0" }}>
                                  <div style={{ display: "grid", gridTemplateColumns: "1.65fr 1fr 24px", gap: 6, alignItems: "center" }}>
                                    <select
                                      className="form-control"
                                      style={{ fontSize: 11, padding: "5px 6px", border: "1px solid #CBD5E1", background: "#FFF" }}
                                      value={it.item_id}
                                      onChange={e => handleItemPendukungChange(idx, "item_id", e.target.value)}
                                    >
                                      {itemPendukungList.map(item => (
                                        <option key={item.id} value={item.id}>
                                          {item.nama} ({item.satuan})
                                        </option>
                                      ))}
                                    </select>

                                    <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
                                      <input
                                        type="number"
                                        className="form-control"
                                        placeholder={sumber === "cmt" ? "Catat" : "Jml"}
                                        style={{ fontSize: 11, padding: "5px 6px", width: "100%", fontWeight: 700, border: isOverStok ? "1.5px solid #DC2626" : "1px solid #CBD5E1", background: "#FFF" }}
                                        value={it.qty}
                                        onChange={e => handleItemPendukungChange(idx, "qty", e.target.value)}
                                      />
                                      <span style={{ fontSize: 10, color: "#64748B", minWidth: 26 }}>{it.satuan}</span>
                                    </div>

                                    <button
                                      type="button"
                                      onClick={() => handleRemoveItemPendukung(idx)}
                                      style={{ background: "none", border: "none", color: "#DC2626", cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center" }}
                                    >
                                      <X size={15} />
                                    </button>
                                  </div>

                                  {/* PERKALIAN CEPAT PER CELANA (mis. ×2 resleting, ×6 rivet) */}
                                  {totalPcs > 0 && (() => {
                                    const qtyNum = Number(it.qty) || 0;
                                    const currentMult = totalPcs > 0 && qtyNum > 0 && qtyNum % totalPcs === 0 ? qtyNum / totalPcs : null;
                                    return (
                                      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 5, marginTop: 6, padding: "4px 7px", borderRadius: 6, background: "#FFFFFF", border: "1px dashed #CBD5E1" }}>
                                        <div style={{ display: "flex", alignItems: "center", gap: 4, flexWrap: "wrap" }}>
                                          <span style={{ fontSize: 9.5, fontWeight: 700, color: "#64748B" }}>
                                            Kali ({totalPcs} pcs):
                                          </span>
                                          {[1, 2, 3, 4, 6].map((mult) => {
                                            const isActive = currentMult === mult;
                                            return (
                                              <button
                                                key={mult}
                                                type="button"
                                                title={`${mult} × ${totalPcs} pcs = ${mult * totalPcs} ${it.satuan}`}
                                                onClick={() => handleItemPendukungChange(idx, "qty", String(mult * totalPcs))}
                                                style={{
                                                  fontSize: 10,
                                                  fontWeight: 800,
                                                  padding: "2px 6px",
                                                  borderRadius: 5,
                                                  border: `1px solid ${isActive ? "#2563EB" : "#CBD5E1"}`,
                                                  background: isActive ? "#2563EB" : "#F8FAFC",
                                                  color: isActive ? "#FFFFFF" : "#334155",
                                                  cursor: "pointer",
                                                }}
                                              >
                                                ×{mult}
                                              </button>
                                            );
                                          })}
                                          <div style={{ display: "inline-flex", alignItems: "center", gap: 2, background: "#F8FAFC", border: "1px solid #CBD5E1", borderRadius: 5, padding: "1px 5px" }} title="Ketik angka pengali custom per celana (mis. 5 atau 8)">
                                            <span style={{ fontSize: 9.5, fontWeight: 800, color: "#64748B" }}>×</span>
                                            <input
                                              type="number"
                                              min={1}
                                              step="any"
                                              placeholder=".."
                                              value={currentMult && ![1, 2, 3, 4, 6].includes(currentMult) ? currentMult : ""}
                                              onChange={(e) => {
                                                const m = Number(e.target.value);
                                                if (m > 0) handleItemPendukungChange(idx, "qty", String(Math.round(m * totalPcs)));
                                              }}
                                              style={{ width: 28, border: "none", outline: "none", background: "transparent", fontSize: 10, fontWeight: 800, color: "#1D4ED8", textAlign: "center" }}
                                            />
                                          </div>
                                        </div>
                                        {currentMult && (
                                          <span style={{ fontSize: 9.5, fontWeight: 800, color: "#059669" }}>
                                            = {currentMult} × {totalPcs} ({qtyNum.toLocaleString("id-ID")} {it.satuan})
                                          </span>
                                        )}
                                      </div>
                                    );
                                  })()}
                                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 6, marginTop: 5 }}>
                                    <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
                                      {[
                                        { key: "beli_order", label: "🛒 Beli Sesuai Order", activeBg: "#EFF6FF", activeFg: "#1D4ED8", activeBd: "#93C5FD" },
                                        { key: "cmt", label: "🧵 Dari CMT", activeBg: "#EDE9FE", activeFg: "#6D28D9", activeBd: "#C4B5FD" },
                                        { key: "gudang", label: `📦 Stok Gudang (${maxStok ?? 0})`, activeBg: "#ECFDF5", activeFg: "#047857", activeBd: "#6EE7B7" },
                                      ].map(opt => {
                                        const active = sumber === opt.key;
                                        return (
                                          <button
                                            key={opt.key}
                                            type="button"
                                            onClick={() => handleItemPendukungChange(idx, "sumber", opt.key)}
                                            style={{
                                              fontSize: 9.5,
                                              fontWeight: active ? 800 : 600,
                                              padding: "2px 6px",
                                              borderRadius: 5,
                                              border: `1px solid ${active ? opt.activeBd : "#E2E8F0"}`,
                                              background: active ? opt.activeBg : "#FFF",
                                              color: active ? opt.activeFg : "#64748B",
                                              cursor: "pointer",
                                            }}
                                          >
                                            {opt.label}
                                          </button>
                                        );
                                      })}
                                    </div>
                                    {estHarga > 0 && (
                                      <span style={{ fontSize: 10, fontWeight: 700, color: sumber === "beli_order" ? "#1D4ED8" : "#047857" }}>
                                        {sumber === "beli_order" ? "Est. Beli" : "Nilai Stok"}: Rp {estHarga.toLocaleString("id-ID")} <span style={{ color: "#64748B", fontWeight: 600 }}>(@Rp {hargaSatuan.toLocaleString("id-ID")})</span>
                                      </span>
                                    )}
                                    {isMissingQty && (
                                      <span style={{ fontSize: 10, fontWeight: 700, color: "#B45309" }}>
                                        ⚠️ Jumlah belum diisi (klik ×1 atau ketik manual)
                                      </span>
                                    )}
                                    {sumber === "cmt" && (
                                      <span style={{ fontSize: 10, fontWeight: 700, color: "#6D28D9" }}>
                                        Disediakan CMT (dicatat di SPK)
                                      </span>
                                    )}
                                  </div>
                                  {isOverStok && (
                                    <div style={{ fontSize: 10, fontWeight: 700, color: "#B91C1C", marginTop: 4 }}>
                                      ⚠️ Jumlah ({Number(it.qty).toLocaleString("id-ID")} {it.satuan}) melebihi stok gudang ({maxStok?.toLocaleString("id-ID")} {it.satuan})
                                    </div>
                                  )}
                                </div>
                              );
                            })}
                            {modalBiayaPendukung > 0 && (
                              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "7px 10px", borderRadius: 8, background: "#ECFDF5", border: "1px solid #A7F3D0", fontSize: 11, fontWeight: 800, color: "#065F46" }}>
                                <span>Total Estimasi Bahan Pendukung</span>
                                <span>Rp {modalBiayaPendukung.toLocaleString("id-ID")} {totalPcs > 0 ? `(Rp ${modalHppPendukungPerPcs.toLocaleString("id-ID")}/pcs)` : ""}</span>
                              </div>
                            )}
                          </div>
                        ) : (
                          <div style={{ fontSize: 11, color: "#64748B", fontStyle: "italic", textAlign: "center", padding: "12px 0", background: "#F8FAFC", borderRadius: 8 }}>
                            Belum ada bahan pendukung yang ditambahkan.
                          </div>
                        )}
                      </div>
                    </div>

                    {/* KOLOM 3: TARGET SIZE BREAKDOWN, SMART YIELD & BUNDLE MATRIX */}
                    <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>

                      {/* CARD 5: SIZE BREAKDOWN */}
                      <div style={{ background: "white", padding: "20px 22px", borderRadius: 16, border: "none", boxShadow: "0 4px 20px rgba(0,0,0,0.04)" }}>
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12, flexWrap: "wrap", gap: 6 }}>
                          <div style={{ fontSize: 12, fontWeight: 900, color: "#1E293B", textTransform: "uppercase", letterSpacing: 0.6, display: "flex", alignItems: "center", gap: 8 }}>
                            <span style={{ width: 8, height: 8, borderRadius: "50%", background: step5Ok ? "#10B981" : "#F59E0B" }}></span>
                            5. Target Hasil Potong (Size Breakdown)
                          </div>
                          <div style={{ display: "flex", alignItems: "center", gap: 4, flexWrap: "wrap" }}>
                            <span style={{ fontSize: 10, background: step5Ok ? "#DCFCE7" : "#FEF3C7", color: step5Ok ? "#15803D" : "#B45309", padding: "2px 8px", borderRadius: 6, fontWeight: 800 }}>
                              {step5Ok ? `✓ 5/6 · ${totalPcs.toLocaleString("id-ID")} pcs` : "Langkah 5/6"}
                            </span>
                            <button
                              type="button"
                              onClick={() => applySizePreset("jeans")}
                              style={{ fontSize: 10, padding: "3px 8px", borderRadius: 6, border: "none", background: "#EFF6FF", cursor: "pointer", color: "#2563EB", fontWeight: 800 }}
                            >
                              Jeans 28-36
                            </button>
                            <button
                              type="button"
                              onClick={() => applySizePreset("standard")}
                              style={{ fontSize: 10, padding: "3px 8px", borderRadius: 6, border: "none", background: "#F1F5F9", cursor: "pointer", color: "#475569", fontWeight: 800 }}
                            >
                              S-XXL
                            </button>
                            <button
                              type="button"
                              onClick={() => applySizePreset("anak")}
                              style={{ fontSize: 10, padding: "3px 8px", borderRadius: 6, border: "none", background: "#ECFDF5", cursor: "pointer", color: "#059669", fontWeight: 800 }}
                            >
                              Anak 4-12
                            </button>
                          </div>
                        </div>

                        {/* TOGGLE MODE: IKAT PER ROLL (TIKEL) VS MANUAL PER SIZE */}
                        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, marginBottom: 10, padding: "6px 8px", borderRadius: 9, background: "#F1F5F9", flexWrap: "wrap" }}>
                          <div style={{ display: "inline-flex", background: "#E2E8F0", padding: 2, borderRadius: 7, gap: 2 }}>
                            <button
                              type="button"
                              onClick={() => setIkatMode("per_roll")}
                              style={{
                                padding: "4px 10px",
                                borderRadius: 5,
                                border: "none",
                                fontSize: 11,
                                fontWeight: 800,
                                cursor: "pointer",
                                background: ikatMode === "per_roll" ? "#1E40AF" : "transparent",
                                color: ikatMode === "per_roll" ? "#FFFFFF" : "#475569",
                              }}
                            >
                              📋 Ikat per Roll (Tikel)
                            </button>
                            <button
                              type="button"
                              onClick={() => setIkatMode("per_size")}
                              style={{
                                padding: "4px 10px",
                                borderRadius: 5,
                                border: "none",
                                fontSize: 11,
                                fontWeight: 700,
                                cursor: "pointer",
                                background: ikatMode === "per_size" ? "#1E40AF" : "transparent",
                                color: ikatMode === "per_size" ? "#FFFFFF" : "#475569",
                              }}
                            >
                              📏 Manual per Size
                            </button>
                          </div>
                          <span style={{ fontSize: 10, color: "#475569", fontWeight: 600 }}>
                            {ikatMode === "per_roll"
                              ? "1 Roll = 1 Ikat (isi seri campur sesuai tikel)"
                              : "Bagi total pcs per ukuran"}
                          </span>
                        </div>

                        {/* MODE A: SPREADSHEET IKAT PER ROLL (TIKEL) — SINKRON OTOMATIS KE SIZE BREAKDOWN */}
                        {ikatMode === "per_roll" && (() => {
                          const activeSizeNames = (form.sizeBreakdown || [])
                            .map((r: any) => String(r.size || "").trim().toUpperCase())
                            .filter(Boolean);
                          const displaySizes = activeSizeNames.length > 0 ? activeSizeNames : ["M", "L", "XL", "XXL", "XXXL"];
                          const seriMap: Record<string, number> = form.seri_per_tikel || { M: 2, L: 2, XL: 4, XXL: 4, XXXL: 2 };
                          const pcsPerTikel = displaySizes.reduce((s, sz) => s + (Number(seriMap[sz]) || 0), 0);

                          const currentRows =
                            Array.isArray(form.roll_breakdown) && form.roll_breakdown.length > 0
                              ? form.roll_breakdown
                              : (form.selectedRolls || []).map((sr: any) => ({
                                roll_id: sr.id ? String(sr.id) : undefined,
                                meter: Number(sr.meter || 0),
                                tikel: "" as number | "",
                                pcs_per_tikel: pcsPerTikel,
                                total_pcs: 0,
                                sizes: Object.fromEntries(displaySizes.map((sz) => [sz, 0])),
                              }));

                          const applyRollRows = (
                            nextRows: { roll_id?: string; meter: number; tikel: number | ""; pcs_per_tikel: number; total_pcs: number; sizes: Record<string, number> }[],
                            nextSeri: Record<string, number> = seriMap
                          ) => {
                            const totalsBySize: Record<string, number> = {};
                            displaySizes.forEach((sz) => (totalsBySize[sz] = 0));
                            nextRows.forEach((r) => {
                              displaySizes.forEach((sz) => {
                                totalsBySize[sz] += Number(r.sizes?.[sz] || 0);
                              });
                            });
                            const sumAll = Object.values(totalsBySize).reduce((a, b) => a + b, 0);
                            setForm((prev) => ({
                              ...prev,
                              seri_per_tikel: nextSeri,
                              roll_breakdown: nextRows,
                              sizeBreakdown:
                                sumAll > 0
                                  ? displaySizes.map((sz) => ({ size: sz, jumlah: totalsBySize[sz] }))
                                  : prev.sizeBreakdown,
                            }));
                          };

                          const syncRowsFromSelectedRolls = () => {
                            const srcRolls = form.selectedRolls || [];
                            if (srcRolls.length === 0) {
                              toast.error("Pilih roll kain di Langkah 2 terlebih dahulu.");
                              return;
                            }
                            const nextRows = srcRolls.map((sr: any, idx: number) => {
                              const existing = currentRows[idx];
                              const tikelVal = existing?.tikel ?? "";
                              const tNum = Number(tikelVal || 0);
                              const sizesObj: Record<string, number> = {};
                              let rowSum = 0;
                              displaySizes.forEach((sz) => {
                                const q = tNum > 0 ? tNum * (Number(seriMap[sz]) || 0) : Number(existing?.sizes?.[sz] || 0);
                                sizesObj[sz] = q;
                                rowSum += q;
                              });
                              return {
                                roll_id: sr.id ? String(sr.id) : undefined,
                                meter: Number(sr.meter || 0),
                                tikel: tikelVal,
                                pcs_per_tikel: pcsPerTikel,
                                total_pcs: rowSum,
                                sizes: sizesObj,
                              };
                            });
                            applyRollRows(nextRows);
                          };

                          const totalRollPcs = currentRows.reduce((s, r) => s + (Number(r.total_pcs) || 0), 0);

                          return (
                            <div style={{ background: "#F8FAFC", border: "1.5px solid #BFDBFE", borderRadius: 10, padding: "10px 10px", marginBottom: 12 }}>
                              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 6, marginBottom: 8 }}>
                                <div style={{ fontSize: 10.5, fontWeight: 800, color: "#1E3A8A" }}>
                                  Seri Pola per 1 Tikel:{" "}
                                  <span style={{ background: "#DBEAFE", color: "#1D4ED8", padding: "1px 6px", borderRadius: 5 }}>
                                    {pcsPerTikel} pcs / tikel
                                  </span>
                                </div>
                                <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      const presetSizes = ["M", "L", "XL", "XXL", "XXXL"];
                                      const presetSeri: Record<string, number> = { M: 2, L: 2, XL: 4, XXL: 4, XXXL: 2 };
                                      const recalced = currentRows.map((r) => {
                                        const tNum = Number(r.tikel || 0);
                                        const sizesObj: Record<string, number> = {};
                                        let rowSum = 0;
                                        presetSizes.forEach((sz) => {
                                          const q = tNum > 0 ? tNum * presetSeri[sz] : 0;
                                          sizesObj[sz] = q;
                                          rowSum += q;
                                        });
                                        return { ...r, pcs_per_tikel: 14, total_pcs: rowSum, sizes: sizesObj };
                                      });
                                      setForm((prev) => ({
                                        ...prev,
                                        seri_per_tikel: presetSeri,
                                        roll_breakdown: recalced,
                                        sizeBreakdown: presetSizes.map((sz) => ({
                                          size: sz,
                                          jumlah: recalced.reduce((acc, r) => acc + (r.sizes[sz] || 0), 0) || "",
                                        })),
                                      }));
                                    }}
                                    style={{ fontSize: 10, padding: "3px 7px", borderRadius: 5, border: "1px solid #93C5FD", background: "#EFF6FF", color: "#1D4ED8", fontWeight: 800, cursor: "pointer" }}
                                  >
                                    Preset 2-2-4-4-2 (14)
                                  </button>
                                  {(form.selectedRolls || []).length > 0 && (
                                    <button
                                      type="button"
                                      onClick={syncRowsFromSelectedRolls}
                                      style={{ fontSize: 10, padding: "3px 7px", borderRadius: 5, border: "1px solid #86EFAC", background: "#ECFDF5", color: "#065F46", fontWeight: 800, cursor: "pointer" }}
                                    >
                                      ↻ Tarik {(form.selectedRolls || []).length} Roll Terpilih
                                    </button>
                                  )}
                                </div>
                              </div>

                              <div style={{ display: "flex", flexWrap: "wrap", gap: 5, marginBottom: 10 }}>
                                {displaySizes.map((sz) => (
                                  <div key={sz} style={{ display: "inline-flex", alignItems: "center", gap: 4, background: "white", border: "1px solid #CBD5E1", borderRadius: 6, padding: "2px 6px" }}>
                                    <span style={{ fontSize: 10.5, fontWeight: 800, color: "#0F172A" }}>{sz}:</span>
                                    <input
                                      type="number"
                                      min={0}
                                      value={seriMap[sz] ?? 0}
                                      onChange={(e) => {
                                        const val = Math.max(0, Math.floor(Number(e.target.value) || 0));
                                        const nextSeri = { ...seriMap, [sz]: val };
                                        const nextPcsPerTikel = displaySizes.reduce((s, k) => s + (Number(nextSeri[k]) || 0), 0);
                                        const nextRows = currentRows.map((r) => {
                                          const tNum = Number(r.tikel || 0);
                                          if (tNum <= 0) return { ...r, pcs_per_tikel: nextPcsPerTikel };
                                          const sizesObj: Record<string, number> = {};
                                          let rowSum = 0;
                                          displaySizes.forEach((k) => {
                                            const q = tNum * (Number(nextSeri[k]) || 0);
                                            sizesObj[k] = q;
                                            rowSum += q;
                                          });
                                          return { ...r, pcs_per_tikel: nextPcsPerTikel, total_pcs: rowSum, sizes: sizesObj };
                                        });
                                        applyRollRows(nextRows, nextSeri);
                                      }}
                                      style={{ width: 32, border: "none", outline: "none", fontSize: 11, fontWeight: 800, textAlign: "center", color: "#1D4ED8" }}
                                    />
                                  </div>
                                ))}
                              </div>

                              {currentRows.length === 0 ? (
                                <div style={{ padding: "12px", textAlign: "center", fontSize: 11, color: "#64748B", background: "white", borderRadius: 8, border: "1px dashed #CBD5E1" }}>
                                  Pilih roll kain di <b>Langkah 2</b> terlebih dahulu, atau klik{" "}
                                  <button
                                    type="button"
                                    onClick={() =>
                                      applyRollRows([
                                        {
                                          meter: 0,
                                          tikel: "",
                                          pcs_per_tikel: pcsPerTikel,
                                          total_pcs: 0,
                                          sizes: Object.fromEntries(displaySizes.map((sz) => [sz, 0])),
                                        },
                                      ])
                                    }
                                    style={{ border: "none", background: "transparent", color: "#2563EB", fontWeight: 800, cursor: "pointer", textDecoration: "underline" }}
                                  >
                                    + Tambah Baris Roll Manual
                                  </button>
                                </div>
                              ) : (
                                <div style={{ overflowX: "auto" }}>
                                  <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 10.5, background: "white", borderRadius: 6, overflow: "hidden" }}>
                                    <thead>
                                      <tr style={{ background: "#EFF6FF", color: "#1E3A8A" }}>
                                        <th style={{ border: "1px solid #CBD5E1", padding: "4px 3px", textAlign: "center" }}>Ikat</th>
                                        <th style={{ border: "1px solid #CBD5E1", padding: "4px 4px", textAlign: "center" }}>Roll(m)</th>
                                        <th style={{ border: "1px solid #CBD5E1", padding: "4px 4px", textAlign: "center" }}>Tikel<br /><span style={{ fontSize: 9, fontWeight: 600 }}>×{pcsPerTikel}</span></th>
                                        <th style={{ border: "1px solid #CBD5E1", padding: "4px 4px", textAlign: "center" }}>Pcs</th>
                                        {displaySizes.map((sz) => (
                                          <th key={sz} style={{ border: "1px solid #CBD5E1", padding: "4px 3px", textAlign: "center" }}>{sz}</th>
                                        ))}
                                      </tr>
                                    </thead>
                                    <tbody>
                                      {currentRows.map((r, rIdx) => (
                                        <tr key={rIdx}>
                                          <td style={{ border: "1px solid #E2E8F0", padding: "3px", textAlign: "center", fontWeight: 800, color: "#475569" }}>{rIdx + 1}</td>
                                          <td style={{ border: "1px solid #E2E8F0", padding: "2px 4px", textAlign: "center", fontWeight: 700 }}>
                                            <input
                                              type="number"
                                              step="0.1"
                                              value={r.meter || ""}
                                              onChange={(e) => {
                                                const next = currentRows.map((x, i) => (i === rIdx ? { ...x, meter: Number(e.target.value) || 0 } : x));
                                                applyRollRows(next);
                                              }}
                                              style={{ width: 44, border: "none", outline: "none", textAlign: "center", fontWeight: 700, fontSize: 10.5 }}
                                            />
                                          </td>
                                          <td style={{ border: "1px solid #E2E8F0", padding: "2px 3px", textAlign: "center", background: "#FEFCE8" }}>
                                            <input
                                              type="number"
                                              min={0}
                                              placeholder="0"
                                              value={r.tikel}
                                              onChange={(e) => {
                                                const raw = e.target.value;
                                                const tVal: number | "" = raw === "" ? "" : Math.max(0, Math.floor(Number(raw) || 0));
                                                const tNum = Number(tVal || 0);
                                                const sizesObj: Record<string, number> = {};
                                                let rowSum = 0;
                                                displaySizes.forEach((sz) => {
                                                  const q = tNum * (Number(seriMap[sz]) || 0);
                                                  sizesObj[sz] = q;
                                                  rowSum += q;
                                                });
                                                const next = currentRows.map((x, i) =>
                                                  i === rIdx
                                                    ? { ...x, tikel: tVal, pcs_per_tikel: pcsPerTikel, total_pcs: rowSum, sizes: sizesObj }
                                                    : x
                                                );
                                                applyRollRows(next);
                                              }}
                                              style={{ width: 36, border: "1px solid #FDE047", borderRadius: 4, background: "white", textAlign: "center", fontWeight: 900, fontSize: 11, color: "#92400E" }}
                                            />
                                          </td>
                                          <td style={{ border: "1px solid #E2E8F0", padding: "3px 4px", textAlign: "center", fontWeight: 900, color: "#059669" }}>
                                            {r.total_pcs || 0}
                                          </td>
                                          {displaySizes.map((sz) => (
                                            <td key={sz} style={{ border: "1px solid #E2E8F0", padding: "2px", textAlign: "center" }}>
                                              <input
                                                type="number"
                                                min={0}
                                                value={r.sizes?.[sz] ?? 0}
                                                onChange={(e) => {
                                                  const q = Math.max(0, Math.floor(Number(e.target.value) || 0));
                                                  const nextSizes = { ...(r.sizes || {}), [sz]: q };
                                                  const rowSum = displaySizes.reduce((s, k) => s + Number(nextSizes[k] || 0), 0);
                                                  const next = currentRows.map((x, i) =>
                                                    i === rIdx ? { ...x, sizes: nextSizes, total_pcs: rowSum } : x
                                                  );
                                                  applyRollRows(next);
                                                }}
                                                style={{ width: 32, border: "none", outline: "none", textAlign: "center", fontWeight: 700, fontSize: 10.5 }}
                                              />
                                            </td>
                                          ))}
                                        </tr>
                                      ))}
                                      <tr style={{ background: "#ECFDF5", fontWeight: 900, color: "#065F46" }}>
                                        <td colSpan={2} style={{ border: "1px solid #CBD5E1", padding: "4px", textAlign: "center" }}>
                                          {currentRows.length} Ikat
                                        </td>
                                        <td style={{ border: "1px solid #CBD5E1", padding: "4px", textAlign: "center" }}>
                                          {currentRows.reduce((s, r) => s + Number(r.tikel || 0), 0)} tkl
                                        </td>
                                        <td style={{ border: "1px solid #CBD5E1", padding: "4px", textAlign: "center" }}>
                                          {totalRollPcs}
                                        </td>
                                        {displaySizes.map((sz) => (
                                          <td key={sz} style={{ border: "1px solid #CBD5E1", padding: "4px", textAlign: "center" }}>
                                            {currentRows.reduce((s, r) => s + Number(r.sizes?.[sz] || 0), 0)}
                                          </td>
                                        ))}
                                      </tr>
                                    </tbody>
                                  </table>
                                </div>
                              )}
                            </div>
                          );
                        })()}

                        {/* MODE A RINGKASAN TOTAL UKURAN (KHUSUS IKAT PER ROLL) */}
                        {ikatMode === "per_roll" && (
                          <div style={{ background: "#ECFDF5", border: "1px solid #A7F3D0", borderRadius: 10, padding: "10px 12px" }}>
                            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 6, marginBottom: 6 }}>
                              <span style={{ fontSize: 11, fontWeight: 800, color: "#065F46" }}>
                                ✓ Total Ukuran Otomatis dari Tabel Tikel
                              </span>
                              <span style={{ fontSize: 11.5, fontWeight: 900, color: "#047857" }}>
                                {totalPcs.toLocaleString("id-ID")} pcs · {(form.roll_breakdown || []).length || (form.selectedRolls || []).length} Ikat
                              </span>
                            </div>
                            <div style={{ display: "flex", flexWrap: "wrap", gap: 5 }}>
                              {form.sizeBreakdown.filter((r) => Number(r.jumlah) > 0).map((r, idx) => (
                                <span key={idx} style={{ fontSize: 11, fontWeight: 800, background: "white", color: "#0F172A", border: "1px solid #A7F3D0", borderRadius: 6, padding: "2px 8px" }}>
                                  {r.size}: <span style={{ color: "#2563EB" }}>{r.jumlah}</span>
                                </span>
                              ))}
                              {form.sizeBreakdown.filter((r) => Number(r.jumlah) > 0).length === 0 && (
                                <span style={{ fontSize: 11, color: "#64748B", fontStyle: "italic" }}>
                                  Isi angka Tikel pada tabel di atas untuk menghitung total pcs tiap ukuran.
                                </span>
                              )}
                            </div>
                          </div>
                        )}

                        {/* MODE B: MANUAL PER SIZE + ESTIMASI OTOMATIS (@20) */}
                        {ikatMode === "per_size" && (
                          <>
                            {/* PANEL REKOMENDASI CERDAS PEMBAGIAN UKURAN DARI ROLL & KONSUMSI */}
                            {modalPotensiPcsTeoritis > 0 && (
                              <div style={{ background: "linear-gradient(135deg, #EFF6FF 0%, #F5F3FF 100%)", border: "1px solid #C7D2FE", borderRadius: 10, padding: "10px 12px", marginBottom: 12 }}>
                                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 6, marginBottom: 6 }}>
                                  <div style={{ fontSize: 11, fontWeight: 800, color: "#1E3A8A" }}>
                                    ✨ Estimasi Otomatis: <span style={{ color: "#2563EB" }}>{modalPotensiPcsTeoritis.toLocaleString("id-ID")} pcs</span>{" "}
                                    <span style={{ fontWeight: 600, color: "#475569" }}>
                                      ({modalMeterKain.toLocaleString("id-ID")}m ÷ {modalEstimasiCm}cm ≈ {Math.floor(modalPotensiPcsTeoritis / modalIsiPerBundle)} ikat)
                                    </span>
                                  </div>
                                  <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                                    <label style={{ display: "inline-flex", alignItems: "center", gap: 4, fontSize: 10.5, fontWeight: 700, color: "#3730A3", cursor: "pointer" }}>
                                      <input
                                        type="checkbox"
                                        checked={roundSmartToBundle}
                                        onChange={(e) => setRoundSmartToBundle(e.target.checked)}
                                      />
                                      Bulatkan per Ikat (@{modalIsiPerBundle})
                                    </label>
                                    <label
                                      title="Saat Anda mengubah 1 ukuran (misal L jadi 550), ukuran lain otomatis menghitung ulang dari sisa kapasitas kain"
                                      style={{ display: "inline-flex", alignItems: "center", gap: 4, fontSize: 10.5, fontWeight: 700, color: "#047857", cursor: "pointer" }}
                                    >
                                      <input
                                        type="checkbox"
                                        checked={autoRebalanceSizes}
                                        onChange={(e) => setAutoRebalanceSizes(e.target.checked)}
                                      />
                                      ⚖️ Auto-Seimbangkan Ukuran Lain
                                    </label>
                                  </div>
                                </div>

                                {smartPreviewLaris.length > 0 && (
                                  <div style={{ display: "flex", flexWrap: "wrap", gap: 4, marginBottom: 8 }}>
                                    {smartPreviewLaris.map((item, i) => (
                                      <span
                                        key={i}
                                        style={{
                                          fontSize: 10.5,
                                          fontWeight: 700,
                                          background: "white",
                                          color: "#0F172A",
                                          border: "1px solid #CBD5E1",
                                          padding: "2px 7px",
                                          borderRadius: 6,
                                        }}
                                      >
                                        {item.size || `#${i + 1}`}: <strong style={{ color: "#2563EB" }}>{item.jumlah}</strong>{" "}
                                        <span style={{ color: "#64748B", fontWeight: 600 }}>({Math.floor(item.jumlah / modalIsiPerBundle)} ikt)</span>
                                      </span>
                                    ))}
                                    <span style={{ fontSize: 10.5, fontWeight: 800, color: "#059669", padding: "2px 4px" }}>
                                      = {smartPreviewLarisTotal.toLocaleString("id-ID")} pcs
                                      {modalPotensiPcsTeoritis - smartPreviewLarisTotal > 0 && (
                                        <span style={{ color: "#64748B", fontWeight: 600 }}> (cadangan {modalPotensiPcsTeoritis - smartPreviewLarisTotal} pcs)</span>
                                      )}
                                    </span>
                                  </div>
                                )}

                                <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                                  <button
                                    type="button"
                                    onClick={() => applySmartDistribution("laris")}
                                    style={{
                                      flex: 1,
                                      padding: "6px 10px",
                                      borderRadius: 7,
                                      border: "none",
                                      background: "#2563EB",
                                      color: "white",
                                      fontSize: 11,
                                      fontWeight: 800,
                                      cursor: "pointer",
                                    }}
                                  >
                                    ✨ Terapkan Proporsi Laris
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => applySmartDistribution("rata")}
                                    style={{
                                      padding: "6px 12px",
                                      borderRadius: 7,
                                      border: "1px solid #93C5FD",
                                      background: "white",
                                      color: "#1D4ED8",
                                      fontSize: 11,
                                      fontWeight: 700,
                                      cursor: "pointer",
                                    }}
                                  >
                                    ⚖️ Bagi Rata
                                  </button>
                                </div>
                              </div>
                            )}

                            <div style={{ display: "flex", flexDirection: "column", gap: 6, marginBottom: 10, maxHeight: 220, overflowY: "auto", paddingRight: 4 }}>
                              {form.sizeBreakdown.map((row, idx) => {
                                const rowQty = Number(row.jumlah) || 0;
                                const rowIkat = modalIsiPerBundle > 0 ? Math.floor(rowQty / modalIsiPerBundle) : 0;
                                const rowSisa = modalIsiPerBundle > 0 ? rowQty % modalIsiPerBundle : 0;
                                const rowPct = totalPcs > 0 ? Math.round((rowQty / totalPcs) * 100) : 0;
                                return (
                                  <div key={idx} style={{ display: "grid", gridTemplateColumns: "0.55fr 2.1fr 22px", gap: 8, alignItems: "center" }}>
                                    <input
                                      type="text"
                                      className="form-control"
                                      placeholder="Size"
                                      style={{ padding: "6px 8px", fontSize: 12, fontWeight: 800, textAlign: "center", borderRadius: 6, border: "1px solid #CBD5E1" }}
                                      value={row.size}
                                      onChange={e => {
                                        const updated = [...form.sizeBreakdown];
                                        updated[idx].size = e.target.value;
                                        setForm({ ...form, sizeBreakdown: updated });
                                      }}
                                    />
                                    <div style={{ display: "flex", alignItems: "center", gap: 5 }}>
                                      <input
                                        type="number"
                                        className="form-control"
                                        placeholder="Jumlah Pcs"
                                        style={{
                                          padding: "6px 8px",
                                          fontSize: 12,
                                          fontWeight: 800,
                                          borderRadius: 6,
                                          border: pinnedSizes[idx] ? "1.5px solid #2563EB" : "1px solid #CBD5E1",
                                          background: pinnedSizes[idx] ? "#EFF6FF" : "#FFF",
                                          flex: 1,
                                          minWidth: 64,
                                        }}
                                        value={row.jumlah}
                                        onChange={e => handleSizeQtyChange(idx, e.target.value)}
                                      />
                                      <span style={{ fontSize: 10.5, color: "#64748B", whiteSpace: "nowrap" }}>pcs</span>
                                      {/* Input Custom Jumlah Ikat per Size (opsional; kosong = hitung otomatis dari isi_per_bundle) */}
                                      <div style={{ display: "inline-flex", alignItems: "center", gap: 3, background: "#F8FAFC", border: "1px solid #CBD5E1", borderRadius: 6, padding: "2px 5px" }} title="Jumlah ikat custom khusus ukuran ini (kosongkan untuk otomatis)">
                                        <input
                                          type="number"
                                          min={1}
                                          placeholder={rowQty > 0 ? String(Math.ceil(rowQty / modalIsiPerBundle)) : "Ikt"}
                                          value={row.jumlah_ikat ?? ""}
                                          onChange={(e) => {
                                            const val = e.target.value.replace(/[^0-9]/g, "");
                                            const updated = [...form.sizeBreakdown];
                                            updated[idx] = { ...updated[idx], jumlah_ikat: val === "" ? "" : Number(val) };
                                            setForm({ ...form, sizeBreakdown: updated });
                                          }}
                                          style={{ width: 38, border: "none", outline: "none", background: "transparent", fontSize: 11, fontWeight: 800, textAlign: "center", color: "#0F172A" }}
                                        />
                                        <span style={{ fontSize: 9.5, fontWeight: 700, color: "#64748B" }}>ikt</span>
                                      </div>
                                      {rowQty > 0 && (
                                        <span
                                          style={{
                                            fontSize: 10,
                                            fontWeight: 700,
                                            color: "#334155",
                                            background: "#F1F5F9",
                                            padding: "2px 6px",
                                            borderRadius: 5,
                                            whiteSpace: "nowrap",
                                          }}
                                        >
                                          {rowPct}%
                                        </span>
                                      )}
                                      {autoRebalanceSizes && modalPotensiPcsTeoritis > 0 && (
                                        <button
                                          type="button"
                                          title={pinnedSizes[idx] ? "Buka kunci ukuran ini agar ikut diseimbangkan" : "Kunci jumlah ukuran ini agar tidak berubah saat ukuran lain diedit"}
                                          onClick={() => setPinnedSizes((prev) => ({ ...prev, [idx]: !prev[idx] }))}
                                          style={{
                                            border: "none",
                                            background: pinnedSizes[idx] ? "#DBEAFE" : "transparent",
                                            borderRadius: 5,
                                            padding: "2px 4px",
                                            cursor: "pointer",
                                            fontSize: 11,
                                          }}
                                        >
                                          {pinnedSizes[idx] ? "🔒" : "🔓"}
                                        </button>
                                      )}
                                    </div>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        const updated = form.sizeBreakdown.filter((_, i) => i !== idx);
                                        setForm({ ...form, sizeBreakdown: updated });
                                      }}
                                      style={{ background: "none", border: "none", color: "#DC2626", cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center" }}
                                    >
                                      <X size={15} />
                                    </button>
                                  </div>
                                );
                              })}
                            </div>

                            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8, marginBottom: 8 }}>
                              <button
                                type="button"
                                onClick={() => setForm({ ...form, sizeBreakdown: [...form.sizeBreakdown, { size: "", jumlah: "" }] })}
                                className="btn btn-secondary"
                                style={{ fontSize: 11, padding: "5px 10px", borderRadius: 6, display: "flex", alignItems: "center", gap: 4, border: "none", background: "#F1F5F9" }}
                              >
                                <Plus size={12} /> Tambah Baris
                              </button>

                              <div style={{ background: "#F1F5F9", padding: "5px 12px", borderRadius: 6, fontSize: 11, fontWeight: 800, color: "#0F172A" }}>
                                Subtotal Rincian Ukuran: <span style={{ color: "#059669" }}>{totalPcs.toLocaleString("id-ID")} pcs</span>
                              </div>
                            </div>

                            {/* INDIKATOR SISA / KELEBIHAN ALOKASI KAIN LIVE */}
                            {modalPotensiPcsTeoritis > 0 && totalPcs > 0 && (() => {
                              const diff = modalPotensiPcsTeoritis - totalPcs;
                              const isOver = diff < 0;
                              const isFit = diff >= 0 && diff <= modalIsiPerBundle;
                              return (
                                <div
                                  style={{
                                    marginBottom: 10,
                                    padding: "6px 10px",
                                    borderRadius: 7,
                                    fontSize: 11,
                                    fontWeight: 700,
                                    background: isOver ? "#FEF2F2" : isFit ? "#ECFDF5" : "#FFFBEB",
                                    border: `1px solid ${isOver ? "#FECACA" : isFit ? "#A7F3D0" : "#FDE68A"}`,
                                    color: isOver ? "#B91C1C" : isFit ? "#065F46" : "#92400E",
                                  }}
                                >
                                  {isOver
                                    ? `⚠️ Melebihi potensi kain (+${Math.abs(diff).toLocaleString("id-ID")} pcs di atas estimasi ${modalPotensiPcsTeoritis.toLocaleString("id-ID")} pcs)`
                                    : isFit
                                      ? `✓ Pas dengan potensi kain (${totalPcs.toLocaleString("id-ID")} / ${modalPotensiPcsTeoritis.toLocaleString("id-ID")} pcs · cadangan susut ${diff} pcs)`
                                      : `💡 Masih ada sisa potensi kain +${diff.toLocaleString("id-ID")} pcs (~${Math.floor(diff / modalIsiPerBundle)} ikat belum teralokasi)`}
                                </div>
                              );
                            })()}

                            {/* ISI PER BUNDLE */}
                            <div style={{ background: "#F8FAFC", padding: "10px 14px", borderRadius: 8, display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
                              <label className="label" style={{ fontWeight: 700, fontSize: 11, color: "#475569", margin: 0 }}>
                                Isi Per Ikat / Bundle (Kodi):
                              </label>
                              <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                                <input
                                  type="number"
                                  className="form-control"
                                  style={{ padding: "4px 8px", fontSize: 11, width: 70, textAlign: "center", borderRadius: 6, border: "1px solid #CBD5E1" }}
                                  value={form.isi_per_bundle}
                                  onChange={e => setForm({ ...form, isi_per_bundle: Number(e.target.value) || 20 })}
                                  placeholder="20"
                                />
                                <span style={{ fontSize: 10, color: "#64748B" }}>pcs/ikat</span>
                              </div>
                            </div>
                          </>
                        )}
                      </div>

                      {/* CARD 6: ANALISIS EFISIENSI KAIN (SMART YIELD) & BUNDLE MATRIX */}
                      <div style={{ background: "white", padding: "20px 22px", borderRadius: 16, border: "none", boxShadow: "0 4px 20px rgba(0,0,0,0.04)" }}>
                        <div style={{ fontSize: 12, fontWeight: 900, color: "#1E293B", textTransform: "uppercase", letterSpacing: 0.6, marginBottom: 12, display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                            <span style={{ width: 8, height: 8, borderRadius: "50%", background: "#8B5CF6" }}></span>
                            6. Analisis Efisiensi Kain & Bundle
                          </div>
                          <span style={{ fontSize: 10, background: "#F5F3FF", color: "#8B5CF6", padding: "2px 8px", borderRadius: 6, fontWeight: 700 }}>
                            Langkah 6/6
                          </span>
                        </div>

                        {/* SMART METRICS GRID (2x2) WITH CLEAR FORMULA EXPLANATIONS */}
                        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, marginBottom: 10 }}>
                          <div style={{ background: "#F8FAFC", padding: "10px 12px", borderRadius: 10 }}>
                            <div style={{ fontSize: 10, color: "#64748B", fontWeight: 600 }}>Konsumsi Aktual</div>
                            <div style={{ fontSize: 14, fontWeight: 900, color: "#0F172A", marginTop: 2 }}>
                              {modalKonsumsiAktualCm > 0 ? `${modalKonsumsiAktualCm.toFixed(1)} cm` : "-"}
                              <span style={{ fontSize: 10, fontWeight: 500, color: "#64748B", marginLeft: 4 }}>/ pcs</span>
                            </div>
                            <div style={{ fontSize: 9, color: "#94A3B8", marginTop: 2 }}>
                              Kain {modalMeterKain}m × {activeFaktorKonsumsi} ÷ {totalPcs} pcs
                            </div>
                          </div>

                          <div style={{ background: "#F8FAFC", padding: "10px 12px", borderRadius: 10 }}>
                            <div style={{ fontSize: 10, color: "#64748B", fontWeight: 600 }}>Target Pola Standar</div>
                            <div style={{ fontSize: 14, fontWeight: 900, color: hasTargetPolaPembanding ? "#2563EB" : "#64748B", marginTop: 2 }}>
                              {hasTargetPolaPembanding ? `${modalEstimasiCm} cm` : "Belum diatur"}
                              {hasTargetPolaPembanding && (
                                <span style={{ fontSize: 10, fontWeight: 500, color: "#64748B", marginLeft: 4 }}>/ pcs</span>
                              )}
                            </div>
                            <div style={{ fontSize: 9, color: "#94A3B8", marginTop: 2 }}>
                              {hasTargetPolaPembanding ? "Target manual Langkah 2" : "Standar celana: 95–130 cm/pcs"}
                            </div>
                          </div>

                          <div style={{ background: "#F8FAFC", padding: "10px 12px", borderRadius: 10 }}>
                            <div style={{ fontSize: 10, color: "#64748B", fontWeight: 600 }}>Potensi Teoritis Kain</div>
                            <div style={{ fontSize: 14, fontWeight: 900, color: "#0F172A", marginTop: 2 }}>
                              {modalPotensiPcsTeoritis > 0 ? `${modalPotensiPcsTeoritis.toLocaleString("id-ID")} pcs` : "-"}
                            </div>
                            <div style={{ fontSize: 9, color: "#94A3B8", marginTop: 2 }}>
                              Kain {modalMeterKain}m × {activeFaktorKonsumsi} ÷ {hasTargetPolaPembanding ? modalEstimasiCm : 115}cm
                            </div>
                          </div>

                          <div style={{ background: "#F8FAFC", padding: "10px 12px", borderRadius: 10 }}>
                            <div style={{ fontSize: 10, color: "#059669", fontWeight: 700 }}>Target Ukuran (Langkah 5)</div>
                            <div style={{ fontSize: 14, fontWeight: 900, color: "#059669", marginTop: 2 }}>
                              {totalPcs.toLocaleString("id-ID")} pcs
                              {modalPotensiPcsTeoritis > 0 && (
                                <span style={{ fontSize: 9, fontWeight: 700, color: modalSelisihOutput >= 0 ? "#059669" : "#D97706", marginLeft: 4 }}>
                                  ({modalSelisihOutput >= 0 ? `+${modalSelisihOutput}` : modalSelisihOutput})
                                </span>
                              )}
                            </div>
                            <div style={{ fontSize: 9, color: "#059669", marginTop: 2, fontWeight: 600 }}>
                              {(() => {
                                const validSizes = form.sizeBreakdown.map((r) => String(r.size || "").trim()).filter(Boolean);
                                if (validSizes.length === 0) return "Belum ada ukuran";
                                if (validSizes.length === 1) return `Total rincian ${validSizes[0]}`;
                                return `Total rincian ${validSizes[0]} s/d ${validSizes[validSizes.length - 1]}`;
                              })()}
                            </div>
                          </div>
                        </div>

                        {/* HEALTH BADGE */}
                        <div style={{ background: efisiensiBg, border: `1px solid ${efisiensiBorder}`, borderRadius: 10, padding: "8px 12px", marginBottom: 10 }}>
                          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 2 }}>
                            <span style={{ fontSize: 11, fontWeight: 800, color: efisiensiColor }}>
                              {efisiensiLabel}
                            </span>
                            {hasTargetPolaPembanding && modalKonsumsiAktualCm > 0 && modalKonsumsiAktualCm <= 140 && modalKonsumsiAktualCm >= 65 && (
                              <span style={{ fontSize: 10, fontWeight: 700, color: efisiensiColor }}>
                                {modalRasioEfisiensi.toFixed(0)}% vs Target
                              </span>
                            )}
                          </div>
                          <div style={{ fontSize: 10, color: "#475569", lineHeight: 1.4 }}>
                            {efisiensiDesc}
                          </div>
                        </div>

                        {/* ESTIMASI FULL HPP PRODUKSI (KAIN + AKSESORIS + POTONG + CMT + WASHING) */}
                        {(modalTotalModalBahan > 0 || modalFullHppPerPcs > 0) && (
                          <div style={{ marginBottom: 10 }}>
                            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                              <div style={{ background: "#F0FDF4", border: "1px solid #BBF7D0", padding: "9px 11px", borderRadius: 10 }}>
                                <div style={{ fontSize: 10, color: "#047857", fontWeight: 700 }}>Estimasi Total Biaya Produksi</div>
                                <div style={{ fontSize: 13.5, fontWeight: 900, color: "#065F46", marginTop: 2 }}>
                                  Rp {modalTotalBiayaFull.toLocaleString("id-ID")}
                                </div>
                                <div style={{ fontSize: 9, color: "#059669", marginTop: 2 }}>
                                  Bahan Rp {modalTotalModalBahan.toLocaleString("id-ID")} + Jasa Rp {(modalTotalBiayaFull - modalTotalModalBahan).toLocaleString("id-ID")}
                                </div>
                              </div>
                              <div style={{ background: "#EFF6FF", border: "1px solid #BFDBFE", padding: "9px 11px", borderRadius: 10 }}>
                                <div style={{ fontSize: 10, color: "#1D4ED8", fontWeight: 700 }}>Estimasi Full HPP / Pcs</div>
                                <div style={{ fontSize: 14, fontWeight: 900, color: "#1E3A8A", marginTop: 2 }}>
                                  {modalFullHppPerPcs > 0 ? `Rp ${modalFullHppPerPcs.toLocaleString("id-ID")}` : "-"}
                                  <span style={{ fontSize: 9.5, fontWeight: 600, color: "#64748B", marginLeft: 3 }}>/ pcs</span>
                                </div>
                                <div style={{ fontSize: 9, color: "#2563EB", marginTop: 2 }}>
                                  Termasuk Bahan + Potong + CMT + Washing
                                </div>
                              </div>
                            </div>

                            {/* RINCIAN KOMPONEN HPP PER PCS */}
                            <div style={{ marginTop: 6, padding: "7px 10px", borderRadius: 8, background: "#F8FAFC", border: "1px solid #E2E8F0", display: "flex", flexWrap: "wrap", gap: 5, fontSize: 10 }}>
                              <span style={{ background: "white", border: "1px solid #E2E8F0", borderRadius: 5, padding: "2px 6px", fontWeight: 700, color: "#334155" }}>
                                Kain: Rp {modalHppKainPerPcs.toLocaleString("id-ID")}
                              </span>
                              <span style={{ background: "white", border: "1px solid #E2E8F0", borderRadius: 5, padding: "2px 6px", fontWeight: 700, color: "#334155" }}>
                                Aksesoris: Rp {modalHppPendukungPerPcs.toLocaleString("id-ID")}
                              </span>
                              <span style={{ background: modalUpahPotongPcs > 0 ? "#ECFDF5" : "#FEF2F2", border: `1px solid ${modalUpahPotongPcs > 0 ? "#A7F3D0" : "#FECACA"}`, borderRadius: 5, padding: "2px 6px", fontWeight: 700, color: modalUpahPotongPcs > 0 ? "#047857" : "#B91C1C" }}>
                                Potong: Rp {modalUpahPotongPcs.toLocaleString("id-ID")}{modalUpahPotongPcs === 0 ? " (belum diatur)" : ""}
                              </span>
                              <span style={{ background: "white", border: "1px solid #BFDBFE", borderRadius: 5, padding: "2px 6px", fontWeight: 700, color: "#1D4ED8" }} title={modalCmtEst.label || "Tarif CMT"}>
                                CMT: Rp {modalCmtEst.tarif.toLocaleString("id-ID")}
                              </span>
                              <span style={{ background: "white", border: "1px solid #BAE6FD", borderRadius: 5, padding: "2px 6px", fontWeight: 700, color: "#0369A1" }} title={modalWashEst.label || "Tarif Washing"}>
                                Washing: Rp {modalWashEst.tarif.toLocaleString("id-ID")}
                              </span>
                            </div>
                            <div style={{ marginTop: 4, fontSize: 9.5, color: "#64748B", lineHeight: 1.4 }}>
                              Sumber tarif:
                              {modalTukangObj ? ` Potong (${modalTukangObj.nama})` : " Potong (-)"}
                              {modalCmtEst.label ? ` · CMT (${modalCmtEst.label})` : " · CMT (Default)"}
                              {modalWashEst.label ? ` · Washing (${modalWashEst.label})` : " · Washing (Default)"}
                            </div>

                            {modalBiayaBeliOrder > 0 && (
                              <div style={{ marginTop: 6, padding: "6px 10px", borderRadius: 8, background: "#FFFBEB", border: "1px solid #FDE68A", fontSize: 10, color: "#92400E", fontWeight: 700 }}>
                                🛒 Estimasi Beli Order Aksesoris: <strong>Rp {modalBiayaBeliOrder.toLocaleString("id-ID")}</strong> (dicatat sebagai beban belanja bahan pendukung; belum otomatis masuk Buku Hutang Supplier).
                              </div>
                            )}
                          </div>
                        )}

                        {/* BUNDLE / IKAT BREAKDOWN MATRIX (SINKRON DENGAN MODE IKAT) */}
                        <div style={{ background: "#F8FAFC", borderRadius: 10, padding: "10px 12px" }}>
                          {ikatMode === "per_roll" && Array.isArray(form.roll_breakdown) && form.roll_breakdown.length > 0 ? (
                            <>
                              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}>
                                <span style={{ fontSize: 10, fontWeight: 800, color: "#334155", textTransform: "uppercase" }}>
                                  Rincian Ikat per Roll (Tikel)
                                </span>
                                <span style={{ fontSize: 10, fontWeight: 800, color: "#2563EB" }}>
                                  Total: {form.roll_breakdown.length} Ikat ({totalPcs.toLocaleString("id-ID")} pcs)
                                </span>
                              </div>
                              <div style={{ display: "flex", flexWrap: "wrap", gap: 5 }}>
                                {form.roll_breakdown.map((rb, idx) => (
                                  <span key={idx} style={{ fontSize: 10, background: "white", borderRadius: 6, padding: "3px 8px", color: "#334155", border: "1px solid #E2E8F0" }}>
                                    <strong>Ikat #{idx + 1}</strong>: {rb.total_pcs || 0} pcs {rb.tikel ? `(${rb.tikel} tkl)` : ""}
                                  </span>
                                ))}
                              </div>
                            </>
                          ) : (
                            <>
                              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}>
                                <span style={{ fontSize: 10, fontWeight: 800, color: "#334155", textTransform: "uppercase" }}>
                                  Rincian Ikat / Bendel (@{modalIsiPerBundle} pcs)
                                </span>
                                <span style={{ fontSize: 10, fontWeight: 800, color: "#2563EB" }}>
                                  Total: {modalTotalBundle} Ikat {modalSisaBundlePcs > 0 ? `+ ${modalSisaBundlePcs} pcs` : ""}
                                </span>
                              </div>

                              <div style={{ display: "flex", flexWrap: "wrap", gap: 5 }}>
                                {form.sizeBreakdown.filter(s => Number(s.jumlah) > 0).map((s, idx) => {
                                  const bCount = Math.floor(Number(s.jumlah) / modalIsiPerBundle);
                                  const bSisa = Number(s.jumlah) % modalIsiPerBundle;
                                  return (
                                    <span key={idx} style={{ fontSize: 10, background: "white", borderRadius: 6, padding: "3px 8px", color: "#334155", boxShadow: "0 1px 2px rgba(0,0,0,0.05)" }}>
                                      <strong>{s.size}</strong>: {bCount} Ikat {bSisa > 0 ? `(+${bSisa})` : ""}
                                    </span>
                                  );
                                })}
                                {form.sizeBreakdown.filter(s => Number(s.jumlah) > 0).length === 0 && (
                                  <span style={{ fontSize: 10, color: "#94A3B8", fontStyle: "italic" }}>
                                    Masukkan jumlah pcs pada breakdown ukuran di atas.
                                  </span>
                                )}
                              </div>
                            </>
                          )}
                        </div>
                      </div>

                    </div>
                  </div>
                </form>
              </div>

              {/* MODAL FOOTER */}
              <div className="spk-modal-footer">
                <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0 }}>
                  <button
                    type="button"
                    onClick={() => setShowForm(false)}
                    className="btn btn-secondary"
                    style={{ padding: "9px 14px", fontSize: 12, fontWeight: 700, border: "none", background: "#F1F5F9", flexShrink: 0 }}
                  >
                    Batal
                  </button>
                  <div className="spk-modal-footer-status" style={{ fontSize: 11, color: "#64748B", minWidth: 0 }}>
                    Status: <strong style={{ color: submitStatus === "Draft" ? "#D97706" : "#059669" }}>
                      {submitStatus === "Draft" ? "DRAFT (Belum Diterbitkan ke CMT)" : "SELESAI (Siap Terbitkan SPK Jahit)"}
                    </strong>
                  </div>
                </div>

                <div style={{ display: "flex", alignItems: "center", gap: 10, flexShrink: 0 }}>
                  <button
                    type="submit"
                    form="form-pemotongan"
                    className="btn btn-primary"
                    disabled={isSavingForm}
                    style={{ padding: "10px 22px", fontSize: 13, fontWeight: 800, display: "flex", alignItems: "center", gap: 7, background: "linear-gradient(135deg, #2563EB 0%, #1D4ED8 100%)", boxShadow: "0 3px 10px rgba(37,99,235,0.3)", border: "none", borderRadius: 10, cursor: isSavingForm ? "not-allowed" : "pointer", whiteSpace: "nowrap" }}
                  >
                    <Save size={15} /> {isSavingForm ? "Menyimpan..." : "Simpan"}
                  </button>
                </div>
              </div>
            </div>

            {/* MODAL KONFIRMASI 2-TAHAP SIMPAN ORDER PEMOTONGAN KAIN */}
            {saveConfirmModal && (() => {
              const isDraft = saveConfirmModal.mode === "Draft";
              const docPreview = form.id
                ? `PO-POT-${String(form.id).padStart(4, "0")}`
                : form.custom_po_number
                  ? `PO-POT-${String(form.custom_po_number).padStart(4, "0")}`
                  : "PO-POT (Otomatis)";
              const abnormalCm = modalKonsumsiAktualCm > 140 || (modalKonsumsiAktualCm > 0 && modalKonsumsiAktualCm < 65);
              return (
                <div
                  style={{ position: "fixed", inset: 0, background: "rgba(15, 23, 42, 0.72)", backdropFilter: "blur(4px)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 10050, padding: 16 }}
                  onClick={() => !isSavingForm && setSaveConfirmModal(null)}
                >
                  <div
                    style={{ background: "#FFFFFF", width: "100%", maxWidth: 600, borderRadius: 20, overflow: "hidden", boxShadow: "0 25px 60px rgba(0,0,0,0.35)" }}
                    onClick={(e) => e.stopPropagation()}
                  >
                    <div style={{ padding: "18px 22px", background: saveConfirmModal.step === "confirm" ? (isDraft ? "linear-gradient(135deg, #B45309, #D97706)" : "linear-gradient(135deg, #047857, #059669)") : "linear-gradient(135deg, #0F172A, #1E3A8A)", color: "white", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                      <div>
                        <h3 style={{ margin: 0, fontSize: 16.5, fontWeight: 900 }}>
                          {saveConfirmModal.step === "choose"
                            ? `Simpan Order Pemotongan (${docPreview})`
                            : isDraft
                              ? `Konfirmasi Simpan sebagai Draft (${docPreview})`
                              : `Konfirmasi Terbitkan SPK Potong (${docPreview})`}
                        </h3>
                        <div style={{ fontSize: 12, color: "rgba(255,255,255,0.82)", marginTop: 2 }}>
                          {saveConfirmModal.step === "choose"
                            ? "Periksa seluruh detail pemotongan sebelum memilih Draft atau Terbitkan SPK."
                            : "Pastikan data sudah akurat sebelum melanjutkan."}
                        </div>
                      </div>
                      <button type="button" onClick={() => !isSavingForm && setSaveConfirmModal(null)} style={{ background: "rgba(255,255,255,0.15)", border: "none", width: 32, height: 32, borderRadius: "50%", color: "white", cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center" }}>
                        <X size={16} />
                      </button>
                    </div>

                    <div style={{ padding: "18px 22px", display: "flex", flexDirection: "column", gap: 12, maxHeight: "76vh", overflowY: "auto" }}>
                      {/* DETAIL LENGKAP */}
                      <div style={{ background: "#F8FAFC", border: "1px solid #E2E8F0", borderRadius: 12, padding: "12px 14px", fontSize: 12 }}>
                        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                          <div><span style={{ color: "#64748B" }}>Tanggal:</span> <strong>{form.tanggal}</strong></div>
                          <div><span style={{ color: "#64748B" }}>Target Selesai:</span> <strong>{form.target_selesai || "-"}</strong></div>
                          <div><span style={{ color: "#64748B" }}>Tukang Potong:</span> <strong>{modalSelectedTukang?.nama || "-"}</strong></div>
                          <div><span style={{ color: "#64748B" }}>Model Pola:</span> <strong style={{ color: "#2563EB" }}>{form.model || "-"}</strong></div>
                          <div><span style={{ color: "#64748B" }}>Kain:</span> <strong>{form.nama_barang}</strong></div>
                          <div><span style={{ color: "#64748B" }}>Roll &amp; Meter:</span> <strong>{form.selectedRolls.length} Roll ({form.meter_kain} m)</strong></div>
                          <div><span style={{ color: "#64748B" }}>Total Hasil:</span> <strong style={{ color: "#059669" }}>{totalPcs.toLocaleString("id-ID")} pcs</strong></div>
                          <div><span style={{ color: "#64748B" }}>Konsumsi:</span> <strong style={{ color: abnormalCm ? "#DC2626" : "#0F172A" }}>{modalKonsumsiAktualCm > 0 ? `${modalKonsumsiAktualCm.toFixed(1)} cm/pcs` : "-"}</strong></div>
                        </div>

                        <div style={{ marginTop: 8, paddingTop: 8, borderTop: "1px dashed #CBD5E1", display: "flex", flexWrap: "wrap", gap: 5 }}>
                          {form.sizeBreakdown.filter((s) => Number(s.jumlah) > 0).map((s, i) => (
                            <span key={i} style={{ background: "#FFFFFF", border: "1px solid #CBD5E1", borderRadius: 5, padding: "2px 7px", fontSize: 11, fontWeight: 800 }}>
                              {s.size}: <span style={{ color: "#2563EB" }}>{s.jumlah}</span>
                            </span>
                          ))}
                        </div>

                        {(form.jenis_jahitan || form.tipe_benang || form.tipe_resleting || form.item_pendukung_used.length > 0) && (
                          <div style={{ marginTop: 8, paddingTop: 8, borderTop: "1px dashed #CBD5E1", fontSize: 11.5, color: "#334155", display: "flex", flexDirection: "column", gap: 2 }}>
                            {form.jenis_jahitan && <div><strong>Jahit:</strong> {form.jenis_jahitan}</div>}
                            {form.tipe_benang && <div><strong>Benang:</strong> {form.tipe_benang}</div>}
                            {form.tipe_resleting && <div><strong>Resleting:</strong> {form.tipe_resleting}</div>}
                            {form.item_pendukung_used.length > 0 && (
                              <div><strong>Aksesoris:</strong> {form.item_pendukung_used.map((a: any) => `${a.nama_item} (${a.qty} ${a.satuan})`).join(", ")}</div>
                            )}
                          </div>
                        )}

                        {modalFullHppPerPcs > 0 && (
                          <div style={{ marginTop: 8, paddingTop: 8, borderTop: "1px solid #CBD5E1", display: "flex", justifyContent: "space-between", fontWeight: 800, color: "#065F46" }}>
                            <span>Estimasi Full HPP / Pcs:</span>
                            <span>Rp {modalFullHppPerPcs.toLocaleString("id-ID")} / pcs</span>
                          </div>
                        )}
                      </div>

                      {abnormalCm && (
                        <div style={{ padding: "9px 12px", borderRadius: 9, background: "#FEF2F2", border: "1px solid #FECACA", color: "#B91C1C", fontSize: 11.5, fontWeight: 700 }}>
                          ⚠️ Perhatian: Konsumsi kain terdeteksi {modalKonsumsiAktualCm.toFixed(1)} cm/pcs (di luar rentang normal 65–140 cm/pcs). Pastikan jumlah Tikel / PCS sudah benar!
                        </div>
                      )}

                      {saveConfirmModal.step === "choose" ? (
                        <div className="spk-confirm-choices">
                          <button
                            type="button"
                            onClick={() => setSaveConfirmModal({ step: "confirm", mode: "Draft" })}
                            style={{ textAlign: "left", padding: "14px 16px", borderRadius: 12, border: "1.5px solid #FCD34D", background: "#FFFBEB", cursor: "pointer", display: "flex", flexDirection: "column", gap: 4 }}
                          >
                            <div style={{ fontSize: 14, fontWeight: 900, color: "#B45309" }}>📝 Simpan sebagai Draft</div>
                            <div style={{ fontSize: 11.5, color: "#92400E", lineHeight: 1.4 }}>
                              Roll kain berstatus BOOKED (Draft), belum terbit ke CMT &amp; stok aksesoris gudang belum berkurang.
                            </div>
                          </button>
                          <button
                            type="button"
                            onClick={() => setSaveConfirmModal({ step: "confirm", mode: "Selesai" })}
                            style={{ textAlign: "left", padding: "14px 16px", borderRadius: 12, border: "1.5px solid #93C5FD", background: "#EFF6FF", cursor: "pointer", display: "flex", flexDirection: "column", gap: 4 }}
                          >
                            <div style={{ fontSize: 14, fontWeight: 900, color: "#1D4ED8" }}>✅ Simpan &amp; Terbitkan SPK</div>
                            <div style={{ fontSize: 11.5, color: "#1E40AF", lineHeight: 1.4 }}>
                              Roll langsung ditandai HABIS &amp; stok potongan siap dibuatkan PO Jahit ke CMT.
                            </div>
                          </button>
                        </div>
                      ) : (
                        <>
                          <div style={{ padding: "11px 14px", borderRadius: 10, background: isDraft ? "#FFFBEB" : "#ECFDF5", border: `1px solid ${isDraft ? "#FDE68A" : "#A7F3D0"}`, color: isDraft ? "#92400E" : "#065F46", fontSize: 12, lineHeight: 1.5 }}>
                            {isDraft
                              ? `Apakah Anda yakin menyimpan ${docPreview} (${totalPcs} pcs · ${form.selectedRolls.length} Roll) sebagai DRAFT? Roll akan dibooking sampai diterbitkan.`
                              : `Apakah Anda yakin menyimpan & menerbitkan ${docPreview} (${totalPcs} pcs · ${form.selectedRolls.length} Roll) secara PERMANEN? Roll akan ditandai HABIS dan siap dikirim ke CMT.`}
                          </div>
                          <div style={{ display: "flex", justifyContent: "flex-end", gap: 10 }}>
                            <button
                              type="button"
                              disabled={isSavingForm}
                              onClick={() => setSaveConfirmModal({ step: "choose" })}
                              style={{ padding: "10px 18px", borderRadius: 10, border: "1px solid #CBD5E1", background: "#FFFFFF", color: "#475569", fontSize: 13, fontWeight: 700, cursor: "pointer" }}
                            >
                              Tidak (Kembali)
                            </button>
                            <button
                              type="button"
                              disabled={isSavingForm}
                              onClick={() => executeSavePemotongan(isDraft ? "Draft" : "Selesai")}
                              style={{ padding: "10px 22px", borderRadius: 10, border: "none", background: isDraft ? "#D97706" : "#059669", color: "#FFFFFF", fontSize: 13, fontWeight: 800, cursor: isSavingForm ? "not-allowed" : "pointer", opacity: isSavingForm ? 0.7 : 1 }}
                            >
                              {isSavingForm ? "Memproses..." : "Ya, Lanjutkan"}
                            </button>
                          </div>
                        </>
                      )}
                    </div>
                  </div>
                </div>
              );
            })()}
          </div>
        );
      })()}

      {/* MODAL VALIDASI KETAT TERBITKAN DRAFT SPK POTONG */}
      {publishModal && (() => {
        const { item, confirmedCheck, isPublishing } = publishModal;
        const docNo = `PO-POT-${String(item.id).padStart(4, "0")}`;
        const pcsNum = Number(item.total_pcs || 0);
        const meterNum = Number(item.meter_kain || 0);
        const rollCount = (item.selectedRolls || []).length;
        const cmVal = Number(item.pemakaian_cm || 0);
        const sizeList = (item.sizeBreakdown || []).filter((s: any) => Number(s.jumlah || 0) > 0);

        const checks = [
          { ok: Boolean(item.tukang_potong_id && item.tukang_potong_nama), required: true, label: `Tukang Potong: ${item.tukang_potong_nama || "Belum dipilih"}` },
          { ok: Boolean(item.model), required: true, label: `Model Pola: ${item.model || "Belum dipilih"}` },
          { ok: meterNum > 0 && rollCount > 0, required: true, label: `Kain & Roll: ${item.nama_barang || "-"} (${rollCount} Roll · ${meterNum} m)` },
          { ok: pcsNum > 0 && sizeList.length > 0, required: true, label: `Hasil Potongan: ${pcsNum.toLocaleString("id-ID")} pcs (${sizeList.length} ukuran)` },
          { ok: Boolean(item.target_selesai), required: false, label: item.target_selesai ? `Target Selesai: ${item.target_selesai}` : "Target Selesai Jahit belum diisi (disarankan diisi)" },
          { ok: cmVal >= 65 && cmVal <= 140, required: false, label: cmVal > 140 ? `PERINGATAN: Konsumsi kain sangat tinggi (${cmVal} cm/pcs) — cek Tikel/PCS!` : cmVal > 0 && cmVal < 65 ? `PERINGATAN: Konsumsi kain sangat rendah (${cmVal} cm/pcs)` : `Efisiensi Kain: ${cmVal || "-"} cm/pcs (Wajar)` },
        ];
        const hasBlockingError = checks.some((c) => c.required && !c.ok);

        return (
          <div
            style={{ position: "fixed", inset: 0, background: "rgba(15, 23, 42, 0.72)", backdropFilter: "blur(4px)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 10050, padding: 16 }}
            onClick={() => !isPublishing && setPublishModal(null)}
          >
            <div
              style={{ background: "#FFFFFF", width: "100%", maxWidth: 580, borderRadius: 20, overflow: "hidden", boxShadow: "0 25px 60px rgba(0,0,0,0.35)" }}
              onClick={(e) => e.stopPropagation()}
            >
              <div style={{ padding: "18px 22px", background: hasBlockingError ? "linear-gradient(135deg, #991B1B, #DC2626)" : "linear-gradient(135deg, #065F46, #059669)", color: "white", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <div>
                  <h3 style={{ margin: 0, fontSize: 16.5, fontWeight: 900 }}>Validasi Terbitkan SPK Potong ({docNo})</h3>
                  <div style={{ fontSize: 12, color: "rgba(255,255,255,0.85)", marginTop: 2 }}>
                    Periksa seluruh checklist validasi di bawah sebelum mengubah Draft menjadi Siap Jahit.
                  </div>
                </div>
                <button type="button" onClick={() => !isPublishing && setPublishModal(null)} style={{ background: "rgba(255,255,255,0.15)", border: "none", width: 32, height: 32, borderRadius: "50%", color: "white", cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center" }}>
                  <X size={16} />
                </button>
              </div>

              <div style={{ padding: "18px 22px", display: "flex", flexDirection: "column", gap: 12, maxHeight: "76vh", overflowY: "auto" }}>
                {/* CHECKLIST VALIDASI */}
                <div style={{ background: "#F8FAFC", border: "1px solid #E2E8F0", borderRadius: 12, padding: "12px 14px", display: "flex", flexDirection: "column", gap: 6 }}>
                  <div style={{ fontSize: 11.5, fontWeight: 800, color: "#334155", textTransform: "uppercase", marginBottom: 2 }}>Checklist Validasi Data</div>
                  {checks.map((c, idx) => (
                    <div
                      key={idx}
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: 8,
                        fontSize: 12,
                        fontWeight: 700,
                        color: c.ok ? "#065F46" : c.required ? "#B91C1C" : "#B45309",
                        background: c.ok ? "#ECFDF5" : c.required ? "#FEF2F2" : "#FFFBEB",
                        border: `1px solid ${c.ok ? "#A7F3D0" : c.required ? "#FECACA" : "#FDE68A"}`,
                        padding: "6px 10px",
                        borderRadius: 8,
                      }}
                    >
                      <span>{c.ok ? "✅" : c.required ? "❌" : "⚠️"}</span>
                      <span>{c.label}</span>
                    </div>
                  ))}
                </div>

                {/* RINCIAN SIZE & AKSESORIS */}
                <div style={{ background: "#FFFFFF", border: "1px solid #E2E8F0", borderRadius: 12, padding: "10px 14px", fontSize: 12 }}>
                  <div style={{ fontWeight: 800, color: "#334155", marginBottom: 6 }}>Rincian Ukuran &amp; Aksesoris:</div>
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 5, marginBottom: 6 }}>
                    {sizeList.map((s: any, i: number) => (
                      <span key={i} style={{ background: "#EFF6FF", color: "#1D4ED8", border: "1px solid #BFDBFE", borderRadius: 5, padding: "2px 8px", fontSize: 11, fontWeight: 800 }}>
                        {s.size}: {s.jumlah} pcs
                      </span>
                    ))}
                  </div>
                  {(item.item_pendukung_used || []).length > 0 && (
                    <div style={{ fontSize: 11.5, color: "#475569" }}>
                      <strong>Bahan Pendukung:</strong> {(item.item_pendukung_used || []).map((a: any) => `${a.nama_item} (${a.qty} ${a.satuan})`).join(", ")}
                    </div>
                  )}
                </div>

                {!hasBlockingError ? (
                  <label style={{ display: "flex", alignItems: "flex-start", gap: 9, padding: "10px 12px", borderRadius: 10, background: "#ECFDF5", border: "1.5px solid #6EE7B7", cursor: "pointer", fontSize: 12, fontWeight: 700, color: "#065F46" }}>
                    <input
                      type="checkbox"
                      checked={confirmedCheck}
                      onChange={(e) => setPublishModal((prev) => (prev ? { ...prev, confirmedCheck: e.target.checked } : null))}
                      style={{ marginTop: 2, width: 16, height: 16, accentColor: "#059669" }}
                    />
                    <span>Saya sudah memeriksa seluruh detail &amp; peringatan di atas. Roll kain akan ditandai <strong>HABIS</strong> dan stok potongan diterbitkan ke CMT.</span>
                  </label>
                ) : (
                  <div style={{ padding: "10px 12px", borderRadius: 10, background: "#FEF2F2", border: "1px solid #FECACA", color: "#B91C1C", fontSize: 12, fontWeight: 700 }}>
                    ❌ Tidak dapat diterbitkan karena masih ada data wajib yang belum lengkap. Klik Edit untuk melengkapi terlebih dahulu.
                  </div>
                )}

                <div style={{ display: "flex", justifyContent: "flex-end", gap: 10, paddingTop: 4 }}>
                  <button
                    type="button"
                    disabled={isPublishing}
                    onClick={() => setPublishModal(null)}
                    style={{ padding: "10px 18px", borderRadius: 10, border: "1px solid #CBD5E1", background: "#FFFFFF", color: "#475569", fontSize: 13, fontWeight: 700, cursor: "pointer" }}
                  >
                    Tidak (Batal)
                  </button>
                  <button
                    type="button"
                    disabled={hasBlockingError || !confirmedCheck || isPublishing}
                    onClick={executePublishDraft}
                    style={{
                      padding: "10px 22px",
                      borderRadius: 10,
                      border: "none",
                      background: hasBlockingError || !confirmedCheck ? "#94A3B8" : "#059669",
                      color: "#FFFFFF",
                      fontSize: 13,
                      fontWeight: 800,
                      cursor: hasBlockingError || !confirmedCheck || isPublishing ? "not-allowed" : "pointer",
                      opacity: isPublishing ? 0.7 : 1,
                    }}
                  >
                    {isPublishing ? "Menerbitkan..." : "Ya, Lanjutkan Terbitkan"}
                  </button>
                </div>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
}
