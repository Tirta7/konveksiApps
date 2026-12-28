"use client";
import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { Printer, ArrowLeft, Layers, Zap, RefreshCw, Eye, CheckCircle2, AlertCircle } from "lucide-react";
import { discoverLq310Printers, lq310PrintRaw, lq310ResetQueue, lq310TestPrint } from "@/lib/lq310-client";
import RemoteBridgeConfigButton from "@/components/RemoteBridgeConfigButton";

export default function CetakPOPotonganPage() {
  const { id } = useParams();
  const router = useRouter();
  const [pemotongan, setPemotongan] = useState<any>(null);
  const [tukangList, setTukangList] = useState<any[]>([]);
  const [activePly, setActivePly] = useState<"ncr" | "1" | "2" | "3" | "all">("ncr");
  const [density, setDensity] = useState<"extra" | "normal">("extra");
  const [paperSize, setPaperSize] = useState<"half" | "full">("half");
  const [tearOffMm, setTearOffMm] = useState<number>(28);
  const [pullBackBeforePrint, setPullBackBeforePrint] = useState<boolean>(true);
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
  const [showSetupHelp, setShowSetupHelp] = useState(false);
  const [pengaturan, setPengaturan] = useState<any>({
    nama_usaha: "KONVEKSI APPS | JEANS PRODUCTION",
    tagline: "Sistem Tracking Produksi Jeans",
    alamat: "Jl. Industri Konveksi No. 88",
    telepon: "(022) 555-8899",
    email: "info@konveksiapps.com",
    divisi: "Divisi Cutting & Bahan",
    catatan_surat_jalan: "Barang/kain & bahan pendukung di atas telah diperiksa dan diserahkan dalam kondisi lengkap dan tepat jumlah.",
    jabatan_penyerah: "Bagian Gudang & Bahan",
    jabatan_penerima: "Tukang Potong / Cutting",
    jabatan_penyetuju: "Admin Produksi / Supervisor"
  });

  useEffect(() => {
    async function loadData() {
      try {
        const [pRes, tRes, sRes] = await Promise.all([
          fetch("/api/pemotongan"),
          fetch("/api/tukang-potong"),
          fetch("/api/pengaturan").catch(() => null)
        ]);
        const pList = await pRes.json();
        const tList = await tRes.json();

        if (sRes && sRes.ok) {
          const sData = await sRes.json();
          setPengaturan(sData);
        }

        const found = pList.find((p: any) => String(p.id) === String(id));
        if (found) {
          setPemotongan(found);
          setTukangList(tList);
        } else {
          setPemotongan({ notFound: true });
        }
      } catch (err) {
        setPemotongan({ notFound: true });
      }
    }
    loadData();
    loadPrinters();
    try {
      const savedMm = localStorage.getItem("lq310_tearoff_mm");
      if (savedMm !== null) setTearOffMm(Math.max(0, Math.min(60, Number(savedMm) || 0)));
      const savedPb = localStorage.getItem("lq310_pullback");
      if (savedPb !== null) setPullBackBeforePrint(savedPb === "1");
    } catch {}
  }, [id]);

  function updateTearOff(mm: number) {
    const clamped = Math.max(0, Math.min(60, mm));
    setTearOffMm(clamped);
    try { localStorage.setItem("lq310_tearoff_mm", String(clamped)); } catch {}
  }

  function togglePullBack(checked: boolean) {
    setPullBackBeforePrint(checked);
    try { localStorage.setItem("lq310_pullback", checked ? "1" : "0"); } catch {}
  }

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
    } catch {}
  }

  async function handleResetQueue() {
    setPrintFeedback(null);
    setIsResettingQueue(true);
    try {
      const { ok, data } = await lq310ResetQueue(printerMode, selectedPrinter || detectedLq310 || undefined);
      if (data.printerStatus) setPrinterStatus(data.printerStatus);
      if (ok) {
        setPrintFeedback({ type: "ok", text: data.message });
      } else {
        setPrintFeedback({ type: "err", text: data.error || "Gagal membersihkan antrean printer" });
      }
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
    if (!pemotongan) return;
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
        pemotongan,
        tukang: tp,
        pengaturan,
        options: {
          paperSize,
          ply: activePly === "all" ? "ncr" : activePly,
          printerName: selectedPrinter || detectedLq310 || undefined,
          tearOffMm,
          pullBackBeforePrint,
          previewOnly,
        },
      });
      if (previewOnly) {
        if (data.ok && data.previewText) {
          setRawPreviewText(data.previewText);
        }
        return;
      }
      if (ok) {
        setPrintFeedback({ type: "ok", text: data.message || "Berhasil mencetak ke Epson LQ-310!" });
        fetch("/api/print-log", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ docType: "po_potongan", id: pemotongan.id, method: "lq310" }),
        })
          .then((r) => r.json())
          .then((log) => {
            if (log?.ok) {
              setPemotongan((prev: any) =>
                prev
                  ? { ...prev, print_count: log.print_count, last_printed_at: log.last_printed_at, last_print_method: log.last_print_method }
                  : prev
              );
            }
          })
          .catch(() => {});
      } else {
        setPrintFeedback({ type: "err", text: data.error || "Gagal mencetak ke Epson LQ-310" });
        if (data.code === "NO_LQ310_PRINTER") {
          setShowSetupHelp(true);
        }
      }
    } catch (err: any) {
      setPrintFeedback({ type: "err", text: err?.message || "Gagal menghubungi server cetak" });
    } finally {
      setIsPrintingRaw(false);
    }
  }

  if (!pemotongan) {
    return (
      <div style={{ padding: 60, textAlign: "center", fontFamily: "monospace", fontSize: 15 }}>
        Memuat Dokumen PO Potongan (Dot Matrix)...
      </div>
    );
  }

  if (pemotongan.notFound) {
    return (
      <div style={{ padding: 60, textAlign: "center", color: "#DC2626", fontFamily: "monospace" }}>
        Data Pemotongan Kain #{id} tidak ditemukan.
        <div style={{ marginTop: 16 }}>
          <button className="btn" onClick={() => router.back()}>Kembali</button>
        </div>
      </div>
    );
  }

  const tp = tukangList.find((t: any) => t.id === pemotongan.tukang_potong_id) || {
    nama: pemotongan.tukang_potong_nama || "Tukang Potong",
    kode: pemotongan.tukang_potong_kode || "-"
  };

  const durasiHari = pemotongan.tanggal && pemotongan.target_selesai 
    ? Math.max(1, Math.ceil((new Date(pemotongan.target_selesai).getTime() - new Date(pemotongan.tanggal).getTime()) / (1000 * 60 * 60 * 24)))
    : null;

  const noDokumen = `PO-POT-${String(pemotongan.id).padStart(4, "0")}`;

  // Ply configurations for 3-ply continuous paper
  const plyConfig = {
    "1": { label: "LEMBAR 1: ASLI", warna: "PUTIH", tujuan: "Arsip Kantor / Admin Produksi", badgeColor: "#0F172A", borderStyle: "solid" },
    "2": { label: "LEMBAR 2: MERAH (DUPLIKAT)", warna: "MERAH / PINK", tujuan: "Tukang Jahit / CMT", badgeColor: "#DC2626", borderStyle: "dashed" },
    "3": { label: "LEMBAR 3: KUNING (TRIPLIKAT)", warna: "KUNING", tujuan: "Gudang Bahan / Surat Jalan Ekspedisi", badgeColor: "#D97706", borderStyle: "dashed" }
  };

  const isExtra = density === "extra";

  const renderSinglePly = (plyNumber: "1" | "2" | "3" | "ncr", isMulti = false) => {
    const isNCR = plyNumber === "ncr";
    const ply = plyConfig[plyNumber === "ncr" ? "1" : plyNumber];

    return (
      <div 
        key={plyNumber}
        className="dotmatrix-sheet"
        style={{
          width: "100%",
          maxWidth: 820,
          boxSizing: "border-box",
          background: "white",
          color: "#000",
          fontFamily: "'Courier New', Courier, 'Lucida Console', Monaco, monospace",
          fontSize: isExtra ? 9.5 : 10.5,
          lineHeight: isExtra ? 1.2 : 1.3,
          padding: isExtra ? "12px 16px" : "16px 20px",
          border: "1px dashed #334155",
          marginBottom: isMulti ? 20 : 0,
          pageBreakAfter: isMulti && plyNumber !== "3" ? "always" : "auto",
          boxShadow: isMulti ? "0 4px 6px rgba(0,0,0,0.05)" : "none",
          overflow: "hidden"
        }}
      >
        {/* TOP HEADER */}
        <div style={{ 
          display: "flex", 
          justifyContent: "space-between", 
          alignItems: "flex-start", 
          borderBottom: "1.5px solid #000", 
          paddingBottom: isExtra ? 4 : 6, 
          marginBottom: isExtra ? 5 : 8,
          boxSizing: "border-box"
        }}>
          <div>
            <div style={{ fontSize: isExtra ? 13.5 : 14.5, fontWeight: 700, letterSpacing: 0.5, textTransform: "uppercase", whiteSpace: "nowrap" }}>
              {pengaturan.nama_usaha || "KONVEKSI APPS | JEANS PRODUCTION"}
            </div>
            <div style={{ fontSize: isExtra ? 9 : 10, color: "#222", marginTop: 2, whiteSpace: "nowrap" }}>
              {pengaturan.alamat || "Jl. Industri Konveksi No. 88"} 
              {pengaturan.telepon ? ` | Telp: ${pengaturan.telepon}` : ""} 
              {pengaturan.divisi ? ` | ${pengaturan.divisi}` : ""}
            </div>
          </div>
          <div style={{ textAlign: "right" }}>
            {/* KOTAK DISTRIBUSI NCR 3-PLY (KOMPAK KHAS CONTINUOUS FORM) */}
            <div style={{ 
              border: "1px solid #000", 
              padding: "3px 6px", 
              fontSize: 8.5, 
              textAlign: "left", 
              background: "#FFF",
              lineHeight: 1.25,
              boxSizing: "border-box"
            }}>
              <div style={{ fontWeight: 700, textDecoration: "underline", marginBottom: 2, fontSize: 8.5, whiteSpace: "nowrap" }}>
                DISTRIBUSI RANGKAP (3-PLY NCR):
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: 5, fontWeight: 700, whiteSpace: "nowrap" }}>
                <span style={{ fontSize: 9.5, fontFamily: "monospace" }}>({plyNumber === "1" ? "✓" : " "})</span>
                <span><strong>PUTIH</strong> : Arsip Kantor / Admin</span>
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: 5, fontWeight: 700, whiteSpace: "nowrap" }}>
                <span style={{ fontSize: 9.5, fontFamily: "monospace" }}>({plyNumber === "2" ? "✓" : " "})</span>
                <span><strong>MERAH</strong> : Tukang Jahit / CMT</span>
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: 5, fontWeight: 700, whiteSpace: "nowrap" }}>
                <span style={{ fontSize: 9.5, fontFamily: "monospace" }}>({plyNumber === "3" ? "✓" : " "})</span>
                <span><strong>KUNING</strong>: Gudang Bahan & Aksesoris</span>
              </div>
            </div>
            <div style={{ fontSize: 7.5, marginTop: 2, color: "#475569", fontStyle: "italic", textAlign: "right", whiteSpace: "nowrap" }}>
              * Beri tanda (✓) / lingkari manual
            </div>
          </div>
        </div>

        {/* DOCUMENT TITLE & INFO */}
        <div style={{ textAlign: "center", margin: isExtra ? "3px 0 5px 0" : "5px 0 7px 0" }}>
          <div style={{ fontSize: isExtra ? 12.5 : 13.5, fontWeight: 700, textDecoration: "underline", letterSpacing: 0.5, whiteSpace: "nowrap" }}>
            SURAT PERINTAH KERJA (SPK) POTONG & SURAT JALAN BAHAN
          </div>
          <div style={{ fontSize: isExtra ? 9.5 : 10.5, fontWeight: 700, marginTop: 2, whiteSpace: "nowrap" }}>
            NOMOR: {noDokumen}
          </div>
        </div>

        {/* METADATA GRID: 4-COLUMN FIXED TABLE (LUANG & BEBAS TABRAKAN) */}
        <div style={{ 
          border: "1px solid #000", 
          padding: isExtra ? "4px 8px" : "6px 10px", 
          marginBottom: isExtra ? 5 : 8,
          boxSizing: "border-box",
          overflow: "hidden"
        }}>
          <table style={{ width: "100%", tableLayout: "fixed", fontSize: isExtra ? 9 : 9.5, borderCollapse: "collapse" }}>
            <colgroup>
              <col style={{ width: "24%" }} />
              <col style={{ width: "26%" }} />
              <col style={{ width: "24%" }} />
              <col style={{ width: "26%" }} />
            </colgroup>
            <tbody>
              <tr>
                <td style={{ whiteSpace: "nowrap", padding: "1.5px 6px 1.5px 0", fontWeight: 700, verticalAlign: "top" }}>Tgl Kirim / Potong</td>
                <td style={{ padding: "1.5px 8px 1.5px 0", wordBreak: "break-word", verticalAlign: "top" }}>: {pemotongan.tanggal}</td>
                <td style={{ whiteSpace: "nowrap", padding: "1.5px 6px 1.5px 0", fontWeight: 700, verticalAlign: "top" }}>Bahan Kain Utama</td>
                <td style={{ padding: "1.5px 0", wordBreak: "break-word", verticalAlign: "top" }}>: <strong>{pemotongan.nama_barang}</strong></td>
              </tr>
              <tr>
                <td style={{ whiteSpace: "nowrap", padding: "1.5px 6px 1.5px 0", fontWeight: 700, verticalAlign: "top" }}>Target Selesai</td>
                <td style={{ padding: "1.5px 8px 1.5px 0", wordBreak: "break-word", verticalAlign: "top" }}>: {pemotongan.target_selesai || "-"} {durasiHari ? `(${durasiHari} Hari)` : ""}</td>
                <td style={{ whiteSpace: "nowrap", padding: "1.5px 6px 1.5px 0", fontWeight: 700, verticalAlign: "top" }}>Panjang Terpakai</td>
                <td style={{ padding: "1.5px 0", wordBreak: "break-word", verticalAlign: "top" }}>: {Number(pemotongan.meter_kain).toFixed(2)} Meter</td>
              </tr>
              <tr>
                <td style={{ whiteSpace: "nowrap", padding: "1.5px 6px 1.5px 0", fontWeight: 700, verticalAlign: "top" }}>Tukang Potong</td>
                <td style={{ padding: "1.5px 8px 1.5px 0", wordBreak: "break-word", verticalAlign: "top" }}>: <strong>{tp.nama}</strong> [Kode: {tp.kode}]</td>
                <td style={{ whiteSpace: "nowrap", padding: "1.5px 6px 1.5px 0", fontWeight: 700, verticalAlign: "top" }}>Jml Roll Potong</td>
                <td style={{ padding: "1.5px 0", wordBreak: "break-word", verticalAlign: "top" }}>: {(pemotongan.selectedRolls || []).length} Roll</td>
              </tr>
              <tr>
                <td style={{ whiteSpace: "nowrap", padding: "1.5px 6px 1.5px 0", fontWeight: 700, verticalAlign: "top" }}>Model Pola / Item</td>
                <td style={{ padding: "1.5px 8px 1.5px 0", wordBreak: "break-word", verticalAlign: "top" }}>: <strong>{pemotongan.model}</strong> {(pemotongan.target_warna || pemotongan.warna) ? `· [${pemotongan.target_warna || pemotongan.warna}]` : ""}</td>
                <td style={{ whiteSpace: "nowrap", padding: "1.5px 6px 1.5px 0", fontWeight: 700, verticalAlign: "top" }}>Estimasi Konsumsi</td>
                <td style={{ padding: "1.5px 0", wordBreak: "break-word", verticalAlign: "top" }}>: {pemotongan.pemakaian_cm || 0} cm / pcs</td>
              </tr>
            </tbody>
          </table>
        </div>

        {/* SECTION 1: SPESIFIKASI TEKNIS — HANYA TAMPILKAN FIELD YANG BENAR-BENAR DIISI */}
        {(() => {
          const hasJahitan = Boolean(String(pemotongan.jenis_jahitan || "").trim());
          const hasWarna = Boolean(String(pemotongan.target_warna || pemotongan.warna || "").trim());
          const hasBenang = Boolean(String(pemotongan.tipe_benang || "").trim());
          const hasResleting = Boolean(String(pemotongan.tipe_resleting || "").trim());
          const hasCatatan = Boolean(String(pemotongan.catatan_jahitan || "").trim());
          if (!hasJahitan && !hasWarna && !hasBenang && !hasResleting && !hasCatatan) return null;
          return (
            <div style={{ marginBottom: isExtra ? 5 : 8, border: "1px solid #000", boxSizing: "border-box", overflow: "hidden" }}>
              <div style={{ 
                background: "#F1F5F9", 
                padding: isExtra ? "3px 8px" : "4px 10px", 
                fontWeight: 700, 
                borderBottom: "1px solid #000", 
                fontSize: isExtra ? 9 : 10, 
                display: "flex", 
                justifyContent: "space-between" 
              }}>
                <span style={{ whiteSpace: "nowrap" }}>[A] SPESIFIKASI TEKNIS JAHITAN &amp; AKSESORIS</span>
                <span style={{ fontWeight: "normal", fontSize: 8, whiteSpace: "nowrap" }}>Wajib diikuti bagian cutting &amp; jahit</span>
              </div>
              <div style={{ padding: isExtra ? "3px 8px" : "5px 10px" }}>
                <table style={{ width: "100%", tableLayout: "fixed", fontSize: isExtra ? 9 : 9.5, borderCollapse: "collapse" }}>
                  <colgroup>
                    <col style={{ width: "24%" }} />
                    <col style={{ width: "76%" }} />
                  </colgroup>
                  <tbody>
                    {hasJahitan && (
                      <tr>
                        <td style={{ whiteSpace: "nowrap", padding: "1.5px 6px 1.5px 0", fontWeight: 700 }}>Jenis Jahitan</td>
                        <td style={{ padding: "1.5px 0", wordBreak: "break-word" }}>: <strong>{pemotongan.jenis_jahitan}</strong></td>
                      </tr>
                    )}
                    {hasWarna && (
                      <tr>
                        <td style={{ whiteSpace: "nowrap", padding: "1.5px 6px 1.5px 0", fontWeight: 700 }}>Rencana Varian Warna</td>
                        <td style={{ padding: "1.5px 0", wordBreak: "break-word" }}>: <strong>{pemotongan.target_warna || pemotongan.warna}</strong> (Target Washing / Finishing)</td>
                      </tr>
                    )}
                    {hasBenang && (
                      <tr>
                        <td style={{ whiteSpace: "nowrap", padding: "1.5px 6px 1.5px 0", fontWeight: 700 }}>Type / Warna Benang</td>
                        <td style={{ padding: "1.5px 0", wordBreak: "break-word" }}>: <strong>{pemotongan.tipe_benang}</strong></td>
                      </tr>
                    )}
                    {hasResleting && (
                      <tr>
                        <td style={{ whiteSpace: "nowrap", padding: "1.5px 6px 1.5px 0", fontWeight: 700 }}>Type Resleting</td>
                        <td style={{ padding: "1.5px 0", wordBreak: "break-word" }}>: <strong>{pemotongan.tipe_resleting}</strong></td>
                      </tr>
                    )}
                    {hasCatatan && (
                      <tr>
                        <td style={{ whiteSpace: "nowrap", padding: "1.5px 6px 1.5px 0", fontWeight: 700, verticalAlign: "top" }}>Catatan Khusus</td>
                        <td style={{ padding: "1.5px 0", verticalAlign: "top", wordBreak: "break-word" }}>: {pemotongan.catatan_jahitan}</td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          );
        })()}

        {/* SECTION 2: RINCIAN HASIL POTONGAN — IKAT PER ROLL (TIKEL) ATAU PER SIZE */}
        {(() => {
          const rollRows: any[] = Array.isArray(pemotongan.roll_breakdown)
            ? pemotongan.roll_breakdown
            : [];
          const hasRollMode = rollRows.length > 0;

          if (hasRollMode) {
            const STD_ORDER = ["XS", "S", "M", "L", "XL", "2L", "XXL", "3L", "XXXL", "3XL", "4L", "4XL", "5L", "5XL"];
            const sizeSet = new Set<string>();
            rollRows.forEach((r) => {
              Object.entries(r.sizes || {}).forEach(([sz, v]) => {
                if (Number(v) > 0) sizeSet.add(sz);
              });
            });
            if (sizeSet.size === 0) {
              Object.entries(pemotongan.seri_per_tikel || {}).forEach(([sz, v]) => {
                if (Number(v) > 0) sizeSet.add(sz);
              });
            }
            const activeSizes = Array.from(sizeSet).sort((a, b) => {
              const ia = STD_ORDER.indexOf(a.toUpperCase());
              const ib = STD_ORDER.indexOf(b.toUpperCase());
              if (ia !== -1 && ib !== -1) return ia - ib;
              if (ia !== -1) return -1;
              if (ib !== -1) return 1;
              return a.localeCompare(b);
            });
            const totalRoll = rollRows.length;
            const totalMeter = Math.round(
              rollRows.reduce((s, r) => s + (Number(r.meter) || 0), 0) * 100
            ) / 100;
            const totalPcsRoll =
              rollRows.reduce((s, r) => s + (Number(r.total_pcs) || 0), 0) ||
              Number(pemotongan.total_pcs) ||
              0;
            const sizeTotals: Record<string, number> = {};
            activeSizes.forEach((sz) => {
              sizeTotals[sz] = rollRows.reduce(
                (s, r) => s + (Number(r.sizes?.[sz]) || 0),
                0
              );
            });
            const sizeColPct = activeSizes.length > 0 ? Math.floor(62 / activeSizes.length) : 12;

            return (
              <div style={{ marginBottom: isExtra ? 5 : 8, border: "1px solid #000", boxSizing: "border-box", overflow: "hidden" }}>
                <div
                  style={{
                    background: "#F1F5F9",
                    padding: isExtra ? "3px 8px" : "4px 10px",
                    fontWeight: 700,
                    borderBottom: "1px solid #000",
                    fontSize: isExtra ? 9 : 10,
                    display: "flex",
                    justifyContent: "space-between",
                  }}
                >
                  <span style={{ whiteSpace: "nowrap" }}>[B] RINCIAN IKAT PER ROLL / TIKEL (1 ROLL = 1 IKAT)</span>
                  <span style={{ whiteSpace: "nowrap" }}>TOTAL: {totalRoll} IKAT · {totalPcsRoll} PCS</span>
                </div>
                <table style={{ width: "100%", tableLayout: "fixed", borderCollapse: "collapse", fontSize: isExtra ? 8.5 : 9, textAlign: "center" }}>
                  <colgroup>
                    <col style={{ width: "5%" }} />
                    <col style={{ width: "11%" }} />
                    <col style={{ width: "12%" }} />
                    <col style={{ width: "10%" }} />
                    {activeSizes.map((sz) => (
                      <col key={sz} style={{ width: `${sizeColPct}%` }} />
                    ))}
                  </colgroup>
                  <thead>
                    <tr style={{ borderBottom: "1px solid #000", background: "#F8FAFC" }}>
                      <th style={{ borderRight: "1px solid #000", padding: "2px 4px", whiteSpace: "nowrap" }}>NO</th>
                      <th style={{ borderRight: "1px solid #000", padding: "2px 4px", whiteSpace: "nowrap" }}>ROLL (m)</th>
                      <th style={{ borderRight: "1px solid #000", padding: "2px 4px", whiteSpace: "nowrap" }}>TIKEL</th>
                      <th style={{ borderRight: "1px solid #000", padding: "2px 4px", whiteSpace: "nowrap" }}>PCS</th>
                      {activeSizes.map((sz, i) => (
                        <th
                          key={sz}
                          style={{
                            borderRight: i < activeSizes.length - 1 ? "1px solid #000" : undefined,
                            padding: "2px 4px",
                            whiteSpace: "nowrap",
                          }}
                        >
                          {sz}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {rollRows.map((r, idx) => {
                      const tikelLabel = r.tikel
                        ? r.pcs_per_tikel
                          ? `${r.tikel} × ${r.pcs_per_tikel}`
                          : `${r.tikel}`
                        : "-";
                      return (
                        <tr key={idx} style={{ borderBottom: "1px dotted #CBD5E1" }}>
                          <td style={{ borderRight: "1px solid #000", padding: "1.5px 4px", whiteSpace: "nowrap" }}>{idx + 1}</td>
                          <td style={{ borderRight: "1px solid #000", padding: "1.5px 4px", fontWeight: 700, whiteSpace: "nowrap" }}>
                            {Number(r.meter) > 0 ? `${r.meter}` : "-"}
                          </td>
                          <td style={{ borderRight: "1px solid #000", padding: "1.5px 4px", whiteSpace: "nowrap" }}>{tikelLabel}</td>
                          <td style={{ borderRight: "1px solid #000", padding: "1.5px 4px", fontWeight: 700, whiteSpace: "nowrap" }}>{r.total_pcs || 0}</td>
                          {activeSizes.map((sz, i) => {
                            const val = Number(r.sizes?.[sz]) || 0;
                            return (
                              <td
                                key={sz}
                                style={{
                                  borderRight: i < activeSizes.length - 1 ? "1px solid #000" : undefined,
                                  padding: "1.5px 4px",
                                  whiteSpace: "nowrap",
                                }}
                              >
                                {val > 0 ? val : "-"}
                              </td>
                            );
                          })}
                        </tr>
                      );
                    })}
                    <tr style={{ borderTop: "1.5px solid #000", fontWeight: 700, background: "#F1F5F9" }}>
                      <td style={{ borderRight: "1px solid #000", padding: "2.5px 4px", whiteSpace: "nowrap" }}>TOT</td>
                      <td style={{ borderRight: "1px solid #000", padding: "2.5px 4px", whiteSpace: "nowrap" }}>{totalMeter}m</td>
                      <td style={{ borderRight: "1px solid #000", padding: "2.5px 4px", whiteSpace: "nowrap" }}>{totalRoll} Ikat</td>
                      <td style={{ borderRight: "1px solid #000", padding: "2.5px 4px", fontSize: isExtra ? 9.5 : 10, whiteSpace: "nowrap" }}>{totalPcsRoll}</td>
                      {activeSizes.map((sz, i) => (
                        <td
                          key={sz}
                          style={{
                            borderRight: i < activeSizes.length - 1 ? "1px solid #000" : undefined,
                            padding: "2.5px 4px",
                            whiteSpace: "nowrap",
                          }}
                        >
                          {sizeTotals[sz] || 0}
                        </td>
                      ))}
                    </tr>
                  </tbody>
                </table>
              </div>
            );
          }

          return (
            <div style={{ marginBottom: isExtra ? 5 : 8, border: "1px solid #000", boxSizing: "border-box", overflow: "hidden" }}>
              <div style={{ 
                background: "#F1F5F9", 
                padding: isExtra ? "3px 8px" : "4px 10px", 
                fontWeight: 700, 
                borderBottom: "1px solid #000", 
                fontSize: isExtra ? 9 : 10, 
                display: "flex", 
                justifyContent: "space-between" 
              }}>
                <span style={{ whiteSpace: "nowrap" }}>[B] RINCIAN TARGET HASIL POTONGAN (SIZE BREAKDOWN)</span>
                <span style={{ whiteSpace: "nowrap" }}>TOTAL: {pemotongan.total_pcs} PCS</span>
              </div>
              <table style={{ width: "100%", tableLayout: "fixed", borderCollapse: "collapse", fontSize: isExtra ? 8.5 : 9, textAlign: "center" }}>
                <colgroup>
                  <col style={{ width: "5%" }} />
                  <col style={{ width: "16%" }} />
                  <col style={{ width: "15%" }} />
                  <col style={{ width: "48%" }} />
                  <col style={{ width: "16%" }} />
                </colgroup>
                <thead>
                  <tr style={{ borderBottom: "1px solid #000", background: "#F8FAFC" }}>
                    <th style={{ borderRight: "1px solid #000", padding: "2px 6px", whiteSpace: "nowrap" }}>NO</th>
                    <th style={{ borderRight: "1px solid #000", padding: "2px 6px", textAlign: "left", whiteSpace: "nowrap" }}>UKURAN (SIZE)</th>
                    <th style={{ borderRight: "1px solid #000", padding: "2px 6px", whiteSpace: "nowrap" }}>TARGET PCS</th>
                    <th style={{ borderRight: "1px solid #000", padding: "2px 8px", textAlign: "left", whiteSpace: "nowrap" }}>RINCIAN IKAT / BUNDLE</th>
                    <th style={{ padding: "2px 6px", textAlign: "left", whiteSpace: "nowrap" }}>QC POTONG</th>
                  </tr>
                </thead>
                <tbody>
                  {(pemotongan.sizeBreakdown || []).map((s: any, idx: number) => {
                    const qty = Number(s.jumlah) || 0;
                    const customIkat = Number(s.jumlah_ikat || 0);
                    const perBundle = pemotongan.isi_per_bundle || 20;
                    const fullBundles = Math.floor(qty / perBundle);
                    const remainder = qty % perBundle;

                    let bundleText = "-";
                    if (qty > 0) {
                      if (customIkat > 0) {
                        bundleText =
                          qty % customIkat === 0
                            ? `${customIkat} Ikat (@${qty / customIkat} pcs)`
                            : `${customIkat} Ikat (Total ${qty} pcs)`;
                      } else if (remainder === 0) {
                        bundleText = `${fullBundles} Ikat (@${perBundle} pcs)`;
                      } else if (fullBundles === 0) {
                        bundleText = `1 Ikat (@${remainder} pcs)`;
                      } else {
                        bundleText = `${fullBundles} Ikat (@${perBundle}) + 1 Ikat (@${remainder})`;
                      }
                    }

                    return (
                      <tr key={idx} style={{ borderBottom: "1px dotted #CBD5E1" }}>
                        <td style={{ borderRight: "1px solid #000", padding: "2px 6px", whiteSpace: "nowrap" }}>{idx + 1}</td>
                        <td style={{ borderRight: "1px solid #000", padding: "2px 6px", textAlign: "left", fontWeight: 700, whiteSpace: "nowrap" }}>SIZE {s.size}</td>
                        <td style={{ borderRight: "1px solid #000", padding: "2px 6px", fontWeight: 700, whiteSpace: "nowrap" }}>{s.jumlah} pcs</td>
                        <td style={{ borderRight: "1px solid #000", padding: "2px 8px", textAlign: "left", fontWeight: 700, whiteSpace: "nowrap", overflow: "hidden" }}>
                          {bundleText}
                        </td>
                        <td style={{ padding: "2px 6px", textAlign: "left", color: "#333", fontSize: 8, whiteSpace: "nowrap", overflow: "hidden" }}>
                          [✓] Lengkap
                        </td>
                      </tr>
                    );
                  })}
                  <tr style={{ borderTop: "1.5px solid #000", fontWeight: 700, background: "#F1F5F9" }}>
                    <td colSpan={2} style={{ borderRight: "1px solid #000", padding: "3px 8px", textAlign: "right", whiteSpace: "nowrap" }}>TOTAL POTONGAN:</td>
                    <td style={{ borderRight: "1px solid #000", padding: "3px 6px", fontSize: isExtra ? 9.5 : 10.5, whiteSpace: "nowrap" }}>{pemotongan.total_pcs} PCS</td>
                    <td colSpan={2} style={{ padding: "3px 8px", textAlign: "left", fontSize: 8.5, whiteSpace: "nowrap" }}>Siap transfer ke Jahit / CMT</td>
                  </tr>
                </tbody>
              </table>
            </div>
          );
        })()}

        {/* SECTION 3: ITEM PENDUKUNG (SURAT JALAN BAHAN KELUAR) */}
        <div style={{ marginBottom: isExtra ? 5 : 8, border: "1px solid #000", boxSizing: "border-box", overflow: "hidden" }}>
          <div style={{ 
            background: "#F1F5F9", 
            padding: isExtra ? "3px 8px" : "4px 10px", 
            fontWeight: 700, 
            borderBottom: "1px solid #000", 
            fontSize: isExtra ? 9 : 10, 
            display: "flex", 
            justifyContent: "space-between" 
          }}>
            <span style={{ whiteSpace: "nowrap" }}>[C] BAHAN PENDUKUNG &amp; AKSESORIS</span>
            <span style={{ fontSize: 8, fontWeight: "normal", whiteSpace: "nowrap" }}>Pendataan &amp; Serah Terima Aksesoris</span>
          </div>
          {pemotongan.item_pendukung_used && pemotongan.item_pendukung_used.length > 0 ? (
            <table style={{ width: "100%", tableLayout: "fixed", borderCollapse: "collapse", fontSize: isExtra ? 8.5 : 9 }}>
              <colgroup>
                <col style={{ width: "5%" }} />
                <col style={{ width: "43%" }} />
                <col style={{ width: "15%" }} />
                <col style={{ width: "10%" }} />
                <col style={{ width: "10%" }} />
                <col style={{ width: "17%" }} />
              </colgroup>
              <thead>
                <tr style={{ borderBottom: "1px solid #000", background: "#F8FAFC", textAlign: "left" }}>
                  <th style={{ borderRight: "1px solid #000", padding: "2px 6px", textAlign: "center", whiteSpace: "nowrap" }}>NO</th>
                  <th style={{ borderRight: "1px solid #000", padding: "2px 8px", whiteSpace: "nowrap" }}>NAMA ITEM & AKSESORIS</th>
                  <th style={{ borderRight: "1px solid #000", padding: "2px 6px", whiteSpace: "nowrap" }}>KATEGORI</th>
                  <th style={{ borderRight: "1px solid #000", padding: "2px 6px", textAlign: "right", whiteSpace: "nowrap" }}>JUMLAH</th>
                  <th style={{ borderRight: "1px solid #000", padding: "2px 6px", whiteSpace: "nowrap" }}>SATUAN</th>
                  <th style={{ padding: "2px 8px", whiteSpace: "nowrap" }}>CHECK PENERIMA</th>
                </tr>
              </thead>
              <tbody>
                {pemotongan.item_pendukung_used.map((it: any, idx: number) => (
                  <tr key={idx} style={{ borderBottom: "1px dotted #CBD5E1" }}>
                    <td style={{ borderRight: "1px solid #000", padding: "2px 6px", textAlign: "center", whiteSpace: "nowrap" }}>{idx + 1}</td>
                    <td style={{ borderRight: "1px solid #000", padding: "2px 8px", fontWeight: 700, wordBreak: "break-word" }}>
                      {it.nama_item}{it.sumber === "cmt" ? " [Dari CMT]" : it.sumber === "beli_order" ? " [Beli]" : ""}
                    </td>
                    <td style={{ borderRight: "1px solid #000", padding: "2px 6px", whiteSpace: "nowrap" }}>{it.kategori}</td>
                    <td style={{ borderRight: "1px solid #000", padding: "2px 6px", textAlign: "right", fontWeight: 700, whiteSpace: "nowrap" }}>{Number(it.qty) > 0 ? it.qty : "-"}</td>
                    <td style={{ borderRight: "1px solid #000", padding: "2px 6px", whiteSpace: "nowrap" }}>{Number(it.qty) > 0 ? it.satuan : (it.sumber === "cmt" ? "CMT" : it.satuan)}</td>
                    <td style={{ padding: "2px 8px", color: "#333", fontSize: 8, whiteSpace: "nowrap" }}>{it.sumber === "cmt" ? "Disediakan CMT" : "[ ] Sesuai Fisik"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <div style={{ padding: "4px 8px", fontSize: 8.5, color: "#64748B", fontStyle: "italic" }}>
              Tidak ada item pendukung tambahan yang dialokasikan pada PO Potongan ini.
            </div>
          )}
        </div>

        {/* TANDA TANGAN 4 PIHAK: GUDANG, SUPIR PENGANTAR, TUKANG JAHIT, ADMIN */}
        <div style={{ border: "1px solid #000", padding: isExtra ? "5px 10px" : "7px 12px", marginTop: isExtra ? 4 : 6, boxSizing: "border-box", overflow: "hidden" }}>
          <div style={{ fontSize: 8.5, textAlign: "center", marginBottom: isExtra ? 4 : 6, color: "#1E293B", fontStyle: "italic", whiteSpace: "pre-line", lineHeight: 1.35 }}>
            *{pengaturan.catatan_surat_jalan || "Barang/kain & bahan pendukung di atas telah diperiksa dan diserahkan dalam kondisi lengkap dan tepat jumlah."}*
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr 1fr", textAlign: "center", gap: 8, boxSizing: "border-box" }}>
            <div>
              <div style={{ fontSize: 8.5, fontWeight: 700, whiteSpace: "nowrap" }}>DISERAHKAN OLEH:</div>
              <div style={{ fontSize: 7.5, color: "#475569", whiteSpace: "nowrap" }}>({pengaturan.jabatan_penyerah || "Gudang & Bahan"})</div>
              <div style={{ height: isExtra ? 26 : 34 }}></div>
              <div style={{ borderBottom: "1px solid #000", width: "75%", margin: "0 auto 5px auto" }}></div>
              <div style={{ fontSize: 8.5, fontWeight: 700, whiteSpace: "nowrap" }}>( ................ )</div>
            </div>
            <div>
              <div style={{ fontSize: 8.5, fontWeight: 700, whiteSpace: "nowrap" }}>SUPIR / PENGANTAR:</div>
              <div style={{ fontSize: 7.5, color: "#475569", whiteSpace: "nowrap" }}>(Karyawan Internal)</div>
              <div style={{ height: isExtra ? 26 : 34 }}></div>
              <div style={{ borderBottom: "1px solid #000", width: "75%", margin: "0 auto 5px auto" }}></div>
              <div style={{ fontSize: 8.5, fontWeight: 700, whiteSpace: "nowrap" }}>
                ( {pemotongan.supir_nama || "................"} )
              </div>
            </div>
            <div>
              <div style={{ fontSize: 8.5, fontWeight: 700, whiteSpace: "nowrap" }}>DITERIMA / JAHIT:</div>
              <div style={{ fontSize: 7.5, color: "#475569", whiteSpace: "nowrap" }}>(Tukang Jahit / CMT)</div>
              <div style={{ height: isExtra ? 26 : 34 }}></div>
              <div style={{ borderBottom: "1px solid #000", width: "75%", margin: "0 auto 5px auto" }}></div>
              <div style={{ fontSize: 8.5, fontWeight: 700, whiteSpace: "nowrap" }}>( ................ )</div>
            </div>
            <div>
              <div style={{ fontSize: 8.5, fontWeight: 700, whiteSpace: "nowrap" }}>DIKETAHUI / SETUJU:</div>
              <div style={{ fontSize: 7.5, color: "#475569", whiteSpace: "nowrap" }}>({pengaturan.jabatan_penyetuju || "Admin / Supervisor"})</div>
              <div style={{ height: isExtra ? 26 : 34 }}></div>
              <div style={{ borderBottom: "1px solid #000", width: "75%", margin: "0 auto 5px auto" }}></div>
              <div style={{ fontSize: 8.5, fontWeight: 700, whiteSpace: "nowrap" }}>( ................ )</div>
            </div>
          </div>
        </div>

        {/* FOOTER NOTICE FOR CONTINUOUS FORM */}
        <div style={{ 
          display: "flex", 
          justifyContent: "space-between", 
          fontSize: 7.5, 
          color: "#475569", 
          marginTop: 4, 
          borderTop: "1px dotted #94A3B8", 
          paddingTop: 3,
          boxSizing: "border-box" 
        }}>
          <div style={{ whiteSpace: "nowrap" }}>Dicetak: {new Date().toLocaleString("id-ID")} | System: KonveksiApps Production Core</div>
          <div style={{ whiteSpace: "nowrap" }}>Continuous Form 3-Ply Ready | {isNCR ? "1x Cetak Tembus Otomatis (Putih/Merah/Kuning)" : `Lembar: ${ply.label}`}</div>
        </div>
      </div>
    );
  };

  return (
    <div style={{ background: "#E2E8F0", minHeight: "100vh", padding: "18px 14px", display: "flex", flexDirection: "column", alignItems: "center" }}>
      {/* PRINT STYLES KHUSUS PRINTER DOT MATRIX & KERTAS CONTINUOUS FORM */}
      <style>{`
        @page {
          size: ${paperSize === "half" ? "241mm 140mm" : "241mm 279mm"};
          margin: 3mm 4mm 3mm 4mm;
        }
        @media print {
          html, body {
            background: #FFFFFF !important;
            margin: 0 !important;
            padding: 0 !important;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }
          body * {
            visibility: hidden;
          }
          .print-container, .print-container * {
            visibility: visible;
          }
          .print-container {
            position: absolute;
            left: 0;
            top: 0;
            width: 100% !important;
            max-width: 100% !important;
            margin: 0 !important;
            padding: 0 !important;
          }
          .no-print {
            display: none !important;
          }
          .dotmatrix-sheet {
            box-shadow: none !important;
            margin: 0 !important;
            padding: 4px 8px !important;
            border: 1px solid #000 !important;
            width: 100% !important;
            max-width: 100% !important;
            page-break-inside: avoid !important;
            break-inside: avoid !important;
            font-size: 9px !important;
            line-height: 1.18 !important;
            box-sizing: border-box !important;
            overflow: hidden !important;
          }
          .dotmatrix-sheet table {
            page-break-inside: avoid !important;
            break-inside: avoid !important;
            table-layout: fixed !important;
            width: 100% !important;
          }
        }
      `}</style>

      {/* TOP CONTROL BAR (NO PRINT) */}
      <div className="no-print" style={{ width: "100%", maxWidth: 820, marginBottom: 12, background: "white", padding: "12px 16px", borderRadius: 10, boxShadow: "0 4px 10px rgba(0,0,0,0.06)", display: "flex", flexDirection: "column", gap: 8 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            <button 
              onClick={() => router.back()}
              className="btn"
              style={{ background: "#F1F5F9", color: "#334155", display: "flex", alignItems: "center", gap: 6, fontWeight: 600, fontSize: 13 }}
            >
              <ArrowLeft size={16} /> Kembali ke Pemotongan Kain
            </button>
            {Number(pemotongan?.print_count) > 0 ? (
              <span style={{ fontSize: 11, fontWeight: 800, padding: "4px 10px", borderRadius: 999, background: "#ECFDF5", color: "#047857", border: "1px solid #A7F3D0" }}>
                ✓ Sudah Dicetak {pemotongan.print_count}×
                {pemotongan.last_printed_at
                  ? ` · Terakhir ${new Date(pemotongan.last_printed_at).toLocaleDateString("id-ID", { day: "2-digit", month: "short" })} ${String(new Date(pemotongan.last_printed_at).getHours()).padStart(2, "0")}:${String(new Date(pemotongan.last_printed_at).getMinutes()).padStart(2, "0")}`
                  : ""}
              </span>
            ) : (
              <span style={{ fontSize: 11, fontWeight: 800, padding: "4px 10px", borderRadius: 999, background: "#FFFBEB", color: "#B45309", border: "1px solid #FDE68A" }}>
                ● Belum Pernah Dicetak
              </span>
            )}
          </div>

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
              disabled={isPrintingRaw}
              className="btn btn-primary"
              style={{ display: "flex", alignItems: "center", gap: 8, padding: "8px 16px", fontWeight: 800, fontSize: 13, background: "#059669", borderColor: "#059669", boxShadow: "0 2px 8px rgba(5,150,105,0.25)", opacity: isPrintingRaw ? 0.7 : 1 }}
            >
              <Zap size={16} /> {isPrintingRaw ? "Mengirim ke LQ-310..." : "Cetak Langsung LQ-310 (RAW)"}
            </button>
            <button 
              onClick={() => {
                window.print();
                fetch("/api/print-log", {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({ docType: "po_potongan", id: pemotongan.id, method: "browser" }),
                })
                  .then((r) => r.json())
                  .then((log) => {
                    if (log?.ok) {
                      setPemotongan((prev: any) =>
                        prev
                          ? { ...prev, print_count: log.print_count, last_printed_at: log.last_printed_at, last_print_method: log.last_print_method }
                          : prev
                      );
                    }
                  })
                  .catch(() => {});
              }}
              className="btn"
              style={{ display: "flex", alignItems: "center", gap: 6, padding: "8px 14px", fontWeight: 700, fontSize: 12.5, background: "#1E293B", color: "#FFFFFF" }}
            >
              <Printer size={15} /> Cetak Browser
            </button>
          </div>
        </div>

        {/* PANEL EPSON LQ-310 DIRECT PRINT (PRINTER & KERTAS CONTINUOUS FORM) */}
        <div style={{ background: "#F8FAFC", border: "1px solid #CBD5E1", borderRadius: 8, padding: "8px 12px", display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 8 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            <span style={{ fontSize: 11, fontWeight: 800, color: "#0F172A" }}>🖨️ Printer LQ-310:</span>
            <select
              value={selectedPrinter}
              onChange={(e) => {
                setSelectedPrinter(e.target.value);
                loadPrinters(e.target.value);
              }}
              style={{ fontSize: 11.5, padding: "4px 8px", borderRadius: 6, border: "1px solid #CBD5E1", background: "#FFF", color: "#0F172A", fontWeight: 600 }}
            >
              <option value="">{detectedLq310 ? `Otomatis (${detectedLq310})` : "-- Belum ada printer LQ-310 terdeteksi --"}</option>
              {printers.map((p) => (
                <option key={p} value={p}>{p}</option>
              ))}
            </select>
            {printerStatus && (selectedPrinter || detectedLq310) && (
              <span
                title={printerStatus.statusText}
                style={{
                  fontSize: 10.5,
                  fontWeight: 700,
                  padding: "3px 8px",
                  borderRadius: 999,
                  background:
                    printerStatus.state === "idle"
                      ? "#DCFCE7"
                      : printerStatus.state === "disabled"
                      ? "#FEE2E2"
                      : "#FEF3C7",
                  color:
                    printerStatus.state === "idle"
                      ? "#166534"
                      : printerStatus.state === "disabled"
                      ? "#991B1B"
                      : "#92400E",
                }}
              >
                {printerStatus.state === "idle"
                  ? "● Siap Cetak"
                  : printerStatus.state === "disabled"
                  ? "● Ter-pause / Nonaktif"
                  : `● Mencetak (${printerStatus.pendingJobs} antrean)`}
              </span>
            )}
            <button
              onClick={() => loadPrinters(selectedPrinter || detectedLq310 || undefined)}
              title="Refresh daftar & status printer"
              style={{ display: "inline-flex", alignItems: "center", gap: 4, padding: "4px 8px", borderRadius: 6, border: "1px solid #CBD5E1", background: "#FFF", cursor: "pointer", fontSize: 11, color: "#334155", fontWeight: 600 }}
            >
              <RefreshCw size={12} /> Cek Ulang
            </button>
            <RemoteBridgeConfigButton onSaved={() => loadPrinters()} />
            <button
              onClick={handleResetQueue}
              disabled={isResettingQueue}
              title="Hapus semua antrean nyangkut dan aktifkan ulang printer di macOS"
              style={{ display: "inline-flex", alignItems: "center", gap: 4, padding: "4px 9px", borderRadius: 6, border: "1px solid #FDBA74", background: "#FFF7ED", cursor: "pointer", fontSize: 11, color: "#9A3412", fontWeight: 700, opacity: isResettingQueue ? 0.6 : 1 }}
            >
              🧹 {isResettingQueue ? "Membersihkan..." : "Bersihkan & Aktifkan"}
            </button>
            <button
              onClick={handleTestPrint}
              disabled={isTestingPrint}
              title="Kirim 1 baris tes cetak 'TEST LQ-310 OK' ke printer"
              style={{ display: "inline-flex", alignItems: "center", gap: 4, padding: "4px 9px", borderRadius: 6, border: "1px solid #93C5FD", background: "#EFF6FF", cursor: "pointer", fontSize: 11, color: "#1D4ED8", fontWeight: 700, opacity: isTestingPrint ? 0.6 : 1 }}
            >
              🧪 {isTestingPrint ? "Mengirim Tes..." : "Tes Cetak (LQ-310 OK)"}
            </button>
            {!detectedLq310 && (
              <button
                onClick={() => setShowSetupHelp((v) => !v)}
                style={{ padding: "4px 8px", borderRadius: 6, border: "1px solid #FDE68A", background: "#FFFBEB", color: "#92400E", fontSize: 11, fontWeight: 700, cursor: "pointer" }}
              >
                {showSetupHelp ? "Tutup Panduan" : "Cara Pasang LQ-310 di Mac"}
              </button>
            )}
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <span style={{ fontSize: 11, fontWeight: 700, color: "#475569" }}>Kertas CF:</span>
            <div style={{ display: "flex", background: "#E2E8F0", padding: 2, borderRadius: 6, gap: 2 }}>
              <button
                onClick={() => setPaperSize("half")}
                style={{
                  padding: "3px 8px",
                  borderRadius: 4,
                  border: "none",
                  fontSize: 10.5,
                  fontWeight: 800,
                  cursor: "pointer",
                  background: paperSize === "half" ? "#059669" : "transparent",
                  color: paperSize === "half" ? "#FFF" : "#475569"
                }}
              >
                9.5&quot; × 5.5&quot; (Bagi 2 / Potongan — Pas 1 Lembar)
              </button>
              <button
                onClick={() => setPaperSize("full")}
                style={{
                  padding: "3px 8px",
                  borderRadius: 4,
                  border: "none",
                  fontSize: 10.5,
                  fontWeight: 700,
                  cursor: "pointer",
                  background: paperSize === "full" ? "#059669" : "transparent",
                  color: paperSize === "full" ? "#FFF" : "#475569"
                }}
              >
                9.5&quot; × 11&quot; (Full)
              </button>
            </div>
          </div>
        </div>

        {/* KONTROL AUTO-SOBEK (TEAR-OFF) EPSON LQ-310 */}
        <div style={{ background: "#F0FDF4", border: "1px solid #BBF7D0", borderRadius: 8, padding: "7px 12px", display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 8 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
            <span style={{ fontSize: 11, fontWeight: 800, color: "#065F46" }}>✂️ Auto-Sobek (Maju ke Pisau):</span>
            <button
              onClick={() => updateTearOff(0)}
              style={{ padding: "3px 8px", borderRadius: 5, border: "1px solid #CBD5E1", background: tearOffMm === 0 ? "#0F172A" : "#FFF", color: tearOffMm === 0 ? "#FFF" : "#475569", fontSize: 10.5, fontWeight: 700, cursor: "pointer" }}
            >
              Off (0mm)
            </button>
            <button
              onClick={() => updateTearOff(28)}
              style={{ padding: "3px 8px", borderRadius: 5, border: "1px solid #6EE7B7", background: tearOffMm === 28 ? "#059669" : "#FFF", color: tearOffMm === 28 ? "#FFF" : "#065F46", fontSize: 10.5, fontWeight: 800, cursor: "pointer" }}
            >
              Pas Sobek (+28mm)
            </button>
            <div style={{ display: "inline-flex", alignItems: "center", gap: 4, background: "#FFF", border: "1px solid #CBD5E1", borderRadius: 6, padding: "2px 6px" }}>
              <button onClick={() => updateTearOff(tearOffMm - 2)} style={{ border: "none", background: "transparent", cursor: "pointer", fontWeight: 900, fontSize: 12, color: "#334155", padding: "0 4px" }}>−</button>
              <span style={{ fontSize: 11, fontWeight: 800, color: "#0F172A", minWidth: 44, textAlign: "center" }}>+{tearOffMm} mm</span>
              <button onClick={() => updateTearOff(tearOffMm + 2)} style={{ border: "none", background: "transparent", cursor: "pointer", fontWeight: 900, fontSize: 12, color: "#334155", padding: "0 4px" }}>+</button>
            </div>
          </div>
          {tearOffMm > 0 && (
            <label style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 11, fontWeight: 600, color: "#166534", cursor: "pointer" }}>
              <input
                type="checkbox"
                checked={pullBackBeforePrint}
                onChange={(e) => togglePullBack(e.target.checked)}
              />
              Tarik balik otomatis saat cetak berikutnya
            </label>
          )}
        </div>

        {printFeedback && (
          <div
            style={{
              background: printFeedback.type === "ok" ? "#ECFDF5" : "#FEF2F2",
              border: `1px solid ${printFeedback.type === "ok" ? "#6EE7B7" : "#FCA5A5"}`,
              color: printFeedback.type === "ok" ? "#065F46" : "#991B1B",
              borderRadius: 8,
              padding: "8px 12px",
              fontSize: 11.5,
              fontWeight: 600,
              display: "flex",
              alignItems: "center",
              gap: 8,
            }}
          >
            {printFeedback.type === "ok" ? <CheckCircle2 size={16} /> : <AlertCircle size={16} />}
            <span>{printFeedback.text}</span>
          </div>
        )}

        {showSetupHelp && (
          <div style={{ background: "#FFFBEB", border: "1px solid #FCD34D", borderRadius: 8, padding: "10px 12px", fontSize: 11, color: "#78350F", lineHeight: 1.5 }}>
            <strong>Panduan Cepat Pasang Epson LQ-310 di macOS (Mode RAW Cepat &amp; Tajam 3-Ply NCR):</strong>
            <ol style={{ margin: "4px 0 0 18px", padding: 0 }}>
              <li>Colokkan kabel USB printer <strong>Epson LQ-310</strong> ke Mac dan nyalakan printer.</li>
              <li>Buka Terminal, cek URI USB printer dengan perintah: <code style={{ background: "#FEF3C7", padding: "1px 4px", borderRadius: 4 }}>lpinfo -v | grep -i usb</code></li>
              <li>Tambahkan sebagai antrean RAW CUPS (tanpa driver rumit): <code style={{ background: "#FEF3C7", padding: "1px 4px", borderRadius: 4 }}>lpadmin -p Epson_LQ310 -E -v &quot;URI_USB_DARI_LANGKAH_2&quot;</code></li>
              <li>Klik tombol <strong>Cek Ulang</strong> di atas, pilih <strong>Epson_LQ310</strong>, lalu klik <strong>Cetak Langsung LQ-310 (RAW)</strong>.</li>
            </ol>
          </div>
        )}

        {rawPreviewText !== null && (
          <div style={{ background: "#0F172A", color: "#E2E8F0", borderRadius: 8, padding: 12, overflowX: "auto" }}>
            <div style={{ fontSize: 11, fontWeight: 700, color: "#38BDF8", marginBottom: 6 }}>
              Preview Layout RAW ESC/P2 Epson LQ-310 (96 Kolom / 12 CPI Elite — Kertas {paperSize === "half" ? '9.5" × 5.5" Bagi 2' : '9.5" × 11" Full'}):
            </div>
            <pre style={{ margin: 0, fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace", fontSize: 11, lineHeight: 1.35 }}>
              {rawPreviewText}
            </pre>
          </div>
        )}

        {/* EDUKASI CARA KERJA PRINTER DOT MATRIX & KERTAS NCR 3-PLY */}
        <div style={{ background: "#F0FDF4", border: "1px solid #BBF7D0", borderRadius: 8, padding: "8px 12px", display: "flex", alignItems: "flex-start", gap: 8 }}>
          <span style={{ fontSize: 16, lineHeight: 1 }}>💡</span>
          <div style={{ fontSize: 11, color: "#166534", lineHeight: 1.4 }}>
            <strong>Format Cetak Kertas Continuous Form NCR 3-Ply Telah Disesuaikan:</strong> Jarak kolom rincian ikat telah diperlebar (48%), format teks dirampingkan, serta jarak garis tanda tangan dipisahkan sehingga seluruh teks bersih dan tidak bertabrakan dengan garis tabel.
          </div>
        </div>

        {/* CONTROLS: DENSITY & MODE FORMAT */}
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 8, borderTop: "1px solid #E2E8F0", paddingTop: 8 }}>
          {/* DENSITY TOGGLE */}
          <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <span style={{ fontSize: 11, fontWeight: 700, color: "#475569", display: "flex", alignItems: "center", gap: 4 }}>
              <Zap size={14} color="#F59E0B" /> Kepadatan:
            </span>
            <div style={{ display: "flex", background: "#F1F5F9", padding: 2, borderRadius: 6, gap: 2 }}>
              <button
                onClick={() => setDensity("extra")}
                style={{
                  padding: "4px 8px",
                  borderRadius: 4,
                  border: "none",
                  fontSize: 10.5,
                  fontWeight: 800,
                  cursor: "pointer",
                  background: density === "extra" ? "#0F172A" : "transparent",
                  color: density === "extra" ? "white" : "#475569"
                }}
              >
                ⚡ Ekstra Padat (1 Lembar Pas)
              </button>
              <button
                onClick={() => setDensity("normal")}
                style={{
                  padding: "4px 8px",
                  borderRadius: 4,
                  border: "none",
                  fontSize: 10.5,
                  fontWeight: 700,
                  cursor: "pointer",
                  background: density === "normal" ? "#0F172A" : "transparent",
                  color: density === "normal" ? "white" : "#475569"
                }}
              >
                📄 Standar Padat
              </button>
            </div>
          </div>

          {/* PLY SELECTOR */}
          <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <span style={{ fontSize: 11, fontWeight: 700, color: "#475569", display: "flex", alignItems: "center", gap: 4 }}>
              <Layers size={14} /> Rangkap:
            </span>
            <div style={{ display: "flex", background: "#F1F5F9", padding: 2, borderRadius: 6, gap: 2, flexWrap: "wrap" }}>
              <button
                onClick={() => setActivePly("ncr")}
                style={{
                  padding: "4px 8px",
                  borderRadius: 4,
                  border: "none",
                  fontSize: 10.5,
                  fontWeight: 800,
                  cursor: "pointer",
                  background: activePly === "ncr" ? "#059669" : "transparent",
                  color: activePly === "ncr" ? "white" : "#475569"
                }}
              >
                ⭐ 3-Ply NCR (1x Tembus)
              </button>
              <button
                onClick={() => setActivePly("1")}
                style={{
                  padding: "4px 7px",
                  borderRadius: 4,
                  border: "none",
                  fontSize: 10.5,
                  fontWeight: 700,
                  cursor: "pointer",
                  background: activePly === "1" ? "#334155" : "transparent",
                  color: activePly === "1" ? "white" : "#64748B"
                }}
              >
                Putih
              </button>
              <button
                onClick={() => setActivePly("2")}
                style={{
                  padding: "4px 7px",
                  borderRadius: 4,
                  border: "none",
                  fontSize: 10.5,
                  fontWeight: 700,
                  cursor: "pointer",
                  background: activePly === "2" ? "#DC2626" : "transparent",
                  color: activePly === "2" ? "white" : "#64748B"
                }}
              >
                Merah
              </button>
              <button
                onClick={() => setActivePly("3")}
                style={{
                  padding: "4px 7px",
                  borderRadius: 4,
                  border: "none",
                  fontSize: 10.5,
                  fontWeight: 700,
                  cursor: "pointer",
                  background: activePly === "3" ? "#D97706" : "transparent",
                  color: activePly === "3" ? "white" : "#64748B"
                }}
              >
                Kuning
              </button>
              <button
                onClick={() => setActivePly("all")}
                style={{
                  padding: "4px 7px",
                  borderRadius: 4,
                  border: "none",
                  fontSize: 10.5,
                  fontWeight: 700,
                  cursor: "pointer",
                  background: activePly === "all" ? "#2563EB" : "transparent",
                  color: activePly === "all" ? "white" : "#64748B"
                }}
              >
                Semua HVS
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* PRINTABLE CONTAINER */}
      <div className="print-container" style={{ width: "100%", maxWidth: 820 }}>
        {activePly === "all" ? (
          <>
            {renderSinglePly("1", true)}
            {renderSinglePly("2", true)}
            {renderSinglePly("3", true)}
          </>
        ) : (
          renderSinglePly(activePly)
        )}
      </div>
    </div>
  );
}
