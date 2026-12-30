export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { execFile, execSync } from "child_process";
import fs from "fs";
import path from "path";
import os from "os";

const ESC = "\x1B";
const FF = "\x0C";
const CRLF = "\r\n";

// Konversi milimeter ke perintah feed Epson LQ-310 (ESC J = maju n/180", ESC j = mundur n/180")
function buildFeedMmCmd(mm: number, reverse = false): string {
  const safeMm = Math.max(0, Math.min(60, Number(mm) || 0));
  if (safeMm <= 0) return "";
  let units = Math.round((safeMm * 180) / 25.4);
  const cmdChar = reverse ? "j" : "J";
  let out = "";
  while (units > 0) {
    const chunk = Math.min(255, units);
    out += `${ESC}${cmdChar}${String.fromCharCode(chunk)}`;
    units -= chunk;
  }
  return out;
}

// Lebar cetak Epson LQ-310 pada kertas Continuous Form 9.5" (area cetak 8.0")
// Mode Pica 10 CPI (ESC P) = 80 karakter per baris -> HURUF BESAR, TEBAL, & SANGAT JELAS (ramah mata / orang tua)
const LINE_WIDTH = 80;

function cleanAscii(text: unknown): string {
  return String(text ?? "")
    .replace(/[✓✔]/g, "v")
    .replace(/[•·]/g, "-")
    .replace(/[–—]/g, "-")
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/[^\x20-\x7E]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function padR(str: string, width: number): string {
  const s = cleanAscii(str);
  if (s.length >= width) return s.slice(0, width);
  return s + " ".repeat(width - s.length);
}

function padL(str: string, width: number): string {
  const s = cleanAscii(str);
  if (s.length >= width) return s.slice(0, width);
  return " ".repeat(width - s.length) + s;
}

function centerText(str: string, width: number): string {
  const s = cleanAscii(str);
  if (s.length >= width) return s.slice(0, width);
  const left = Math.floor((width - s.length) / 2);
  return " ".repeat(left) + s + " ".repeat(width - s.length - left);
}

function wrapText(str: string, maxWidth: number): string[] {
  const cleaned = cleanAscii(str);
  if (!cleaned) return ["-"];
  const words = cleaned.split(" ");
  const lines: string[] = [];
  let current = "";
  for (const w of words) {
    if (!current) {
      if (w.length <= maxWidth) {
        current = w;
      } else {
        for (let i = 0; i < w.length; i += maxWidth) {
          lines.push(w.slice(i, i + maxWidth));
        }
      }
    } else if (current.length + 1 + w.length <= maxWidth) {
      current += " " + w;
    } else {
      lines.push(current);
      if (w.length <= maxWidth) {
        current = w;
      } else {
        for (let i = 0; i < w.length; i += maxWidth) {
          lines.push(w.slice(i, i + maxWidth));
        }
        current = "";
      }
    }
  }
  if (current) lines.push(current);
  return lines.length ? lines : ["-"];
}

function listCupsPrinters(): { printers: string[]; detectedLq310: string | null } {
  const printers: string[] = [];
  let detectedLq310: string | null = null;
  try {
    const output = execSync("lpstat -p", { encoding: "utf8" });
    for (const line of output.split("\n")) {
      const m = line.match(/^printer\s+([^\s]+)/i);
      if (m && m[1]) {
        printers.push(m[1]);
        if (!detectedLq310 && /epson|lq[\-_ ]?310|lq[\-_ ]?2190|lx[\-_ ]?310|dot[\-_ ]?matrix/i.test(m[1])) {
          detectedLq310 = m[1];
        }
      }
    }
  } catch { }
  return { printers, detectedLq310 };
}

function buildEscpPoPotongan(payload: {
  pemotongan: any;
  tukang: any;
  pengaturan: any;
  paperSize: "half" | "full";
  ply: "ncr" | "1" | "2" | "3";
  tearOffMm?: number;
  pullBackBeforePrint?: boolean;
  plainPreview?: boolean;
}): string {
  const { pemotongan, tukang, pengaturan, paperSize, ply, tearOffMm = 0, pullBackBeforePrint = false, plainPreview } = payload;
  const W = LINE_WIDTH;
  const BOLD_ON = plainPreview ? "" : `${ESC}E`;
  const BOLD_OFF = plainPreview ? "" : `${ESC}F`;
  const UL_ON = plainPreview ? "" : `${ESC}-1`;
  const UL_OFF = plainPreview ? "" : `${ESC}-0`;

  const lines: string[] = [];
  const hrDouble = "=".repeat(W);
  const hrSingle = "-".repeat(W);

  const noDokumen = `PO-POT-${String(pemotongan.id).padStart(4, "0")}`;
  const durasiHari =
    pemotongan.tanggal && pemotongan.target_selesai
      ? Math.max(
        1,
        Math.ceil(
          (new Date(pemotongan.target_selesai).getTime() - new Date(pemotongan.tanggal).getTime()) /
          (1000 * 60 * 60 * 24)
        )
      )
      : null;

  const namaUsaha = cleanAscii(pengaturan?.nama_usaha || "KONVEKSI APPS").toUpperCase();

  // HEADER RINGKAS & BESAR (80 kolom — 10 CPI Pica, huruf 20% lebih besar & spasi lega!)
  const titleRight = "SPK POTONG & SURAT JALAN";
  lines.push(`${BOLD_ON}${padR(namaUsaha, W - titleRight.length)}${titleRight}${BOLD_OFF}`);
  const metaTop = `NO: ${noDokumen}  |  Tgl: ${pemotongan.tanggal || "-"}  |  Target: ${pemotongan.target_selesai || "-"}${durasiHari ? ` (${durasiHari} Hr)` : ""}`;
  lines.push(`${BOLD_ON}${padR(metaTop, W)}${BOLD_OFF}`);
  lines.push(hrDouble);

  // INFO UTAMA (2 KOLOM LEGA: Kiri 42, Kanan 38 — huruf besar & mudah dibaca)
  const colL = 42;
  const colR = W - colL; // 38
  lines.push(
    `${BOLD_ON}${padR("Potong", 7)}: ${padR(`${cleanAscii(tukang?.nama || "-").toUpperCase()} [${cleanAscii(tukang?.kode || "-")}]`, colL - 9)}${padR("Kain", 8)}: ${padR(cleanAscii(pemotongan.nama_barang || "-"), colR - 10)}${BOLD_OFF}`
  );
  lines.push(
    `${padR("Model", 7)}: ${padR(cleanAscii(pemotongan.model || "-"), colL - 9)}${padR("Panjang", 8)}: ${padR(`${Number(pemotongan.meter_kain || 0).toFixed(2)} M (${(pemotongan.selectedRolls || []).length} Roll)`, colR - 10)}`
  );
  const warnaStr = cleanAscii(pemotongan.target_warna || pemotongan.warna || "-");
  const warnaWrapped = wrapText(`${warnaStr} (${pemotongan.pemakaian_cm || 0} cm/pcs)`, W - 9);
  warnaWrapped.forEach((wl, idx) => {
    lines.push(idx === 0 ? `Warna  : ${wl}` : `         ${wl}`);
  });
  lines.push(hrSingle);

  // SECTION [A] SPESIFIKASI TEKNIS — HANYA TAMPILKAN YANG BENAR-BENAR DIISI
  const pushSpec = (label: string, val: string) => {
    const wrapped = wrapText(val, W - 11);
    wrapped.forEach((line, idx) => {
      lines.push(idx === 0 ? `${padR(label, 9)}: ${line}` : `${" ".repeat(11)}${line}`);
    });
  };
  const specRows: [string, string][] = [];
  if (String(pemotongan.jenis_jahitan || "").trim()) specRows.push(["Jahitan", String(pemotongan.jenis_jahitan).trim()]);
  if (String(pemotongan.target_warna || pemotongan.warna || "").trim()) specRows.push(["Warna", String(pemotongan.target_warna || pemotongan.warna).trim()]);
  if (String(pemotongan.tipe_benang || "").trim()) specRows.push(["Benang", String(pemotongan.tipe_benang).trim()]);
  if (String(pemotongan.tipe_resleting || "").trim()) specRows.push(["Resleting", String(pemotongan.tipe_resleting).trim()]);
  if (String(pemotongan.catatan_jahitan || "").trim()) specRows.push(["Catatan", String(pemotongan.catatan_jahitan).trim()]);

  if (specRows.length > 0) {
    lines.push(`${BOLD_ON}[A] SPESIFIKASI JAHITAN & AKSESORIS${BOLD_OFF}`);
    specRows.forEach(([lbl, val]) => pushSpec(lbl, val));
    lines.push(hrSingle);
  }

  // SECTION [B] RINCIAN TARGET POTONGAN — IKAT PER ROLL (TIKEL) ATAU PER SIZE
  const rollRows: any[] = Array.isArray(pemotongan.roll_breakdown) ? pemotongan.roll_breakdown : [];
  if (rollRows.length > 0) {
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
    const totalMeter = Math.round(rollRows.reduce((s, r) => s + (Number(r.meter) || 0), 0) * 100) / 100;
    const totalPcsRoll = rollRows.reduce((s, r) => s + (Number(r.total_pcs) || 0), 0) || Number(pemotongan.total_pcs) || 0;
    const sizeTotals: Record<string, number> = {};
    activeSizes.forEach((sz) => {
      sizeTotals[sz] = rollRows.reduce((s, r) => s + (Number(r.sizes?.[sz]) || 0), 0);
    });

    const totalBadge = `TOTAL: ${totalRoll} IKAT / ${totalPcsRoll} PCS`;
    lines.push(`${BOLD_ON}${padR("[B] IKAT PER ROLL / TIKEL (1 ROLL = 1 IKAT)", W - totalBadge.length)}${totalBadge}${BOLD_OFF}`);

    // Lebar 80: NO(2)|ROLL(6)|TIKEL(7)|PCS(5) = 23 char; sisa 57 char dibagi activeSizes
    const szW = activeSizes.length > 0 ? Math.min(10, Math.max(4, Math.floor(57 / activeSizes.length) - 1)) : 6;
    const fmtSzHead = (sz: string) => {
      const up = cleanAscii(sz).toUpperCase();
      return szW <= 4 && up === "XXXL" ? "3XL" : up;
    };
    const headerSizes = activeSizes.map((sz) => `|${padL(fmtSzHead(sz), szW)}`).join("");
    lines.push(
      `${BOLD_ON}${padL("NO", 2)}|${padL("ROLL", 6)}|${centerText("TIKEL", 7)}|${padL("PCS", 5)}${headerSizes}${BOLD_OFF}`
    );
    lines.push(hrSingle);

    rollRows.forEach((r, idx) => {
      const meterStr = Number(r.meter) > 0 ? `${r.meter}m` : "-";
      const tikelStr = r.tikel ? (r.pcs_per_tikel ? `${r.tikel}x${r.pcs_per_tikel}` : `${r.tikel}`) : "-";
      const pcsStr = String(r.total_pcs || 0);
      const szCells = activeSizes
        .map((sz) => {
          const val = Number(r.sizes?.[sz]) || 0;
          return `|${padL(val > 0 ? String(val) : "-", szW)}`;
        })
        .join("");
      lines.push(
        `${padL(String(idx + 1), 2)}|${padL(meterStr, 6)}|${centerText(tikelStr, 7)}|${BOLD_ON}${padL(pcsStr, 5)}${BOLD_OFF}${szCells}`
      );
    });
    lines.push(hrSingle);
    const totalSzCells = activeSizes.map((sz) => `|${padL(String(sizeTotals[sz] || 0), szW)}`).join("");
    lines.push(
      `${BOLD_ON}${padR("TT", 2)}|${padL(`${totalMeter}m`, 6)}|${centerText(`${totalRoll} IKT`, 7)}|${padL(String(totalPcsRoll), 5)}${totalSzCells}${BOLD_OFF}`
    );
    lines.push(hrSingle);
  } else {
    const totalBadge = `TOTAL: ${pemotongan.total_pcs || 0} PCS`;
    lines.push(`${BOLD_ON}${padR("[B] TARGET POTONGAN (SIZE)", W - totalBadge.length)}${totalBadge}${BOLD_OFF}`);
    // Lebar 80: NO(2) + 3 + UKURAN(9) + 3 + TARGET(10) + 3 + RINCIAN IKAT(40) + 3 + QC(7) = 80
    lines.push(
      `${BOLD_ON}${padL("NO", 2)} | ${padR("UKURAN", 9)} | ${padL("TARGET", 10)} | ${padR("RINCIAN IKAT / BUNDLE", 40)} | ${padR("QC", 7)}${BOLD_OFF}`
    );
    lines.push(hrSingle);

    const sizes = Array.isArray(pemotongan.sizeBreakdown) ? pemotongan.sizeBreakdown : [];
    const perBundle = Number(pemotongan.isi_per_bundle) || 20;
    sizes.forEach((s: any, idx: number) => {
      const qty = Number(s.jumlah) || 0;
      const customIkat = Number(s.jumlah_ikat || 0);
      const fullBundles = Math.floor(qty / perBundle);
      const remainder = qty % perBundle;
      let bundleText = "-";
      if (qty > 0) {
        if (customIkat > 0) {
          bundleText =
            qty % customIkat === 0
              ? `${customIkat} Ikat (@${qty / customIkat} pcs)`
              : `${customIkat} Ikat (Total ${qty} pcs)`;
        } else if (remainder === 0) bundleText = `${fullBundles} Ikat (@${perBundle} pcs)`;
        else if (fullBundles === 0) bundleText = `1 Ikat (@${remainder} pcs)`;
        else bundleText = `${fullBundles} Ikat (@${perBundle}) + 1 Ikat (@${remainder})`;
      }
      const sizeUpper = cleanAscii(s.size).toUpperCase();
      lines.push(
        `${padL(String(idx + 1), 2)} | ${BOLD_ON}${padR(`SIZE ${sizeUpper}`, 9)}${BOLD_OFF} | ${BOLD_ON}${padL(`${qty} pcs`, 10)}${BOLD_OFF} | ${padR(bundleText, 40)} | [ ] OK`
      );
    });
    lines.push(hrSingle);
    lines.push(
      `${BOLD_ON}${padR(`TOTAL POTONGAN : ${pemotongan.total_pcs || 0} PCS`, 34)}  (Siap transfer ke Jahit / CMT)${BOLD_OFF}`
    );
    lines.push(hrSingle);
  }

  // SECTION [C] BAHAN PENDUKUNG & AKSESORIS (RINGKAS & JELAS)
  lines.push(`${BOLD_ON}[C] BAHAN PENDUKUNG & AKSESORIS${BOLD_OFF}`);
  const items = Array.isArray(pemotongan.item_pendukung_used) ? pemotongan.item_pendukung_used : [];
  if (items.length > 0) {
    items.forEach((it: any, idx: number) => {
      const isCmt = it.sumber === "cmt";
      const srcTag = isCmt ? " [Dari CMT]" : it.sumber === "beli_order" ? " [Beli]" : "";
      const qtyStr = Number(it.qty) > 0 ? `${it.qty} ${cleanAscii(it.satuan || "Pcs")}` : (isCmt ? "Dari CMT" : "-");
      const rightCheck = isCmt ? "Info CMT" : "[ ] OK";
      lines.push(
        ` ${idx + 1}. ${padR(`${cleanAscii(it.nama_item || "-")}${srcTag}`, 44)} : ${BOLD_ON}${padL(qtyStr, 13)}${BOLD_OFF}  ${rightCheck}`
      );
    });
  } else {
    lines.push(" - Tidak ada item pendukung tambahan.");
  }
  lines.push(hrSingle);

  // CATATAN PERNYATAAN SERAH TERIMA (DARI PENGATURAN)
  const catatanSjPot = String(
    pengaturan?.catatan_surat_jalan ||
      "Barang/kain & bahan pendukung di atas telah diperiksa dan diserahkan dalam kondisi lengkap dan tepat jumlah."
  ).trim();
  if (catatanSjPot) {
    catatanSjPot.split(/\r?\n/).forEach((para) => {
      const cleanPara = cleanAscii(para).trim();
      if (!cleanPara) return;
      wrapText(cleanPara, W - 2).forEach((ln) => {
        lines.push(centerText(ln, W));
      });
    });
  }

  // TANDA TANGAN 4 PIHAK (GUDANG, SUPIR, TUKANG JAHIT, ADMIN — 4 x 20 = 80 KOLOM PAS!)
  const colW = 20;
  const supirLabel = pemotongan.supir_nama
    ? `( ${cleanAscii(pemotongan.supir_nama).toUpperCase().slice(0, 14)} )`
    : "( .............. )";
  lines.push(
    `${BOLD_ON}${centerText("DISERAHKAN", colW)}${centerText("SUPIR / PENGANTAR", colW)}${centerText("TUKANG JAHIT", colW)}${centerText("DIKETAHUI", colW)}${BOLD_OFF}`
  );
  lines.push("");
  lines.push("");
  if (paperSize === "full") lines.push("");
  lines.push(
    `${centerText("( .............. )", colW)}${BOLD_ON}${centerText(supirLabel, colW)}${BOLD_OFF}${centerText("( .............. )", colW)}${centerText("( .............. )", colW)}`
  );
  lines.push(hrSingle);

  // FOOTER & LEGEND 3-PLY NCR (1 BARIS RAPI)
  const c1 = ply === "1" ? "v" : " ";
  const c2 = ply === "2" ? "v" : " ";
  const c3 = ply === "3" ? "v" : " ";
  const nowPot = new Date();
  const dtPot = `${String(nowPot.getDate()).padStart(2, "0")}/${String(nowPot.getMonth() + 1).padStart(2, "0")}/${nowPot.getFullYear()} ${String(nowPot.getHours()).padStart(2, "0")}:${String(nowPot.getMinutes()).padStart(2, "0")}`;
  const plyLegend = `3-Ply:(${c1})Putih:Kantor (${c2})Merah:Jahit/CMT (${c3})Kuning:Gudang`;
  lines.push(`${padR(plyLegend, W - dtPot.length - 1)} ${dtPot}`);

  if (plainPreview) {
    return lines.join("\n");
  }

  // ESC/P2 RAW COMMANDS KHUSUS EPSON LQ-310 (24-PIN DOT MATRIX — RAMAH MATA / ORANG TUA)
  // ESC @     : Reset printer
  // ESC O     : Matikan skip-over-perforation agar tidak melompat ke halaman 2
  // ESC x 1   : Letter Quality (LQ) -> hasil cetak hitam pekat, halus, & sangat jelas dibaca
  // ESC P     : 10 CPI (Pica, 80 kolom) -> huruf 20% lebih besar dan lebar daripada 12 CPI
  // ESC 3 n   : Line spacing lega (hingga 29/180" ≈ 6.2 LPI) agar baris tidak saling menempel
  // ESC C m   : Kunci panjang halaman tepat 5.5" (990/180") atau 11" (1980/180") pas di garis potong
  const targetUnits180 = paperSize === "half" ? 990 : 1980;
  const safeContentUnits = paperSize === "half" ? 915 : 1840;
  const totalLines = lines.length;
  const maxStep = paperSize === "half" ? 29 : 30; // ~6.2 LPI (sangat lega & nyaman dibaca!)
  const minStep = 20;
  const step180 = Math.max(minStep, Math.min(maxStep, Math.floor(safeContentUnits / Math.max(1, totalLines))));
  const pageLengthLines = Math.max(totalLines + 1, Math.min(127, Math.round(targetUnits180 / step180)));

  const lineSpacingCmd = `${ESC}3${String.fromCharCode(step180)}`;
  const pageLengthCmd = `${ESC}C${String.fromCharCode(pageLengthLines)}`;

  const pullBackCmd = pullBackBeforePrint && tearOffMm > 0 ? buildFeedMmCmd(tearOffMm, true) : "";
  const tearOffCmd = tearOffMm > 0 ? buildFeedMmCmd(tearOffMm, false) : "";
  const initSeq = `${ESC}@${pullBackCmd}${ESC}O${ESC}x\x01${ESC}P${lineSpacingCmd}${pageLengthCmd}`;
  return initSeq + lines.join(CRLF) + FF + tearOffCmd;
}

function buildEscpSpkJahit(payload: {
  po: any;
  vendor: any;
  pemotongan: any;
  pengaturan: any;
  supirNama?: string;
  paperSize: "half" | "full";
  ply: "ncr" | "1" | "2" | "3";
  tearOffMm?: number;
  pullBackBeforePrint?: boolean;
  plainPreview?: boolean;
}): string {
  const { po, vendor, pemotongan, pengaturan, supirNama, paperSize, ply, tearOffMm = 0, pullBackBeforePrint = false, plainPreview } = payload;
  const W = LINE_WIDTH; // 80 kolom (10 CPI Pica — besar, tebal, ramah mata)
  const BOLD_ON = plainPreview ? "" : `${ESC}E`;
  const BOLD_OFF = plainPreview ? "" : `${ESC}F`;

  const lines: string[] = [];
  const hrDouble = "=".repeat(W);
  const hrSingle = "-".repeat(W);

  const totalPcs = (po.sizeBreakdown || []).reduce((sum: number, b: any) => sum + (Number(b.jumlah) || 0), 0);
  const tglTerbit = po.tanggalTerbit ? new Date(po.tanggalTerbit).toLocaleDateString("id-ID") : "-";
  const targetRaw = po.target_selesai || pemotongan?.target_selesai || null;
  const targetStr = targetRaw ? new Date(targetRaw).toLocaleDateString("id-ID") : "-";
  const durasiHari =
    po.tanggalTerbit && targetRaw
      ? Math.max(1, Math.ceil((new Date(targetRaw).getTime() - new Date(po.tanggalTerbit).getTime()) / (1000 * 60 * 60 * 24)))
      : null;

  const namaUsaha = cleanAscii(pengaturan?.nama_usaha || "KONVEKSI APPS").toUpperCase();
  const titleRight = "SPK JAHIT & PURCHASE ORDER (PO)";
  lines.push(`${BOLD_ON}${padR(namaUsaha, W - titleRight.length)}${titleRight}${BOLD_OFF}`);
  const metaTop = `NO PO: ${cleanAscii(po.noPo || "-")}  |  Tgl: ${tglTerbit}  |  Target: ${targetStr}${durasiHari ? ` (${durasiHari} Hr)` : ""}`;
  lines.push(`${BOLD_ON}${padR(metaTop, W)}${BOLD_OFF}`);
  lines.push(hrDouble);

  // INFO UTAMA 2 KOLOM (42 + 38 = 80)
  const colL = 42;
  const colR = W - colL;
  const vendorLabel = `${cleanAscii(vendor?.nama || "-")}${vendor?.kodeVendor ? ` [${cleanAscii(vendor.kodeVendor)}]` : ""}`;
  const tukangPotLabel = pemotongan?.tukang_potong_nama
    ? ` | Potong: ${cleanAscii(pemotongan.tukang_potong_nama).toUpperCase()}${pemotongan.tukang_potong_kode ? ` [${cleanAscii(pemotongan.tukang_potong_kode)}]` : ""}`
    : "";
  const asalLot = pemotongan
    ? `PO-POT-${String(pemotongan.id).padStart(4, "0")} (${cleanAscii(pemotongan.nama_barang || "Kain")})${tukangPotLabel}`
    : "Pemotongan Kain";

  lines.push(
    `${BOLD_ON}${padR("Vendor", 7)}: ${padR(vendorLabel, colL - 9)}${padR("Order", 7)}: ${padR(`${totalPcs} PCS`, colR - 9)}${BOLD_OFF}`
  );
  lines.push(
    `${padR("Model", 7)}: ${padR(cleanAscii(po.model || "-"), colL - 9)}${padR("Telp", 7)}: ${padR(cleanAscii(vendor?.telepon || vendor?.kontak || "-"), colR - 9)}`
  );
  const lotWrapped = wrapText(asalLot, W - 9);
  lotWrapped.forEach((ll, idx) => {
    lines.push(idx === 0 ? `Lot    : ${ll}` : `         ${ll}`);
  });
  const poWarnaStr = cleanAscii(po.warna || pemotongan?.target_warna || "").trim();
  if (poWarnaStr) {
    const warnaWrapped = wrapText(poWarnaStr, W - 9);
    warnaWrapped.forEach((wl, idx) => {
      lines.push(idx === 0 ? `Warna  : ${wl}` : `         ${wl}`);
    });
  }
  lines.push(hrSingle);

  // [A] SPESIFIKASI TEKNIS — TAMPILKAN RINCIAN WARNA & SPESIFIKASI YANG DIISI
  const pushSpec = (label: string, val: string) => {
    const wrapped = wrapText(val, W - 11);
    wrapped.forEach((line, idx) => {
      lines.push(idx === 0 ? `${padR(label, 9)}: ${line}` : `${" ".repeat(11)}${line}`);
    });
  };
  const poSpecRows: [string, string][] = [];
  const jh = String(po.jenis_jahitan || pemotongan?.jenis_jahitan || "").trim();
  const bn = String(po.tipe_benang || pemotongan?.tipe_benang || "").trim();
  const rs = String(po.tipe_resleting || pemotongan?.tipe_resleting || "").trim();
  const rawPoCatatan = String(po.catatan || pemotongan?.catatan_jahitan || "").trim();
  const warnaBreak = Array.isArray(po.warna_breakdown) && po.warna_breakdown.length > 0
    ? po.warna_breakdown.map((w: any) => `${cleanAscii(w.warna)}: ${Number(w.jumlah || 0)} pcs`).join(" | ")
    : "";
  if (jh) poSpecRows.push(["Jahitan", jh]);
  if (warnaBreak) {
    poSpecRows.push(["Rincian", `${warnaBreak} (Target Washing)`]);
  } else if (poWarnaStr) {
    poSpecRows.push(["Warna", `${poWarnaStr} (Target Washing)`]);
  }
  if (bn) poSpecRows.push(["Benang", bn]);
  if (rs) poSpecRows.push(["Resleting", rs]);
  if (rawPoCatatan && !/^Jahitan:\s*.+\|\s*Benang:/i.test(rawPoCatatan)) {
    poSpecRows.push(["Catatan", rawPoCatatan]);
  }
  if (poSpecRows.length > 0) {
    lines.push(`${BOLD_ON}[A] SPESIFIKASI JAHITAN & TARGET WARNA${BOLD_OFF}`);
    poSpecRows.forEach(([lbl, val]) => pushSpec(lbl, val));
    lines.push(hrSingle);
  }

  // [B] RINCIAN POTONGAN & TARGET JAHIT — IKAT PER ROLL (TIKEL) JIKA SESUAI PEMOTONGAN
  const rollRowsPo: any[] = Array.isArray(pemotongan?.roll_breakdown) ? pemotongan.roll_breakdown : [];
  const rollTotalPcsPo = rollRowsPo.reduce((s, r) => s + (Number(r.total_pcs) || 0), 0);
  const isFullRollMatchPo =
    rollRowsPo.length > 0 &&
    (totalPcs === rollTotalPcsPo || totalPcs === Number(pemotongan?.total_pcs || 0));

  if (isFullRollMatchPo) {
    const STD_ORDER = ["XS", "S", "M", "L", "XL", "2L", "XXL", "3L", "XXXL", "3XL", "4L", "4XL", "5L", "5XL"];
    const sizeSet = new Set<string>();
    rollRowsPo.forEach((r) => {
      Object.entries(r.sizes || {}).forEach(([sz, v]) => {
        if (Number(v) > 0) sizeSet.add(sz);
      });
    });
    if (sizeSet.size === 0) {
      Object.entries(pemotongan?.seri_per_tikel || {}).forEach(([sz, v]) => {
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
    const totalRoll = rollRowsPo.length;
    const totalMeter = Math.round(rollRowsPo.reduce((s, r) => s + (Number(r.meter) || 0), 0) * 100) / 100;
    const sizeTotals: Record<string, number> = {};
    activeSizes.forEach((sz) => {
      sizeTotals[sz] = rollRowsPo.reduce((s, r) => s + (Number(r.sizes?.[sz]) || 0), 0);
    });

    const totalBadge = `TOTAL: ${totalRoll} IKAT / ${totalPcs} PCS`;
    lines.push(`${BOLD_ON}${padR("[B] IKAT PER ROLL / TIKEL (1 ROLL = 1 IKAT)", W - totalBadge.length)}${totalBadge}${BOLD_OFF}`);

    const szW = activeSizes.length > 0 ? Math.min(10, Math.max(4, Math.floor(57 / activeSizes.length) - 1)) : 6;
    const fmtSzHead = (sz: string) => {
      const up = cleanAscii(sz).toUpperCase();
      return szW <= 4 && up === "XXXL" ? "3XL" : up;
    };
    const headerSizes = activeSizes.map((sz) => `|${padL(fmtSzHead(sz), szW)}`).join("");
    lines.push(
      `${BOLD_ON}${padL("NO", 2)}|${padL("ROLL", 6)}|${centerText("TIKEL", 7)}|${padL("PCS", 5)}${headerSizes}${BOLD_OFF}`
    );
    lines.push(hrSingle);

    rollRowsPo.forEach((r, idx) => {
      const meterStr = Number(r.meter) > 0 ? `${r.meter}m` : "-";
      const tikelStr = r.tikel ? (r.pcs_per_tikel ? `${r.tikel}x${r.pcs_per_tikel}` : `${r.tikel}`) : "-";
      const pcsStr = String(r.total_pcs || 0);
      const szCells = activeSizes
        .map((sz) => {
          const val = Number(r.sizes?.[sz]) || 0;
          return `|${padL(val > 0 ? String(val) : "-", szW)}`;
        })
        .join("");
      lines.push(
        `${padL(String(idx + 1), 2)}|${padL(meterStr, 6)}|${centerText(tikelStr, 7)}|${BOLD_ON}${padL(pcsStr, 5)}${BOLD_OFF}${szCells}`
      );
    });
    lines.push(hrSingle);
    const totalSzCells = activeSizes.map((sz) => `|${padL(String(sizeTotals[sz] || 0), szW)}`).join("");
    lines.push(
      `${BOLD_ON}${padR("TT", 2)}|${padL(`${totalMeter}m`, 6)}|${centerText(`${totalRoll} IKT`, 7)}|${padL(String(totalPcs), 5)}${totalSzCells}${BOLD_OFF}`
    );
    lines.push(hrSingle);
  } else {
    const totalBadge = `TOTAL: ${totalPcs} PCS`;
    lines.push(`${BOLD_ON}${padR("[B] TARGET JAHIT (SIZE BREAKDOWN)", W - totalBadge.length)}${totalBadge}${BOLD_OFF}`);
    lines.push(
      `${BOLD_ON}${padL("NO", 2)} | ${padR("UKURAN", 9)} | ${padL("JUMLAH", 10)} | ${padR("RINCIAN IKAT / BUNDLE", 40)} | ${padR("CHECK", 7)}${BOLD_OFF}`
    );
    lines.push(hrSingle);

    const perBundle = Number(pemotongan?.isi_per_bundle) || 20;
    (po.sizeBreakdown || []).forEach((s: any, idx: number) => {
      const qty = Number(s.jumlah) || 0;
      const matchedPotSize = (pemotongan?.sizeBreakdown || []).find((ps: any) => String(ps.size) === String(s.size));
      const customIkat = Number(s.jumlah_ikat || (matchedPotSize && Number(matchedPotSize.jumlah) === qty ? matchedPotSize.jumlah_ikat : 0) || 0);
      const fullBundles = Math.floor(qty / perBundle);
      const remainder = qty % perBundle;
      let bundleText = "-";
      if (qty > 0) {
        if (customIkat > 0) {
          bundleText =
            qty % customIkat === 0
              ? `${customIkat} Ikat (@${qty / customIkat} pcs)`
              : `${customIkat} Ikat (Total ${qty} pcs)`;
        } else if (remainder === 0) bundleText = `${fullBundles} Ikat (@${perBundle} pcs)`;
        else if (fullBundles === 0) bundleText = `1 Ikat (@${remainder} pcs)`;
        else bundleText = `${fullBundles} Ikat (@${perBundle}) + 1 Ikat (@${remainder})`;
      }
      const sizeUpper = cleanAscii(s.size).toUpperCase();
      lines.push(
        `${padL(String(idx + 1), 2)} | ${BOLD_ON}${padR(`SIZE ${sizeUpper}`, 9)}${BOLD_OFF} | ${BOLD_ON}${padL(`${qty} pcs`, 10)}${BOLD_OFF} | ${padR(bundleText, 40)} | [ ] OK`
      );
    });
    lines.push(hrSingle);
    lines.push(
      `${BOLD_ON}${padR(`TOTAL KESELURUHAN : ${totalPcs} PCS`, 34)}  (Siap rakit / jahit Vendor CMT)${BOLD_OFF}`
    );
    lines.push(hrSingle);
  }

  // [C] BAHAN PENDUKUNG & AKSESORIS (Proporsional sesuai porsi PO)
  lines.push(`${BOLD_ON}[C] BAHAN PENDUKUNG & AKSESORIS KELUAR${BOLD_OFF}`);
  const items = (() => {
    if (Array.isArray(po.item_pendukung_used) && po.item_pendukung_used.length > 0) return po.item_pendukung_used;
    const src = Array.isArray(pemotongan?.item_pendukung_used) ? pemotongan.item_pendukung_used : [];
    const pTotal = Number(pemotongan?.total_pcs) || 0;
    if (pTotal > 0 && totalPcs > 0 && totalPcs < pTotal) {
      return src.map((it: any) => {
        const origQty = Number(it.qty) || 0;
        const isPerPcs = /^(pcs|pc|biji|buah|set|pasang)$/i.test(String(it.satuan || "").trim());
        const scaledQty = isPerPcs && origQty === pTotal
          ? totalPcs
          : Math.max(origQty > 0 ? 1 : 0, Math.round((origQty * totalPcs) / pTotal));
        return { ...it, qty: scaledQty };
      });
    }
    return src;
  })();
  if (items.length > 0) {
    items.forEach((it: any, idx: number) => {
      const isCmt = it.sumber === "cmt";
      const srcTag = isCmt ? " [Dari CMT]" : it.sumber === "beli_order" ? " [Beli]" : "";
      const qtyStr = Number(it.qty) > 0 ? `${it.qty} ${cleanAscii(it.satuan || "Pcs")}` : (isCmt ? "Dari CMT" : "-");
      const rightCheck = isCmt ? "Info CMT" : "[ ] OK";
      lines.push(
        ` ${idx + 1}. ${padR(`${cleanAscii(it.nama_item || "-")}${srcTag}`, 44)} : ${BOLD_ON}${padL(qtyStr, 13)}${BOLD_OFF}  ${rightCheck}`
      );
    });
  } else {
    lines.push(" - Sesuai stok gudang / mandiri vendor.");
  }
  lines.push(hrSingle);

  // CATATAN PERNYATAAN SERAH TERIMA (DARI PENGATURAN)
  const catatanSjPo = String(
    pengaturan?.catatan_surat_jalan ||
      "Potongan kain & bahan pendukung di atas telah diperiksa dan diserahkan dalam kondisi lengkap dan tepat jumlah."
  ).trim();
  if (catatanSjPo) {
    catatanSjPo.split(/\r?\n/).forEach((para) => {
      const cleanPara = cleanAscii(para).trim();
      if (!cleanPara) return;
      wrapText(cleanPara, W - 2).forEach((ln) => {
        lines.push(centerText(ln, W));
      });
    });
  }

  // TANDA TANGAN 4 PIHAK (GUDANG, SUPIR PENGANTAR, CMT JAHIT, ADMIN — 4 x 20 = 80 KOLOM PAS!)
  const colW = 20;
  const resolvedSupir = cleanAscii(supirNama || po.supir_nama || pemotongan?.supir_nama || "");
  const supirLabel = resolvedSupir ? `( ${resolvedSupir.toUpperCase().slice(0, 14)} )` : "( .............. )";
  const cmtLabel = vendor?.nama ? `( ${cleanAscii(vendor.nama).toUpperCase().slice(0, 14)} )` : "( .............. )";

  lines.push(
    `${BOLD_ON}${centerText("DISERAHKAN", colW)}${centerText("SUPIR / PENGANTAR", colW)}${centerText("DITERIMA / CMT", colW)}${centerText("DIKETAHUI", colW)}${BOLD_OFF}`
  );
  lines.push("");
  lines.push("");
  if (paperSize === "full") lines.push("");
  lines.push(
    `${centerText("( .............. )", colW)}${BOLD_ON}${centerText(supirLabel, colW)}${centerText(cmtLabel, colW)}${BOLD_OFF}${centerText("( .............. )", colW)}`
  );
  lines.push(hrSingle);

  // FOOTER & LEGEND 3-PLY NCR
  const c1 = ply === "1" ? "v" : " ";
  const c2 = ply === "2" ? "v" : " ";
  const c3 = ply === "3" ? "v" : " ";
  const nowPo = new Date();
  const dtPo = `${String(nowPo.getDate()).padStart(2, "0")}/${String(nowPo.getMonth() + 1).padStart(2, "0")}/${nowPo.getFullYear()} ${String(nowPo.getHours()).padStart(2, "0")}:${String(nowPo.getMinutes()).padStart(2, "0")}`;
  const plyLegend = `3-Ply:(${c1})Putih:Kantor (${c2})Merah:CMT/Jahit (${c3})Kuning:Gudang`;
  lines.push(`${padR(plyLegend, W - dtPo.length - 1)} ${dtPo}`);

  if (plainPreview) {
    return lines.join("\n");
  }

  const targetUnits180 = paperSize === "half" ? 990 : 1980;
  const safeContentUnits = paperSize === "half" ? 915 : 1840;
  const totalLines = lines.length;
  const maxStep = paperSize === "half" ? 29 : 30;
  const minStep = 20;
  const step180 = Math.max(minStep, Math.min(maxStep, Math.floor(safeContentUnits / Math.max(1, totalLines))));
  const pageLengthLines = Math.max(totalLines + 1, Math.min(127, Math.round(targetUnits180 / step180)));

  const lineSpacingCmd = `${ESC}3${String.fromCharCode(step180)}`;
  const pageLengthCmd = `${ESC}C${String.fromCharCode(pageLengthLines)}`;

  const pullBackCmd = pullBackBeforePrint && tearOffMm > 0 ? buildFeedMmCmd(tearOffMm, true) : "";
  const tearOffCmd = tearOffMm > 0 ? buildFeedMmCmd(tearOffMm, false) : "";
  const initSeq = `${ESC}@${pullBackCmd}${ESC}O${ESC}x\x01${ESC}P${lineSpacingCmd}${pageLengthCmd}`;
  return initSeq + lines.join(CRLF) + FF + tearOffCmd;
}

function buildEscpCeklistKain(payload: {
  kainList: any[];
  pengaturan: any;
  sizes?: string[];
  tukangNama?: string;
  cmtNama?: string;
  modelNama?: string;
  tanggalBeli?: string;
  noPotong?: string;
  paperSize: "half" | "full";
  tearOffMm?: number;
  pullBackBeforePrint?: boolean;
  plainPreview?: boolean;
}): string {
  const {
    kainList,
    pengaturan,
    sizes = ["XS", "S", "M", "L", "XL", "XXL", "3XL", "4L", "5L"],
    tukangNama = "",
    cmtNama = "",
    modelNama = "",
    tanggalBeli = "",
    noPotong = "",
    paperSize,
    tearOffMm = 0,
    pullBackBeforePrint = false,
    plainPreview,
  } = payload;

  // Format Spreadsheet (NO | CEK | ROLL | TIKEL | PCS | SIZE: XS..5L)
  // Mode 12 CPI Elite (ESC M) = 96 kolom pada Continuous Form 9.5" -> kotak tulis tangan lega & tajam (LQ)
  const W = 96;
  const BOLD_ON = plainPreview ? "" : `${ESC}E`;
  const BOLD_OFF = plainPreview ? "" : `${ESC}F`;

  const lines: string[] = [];
  const hrDouble = "=".repeat(W);
  const hrSingle = "-".repeat(W);

  const activeKains = (Array.isArray(kainList) ? kainList : []).filter(
    (k: any) => (Array.isArray(k.rolls) && k.rolls.length > 0) || Number(k.stok_meter) > 0
  );

  // Gabungkan semua roll TERSEDIA (belum terpakai) dari kain terpilih
  const allRolls: { kain: string; meter: number }[] = [];
  activeKains.forEach((k: any) => {
    const kName = cleanAscii(k.nama_kain || "-");
    const rolls = (Array.isArray(k.rolls) ? k.rolls : []).filter((r: any) => !r?.used && !r?.booked && Number(r?.meter || 0) > 0);
    rolls.forEach((r: any) => {
      allRolls.push({ kain: kName, meter: Number(r.meter || 0) });
    });
  });

  const totalStokM = activeKains.reduce((s: number, k: any) => s + (Number(k.stok_meter) || 0), 0);
  const kainInfoName = activeKains.length > 0
    ? activeKains.map((k: any) => `${cleanAscii(k.nama_kain)}${k.warna ? ` (${cleanAscii(k.warna)})` : ""}`).join(", ")
    : "-";

  const now = new Date();
  const dd = String(now.getDate()).padStart(2, "0");
  const mm = String(now.getMonth() + 1).padStart(2, "0");
  const yyyy = now.getFullYear();
  const hh = String(now.getHours()).padStart(2, "0");
  const min = String(now.getMinutes()).padStart(2, "0");
  const printedAtStr = `${dd}/${mm}/${yyyy} ${hh}:${min}`;

  const namaUsaha = cleanAscii(pengaturan?.nama_usaha || "KONVEKSI APPS").toUpperCase();
  const noPotongClean = cleanAscii(noPotong);
  const leftHeader = noPotongClean ? `${namaUsaha} | NO: ${noPotongClean}` : namaUsaha;
  const titleRight = `NOTA KAIN & SPK POTONG | Cetak: ${printedAtStr}`;
  lines.push(`${BOLD_ON}${padR(leftHeader, W - titleRight.length)}${titleRight}${BOLD_OFF}`);

  const tglStr = cleanAscii(tanggalBeli) || "-";
  const tpStr = cleanAscii(tukangNama) || "___________";
  const cmtStr = cleanAscii(cmtNama) || "___________";
  const mdlStr = cleanAscii(modelNama) || "___________";
  const notaBlank = "Nota Kain: ______________________";
  const rightBudget = W - notaBlank.length - 1; // 62 char
  const tailInfo = ` | ${totalStokM.toFixed(1)}m (${allRolls.length} Roll) | Beli: ${tglStr}`;
  const maxNameLen = Math.max(8, rightBudget - 6 - tailInfo.length); // 6 = "Info: ".length
  const shortKainName = kainInfoName.length > maxNameLen ? kainInfoName.slice(0, maxNameLen) : kainInfoName;
  const stokAndDate = `Info: ${shortKainName}${tailInfo}`;
  lines.push(`${BOLD_ON}${notaBlank}${BOLD_OFF} ${padL(stokAndDate, rightBudget)}`);
  lines.push(padR(`Tgl:__/__/__ | Tukang:${tpStr} | CMT:${cmtStr} | Model:${mdlStr} | Warna:_________`, W));
  lines.push(hrDouble);

  // Hitung lebar kolom SIZE dinamis agar pas 96 kolom (tanpa kolom NO)
  // Kolom kiri: CEK(3)|ROLL(8)|TIKEL(14)|PCS(5)| => 3+1+8+1+14+1+5+1 = 34 char
  // Sisa untuk SIZE = 96 - 34 = 62 char (untuk 9 size: 9*6 + 8 = 62 char pas!)
  const sizeCols = (sizes.length > 0 ? sizes : ["XS", "S", "M", "L", "XL", "XXL", "3XL", "4L", "5L"]).map((s) =>
    cleanAscii(s).toUpperCase().replace("XXXL", "3XL")
  );
  const leftMetaW = 34;
  const sizeAreaW = W - leftMetaW; // 62 char
  const eachSizeW = Math.max(5, Math.floor((sizeAreaW - (sizeCols.length - 1)) / sizeCols.length));

  // Header Baris 1 & 2 (tanpa cleanAscii collapse agar garis vertikal | sejajar 100% dengan baris data)
  const sizeBanner = centerText("SIZE (DIISI PCS OLEH TUKANG POTONG)", sizeCols.length * eachSizeW + (sizeCols.length - 1));
  lines.push(`${BOLD_ON}NO |  ROLL  |    TIKEL     | PCS |${sizeBanner}${BOLD_OFF}`);

  const sizeSubHeader = sizeCols.map((sz) => centerText(sz, eachSizeW)).join("|");
  lines.push(`${BOLD_ON}   |  (m)   |  (Lapisan)   |     |${sizeSubHeader}${BOLD_OFF}`);
  lines.push(hrSingle);

  // 8 baris lega di Half (5.5") / 14 baris di Full (11") + nomor urut 1..N agar tulisan tangan rapi & mudah dibaca OCR!
  const maxRows = paperSize === "half" ? 8 : 14;
  const blankSizeCells = sizeCols.map(() => " ".repeat(eachSizeW)).join("|");

  for (let i = 0; i < maxRows; i++) {
    const noStr = centerText(String(i + 1), 3); // 3 char - nomor baris tercetak otomatis 1..8
    const rollStr = "        "; // 8 char
    const tikelStr = "              "; // 14 char - lebar untuk tulis tikel/lapisan
    const pcsStr = "     "; // 5 char
    lines.push(`${noStr}|${rollStr}|${tikelStr}|${pcsStr}|${blankSizeCells}`);
  }

  lines.push(hrDouble);
  lines.push(`${BOLD_ON}TOT|        |              |     |${blankSizeCells}${BOLD_OFF}`);
  lines.push(hrDouble);

  // TANDA TANGAN 3 PIHAK
  const colW = 32;
  lines.push(
    `${BOLD_ON}${centerText("TUKANG POTONG", colW)}${centerText("GUDANG KAIN", colW)}${centerText("ADMIN INPUT", colW)}${BOLD_OFF}`
  );
  lines.push("");
  lines.push(
    `${centerText("( ................ )", colW)}${centerText("( ................ )", colW)}${centerText("( ................ )", colW)}`
  );
  const footL = "Tulis angka TEGAK (1 roll/baris) & isi TOT. Salah? Coret 1 garis, JANGAN ditimpa.";
  const footR = paperSize === "half" ? "CF 9.5x5.5\"" : "CF 9.5x11\"";
  lines.push(`${padR(footL, W - footR.length)}${footR}`);

  if (plainPreview) {
    return lines.join("\n");
  }

  const targetUnits180 = paperSize === "half" ? 990 : 1980;
  const safeContentUnits = paperSize === "half" ? 920 : 1850;
  const totalLines = lines.length;
  const maxStep = paperSize === "half" ? 42 : 42; // ekstra lega untuk tulis tangan pulpen per baris!
  const minStep = 22;
  const step180 = Math.max(minStep, Math.min(maxStep, Math.floor(safeContentUnits / Math.max(1, totalLines))));
  const pageLengthLines = Math.max(totalLines + 1, Math.min(127, Math.round(targetUnits180 / step180)));

  const lineSpacingCmd = `${ESC}3${String.fromCharCode(step180)}`;
  const pageLengthCmd = `${ESC}C${String.fromCharCode(pageLengthLines)}`;

  const pullBackCmd = pullBackBeforePrint && tearOffMm > 0 ? buildFeedMmCmd(tearOffMm, true) : "";
  const tearOffCmd = tearOffMm > 0 ? buildFeedMmCmd(tearOffMm, false) : "";
  // ESC M = 12 CPI Elite (96 kolom) + ESC x 1 = Letter Quality hitam pekat
  const initSeq = `${ESC}@${pullBackCmd}${ESC}O${ESC}x\x01${ESC}M${lineSpacingCmd}${pageLengthCmd}`;
  return initSeq + lines.join(CRLF) + FF + tearOffCmd;
}

function getPrinterQueueStatus(printerName: string | null): {
  state: "idle" | "printing" | "disabled" | "unknown";
  pendingJobs: number;
  statusText: string;
} {
  if (!printerName) {
    return { state: "unknown", pendingJobs: 0, statusText: "Printer belum dipilih" };
  }
  let state: "idle" | "printing" | "disabled" | "unknown" = "unknown";
  let statusText = "Tidak diketahui";
  let pendingJobs = 0;

  try {
    const out = execSync(`lpstat -p ${JSON.stringify(printerName)}`, { encoding: "utf8" }).trim();
    const firstLine = out.split("\n")[0] || out;
    statusText = firstLine;
    if (/disabled|dinonaktifkan/i.test(out)) {
      state = "disabled";
    } else if (/now printing|sekarang mencetak/i.test(out)) {
      state = "printing";
    } else if (/idle/i.test(out)) {
      state = "idle";
    }
  } catch { }

  try {
    const jobsOut = execSync(`lpstat -o ${JSON.stringify(printerName)}`, { encoding: "utf8" }).trim();
    if (jobsOut) {
      pendingJobs = jobsOut.split("\n").filter((l) => l.trim().length > 0).length;
    }
  } catch { }

  return { state, pendingJobs, statusText };
}

function tryEnablePrinter(printerName: string) {
  try {
    execSync(`/usr/sbin/cupsenable ${JSON.stringify(printerName)}`, { stdio: "ignore" });
  } catch { }
}

function getServerBridgeUrl(): string {
  return String(process.env.LQ310_BRIDGE_URL || "").trim().replace(/\/+$/, "");
}

async function fetchBridgeJson(url: string, init?: RequestInit, timeoutMs = 6000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...init, cache: "no-store", signal: ctrl.signal });
    const data = await res.json().catch(() => ({}));
    return { ok: res.ok, status: res.status, data };
  } finally {
    clearTimeout(timer);
  }
}

export async function GET(req: NextRequest) {
  const { printers, detectedLq310 } = listCupsPrinters();
  const requested = req.nextUrl.searchParams.get("printer") || detectedLq310;

  if (printers.length > 0 || detectedLq310) {
    const printerStatus = getPrinterQueueStatus(requested);
    return NextResponse.json({
      ok: true,
      printers,
      detectedLq310,
      printerStatus,
    });
  }

  // Fallback otomatis ke Print Bridge di Host PC Docker (misal http://host.docker.internal:9191)
  const bridgeUrl = getServerBridgeUrl();
  if (bridgeUrl) {
    try {
      const qs = requested ? `?printer=${encodeURIComponent(requested)}` : "";
      const b = await fetchBridgeJson(`${bridgeUrl}/status${qs}`, undefined, 5000);
      if (b.ok && b.data) {
        return NextResponse.json({
          ok: true,
          viaHostBridge: true,
          printers: Array.isArray(b.data.printers) ? b.data.printers : [],
          detectedLq310: b.data.detectedLq310 || null,
          printerStatus: b.data.printerStatus || null,
        });
      }
    } catch { }
  }

  const printerStatus = getPrinterQueueStatus(requested);
  return NextResponse.json({
    ok: true,
    printers,
    detectedLq310,
    printerStatus,
  });
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const action = String(body?.action || "print");
    const { printers, detectedLq310 } = listCupsPrinters();
    const requestedPrinter = String(body?.options?.printerName || body?.printerName || "").trim();
    const printerName = requestedPrinter || detectedLq310 || "";
    const bridgeUrl = getServerBridgeUrl();
    const useHostBridge = printers.length === 0 && Boolean(bridgeUrl);

    // AKSI 1: BERSIHKAN ANTREAN NYANGKUT & AKTIFKAN ULANG PRINTER
    if (action === "reset_queue") {
      if (useHostBridge) {
        const b = await fetchBridgeJson(`${bridgeUrl}/reset-queue`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ printerName: requestedPrinter || undefined }),
        }, 8000);
        return NextResponse.json(b.data, { status: b.ok ? 200 : b.status || 500 });
      }
      if (!printerName) {
        return NextResponse.json(
          { ok: false, error: "Printer Epson LQ-310 belum dipilih atau belum terdeteksi." },
          { status: 404 }
        );
      }
      try {
        execSync(`/usr/bin/cancel -a ${JSON.stringify(printerName)}`, { stdio: "ignore" });
      } catch { }
      try {
        execSync(`/usr/sbin/cupsenable ${JSON.stringify(printerName)}`, { stdio: "ignore" });
      } catch { }
      try {
        execSync(
          `/usr/sbin/lpadmin -p ${JSON.stringify(printerName)} -o printer-error-policy=retry-job -o usb-unidir-default=true -o usb-no-reattach-default=true`,
          { stdio: "ignore" }
        );
      } catch { }

      const printerStatus = getPrinterQueueStatus(printerName);
      return NextResponse.json({
        ok: true,
        printerName,
        printerStatus,
        message: `Antrean dibersihkan & printer "${printerName}" diaktifkan kembali!`,
      });
    }

    // AKSI 2: TES CETAK 1 BARIS ("TEST LQ-310 OK")
    if (action === "test_print") {
      if (useHostBridge) {
        const b = await fetchBridgeJson(`${bridgeUrl}/test-print`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ printerName: requestedPrinter || undefined }),
        }, 12000);
        return NextResponse.json(b.data, { status: b.ok ? 200 : b.status || 500 });
      }
      if (!printerName) {
        return NextResponse.json(
          { ok: false, code: "NO_LQ310_PRINTER", error: "Printer Epson LQ-310 belum terdeteksi." },
          { status: 404 }
        );
      }
      tryEnablePrinter(printerName);
      const tmpTest = path.join(os.tmpdir(), `lq310_test_${Date.now()}.prn`);
      fs.writeFileSync(tmpTest, Buffer.from(`${ESC}@TEST LQ-310 OK${CRLF}${CRLF}`, "latin1"));

      return new Promise<NextResponse>((resolve) => {
        execFile("/usr/bin/lp", ["-d", printerName, "-o", "raw", tmpTest], (err, _stdout, stderr) => {
          try {
            fs.unlinkSync(tmpTest);
          } catch { }
          if (err) {
            return resolve(
              NextResponse.json(
                { ok: false, error: `Gagal tes cetak ke "${printerName}": ${stderr || err.message}` },
                { status: 500 }
              )
            );
          }
          const printerStatus = getPrinterQueueStatus(printerName);
          resolve(
            NextResponse.json({
              ok: true,
              printerName,
              printerStatus,
              message: `Tes cetak "TEST LQ-310 OK" berhasil dikirim ke ${printerName}!`,
            })
          );
        });
      });
    }

    const docType =
      body?.docType === "po_jahit"
        ? "po_jahit"
        : body?.docType === "ceklist_kain"
          ? "ceklist_kain"
          : "po_potongan";
    const { pemotongan, tukang, pengaturan, po, vendor, supirNama, kainList, sizes, tukangNama, cmtNama, modelNama, tanggalBeli, noPotong } = body || {};
    const paperSize: "half" | "full" = body?.options?.paperSize === "full" ? "full" : "half";
    const ply: "ncr" | "1" | "2" | "3" = ["ncr", "1", "2", "3"].includes(body?.options?.ply)
      ? body.options.ply
      : "ncr";
    const tearOffMm = Math.max(0, Math.min(60, Number(body?.options?.tearOffMm) || 0));
    const pullBackBeforePrint = body?.options?.pullBackBeforePrint === true;
    const previewOnly = body?.options?.previewOnly === true;
    const returnRawBase64 = body?.options?.returnRawBase64 === true;

    if (docType === "po_jahit") {
      if (!po || !po.id) {
        return NextResponse.json({ ok: false, error: "Data PO / SPK Jahit tidak valid" }, { status: 400 });
      }
    } else if (docType === "ceklist_kain") {
      if (!Array.isArray(kainList) || kainList.length === 0) {
        return NextResponse.json({ ok: false, error: "Pilih minimal 1 data kain untuk dicetak" }, { status: 400 });
      }
    } else if (!pemotongan || !pemotongan.id) {
      return NextResponse.json({ ok: false, error: "Data PO Potongan tidak valid" }, { status: 400 });
    }

    if (previewOnly) {
      const previewText =
        docType === "po_jahit"
          ? buildEscpSpkJahit({ po, vendor, pemotongan, pengaturan, supirNama, paperSize, ply, plainPreview: true })
          : docType === "ceklist_kain"
            ? buildEscpCeklistKain({ kainList, pengaturan, sizes, tukangNama, cmtNama, modelNama, tanggalBeli, noPotong, paperSize, plainPreview: true })
            : buildEscpPoPotongan({ pemotongan, tukang, pengaturan, paperSize, ply, plainPreview: true });
      return NextResponse.json({ ok: true, previewText });
    }

    const docLabel =
      docType === "po_jahit"
        ? cleanAscii(po.noPo || `PO-${po.id}`)
        : docType === "ceklist_kain"
          ? "Form Ceklist Kain & Hasil Potong"
          : `PO-POT-${String(pemotongan.id).padStart(4, "0")}`;

    const rawData =
      docType === "po_jahit"
        ? buildEscpSpkJahit({ po, vendor, pemotongan, pengaturan, supirNama, paperSize, ply, tearOffMm, pullBackBeforePrint, plainPreview: false })
        : docType === "ceklist_kain"
          ? buildEscpCeklistKain({ kainList, pengaturan, sizes, tukangNama, cmtNama, modelNama, tanggalBeli, noPotong, paperSize, tearOffMm, pullBackBeforePrint, plainPreview: false })
          : buildEscpPoPotongan({ pemotongan, tukang, pengaturan, paperSize, ply, tearOffMm, pullBackBeforePrint, plainPreview: false });

    // Mode Local Bridge (Docker / Cloud -> browser -> 127.0.0.1:9191 -> USB LQ-310)
    if (returnRawBase64) {
      const rawBase64 = Buffer.from(rawData, "latin1").toString("base64");
      return NextResponse.json({ ok: true, rawBase64, docLabel, paperSize });
    }

    // Mode Server-to-Host Bridge (MacBook / HP -> Docker -> host.docker.internal:9191 -> USB LQ-310 di PC Docker)
    if (useHostBridge) {
      try {
        const rawBase64 = Buffer.from(rawData, "latin1").toString("base64");
        const b = await fetchBridgeJson(`${bridgeUrl}/print`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            printerName: requestedPrinter || undefined,
            rawBase64,
            docLabel,
          }),
        }, 15000);
        return NextResponse.json(
          { ...b.data, paperSize, viaHostBridge: true },
          { status: b.ok ? 200 : b.status || 500 }
        );
      } catch (err: any) {
        return NextResponse.json(
          {
            ok: false,
            error: `Gagal menghubungi Print Bridge di PC Docker (${bridgeUrl}): ${err?.message || "pastikan lq310-bridge.mjs sedang berjalan di PC Docker"}`,
          },
          { status: 502 }
        );
      }
    }

    if (!printerName) {
      return NextResponse.json(
        {
          ok: false,
          code: "NO_LQ310_PRINTER",
          printers,
          error:
            "Printer Epson LQ-310 belum terdeteksi di server. Jika memakai Docker/Online, jalankan start-lq310-bridge di komputer yang tercolok printer lalu klik Cek Ulang.",
        },
        { status: 404 }
      );
    }

    // Auto-enable agar printer tidak pernah tertahan dalam status disabled/paused
    tryEnablePrinter(printerName);

    const tmpFile = path.join(os.tmpdir(), `lq310_${docType}_${Date.now()}.prn`);
    fs.writeFileSync(tmpFile, Buffer.from(rawData, "latin1"));

    return new Promise<NextResponse>((resolve) => {
      execFile("/usr/bin/lp", ["-d", printerName, "-o", "raw", tmpFile], (err, _stdout, stderr) => {
        try {
          fs.unlinkSync(tmpFile);
        } catch { }

        if (err) {
          console.error("[print-lq310] error:", err, stderr);
          return resolve(
            NextResponse.json(
              {
                ok: false,
                error: `Gagal mencetak ke "${printerName}": ${stderr || err.message}`,
                printerName,
              },
              { status: 500 }
            )
          );
        }

        const printerStatus = getPrinterQueueStatus(printerName);
        resolve(
          NextResponse.json({
            ok: true,
            printerName,
            paperSize,
            printerStatus,
            message: `Berhasil mengirim ${docLabel} langsung ke ${printerName} (RAW ESC/P)!`,
          })
        );
      });
    });
  } catch (error: any) {
    return NextResponse.json({ ok: false, error: error?.message || "Internal server error" }, { status: 500 });
  }
}
