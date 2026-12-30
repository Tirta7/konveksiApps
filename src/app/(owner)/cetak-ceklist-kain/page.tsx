"use client";
import { useEffect, useState, Suspense } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Printer, ArrowLeft, Zap, RefreshCw, Eye, CheckCircle2, AlertCircle } from "lucide-react";
import { discoverLq310Printers, lq310PrintRaw, lq310ResetQueue, lq310TestPrint } from "@/lib/lq310-client";
import RemoteBridgeConfigButton from "@/components/RemoteBridgeConfigButton";

const SIZE_PRESETS: Record<string, { label: string; sizes: string[] }> = {
  xs_5l: { label: "XS – 5L (Format Spreadsheet)", sizes: ["XS", "S", "M", "L", "XL", "XXL", "3XL", "4L", "5L"] },
  s_xxxl: { label: "S – 3XL (6 Ukuran)", sizes: ["S", "M", "L", "XL", "XXL", "3XL"] },
  jeans: { label: "Jeans 28 – 36", sizes: ["28", "29", "30", "31", "32", "33", "34", "36"] },
  anak: { label: "Anak 4 – 12", sizes: ["4", "6", "8", "10", "12"] },
};

function CetakCeklistKainInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const initialKainId = searchParams.get("kainId");

  const [kainList, setKainList] = useState<any[]>([]);
  const [pembelianList, setPembelianList] = useState<any[]>([]);
  const [pemotonganList, setPemotonganList] = useState<any[]>([]);
  const [selectedKainIds, setSelectedKainIds] = useState<number[]>([]);
  const [tukangList, setTukangList] = useState<any[]>([]);
  const [kategoriList, setKategoriList] = useState<any[]>([]);
  const [cmtVendors, setCmtVendors] = useState<any[]>([]);
  const [poProduksi, setPoProduksi] = useState<any[]>([]);
  const [cmtProgres, setCmtProgres] = useState<any[]>([]);
  const [allTransfers, setAllTransfers] = useState<any[]>([]);
  const [selectedTukangNama, setSelectedTukangNama] = useState("");
  const [selectedModelNama, setSelectedModelNama] = useState("");
  const [selectedCmtId, setSelectedCmtId] = useState<number | null>(null);
  const [showCmtPicker, setShowCmtPicker] = useState(false);
  const [showAllCmtOverride, setShowAllCmtOverride] = useState(false);
  const [seqOffset, setSeqOffset] = useState<number>(0);
  const [customSeqInput, setCustomSeqInput] = useState<string>("");
  const [serverLastPrintedNum, setServerLastPrintedNum] = useState<number>(0);
  const [printedSeqMap, setPrintedSeqMap] = useState<Record<string, number>>({});
  const [sizePresetKey, setSizePresetKey] = useState<"xs_5l" | "s_xxxl" | "jeans" | "anak">("xs_5l");

  const [pengaturan, setPengaturan] = useState<any>({
    nama_usaha: "KONVEKSI APPS | JEANS PRODUCTION",
    alamat: "Jl. Industri Konveksi No. 88",
    telepon: "",
    divisi: "Divisi Cutting & Bahan",
  });

  // Kontrol Printer LQ-310
  const [paperSize, setPaperSize] = useState<"half" | "full">("half");
  const [tearOffMm, setTearOffMm] = useState<number>(0);
  const [pullBackBeforePrint, setPullBackBeforePrint] = useState<boolean>(false);
  const [printers, setPrinters] = useState<string[]>([]);
  const [selectedPrinter, setSelectedPrinter] = useState<string>("");
  const [detectedLq310, setDetectedLq310] = useState<string | null>(null);
  const [printerMode, setPrinterMode] = useState<"server" | "bridge">("server");
  const [printerStatus, setPrinterStatus] = useState<{ state: string; pendingJobs: number; statusText: string } | null>(null);
  const [isPrintingRaw, setIsPrintingRaw] = useState(false);
  const [isResettingQueue, setIsResettingQueue] = useState(false);
  const [isTestingPrint, setIsTestingPrint] = useState(false);
  const [printFeedback, setPrintFeedback] = useState<{ type: "ok" | "err"; text: string } | null>(null);
  const [rawPreviewText, setRawPreviewText] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    async function loadAll() {
      try {
        const [kRes, pRes, potRes, tRes, katRes, sRes, qRes, vRes, poRes, progRes, tfRes] = await Promise.all([
          fetch("/api/kain", { cache: "no-store" }),
          fetch("/api/pembelian", { cache: "no-store" }).catch(() => null),
          fetch("/api/pemotongan", { cache: "no-store" }).catch(() => null),
          fetch("/api/tukang-potong", { cache: "no-store" }).catch(() => null),
          fetch("/api/kategori", { cache: "no-store" }).catch(() => null),
          fetch("/api/pengaturan", { cache: "no-store" }).catch(() => null),
          fetch("/api/nota-potong-queue", { cache: "no-store" }).catch(() => null),
          fetch("/api/vendors", { cache: "no-store" }).catch(() => null),
          fetch("/api/po-produksi", { cache: "no-store" }).catch(() => null),
          fetch("/api/cmt-progres", { cache: "no-store" }).catch(() => null),
          fetch("/api/produksi-transfer", { cache: "no-store" }).catch(() => null),
        ]);
        const kData = kRes.ok ? await kRes.json() : [];
        const available = (Array.isArray(kData) ? kData : []).filter(
          (k: any) => Number(k.stok_meter) > 0 || (Array.isArray(k.rolls) && k.rolls.length > 0)
        );
        setKainList(available);

        if (pRes && pRes.ok) {
          const pd = await pRes.json();
          setPembelianList(Array.isArray(pd) ? pd : []);
        }
        if (potRes && potRes.ok) {
          const potd = await potRes.json();
          setPemotonganList(Array.isArray(potd) ? potd : []);
        }
        if (qRes && qRes.ok) {
          const qd = await qRes.json();
          if (qd?.lastPrintedNum) setServerLastPrintedNum(Number(qd.lastPrintedNum));
        }

        if (initialKainId && available.some((k: any) => String(k.id) === String(initialKainId))) {
          setSelectedKainIds([Number(initialKainId)]);
        } else {
          setSelectedKainIds(available.map((k: any) => Number(k.id)));
        }

        if (tRes && tRes.ok) {
          const td = await tRes.json();
          setTukangList(Array.isArray(td) ? td : []);
        }
        if (katRes && katRes.ok) {
          const kd = await katRes.json();
          setKategoriList(Array.isArray(kd) ? kd : []);
        }
        if (sRes && sRes.ok) {
          const sd = await sRes.json();
          setPengaturan((prev: any) => ({ ...prev, ...sd }));
        }
        if (vRes && vRes.ok) {
          const vd = await vRes.json();
          const list = Array.isArray(vd) ? vd : [];
          setCmtVendors(list.filter((v: any) => v.tipe === "cmt" && v.aktif !== false));
        }
        if (poRes && poRes.ok) {
          const pod = await poRes.json();
          setPoProduksi(Array.isArray(pod) ? pod : []);
        }
        if (progRes && progRes.ok) {
          const prd = await progRes.json();
          setCmtProgres(Array.isArray(prd) ? prd : []);
        }
        if (tfRes && tfRes.ok) {
          const tfd = await tfRes.json();
          setAllTransfers(Array.isArray(tfd) ? tfd : []);
        }
      } finally {
        setLoading(false);
      }
    }

    loadAll();
    loadPrinters();
    try {
      const savedMm = localStorage.getItem("lq310_tearoff_mm");
      if (savedMm !== null) setTearOffMm(Math.max(0, Math.min(60, Number(savedMm) || 0)));
      const savedPb = localStorage.getItem("lq310_pullback");
      if (savedPb !== null) setPullBackBeforePrint(savedPb === "1");
      const savedSeq = localStorage.getItem("ceklist_kain_last_seq_v1");
      if (savedSeq) {
        const parsed = JSON.parse(savedSeq);
        if (parsed && typeof parsed === "object") setPrintedSeqMap(parsed);
      }
    } catch { }
  }, [initialKainId]);

  async function loadPrinters(targetPrinter?: string) {
    try {
      const d = await discoverLq310Printers(targetPrinter);
      setPrinterMode(d.mode);
      setPrinters(d.printers);
      setDetectedLq310(d.detectedLq310);
      if (d.printerStatus) setPrinterStatus(d.printerStatus);
      if (!targetPrinter && d.detectedLq310) {
        setSelectedPrinter(d.detectedLq310);
      }
    } catch { }
  }

  function updateTearOff(mm: number) {
    const clamped = Math.max(0, Math.min(60, mm));
    setTearOffMm(clamped);
    try { localStorage.setItem("lq310_tearoff_mm", String(clamped)); } catch { }
  }

  function togglePullBack(checked: boolean) {
    setPullBackBeforePrint(checked);
    try { localStorage.setItem("lq310_pullback", checked ? "1" : "0"); } catch { }
  }

  const chosenKains = kainList.filter((k) => selectedKainIds.includes(Number(k.id)));
  const activeSizes = SIZE_PRESETS[sizePresetKey].sizes;

  // Hitung beban & skor kelayakan CMT persis seperti halaman Buat PO / SPK
  const cmtWorkloads = (() => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const isOverdueDate = (t?: string) => {
      if (!t) return false;
      const td = new Date(t);
      td.setHours(0, 0, 0, 0);
      const grace = new Date(td);
      grace.setDate(grace.getDate() + 1);
      return today > grace;
    };
    const calcOverdueDays = (t?: string) => {
      if (!t) return 0;
      const td = new Date(t);
      td.setHours(0, 0, 0, 0);
      const grace = new Date(td);
      grace.setDate(grace.getDate() + 1);
      if (today <= grace) return 0;
      return Math.floor((today.getTime() - grace.getTime()) / (1000 * 60 * 60 * 24));
    };
    const calcRemainingDays = (t?: string) => {
      if (!t) return null;
      const td = new Date(t);
      td.setHours(0, 0, 0, 0);
      return Math.ceil((td.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
    };

    return cmtVendors
      .map((vendor: any) => {
        const vendorId = Number(vendor.id);
        const activePOs = poProduksi.filter(
          (p: any) =>
            Number(p.vendorId) === vendorId &&
            !p.cmt_selesai &&
            p.status !== "Selesai" &&
            p.status !== "Pipeline Selesai" &&
            p.status !== "Closed"
        );
        const activeTransfers = allTransfers.filter(
          (t: any) =>
            Number(t.vendor_id) === vendorId &&
            (t.status === "Proses" || t.status === "Dikerjakan" || t.status === "Kirim")
        );

        const items: { sisaPcs: number; isOverdue: boolean; overdueDays: number; sisaHari: number | null }[] = [];
        for (const po of activePOs) {
          const records = cmtProgres.filter(
            (p: any) =>
              Number(p.po_id) === Number(po.id) &&
              !p.transfer_id &&
              (!po.vendorId || Number(p.vendor_id) === Number(po.vendorId)) &&
              p.status !== "Ditolak"
          );
          const acc = records
            .filter((p: any) => p.status === "Diverifikasi" || p.status === "Diterima")
            .reduce(
              (s: number, r: any) => s + (r.items || []).reduce((ss: number, i: any) => ss + Number(i.jumlah || 0), 0),
              0
            );
          const sisa = Math.max(0, Number(po.jumlahTerbit || 0) - acc);
          if (sisa <= 0) continue;
          const targetDate = po.target_selesai || null;
          items.push({
            sisaPcs: sisa,
            isOverdue: po.cmt_is_overdue ?? isOverdueDate(targetDate),
            overdueDays: po.cmt_late_days ?? calcOverdueDays(targetDate),
            sisaHari: calcRemainingDays(targetDate),
          });
        }

        for (const t of activeTransfers) {
          if (activePOs.find((p: any) => Number(p.id) === Number(t.po_id)) && t.dari === "cmt") continue;
          const po = poProduksi.find((p: any) => Number(p.id) === Number(t.po_id));
          const diterima = Number(t.progress?.approved ?? t.jumlah_diterima ?? 0);
          const sisa = Math.max(0, Number(t.jumlah_kirim || 0) - diterima);
          if (sisa <= 0) continue;
          const targetDate = t.target_selesai || po?.target_selesai || null;
          items.push({
            sisaPcs: sisa,
            isOverdue: isOverdueDate(targetDate),
            overdueDays: calcOverdueDays(targetDate),
            sisaHari: calcRemainingDays(targetDate),
          });
        }

        const totalPcsUnfinished = items.reduce((s, i) => s + i.sisaPcs, 0);
        const overdueItems = items.filter((i) => i.isOverdue);
        const overdueCount = overdueItems.length;
        const maxOverdueDays = items.reduce((mx, i) => Math.max(mx, i.overdueDays), 0);
        const nearDeadline = items.filter((i) => !i.isOverdue && i.sisaHari !== null && i.sisaHari <= 3).length;

        let score = 100;
        score -= overdueCount * 15;
        score -= Math.min(40, maxOverdueDays);
        score -= Math.min(25, Math.floor(totalPcsUnfinished / 80));
        score -= nearDeadline * 5;
        score = Math.max(0, Math.min(100, score));

        let capacityLevel: "safe" | "medium" | "overloaded" = "safe";
        let capacityLabel = "Siap Terima Order";
        let recommendation = "Direkomendasikan";
        if (score < 50) {
          capacityLevel = "overloaded";
          capacityLabel = "Beban Berat / Bermasalah";
          recommendation = "Tidak Disarankan";
        } else if (score < 80 || totalPcsUnfinished > 0) {
          capacityLevel = "medium";
          capacityLabel = "Beban Sedang";
          recommendation = "Bisa, dengan Catatan";
        }

        // Cek tarif khusus untuk model yang dipilih (tarifPotongan[modelName])
        const tarifMap = vendor.tarifPotongan && typeof vendor.tarifPotongan === "object" ? vendor.tarifPotongan : {};
        let modelTarif = 0;
        let hasModelTarif = false;
        if (selectedModelNama) {
          const targetKey = selectedModelNama.trim().toLowerCase();
          const exactVal = tarifMap[selectedModelNama];
          if (Number(exactVal) > 0) {
            modelTarif = Number(exactVal);
            hasModelTarif = true;
          } else {
            const matchedKey = Object.keys(tarifMap).find((k) => k.trim().toLowerCase() === targetKey);
            if (matchedKey && Number(tarifMap[matchedKey]) > 0) {
              modelTarif = Number(tarifMap[matchedKey]);
              hasModelTarif = true;
            }
          }
        }
        const defaultTarif = Number(vendor.hargaPerPcs) || 0;
        const activeTarif = hasModelTarif ? modelTarif : defaultTarif;

        return {
          vendorId,
          vendorNama: String(vendor.nama || ""),
          kodeVendor: String(vendor.kodeVendor || `CMT-${String(vendorId).padStart(3, "0")}`),
          kontak: String(vendor.kontak || vendor.no_hp || ""),
          totalActivePO: items.length,
          totalPcsUnfinished,
          overdueCount,
          maxOverdueDays,
          score,
          capacityLevel,
          capacityLabel,
          recommendation,
          hasModelTarif,
          modelTarif,
          defaultTarif,
          activeTarif,
        };
      })
      .sort((a, b) => {
        if (selectedModelNama) {
          // Saat model dipilih: CMT yang mampu mengerjakan model diutamakan, lalu urut HARGA TERMURAH -> TERMAHAL, lalu skor kelayakan tertinggi
          if (a.hasModelTarif !== b.hasModelTarif) return a.hasModelTarif ? -1 : 1;
          const pa = a.activeTarif > 0 ? a.activeTarif : Number.MAX_SAFE_INTEGER;
          const pb = b.activeTarif > 0 ? b.activeTarif : Number.MAX_SAFE_INTEGER;
          if (pa !== pb) return pa - pb;
        }
        return b.score - a.score || a.totalPcsUnfinished - b.totalPcsUnfinished || a.vendorNama.localeCompare(b.vendorNama);
      });
  })();

  const matchingModelCmts = selectedModelNama ? cmtWorkloads.filter((w) => w.hasModelTarif) : cmtWorkloads;
  const displayedCmtWorkloads =
    selectedModelNama && !showAllCmtOverride ? matchingModelCmts : cmtWorkloads;

  const selectedCmtObj = cmtWorkloads.find((w) => w.vendorId === selectedCmtId) || null;
  const selectedCmtNama = selectedCmtObj?.vendorNama || "";

  // Hitung nomor urut otomatis & tersimpan (persisten meski refresh):
  // Jika Tukang Potong dipilih (misal SJ), maka nomor PO-POT disamakan dengan nomor urut tukang potong (SJ-0005 / PO-POT-0005)
  const selectedTukangObj = tukangList.find((t: any) => `${t.nama} [${t.kode}]` === selectedTukangNama) || null;
  const maxPoPotId = pemotonganList.reduce((mx: number, p: any) => Math.max(mx, Number(p.id) || 0), 0);
  const activeSeqKey = selectedTukangObj?.kode
    ? String(selectedTukangObj.kode).trim().toUpperCase()
    : "__GLOBAL__";

  const dbBaseCount = (() => {
    if (!selectedTukangObj?.kode) return maxPoPotId;
    const kode = String(selectedTukangObj.kode).trim().toUpperCase();
    return pemotonganList.filter(
      (p: any) =>
        String(p.tukang_potong_kode || "").trim().toUpperCase() === kode ||
        Number(p.tukang_potong_id) === Number(selectedTukangObj.id)
    ).length;
  })();

  const storedLastNum = Number(printedSeqMap[activeSeqKey] || 0);
  const storedGlobalLast = Number(printedSeqMap["__GLOBAL__"] || 0);
  const autoSeqNum = Math.max(
    1,
    Math.max(dbBaseCount, maxPoPotId, storedLastNum, storedGlobalLast, serverLastPrintedNum) + 1 + seqOffset
  );
  const parsedCustomNum = customSeqInput.trim() ? Math.max(1, Math.floor(Number(customSeqInput) || 0)) : 0;
  const currentSeqNum = parsedCustomNum > 0 ? parsedCustomNum : autoSeqNum;
  const paddedSeq = String(currentSeqNum).padStart(4, "0");

  const nextTukangCode = selectedTukangObj?.kode ? `${activeSeqKey}-${paddedSeq}` : "";
  const nextPoPotCode = `PO-POT-${paddedSeq}`;
  const noPotongDisplay = nextTukangCode ? `${nextTukangCode} / ${nextPoPotCode}` : nextPoPotCode;

  function recordPrintedSeq(printedNum: number) {
    const entry = {
      poNum: printedNum,
      code: selectedTukangObj?.kode
        ? `${activeSeqKey}-${String(printedNum).padStart(4, "0")}`
        : `PO-POT-${String(printedNum).padStart(4, "0")}`,
      tukangId: selectedTukangObj?.id ? Number(selectedTukangObj.id) : null,
      tukangNama: selectedTukangNama || "",
      cmtId: selectedCmtObj?.vendorId ?? null,
      cmtNama: selectedCmtNama || "",
      modelNama: selectedModelNama || "",
      kainNama: chosenKains[0]?.nama_kain || "",
      printedAt: new Date().toISOString(),
    };

    // Simpan ke server (sinkron lintas PC MacBook & Windows secara realtime!)
    setServerLastPrintedNum((prev) => Math.max(prev, printedNum));
    fetch("/api/nota-potong-queue", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "record", ...entry }),
    }).catch(() => {});

    // Juga simpan di localStorage sebagai cadangan lokal
    setPrintedSeqMap((prev) => {
      const next = {
        ...prev,
        [activeSeqKey]: Math.max(Number(prev[activeSeqKey] || 0), printedNum),
        __GLOBAL__: Math.max(Number(prev["__GLOBAL__"] || 0), printedNum),
      };
      try {
        localStorage.setItem("ceklist_kain_last_seq_v1", JSON.stringify(next));
        const rawQ = localStorage.getItem("ceklist_kain_printed_queue_v1");
        const prevQ = rawQ ? JSON.parse(rawQ) : [];
        const merged = [
          ...(Array.isArray(prevQ) ? prevQ.filter((x: any) => Number(x?.poNum) !== printedNum) : []),
          entry,
        ]
          .sort((a: any, b: any) => Number(a.poNum) - Number(b.poNum))
          .slice(-40);
        localStorage.setItem("ceklist_kain_printed_queue_v1", JSON.stringify(merged));
      } catch { }
      return next;
    });
    setCustomSeqInput("");
    setSeqOffset(0);
  }

  function resetSeqToDb() {
    setServerLastPrintedNum(maxPoPotId);
    fetch("/api/nota-potong-queue", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "reset" }),
    }).catch(() => {});
    setPrintedSeqMap((prev) => {
      const next = { ...prev };
      delete next[activeSeqKey];
      delete next["__GLOBAL__"];
      try {
        localStorage.setItem("ceklist_kain_last_seq_v1", JSON.stringify(next));
      } catch { }
      return next;
    });
    setCustomSeqInput("");
    setSeqOffset(0);
  }

  // Ambil tanggal pembelian kain dari data pembelian (purchase_orders) terkait roll / nama kain terpilih
  const tanggalBeliKain = (() => {
    const candidateDates: string[] = [];
    const poByUid = new Map<string, any>();
    pembelianList.forEach((p: any) => {
      if (p?.uid) poByUid.set(String(p.uid), p);
    });

    chosenKains.forEach((k: any) => {
      const rolls = Array.isArray(k.rolls) ? k.rolls : [];
      let foundFromPo = false;
      rolls.forEach((r: any) => {
        if (r?.po_uid && poByUid.has(String(r.po_uid))) {
          const tgl = poByUid.get(String(r.po_uid))?.tanggal;
          if (tgl) {
            candidateDates.push(String(tgl));
            foundFromPo = true;
          }
        }
      });

      if (!foundFromPo) {
        pembelianList.forEach((p: any) => {
          const items = Array.isArray(p.items) ? p.items : [];
          const match = items.some(
            (it: any) =>
              String(it.nama_kain || "").trim().toLowerCase() === String(k.nama_kain || "").trim().toLowerCase() &&
              (!k.warna || !it.warna || String(it.warna).trim().toLowerCase() === String(k.warna).trim().toLowerCase())
          );
          if (match && p.tanggal) {
            candidateDates.push(String(p.tanggal));
            foundFromPo = true;
          }
        });
      }

      if (!foundFromPo) {
        rolls.forEach((r: any) => {
          if (r?.date_added) candidateDates.push(String(r.date_added));
        });
      }
    });

    if (candidateDates.length === 0) return "-";
    // Ambil tanggal pembelian terbaru dari kain terpilih
    const sorted = [...candidateDates].sort((a, b) => new Date(b).getTime() - new Date(a).getTime());
    const d = new Date(sorted[0]);
    return Number.isNaN(d.getTime()) ? sorted[0] : d.toLocaleDateString("id-ID");
  })();

  async function handleResetQueue() {
    setPrintFeedback(null);
    setIsResettingQueue(true);
    try {
      const { ok, data } = await lq310ResetQueue(printerMode, selectedPrinter || detectedLq310 || undefined);
      if (data.printerStatus) setPrinterStatus(data.printerStatus);
      setPrintFeedback(
        ok
          ? { type: "ok", text: data.message }
          : { type: "err", text: data.error || "Gagal membersihkan antrean printer" }
      );
    } catch (err: any) {
      setPrintFeedback({ type: "err", text: err?.message || "Gagal menghubungi server cetak" });
    } finally {
      setIsResettingQueue(false);
    }
  }

  async function handleTestPrint() {
    setPrintFeedback(null);
    setIsTestingPrint(true);
    try {
      const { ok, data } = await lq310TestPrint(printerMode, selectedPrinter || detectedLq310 || undefined);
      if (data.printerStatus) setPrinterStatus(data.printerStatus);
      if (ok) {
        setPrintFeedback({ type: "ok", text: data.message });
        setTimeout(() => loadPrinters(selectedPrinter || detectedLq310 || undefined), 2000);
      } else {
        setPrintFeedback({ type: "err", text: data.error || "Gagal tes cetak" });
      }
    } catch (err: any) {
      setPrintFeedback({ type: "err", text: err?.message || "Gagal menghubungi server cetak" });
    } finally {
      setIsTestingPrint(false);
    }
  }

  async function handlePrintLq310(previewOnly = false) {
    if (chosenKains.length === 0) {
      setPrintFeedback({ type: "err", text: "Pilih minimal 1 jenis kain yang tersedia untuk dicetak." });
      return;
    }
    setPrintFeedback(null);
    if (previewOnly) {
      if (rawPreviewText !== null) {
        setRawPreviewText(null);
        return;
      }
    } else {
      setIsPrintingRaw(true);
    }
    try {
      const { ok, data } = await lq310PrintRaw(printerMode, {
        docType: "ceklist_kain",
        kainList: chosenKains,
        pengaturan,
        sizes: activeSizes,
        tukangNama: selectedTukangNama,
        cmtNama: selectedCmtNama,
        modelNama: selectedModelNama,
        tanggalBeli: tanggalBeliKain,
        noPotong: noPotongDisplay,
        options: {
          paperSize,
          printerName: selectedPrinter || detectedLq310 || undefined,
          tearOffMm,
          pullBackBeforePrint,
          previewOnly,
        },
      });
      if (previewOnly) {
        if (data.ok && data.previewText) setRawPreviewText(data.previewText);
        return;
      }
      if (data.printerStatus) setPrinterStatus(data.printerStatus);
      if (ok) {
        setPrintFeedback({ type: "ok", text: `${data.message || "Form Ceklist Kain berhasil dikirim ke Epson LQ-310!"} (${noPotongDisplay})` });
        recordPrintedSeq(currentSeqNum);
        setTimeout(() => loadPrinters(selectedPrinter || detectedLq310 || undefined), 2500);
      } else {
        setPrintFeedback({ type: "err", text: data.error || "Gagal mencetak ke Epson LQ-310" });
      }
    } catch (err: any) {
      setPrintFeedback({ type: "err", text: err?.message || "Gagal menghubungi server cetak" });
    } finally {
      setIsPrintingRaw(false);
    }
  }

  if (loading) {
    return (
      <div style={{ padding: 60, textAlign: "center", fontFamily: "monospace", fontSize: 15 }}>
        Memuat Daftar Roll Kain Gudang...
      </div>
    );
  }

  return (
    <div style={{ background: "#E2E8F0", minHeight: "100vh", padding: "18px 14px", display: "flex", flexDirection: "column", alignItems: "center" }}>
      <style>{`
        @page {
          size: ${paperSize === "half" ? "241mm 140mm" : "241mm 279mm"};
          margin: 3mm 4mm 3mm 4mm;
        }
        @media print {
          html, body { background: #FFF !important; margin: 0 !important; padding: 0 !important; }
          body * { visibility: hidden; }
          .print-container, .print-container * { visibility: visible; }
          .print-container { position: absolute; left: 0; top: 0; width: 100% !important; max-width: 100% !important; }
          .no-print { display: none !important; }
          .dotmatrix-sheet { box-shadow: none !important; border: 1px solid #000 !important; width: 100% !important; max-width: 100% !important; }
        }
      `}</style>

      {/* CONTROL PANEL (NO PRINT) */}
      <div className="no-print" style={{ width: "100%", maxWidth: 840, marginBottom: 12, background: "white", padding: "12px 16px", borderRadius: 10, boxShadow: "0 4px 10px rgba(0,0,0,0.06)", display: "flex", flexDirection: "column", gap: 8 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10 }}>
          <button
            onClick={() => router.back()}
            className="btn"
            style={{ background: "#F1F5F9", color: "#334155", display: "flex", alignItems: "center", gap: 6, fontWeight: 600, fontSize: 13 }}
          >
            <ArrowLeft size={16} /> Kembali ke Data Kain
          </button>

          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            <button
              onClick={() => handlePrintLq310(true)}
              className="btn"
              style={{ display: "flex", alignItems: "center", gap: 6, padding: "8px 12px", fontWeight: 700, fontSize: 12, background: rawPreviewText !== null ? "#0F172A" : "#F1F5F9", color: rawPreviewText !== null ? "#FFF" : "#334155" }}
            >
              <Eye size={14} /> {rawPreviewText !== null ? "Tutup Preview Teks" : "Preview ESC/P"}
            </button>
            <button
              onClick={() => handlePrintLq310(false)}
              disabled={isPrintingRaw || chosenKains.length === 0}
              className="btn btn-primary"
              style={{ display: "flex", alignItems: "center", gap: 8, padding: "8px 16px", fontWeight: 800, fontSize: 13, background: "#059669", borderColor: "#059669", opacity: isPrintingRaw ? 0.7 : 1 }}
            >
              <Zap size={16} /> {isPrintingRaw ? "Mengirim ke LQ-310..." : "Cetak Ceklist ke LQ-310 (RAW)"}
            </button>
            <button
              onClick={() => {
                window.print();
                recordPrintedSeq(currentSeqNum);
              }}
              className="btn"
              style={{ display: "flex", alignItems: "center", gap: 6, padding: "8px 14px", fontWeight: 700, fontSize: 12.5, background: "#1E293B", color: "#FFFFFF" }}
            >
              <Printer size={15} /> Cetak Browser
            </button>
          </div>
        </div>

        {/* PANEL PRINTER LQ-310 */}
        <div style={{ background: "#F8FAFC", border: "1px solid #CBD5E1", borderRadius: 8, padding: "8px 12px", display: "flex", flexDirection: "column", gap: 8 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
            <span style={{ fontSize: 11, fontWeight: 800, color: "#0F172A", whiteSpace: "nowrap" }}>🖨️ LQ-310:</span>
            <select
              value={selectedPrinter}
              onChange={(e) => {
                setSelectedPrinter(e.target.value);
                loadPrinters(e.target.value);
              }}
              style={{ fontSize: 11, padding: "4px 7px", borderRadius: 6, border: "1px solid #CBD5E1", background: "#FFF", fontWeight: 600, maxWidth: 180 }}
            >
              <option value="">{detectedLq310 ? `Otomatis (${detectedLq310})` : "-- Belum ada printer --"}</option>
              {printers.map((p) => <option key={p} value={p}>{p}</option>)}
            </select>
            {printerStatus && (selectedPrinter || detectedLq310) && (
              <span
                style={{
                  fontSize: 10.5,
                  fontWeight: 700,
                  padding: "3px 8px",
                  borderRadius: 999,
                  whiteSpace: "nowrap",
                  background:
                    printerStatus.state === "idle"
                      ? "#DCFCE7"
                      : printerStatus.state === "printing"
                        ? "#DBEAFE"
                        : "#FEE2E2",
                  color:
                    printerStatus.state === "idle"
                      ? "#166534"
                      : printerStatus.state === "printing"
                        ? "#1D4ED8"
                        : "#991B1B",
                }}
              >
                {printerStatus.state === "idle"
                  ? (printerMode === "bridge" ? "● Siap (Bridge)" : "● Siap Cetak")
                  : printerStatus.state === "disabled"
                    ? "● Ter-pause"
                    : `● Mencetak (${printerStatus.pendingJobs})`}
              </span>
            )}
            <button onClick={() => loadPrinters(selectedPrinter || detectedLq310 || undefined)} style={{ display: "inline-flex", alignItems: "center", gap: 4, padding: "4px 8px", borderRadius: 6, border: "1px solid #CBD5E1", background: "#FFF", cursor: "pointer", fontSize: 10.5, fontWeight: 600, whiteSpace: "nowrap" }}>
              <RefreshCw size={11} /> Cek Ulang
            </button>
            <RemoteBridgeConfigButton onSaved={() => loadPrinters()} />
            <button onClick={handleResetQueue} disabled={isResettingQueue} style={{ padding: "4px 8px", borderRadius: 6, border: "1px solid #FDBA74", background: "#FFF7ED", cursor: "pointer", fontSize: 10.5, color: "#9A3412", fontWeight: 700, whiteSpace: "nowrap" }}>
              🧹 {isResettingQueue ? "Membersihkan..." : "Bersihkan & Aktifkan"}
            </button>
            <button onClick={handleTestPrint} disabled={isTestingPrint} style={{ padding: "4px 8px", borderRadius: 6, border: "1px solid #93C5FD", background: "#EFF6FF", cursor: "pointer", fontSize: 10.5, color: "#1D4ED8", fontWeight: 700, whiteSpace: "nowrap" }}>
              🧪 {isTestingPrint ? "Tes..." : "Tes Cetak"}
            </button>
          </div>

          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 8, borderTop: "1px dashed #CBD5E1", paddingTop: 6 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
              <span style={{ fontSize: 11, fontWeight: 800, color: "#065F46" }}>✂️ Auto-Sobek:</span>
              <button onClick={() => updateTearOff(0)} style={{ padding: "3px 8px", borderRadius: 5, border: "1px solid #CBD5E1", background: tearOffMm === 0 ? "#0F172A" : "#FFF", color: tearOffMm === 0 ? "#FFF" : "#475569", fontSize: 10.5, fontWeight: 700, cursor: "pointer" }}>
                Off (0mm)
              </button>
              <button onClick={() => updateTearOff(28)} style={{ padding: "3px 8px", borderRadius: 5, border: "1px solid #6EE7B7", background: tearOffMm === 28 ? "#059669" : "#FFF", color: tearOffMm === 28 ? "#FFF" : "#065F46", fontSize: 10.5, fontWeight: 800, cursor: "pointer" }}>
                +28mm
              </button>
              <div style={{ display: "inline-flex", alignItems: "center", gap: 4, background: "#FFF", border: "1px solid #CBD5E1", borderRadius: 6, padding: "2px 6px" }}>
                <button onClick={() => updateTearOff(tearOffMm - 2)} style={{ border: "none", background: "transparent", cursor: "pointer", fontWeight: 900, fontSize: 12 }}>−</button>
                <span style={{ fontSize: 11, fontWeight: 800, minWidth: 42, textAlign: "center" }}>+{tearOffMm} mm</span>
                <button onClick={() => updateTearOff(tearOffMm + 2)} style={{ border: "none", background: "transparent", cursor: "pointer", fontWeight: 900, fontSize: 12 }}>+</button>
              </div>
              {tearOffMm > 0 && (
                <label style={{ display: "inline-flex", alignItems: "center", gap: 4, fontSize: 10.5, fontWeight: 600, color: "#166534", cursor: "pointer" }}>
                  <input type="checkbox" checked={pullBackBeforePrint} onChange={(e) => togglePullBack(e.target.checked)} />
                  Tarik balik
                </label>
              )}
            </div>

            <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
              <span style={{ fontSize: 11, fontWeight: 700, color: "#475569" }}>Kertas CF:</span>
              <div style={{ display: "flex", background: "#E2E8F0", padding: 2, borderRadius: 6, gap: 2 }}>
                <button onClick={() => setPaperSize("half")} style={{ padding: "3px 8px", borderRadius: 4, border: "none", fontSize: 10.5, fontWeight: 800, cursor: "pointer", background: paperSize === "half" ? "#059669" : "transparent", color: paperSize === "half" ? "#FFF" : "#475569" }}>
                  9.5&quot; × 5.5&quot; (Bagi 2)
                </button>
                <button onClick={() => setPaperSize("full")} style={{ padding: "3px 8px", borderRadius: 4, border: "none", fontSize: 10.5, fontWeight: 700, cursor: "pointer", background: paperSize === "full" ? "#059669" : "transparent", color: paperSize === "full" ? "#FFF" : "#475569" }}>
                  9.5&quot; × 11&quot; (Full)
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* FILTER KAIN, TUKANG POTONG, MODEL & PRESET SIZE */}
        <div style={{ background: "#F0FDF4", border: "1px solid #BBF7D0", borderRadius: 8, padding: "10px 12px", display: "flex", flexDirection: "column", gap: 8 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            <span style={{ fontSize: 11, fontWeight: 800, color: "#065F46" }}>🧵 Pilih Kain Gudang:</span>
            {kainList.length === 0 ? (
              <span style={{ fontSize: 11, color: "#DC2626", fontWeight: 700 }}>Tidak ada kain dengan stok &gt; 0 di gudang.</span>
            ) : (
              kainList.map((k) => {
                const checked = selectedKainIds.includes(Number(k.id));
                return (
                  <label
                    key={k.id}
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 5,
                      padding: "4px 9px",
                      borderRadius: 6,
                      border: checked ? "1.5px solid #059669" : "1px solid #CBD5E1",
                      background: checked ? "#DCFCE7" : "#FFF",
                      fontSize: 11,
                      fontWeight: 700,
                      color: "#0F172A",
                      cursor: "pointer",
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() =>
                        setSelectedKainIds((prev) =>
                          checked ? prev.filter((x) => x !== Number(k.id)) : [...prev, Number(k.id)]
                        )
                      }
                    />
                    {k.nama_kain} ({k.warna || "-"}) · {(k.rolls || []).filter((r: any) => !r?.used && !r?.booked && Number(r?.meter || 0) > 0).length} Roll ({Number(k.stok_meter).toFixed(1)}m)
                  </label>
                );
              })
            )}
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr 1fr", gap: 8 }}>
            <div>
              <label style={{ display: "block", fontSize: 10.5, fontWeight: 700, color: "#334155", marginBottom: 3 }}>Tukang Potong (Opsional)</label>
              <select
                value={selectedTukangNama}
                onChange={(e) => {
                  setSelectedTukangNama(e.target.value);
                  setSeqOffset(0);
                }}
                style={{ width: "100%", padding: "5px 8px", borderRadius: 6, border: "1px solid #CBD5E1", fontSize: 11.5, background: "#FFF" }}
              >
                <option value="">-- Kosong (Tulis Tangan) --</option>
                {tukangList.map((t: any) => <option key={t.id} value={`${t.nama} [${t.kode}]`}>{t.nama} [{t.kode}]</option>)}
              </select>
            </div>
            <div>
              <label style={{ display: "block", fontSize: 10.5, fontWeight: 700, color: "#334155", marginBottom: 3 }}>Model Pola (Filter CMT)</label>
              <select
                value={selectedModelNama}
                onChange={(e) => {
                  const nextModel = e.target.value;
                  setSelectedModelNama(nextModel);
                  setShowAllCmtOverride(false);
                  if (nextModel) {
                    setShowCmtPicker(true);
                    // Reset CMT jika CMT terpilih tidak mendukung model baru
                    if (selectedCmtId !== null) {
                      const v = cmtVendors.find((x: any) => Number(x.id) === selectedCmtId);
                      const tm = v?.tarifPotongan && typeof v.tarifPotongan === "object" ? v.tarifPotongan : {};
                      const targetKey = nextModel.trim().toLowerCase();
                      const matchKey = Object.keys(tm).find((k) => k.trim().toLowerCase() === targetKey);
                      if (!matchKey || !(Number(tm[matchKey]) > 0)) {
                        setSelectedCmtId(null);
                      }
                    }
                  }
                }}
                style={{ width: "100%", padding: "5px 8px", borderRadius: 6, border: "1px solid #CBD5E1", fontSize: 11.5, background: "#FFF" }}
              >
                <option value="">-- Kosong (Tulis Tangan) --</option>
                {kategoriList.map((k: any) => <option key={k.id} value={k.nama}>{k.nama}</option>)}
              </select>
            </div>
            <div>
              <label style={{ display: "block", fontSize: 10.5, fontWeight: 700, color: "#334155", marginBottom: 3 }}>
                Mitra CMT Tujuan {selectedModelNama ? `(${matchingModelCmts.length} Mampu)` : "(Cek Beban)"}
              </label>
              <button
                type="button"
                onClick={() => setShowCmtPicker((prev) => !prev)}
                style={{
                  width: "100%",
                  padding: "5px 8px",
                  borderRadius: 6,
                  border: selectedCmtObj ? "1.5px solid #2563EB" : "1px solid #CBD5E1",
                  fontSize: 11.5,
                  background: selectedCmtObj ? "#EFF6FF" : "#FFF",
                  color: "#0F172A",
                  fontWeight: selectedCmtObj ? 800 : 500,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 6,
                  cursor: "pointer",
                  textAlign: "left",
                }}
              >
                <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                  {selectedCmtObj
                    ? `${selectedCmtObj.vendorNama}${selectedCmtObj.activeTarif > 0 ? ` · Rp ${selectedCmtObj.activeTarif.toLocaleString("id-ID")}` : ""}`
                    : selectedModelNama
                      ? `-- Pilih CMT ${selectedModelNama} (${matchingModelCmts.length}) --`
                      : "-- Pilih CMT & Lihat Beban --"}
                </span>
                {selectedCmtObj ? (
                  <span
                    style={{
                      fontSize: 10,
                      fontWeight: 900,
                      padding: "1px 6px",
                      borderRadius: 999,
                      flexShrink: 0,
                      background:
                        selectedCmtObj.capacityLevel === "safe"
                          ? "#DCFCE7"
                          : selectedCmtObj.capacityLevel === "medium"
                            ? "#FEF3C7"
                            : "#FEE2E2",
                      color:
                        selectedCmtObj.capacityLevel === "safe"
                          ? "#15803D"
                          : selectedCmtObj.capacityLevel === "medium"
                            ? "#B45309"
                            : "#B91C1C",
                    }}
                  >
                    {selectedCmtObj.score}
                  </span>
                ) : (
                  <span style={{ fontSize: 10, color: "#64748B", flexShrink: 0 }}>{showCmtPicker ? "▲" : "▼"}</span>
                )}
              </button>
            </div>
            <div>
              <label style={{ display: "block", fontSize: 10.5, fontWeight: 700, color: "#334155", marginBottom: 3 }}>Baris Ukuran Form Tulis Manual</label>
              <select value={sizePresetKey} onChange={(e) => setSizePresetKey(e.target.value as any)} style={{ width: "100%", padding: "5px 8px", borderRadius: 6, border: "1px solid #CBD5E1", fontSize: 11.5, background: "#FFF" }}>
                {Object.entries(SIZE_PRESETS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
              </select>
            </div>
          </div>

          {showCmtPicker && (
            <div style={{ background: "#FFFFFF", border: "1px solid #BFDBFE", borderRadius: 8, padding: 10, display: "flex", flexDirection: "column", gap: 6 }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 6 }}>
                <div>
                  <div style={{ fontSize: 11.5, fontWeight: 800, color: "#0F172A", display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                    <span>
                      👥 Pilih Mitra CMT Penjahit Tujuan ({displayedCmtWorkloads.length} Mitra)
                    </span>
                    {selectedModelNama && !showAllCmtOverride && (
                      <span style={{ fontSize: 10, fontWeight: 800, padding: "1px 7px", borderRadius: 999, background: "#DCFCE7", color: "#15803D" }}>
                        Model: {selectedModelNama} · Termurah → Termahal
                      </span>
                    )}
                  </div>
                  <div style={{ fontSize: 10, color: "#64748B" }}>
                    {selectedModelNama && !showAllCmtOverride
                      ? `Hanya menampilkan CMT yang memiliki tarif jahit ${selectedModelNama}, diurutkan dari ongkos termurah ke termahal.`
                      : "Diurutkan dari beban teraman & skor kelayakan tertinggi (sama dengan menu Buat PO / SPK)"}
                  </div>
                </div>
                <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                  {selectedModelNama && (
                    <button
                      type="button"
                      onClick={() => setShowAllCmtOverride((prev) => !prev)}
                      style={{
                        fontSize: 10.5,
                        fontWeight: 700,
                        padding: "3px 8px",
                        borderRadius: 6,
                        border: "1px solid #93C5FD",
                        background: showAllCmtOverride ? "#EFF6FF" : "#FFF",
                        color: "#1D4ED8",
                        cursor: "pointer",
                      }}
                    >
                      {showAllCmtOverride
                        ? `Filter Khusus ${selectedModelNama} (${matchingModelCmts.length})`
                        : `Tampilkan Semua CMT (${cmtWorkloads.length})`}
                    </button>
                  )}
                  {selectedCmtId !== null && (
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedCmtId(null);
                        setShowCmtPicker(false);
                      }}
                      style={{ fontSize: 10.5, fontWeight: 700, padding: "3px 8px", borderRadius: 6, border: "1px solid #CBD5E1", background: "#F8FAFC", color: "#475569", cursor: "pointer" }}
                    >
                      Kosongkan (Tulis Tangan)
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setShowCmtPicker(false)}
                    style={{ fontSize: 10.5, fontWeight: 700, padding: "3px 8px", borderRadius: 6, border: "1px solid #CBD5E1", background: "#FFF", color: "#334155", cursor: "pointer" }}
                  >
                    Tutup ✕
                  </button>
                </div>
              </div>

              {displayedCmtWorkloads.length === 0 ? (
                <div style={{ fontSize: 11, color: "#B45309", background: "#FFFBEB", border: "1px solid #FDE68A", borderRadius: 6, padding: "8px 10px", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
                  <span>
                    {selectedModelNama
                      ? `Belum ada CMT yang diatur tarif khusus untuk model "${selectedModelNama}" di menu Atur Vendor CMT.`
                      : "Belum ada mitra CMT aktif."}
                  </span>
                  {selectedModelNama && cmtWorkloads.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setShowAllCmtOverride(true)}
                      style={{ fontSize: 10.5, fontWeight: 800, padding: "3px 8px", borderRadius: 6, border: "1px solid #F59E0B", background: "#FFF", color: "#B45309", cursor: "pointer" }}
                    >
                      Tampilkan Semua CMT ({cmtWorkloads.length})
                    </button>
                  )}
                </div>
              ) : (
                <div style={{ display: "flex", flexDirection: "column", gap: 6, maxHeight: 280, overflowY: "auto", paddingRight: 2 }}>
                  {displayedCmtWorkloads.map((w, idx) => {
                    const isSelected = selectedCmtId === w.vendorId;
                    const scoreColor =
                      w.capacityLevel === "safe" ? "#16A34A" : w.capacityLevel === "medium" ? "#D97706" : "#DC2626";
                    const pillBg =
                      w.capacityLevel === "safe" ? "#DCFCE7" : w.capacityLevel === "medium" ? "#FEF3C7" : "#FEE2E2";
                    const pillText =
                      w.capacityLevel === "safe" ? "#15803D" : w.capacityLevel === "medium" ? "#B45309" : "#B91C1C";
                    const isCheapestForModel = Boolean(selectedModelNama && w.hasModelTarif && idx === 0);
                    return (
                      <div
                        key={w.vendorId}
                        onClick={() => {
                          setSelectedCmtId(isSelected ? null : w.vendorId);
                          setShowCmtPicker(false);
                        }}
                        style={{
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "space-between",
                          gap: 10,
                          padding: "8px 10px",
                          borderRadius: 8,
                          border: isSelected ? "2px solid #2563EB" : isCheapestForModel ? "1.5px solid #86EFAC" : "1px solid #E2E8F0",
                          background: isSelected ? "#EFF6FF" : "#FFFFFF",
                          cursor: "pointer",
                        }}
                      >
                        <div style={{ display: "flex", alignItems: "flex-start", gap: 8, minWidth: 0 }}>
                          <div
                            style={{
                              width: 16,
                              height: 16,
                              borderRadius: "50%",
                              border: isSelected ? "5px solid #2563EB" : "1.5px solid #CBD5E1",
                              marginTop: 2,
                              flexShrink: 0,
                              background: "#FFF",
                            }}
                          />
                          <div style={{ minWidth: 0 }}>
                            <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                              <span style={{ fontSize: 12, fontWeight: 900, color: "#0F172A" }}>{w.vendorNama}</span>
                              <span style={{ fontSize: 9.5, fontWeight: 800, padding: "1px 5px", borderRadius: 4, background: "#DBEAFE", color: "#1D4ED8" }}>CMT</span>
                              <span style={{ fontSize: 10, color: "#64748B" }}>
                                Kode: {w.kodeVendor}{w.kontak ? ` · ${w.kontak}` : ""}
                              </span>
                              {isCheapestForModel && (
                                <span style={{ fontSize: 9.5, fontWeight: 800, padding: "1px 6px", borderRadius: 999, background: "#DCFCE7", color: "#15803D", border: "1px solid #86EFAC" }}>
                                  🏷️ Termurah
                                </span>
                              )}
                              {!selectedModelNama && idx === 0 && w.capacityLevel === "safe" && (
                                <span style={{ fontSize: 9.5, fontWeight: 800, padding: "1px 6px", borderRadius: 999, background: "#EFF6FF", color: "#2563EB", border: "1px solid #BFDBFE" }}>
                                  ⭐ Paling Layak
                                </span>
                              )}
                            </div>
                            <div style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 4, flexWrap: "wrap", fontSize: 10.5 }}>
                              <span style={{ fontWeight: 800, padding: "2px 8px", borderRadius: 999, background: pillBg, color: pillText }}>
                                ● {w.capacityLabel}
                              </span>
                              {w.activeTarif > 0 ? (
                                <span
                                  style={{
                                    fontWeight: 900,
                                    padding: "2px 8px",
                                    borderRadius: 6,
                                    background: w.hasModelTarif ? "#FEF9C3" : "#F1F5F9",
                                    color: w.hasModelTarif ? "#854D0E" : "#334155",
                                    border: w.hasModelTarif ? "1px solid #FDE047" : "1px solid #E2E8F0",
                                  }}
                                >
                                  Rp {w.activeTarif.toLocaleString("id-ID")}/pcs{w.hasModelTarif && selectedModelNama ? ` (${selectedModelNama})` : ""}
                                </span>
                              ) : (
                                <span style={{ fontSize: 10, color: "#94A3B8", fontStyle: "italic" }}>Tarif belum diatur</span>
                              )}
                              <span style={{ fontWeight: 700, color: "#334155" }}>{w.totalActivePO} PO aktif</span>
                              <span style={{ fontWeight: 700, color: "#334155" }}>{w.totalPcsUnfinished.toLocaleString("id-ID")} pcs tertahan</span>
                              {w.overdueCount > 0 && (
                                <span style={{ fontWeight: 800, color: "#DC2626" }}>
                                  ⚠ {w.overdueCount} telat (+{w.maxOverdueDays}h)
                                </span>
                              )}
                            </div>
                          </div>
                        </div>

                        <div style={{ display: "flex", flexDirection: "column", alignItems: "center", flexShrink: 0, minWidth: 74 }}>
                          <div
                            style={{
                              width: 34,
                              height: 34,
                              borderRadius: "50%",
                              border: `2.5px solid ${scoreColor}`,
                              display: "flex",
                              alignItems: "center",
                              justifyContent: "center",
                              fontSize: 12,
                              fontWeight: 900,
                              color: scoreColor,
                            }}
                          >
                            {w.score}
                          </div>
                          <span style={{ fontSize: 9.5, fontWeight: 700, color: scoreColor, marginTop: 2, textAlign: "center" }}>
                            {w.recommendation}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 8, borderTop: "1px dashed #86EFAC", paddingTop: 6 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
              <span style={{ fontSize: 11, fontWeight: 800, color: "#065F46" }}>🏷️ Urutan Potongan Cetak:</span>
              {nextTukangCode && (
                <span style={{ fontSize: 11.5, fontWeight: 900, padding: "2px 8px", borderRadius: 6, background: "#0F172A", color: "#FFF", fontFamily: "monospace" }}>
                  {nextTukangCode}
                </span>
              )}
              <span style={{ fontSize: 11.5, fontWeight: 900, padding: "2px 8px", borderRadius: 6, background: "#DBEAFE", color: "#1E40AF", fontFamily: "monospace" }}>
                {nextPoPotCode}
              </span>
              <span style={{ fontSize: 10.5, color: "#475569" }}>
                (Otomatis lanjut +1 setiap selesai cetak)
              </span>
            </div>
            <div style={{ display: "inline-flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
              <div style={{ display: "inline-flex", alignItems: "center", gap: 4, background: "#FFF", border: "1px solid #93C5FD", borderRadius: 6, padding: "2px 6px" }}>
                <span style={{ fontSize: 10, fontWeight: 700, color: "#1E40AF" }}>No Custom:</span>
                <input
                  type="number"
                  min={1}
                  placeholder={String(autoSeqNum)}
                  value={customSeqInput}
                  onChange={(e) => setCustomSeqInput(e.target.value.replace(/[^0-9]/g, ""))}
                  style={{ width: 62, border: "none", outline: "none", fontSize: 11.5, fontWeight: 800, color: "#0F172A", textAlign: "center", fontFamily: "monospace" }}
                  title="Ketik nomor PO berjalan (misal 535) agar otomatis sinkron dengan Form Pemotongan Kain"
                />
              </div>
              <div style={{ display: "inline-flex", alignItems: "center", gap: 4, background: "#FFF", border: "1px solid #CBD5E1", borderRadius: 6, padding: "2px 6px" }}>
                <button onClick={() => { setCustomSeqInput(""); setSeqOffset((p) => p - 1); }} title="Mundurkan nomor urut (cetak ulang)" style={{ border: "none", background: "transparent", cursor: "pointer", fontWeight: 900, fontSize: 12, padding: "0 4px" }}>−</button>
                <span style={{ fontSize: 10.5, fontWeight: 700, color: "#334155", minWidth: 42, textAlign: "center" }}>{customSeqInput ? "Custom" : seqOffset === 0 ? "Auto" : seqOffset > 0 ? `+${seqOffset}` : seqOffset}</span>
                <button onClick={() => { setCustomSeqInput(""); setSeqOffset((p) => p + 1); }} title="Majukan nomor urut" style={{ border: "none", background: "transparent", cursor: "pointer", fontWeight: 900, fontSize: 12, padding: "0 4px" }}>+</button>
                {(seqOffset !== 0 || storedLastNum > dbBaseCount || customSeqInput !== "") && (
                  <button onClick={resetSeqToDb} title="Kembalikan urutan sesuai data terakhir di sistem" style={{ border: "none", background: "#F1F5F9", borderRadius: 4, cursor: "pointer", fontSize: 10, fontWeight: 700, padding: "1px 5px", color: "#475569" }}>Reset</button>
                )}
              </div>
            </div>
          </div>
        </div>

        {printFeedback && (
          <div style={{ background: printFeedback.type === "ok" ? "#ECFDF5" : "#FEF2F2", border: `1px solid ${printFeedback.type === "ok" ? "#6EE7B7" : "#FCA5A5"}`, color: printFeedback.type === "ok" ? "#065F46" : "#991B1B", borderRadius: 8, padding: "8px 12px", fontSize: 11.5, fontWeight: 600, display: "flex", alignItems: "center", gap: 8 }}>
            {printFeedback.type === "ok" ? <CheckCircle2 size={16} /> : <AlertCircle size={16} />}
            <span>{printFeedback.text}</span>
          </div>
        )}

        {rawPreviewText !== null && (
          <div style={{ background: "#0F172A", color: "#E2E8F0", borderRadius: 8, padding: 12, overflowX: "auto" }}>
            <div style={{ fontSize: 11, fontWeight: 700, color: "#38BDF8", marginBottom: 6 }}>
              Preview RAW ESC/P2 Epson LQ-310 (96 Kolom / 12 CPI Elite — Format Spreadsheet Tulis Tangan):
            </div>
            <pre style={{ margin: 0, fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace", fontSize: 11, lineHeight: 1.4 }}>
              {rawPreviewText}
            </pre>
          </div>
        )}
      </div>

      {/* PRINTABLE SHEET PREVIEW (FORMAT SPREADSHEET: NO | CEK | ROLL | TIKEL | PCS | SIZE XS-5L) */}
      <div className="print-container" style={{ width: "100%", maxWidth: 840 }}>
        {(() => {
          const allRolls: { kain: string; meter: number }[] = [];
          chosenKains.forEach((k) => {
            (Array.isArray(k.rolls) ? k.rolls : [])
              .filter((r: any) => !r?.used && !r?.booked && Number(r?.meter || 0) > 0)
              .forEach((r: any) => {
                allRolls.push({ kain: k.nama_kain, meter: Number(r.meter || 0) });
              });
          });
          const totalStokM = chosenKains.reduce((s, k) => s + (Number(k.stok_meter) || 0), 0);
          const totalRows = paperSize === "half" ? 8 : 14;

          return (
            <div
              className="dotmatrix-sheet"
              style={{
                background: "white",
                color: "#000",
                fontFamily: "'Courier New', Courier, monospace",
                fontSize: 10.5,
                lineHeight: 1.3,
                padding: "14px 18px",
                border: "1px dashed #334155",
              }}
            >
              {/* HEADER */}
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", borderBottom: "2px solid #000", paddingBottom: 5, marginBottom: 6 }}>
                <div>
                  <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                    <span style={{ fontSize: 14, fontWeight: 900, textTransform: "uppercase" }}>
                      {pengaturan.nama_usaha || "KONVEKSI APPS"}
                    </span>
                    <span style={{ fontSize: 12, fontWeight: 900, border: "2px solid #000", padding: "2px 8px", letterSpacing: "0.04em" }}>
                      NO: {noPotongDisplay}
                    </span>
                  </div>
                  <div style={{ fontSize: 11, fontWeight: 800, marginTop: 3 }}>
                    Nota Kain: <span style={{ fontWeight: 400 }}>______________________</span>
                  </div>
                </div>
                <div style={{ textAlign: "right" }}>
                  <div style={{ fontWeight: 900, fontSize: 11.5 }}>
                    NOTA KAIN &amp; SPK POTONG ·{" "}
                    <span style={{ fontWeight: 800 }}>
                      Dicetak: {(() => {
                        const n = new Date();
                        const p = (v: number) => String(v).padStart(2, "0");
                        return `${p(n.getDate())}/${p(n.getMonth() + 1)}/${n.getFullYear()} ${p(n.getHours())}:${p(n.getMinutes())}`;
                      })()}
                    </span>
                  </div>
                  <div style={{ fontSize: 10, fontWeight: 700, marginTop: 3 }}>
                    Info Kain: <strong>{chosenKains.map((k) => `${k.nama_kain}${k.warna ? ` (${k.warna})` : ""}`).join(", ") || "-"}</strong> · Stok: {totalStokM.toFixed(1)} m ({allRolls.length} Roll) · Tgl Beli: {tanggalBeliKain}
                  </div>
                </div>
              </div>

              <div style={{ fontSize: 10, marginBottom: 8, display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: 6 }}>
                <span>Tgl Potong: <strong>___/___/___</strong></span>
                <span>Tukang Potong: <strong>{selectedTukangNama || "___________"}</strong></span>
                <span>CMT: <strong>{selectedCmtNama || "___________"}</strong></span>
                <span>Model Pola: <strong>{selectedModelNama || "___________"}</strong></span>
                <span>Warna: <strong>_________</strong></span>
              </div>

              {/* TABEL SPREADSHEET: NO | CEK | ROLL | TIKEL | PCS | SIZE (XS .. 5L) */}
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 10, tableLayout: "fixed" }}>
                <thead>
                  <tr style={{ background: "#F1F5F9" }}>
                    <th rowSpan={2} style={{ border: "1px solid #000", padding: "3px 2px", width: "5%", textAlign: "center" }}>NO</th>
                    <th rowSpan={2} style={{ border: "1px solid #000", padding: "3px 2px", width: "9%", textAlign: "center" }}>Roll<br />(m)</th>
                    <th rowSpan={2} style={{ border: "1px solid #000", padding: "3px 2px", width: "15%", textAlign: "center" }}>Tikel<br />(Lapisan)</th>
                    <th rowSpan={2} style={{ border: "1px solid #000", padding: "3px 2px", width: "7%", textAlign: "center" }}>Pcs</th>
                    <th colSpan={activeSizes.length} style={{ border: "1px solid #000", padding: "3px 4px", textAlign: "center", fontWeight: 900 }}>
                      SIZE (DIISI PCS OLEH TUKANG POTONG)
                    </th>
                  </tr>
                  <tr style={{ background: "#F8FAFC" }}>
                    {activeSizes.map((sz) => (
                      <th key={sz} style={{ border: "1px solid #000", padding: "3px 2px", textAlign: "center", fontWeight: 900 }}>
                        {sz}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {Array.from({ length: totalRows }).map((_, idx) => (
                    <tr key={idx}>
                      <td style={{ border: "1px solid #000", padding: "4px 2px", textAlign: "center", fontWeight: 800, fontSize: 10.5 }}>{idx + 1}</td>
                      <td style={{ border: "1px solid #000", padding: "4px 4px", textAlign: "right" }}></td>
                      <td style={{ border: "1px solid #000", padding: "4px 2px", textAlign: "center" }}></td>
                      <td style={{ border: "1px solid #000", padding: "4px 2px", textAlign: "center" }}></td>
                      {activeSizes.map((sz) => (
                        <td key={sz} style={{ border: "1px solid #000", padding: "4px 2px", textAlign: "center", height: 30 }}></td>
                      ))}
                    </tr>
                  ))}
                  <tr style={{ background: "#F1F5F9", fontWeight: 900 }}>
                    <td style={{ border: "2px solid #000", padding: "5px 2px", textAlign: "center", fontSize: 10 }}>TOT</td>
                    <td style={{ border: "2px solid #000", padding: "5px 4px", height: 28 }}></td>
                    <td style={{ border: "2px solid #000", padding: "5px 4px" }}></td>
                    <td style={{ border: "2px solid #000", padding: "5px 4px" }}></td>
                    {activeSizes.map((sz) => (
                      <td key={sz} style={{ border: "2px solid #000", padding: "5px 2px" }}></td>
                    ))}
                  </tr>
                </tbody>
              </table>

              {/* TANDA TANGAN 3 PIHAK */}
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", textAlign: "center", gap: 12, paddingTop: 10 }}>
                <div>
                  <div style={{ fontWeight: 800, fontSize: 10 }}>TUKANG POTONG</div>
                  <div style={{ height: 24 }} />
                  <div>( .................... )</div>
                </div>
                <div>
                  <div style={{ fontWeight: 800, fontSize: 10 }}>GUDANG KAIN</div>
                  <div style={{ height: 24 }} />
                  <div>( .................... )</div>
                </div>
                <div>
                  <div style={{ fontWeight: 800, fontSize: 10 }}>ADMIN INPUT</div>
                  <div style={{ height: 24 }} />
                  <div>( .................... )</div>
                </div>
              </div>

              <div style={{ display: "flex", justifyContent: "space-between", fontSize: 9, color: "#334155", borderTop: "1px dotted #94A3B8", marginTop: 8, paddingTop: 4 }}>
                <span><strong>Panduan Tulis (OCR):</strong> 1 roll/baris, angka tegak &amp; jelas, wajib isi baris <strong>TOT</strong>. Salah? Coret 1 garis, JANGAN ditimpa.</span>
                <span>Epson LQ-310 Ready · CF {paperSize === "half" ? '9.5" × 5.5"' : '9.5" × 11"'}</span>
              </div>
            </div>
          );
        })()}
      </div>
    </div>
  );
}

export default function CetakCeklistKainPage() {
  return (
    <Suspense fallback={<div style={{ padding: 60, textAlign: "center", fontFamily: "monospace" }}>Memuat Form Ceklist Kain...</div>}>
      <CetakCeklistKainInner />
    </Suspense>
  );
}
