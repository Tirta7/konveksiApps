#!/usr/bin/env node
/**
 * 🤖 KONVEKSI TELEGRAM ASSISTANT & PRINT BOT PRO (Epson LQ-310)
 *
 * Zero-dependency (Node.js 20+ built-in fetch).
 * Berjalan di PC Windows/Mac yang tercolok USB Epson LQ-310 bersama lq310-bridge.mjs.
 *
 * Fitur Lengkap:
 * - /start, /menu   : Dashboard menu cepat dengan tombol interaktif
 * - Angka (1-20)    : Langsung cetak N lembar Ceklist Potong (wizard interaktif + preview teks + toggle kertas & auto-sobek)
 * - /ringkasan      : Ringkasan operasional harian (Stok kain, Draft/Siap Jahit, PO aktif, Printer)
 * - /kain           : Detail stok roll kain gudang (Tersedia, Booked, Terpakai, Meter, Harga) + tombol cepat cetak
 * - /cmt            : Cek beban kerja aktif (pcs & PO) serta tarif tiap vendor CMT
 * - /potong         : 8 SPK Potong terbaru + 1-klik cetak ulang SPK Potong ke LQ-310
 * - /po             : 8 PO / SPK Jahit aktif + 1-klik cetak SPK Jahit ke LQ-310
 * - /hutang         : Ringkasan total sisa hutang Supplier Kain & Upah CMT
 * - /riwayat        : 10 riwayat cetak terakhir dari Bot Telegram
 * - /status, /tes, /reset : Cek printer, tes cetak, & bersihkan antrean printer
 */

import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { spawn } from "child_process";

// Watchdog internal: cegah proses bot mati akibat error jaringan sementara
process.on("uncaughtException", (err) => {
  console.error("[BOT uncaughtException]", err?.message || err);
});
process.on("unhandledRejection", (err) => {
  console.error("[BOT unhandledRejection]", err?.message || err);
});

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CONFIG_PATH = process.env.TELEGRAM_BOT_CONFIG || path.join(__dirname, "telegram-bot-config.json");
const SEQ_PATH = path.join(__dirname, "telegram-bot-seq.json");
const HISTORY_PATH = path.join(__dirname, "telegram-bot-history.json");
const BELI_DRAFTS_PATH = path.join(__dirname, "telegram-beli-drafts.json");
const SETTINGS_PATH = path.join(__dirname, "telegram-bot-settings.json");
const ALIVE_PATH = path.join(__dirname, "telegram-bot-alive.json");
const PID_PATH = path.join(__dirname, "telegram-bot.pid");

function readBotSettings() {
  try {
    if (fs.existsSync(SETTINGS_PATH)) {
      const s = JSON.parse(fs.readFileSync(SETTINGS_PATH, "utf8"));
      const dlDays = Number(s?.deadlineDaysBefore);
      return {
        tutupHariTime: /^\d{2}:\d{2}$/.test(String(s?.tutupHariTime || "")) ? String(s.tutupHariTime) : "20:00",
        tutupHariEnabled: s?.tutupHariEnabled !== false,
        deadlineDaysBefore: Number.isFinite(dlDays) && dlDays >= 1 && dlDays <= 30 ? Math.round(dlDays) : 3,
        waAutoEnabled: Boolean(s?.waAutoEnabled),
        waAutoTime: /^\d{2}:\d{2}$/.test(String(s?.waAutoTime || "")) ? String(s.waAutoTime) : "08:00",
        waSentLog: s?.waSentLog && typeof s.waSentLog === "object" ? s.waSentLog : {},
        waStalledSentLog: s?.waStalledSentLog && typeof s.waStalledSentLog === "object" ? s.waStalledSentLog : {},
        heartbeatUrl: String(s?.heartbeatUrl || "").trim(),
        monitorEnabled: s?.monitorEnabled !== false,
        waAutoNotifyEvents: s?.waAutoNotifyEvents === true,
        waAutoStalledEnabled: s?.waAutoStalledEnabled !== false,
      };
    }
  } catch {}
  return {
    tutupHariTime: "20:00",
    tutupHariEnabled: true,
    deadlineDaysBefore: 3,
    waAutoEnabled: false,
    waAutoTime: "08:00",
    waSentLog: {},
    waStalledSentLog: {},
    heartbeatUrl: "",
    monitorEnabled: true,
    waAutoNotifyEvents: false,
    waAutoStalledEnabled: true,
  };
}

function writeBotSettings(patch) {
  const next = { ...readBotSettings(), ...patch };
  try {
    fs.writeFileSync(SETTINGS_PATH, JSON.stringify(next, null, 2), "utf8");
  } catch {}
  return next;
}

// Single-Instance Lock: pastikan HANYA 1 proses bot yang hidup (anti bentrok 2 proses saat watchdog + /updatebot!)
try {
  if (fs.existsSync(PID_PATH)) {
    const oldPid = Number(fs.readFileSync(PID_PATH, "utf8").trim());
    if (oldPid && oldPid !== process.pid) {
      try {
        process.kill(oldPid);
      } catch {}
    }
  }
  fs.writeFileSync(PID_PATH, String(process.pid), "utf8");
} catch {}

function readBeliDrafts() {
  try {
    if (fs.existsSync(BELI_DRAFTS_PATH)) {
      const arr = JSON.parse(fs.readFileSync(BELI_DRAFTS_PATH, "utf8"));
      return Array.isArray(arr) ? arr : [];
    }
  } catch {}
  return [];
}

function writeBeliDrafts(arr) {
  try {
    fs.writeFileSync(BELI_DRAFTS_PATH, JSON.stringify(arr.slice(0, 20), null, 2));
  } catch {}
}

function loadConfig() {
  let fileCfg = {};
  if (fs.existsSync(CONFIG_PATH)) {
    try {
      fileCfg = JSON.parse(fs.readFileSync(CONFIG_PATH, "utf8"));
    } catch (e) {
      console.error("❌ Gagal membaca telegram-bot-config.json:", e.message);
    }
  }
  return {
    botToken: String(process.env.TELEGRAM_BOT_TOKEN || fileCfg.botToken || "").trim(),
    appUrl: String(process.env.KONVEKSI_APP_URL || fileCfg.appUrl || "https://vrsurft.vocpos.id").trim().replace(/\/+$/, ""),
    username: String(process.env.KONVEKSI_USERNAME || fileCfg.username || "").trim(),
    password: String(process.env.KONVEKSI_PASSWORD || fileCfg.password || "").trim(),
    bridgeUrl: String(process.env.LQ310_BRIDGE_URL || fileCfg.bridgeUrl || "http://127.0.0.1:9191").trim().replace(/\/+$/, ""),
    waBridgeUrl: String(process.env.WA_BRIDGE_URL || fileCfg.waBridgeUrl || "http://127.0.0.1:9192").trim().replace(/\/+$/, ""),
    heartbeatUrl: String(process.env.HEARTBEAT_URL || fileCfg.heartbeatUrl || "").trim(),
    allowedChatIds: Array.isArray(fileCfg.allowedChatIds)
      ? fileCfg.allowedChatIds.map((x) => String(x).trim()).filter(Boolean)
      : String(process.env.TELEGRAM_ALLOWED_CHAT_IDS || "")
          .split(",")
          .map((x) => x.trim())
          .filter(Boolean),
    adminChatIds: Array.isArray(fileCfg.adminChatIds)
      ? fileCfg.adminChatIds.map((x) => String(x).trim()).filter(Boolean)
      : String(process.env.TELEGRAM_ADMIN_CHAT_IDS || "")
          .split(",")
          .map((x) => x.trim())
          .filter(Boolean),
    paperSize: fileCfg.paperSize === "full" ? "full" : "half",
    tearOffMm: Math.max(0, Math.min(60, Number(fileCfg.tearOffMm) || 0)),
    geminiApiKey: String(process.env.GEMINI_API_KEY || fileCfg.geminiApiKey || "").trim(),
  };
}

const cfg = loadConfig();

if (!cfg.botToken) {
  console.error("==========================================================");
  console.error("❌ TELEGRAM BOT TOKEN BELUM DIISI!");
  console.error(`   Salin telegram-bot-config.example.json menjadi:`);
  console.error(`   ${CONFIG_PATH}`);
  console.error(`   Lalu isi botToken, username, dan password aplikasi Anda.`);
  console.error("==========================================================");
  process.exit(1);
}

const SIZE_PRESETS = [
  { key: "xs5l", label: "XS – 5L (Spreadsheet)", sizes: ["XS", "S", "M", "L", "XL", "XXL", "3XL", "4L", "5L"] },
  { key: "sxxxl", label: "S – XXXL", sizes: ["S", "M", "L", "XL", "XXL", "XXXL"] },
  { key: "jeans", label: "Jeans 28 – 36", sizes: ["28", "29", "30", "31", "32", "33", "34", "35", "36"] },
  { key: "anak", label: "Anak 4 – 12", sizes: ["4", "6", "8", "10", "12"] },
];

// ── Sequence & History Storage Lokal ──
function readLastSeq() {
  try {
    if (fs.existsSync(SEQ_PATH)) {
      const d = JSON.parse(fs.readFileSync(SEQ_PATH, "utf8"));
      return Number(d?.lastSeq || 0);
    }
  } catch {}
  return 0;
}

function saveLastSeq(seq) {
  try {
    fs.writeFileSync(SEQ_PATH, JSON.stringify({ lastSeq: Number(seq) || 0, updatedAt: new Date().toISOString() }, null, 2));
  } catch {}
}

function readHistory() {
  try {
    if (fs.existsSync(HISTORY_PATH)) {
      const arr = JSON.parse(fs.readFileSync(HISTORY_PATH, "utf8"));
      return Array.isArray(arr) ? arr : [];
    }
  } catch {}
  return [];
}

function pushHistory(entry) {
  try {
    const arr = readHistory();
    arr.unshift({ ...entry, at: new Date().toLocaleString("id-ID", { timeZone: "Asia/Jakarta" }) });
    fs.writeFileSync(HISTORY_PATH, JSON.stringify(arr.slice(0, 20), null, 2));
  } catch {}
}

function formatPoNo(num) {
  return `PO-POT-${String(Math.max(1, Number(num) || 1)).padStart(4, "0")}`;
}

function fmtNum(n) {
  return Math.round(Number(n) || 0).toLocaleString("id-ID");
}

function fmtRp(n) {
  return `Rp ${fmtNum(n)}`;
}

function escHtml(s) {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

// ── Auth Session Cookie (Single-Flight Login Lock + Auto-Retry Anti fetch failed) ──
let sessionCookie = "";
let loginInFlight = null;

async function fetchWithRetry(url, init = {}, retries = 3, timeoutMs = 15000) {
  let lastErr;
  for (let attempt = 1; attempt <= retries; attempt++) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      // Attempt 1 pakai HTTP Keep-Alive (tanpa TLS handshake ulang -> 3-5x lebih cepat!)
      // Hanya pakai Connection: close saat retry jika socket lama bermasalah
      const extraHeaders = attempt > 1 ? { Connection: "close" } : {};
      const res = await fetch(url, {
        ...init,
        signal: ctrl.signal,
        headers: {
          ...extraHeaders,
          ...(init.headers || {}),
        },
      });
      clearTimeout(timer);
      if (res.status >= 502 && res.status <= 504 && attempt < retries) {
        await new Promise((r) => setTimeout(r, 350 * attempt));
        continue;
      }
      return res;
    } catch (err) {
      clearTimeout(timer);
      lastErr = err;
      if (attempt < retries) {
        await new Promise((r) => setTimeout(r, 350 * attempt));
      }
    }
  }
  throw lastErr || new Error("Koneksi ke server terputus");
}

async function loginToApp() {
  if (loginInFlight) return loginInFlight;
  loginInFlight = (async () => {
    if (!cfg.username || !cfg.password) {
      throw new Error("Username & password login aplikasi belum diisi di telegram-bot-config.json");
    }
    const res = await fetchWithRetry(`${cfg.appUrl}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mode: "user", username: cfg.username, password: cfg.password }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.success) {
      throw new Error(data?.error || `Login gagal (HTTP ${res.status})`);
    }
    const setCookie = res.headers.get("set-cookie") || "";
    const match = setCookie.match(/([^;\s]+=[^;\s]+)/);
    if (match) sessionCookie = match[1];
    return true;
  })().finally(() => {
    loginInFlight = null;
  });
  return loginInFlight;
}

const apiCache = new Map();
const CACHE_FRESH_MS = 30000; // 30 detik super cepat instan dari RAM
const CACHE_STALE_MS = 180000; // 3 menit SWR (langsung tampil, refresh diam-diam di background)

async function apiFetchNetwork(pathname, init = {}, retried = false) {
  if (!sessionCookie && cfg.username && cfg.password) {
    await loginToApp();
  }
  const headers = {
    ...(init.headers || {}),
    ...(sessionCookie ? { Cookie: sessionCookie } : {}),
  };
  const res = await fetchWithRetry(`${cfg.appUrl}${pathname}`, { ...init, headers });
  if ((res.status === 401 || res.status === 403) && !retried && cfg.username && cfg.password) {
    sessionCookie = "";
    await loginToApp();
    return apiFetchNetwork(pathname, init, true);
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error || `API ${pathname} error (${res.status})`);
  }
  return data;
}

async function apiFetch(pathname, init = {}) {
  const method = String(init.method || "GET").toUpperCase();
  const baseKey = pathname.replace(/[?&](_t=\d+|_fresh=1)/g, "");
  const forceFresh = pathname.includes("_fresh=1");

  if (method === "GET" && !forceFresh) {
    const cached = apiCache.get(baseKey);
    if (cached) {
      const age = Date.now() - cached.ts;
      if (age < CACHE_FRESH_MS) {
        return cached.data;
      }
      if (age < CACHE_STALE_MS) {
        // SWR: kembalikan instan dari RAM, sambil perbarui diam-diam di background!
        if (!cached.refreshing) {
          cached.refreshing = true;
          apiFetchNetwork(baseKey, { method: "GET" })
            .then((fresh) => apiCache.set(baseKey, { ts: Date.now(), data: fresh, refreshing: false }))
            .catch(() => { cached.refreshing = false; });
        }
        return cached.data;
      }
    }
  }

  const data = await apiFetchNetwork(pathname, init);
  if (method === "GET") {
    apiCache.set(baseKey, { ts: Date.now(), data, refreshing: false });
  }
  return data;
}

// ── Telegram Bot API Helpers ──
const TG_API = `https://api.telegram.org/bot${cfg.botToken}`;

async function tgCall(method, body) {
  const res = await fetch(`${TG_API}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!data?.ok) {
    console.error(`[TG ${method}] error:`, data?.description || res.status);
  }
  return data;
}

async function sendMsg(chatId, text, replyMarkup) {
  return tgCall("sendMessage", {
    chat_id: chatId,
    text,
    parse_mode: "HTML",
    ...(replyMarkup ? { reply_markup: replyMarkup } : {}),
  });
}

async function editMsg(chatId, messageId, text, replyMarkup) {
  return tgCall("editMessageText", {
    chat_id: chatId,
    message_id: messageId,
    text,
    parse_mode: "HTML",
    ...(replyMarkup ? { reply_markup: replyMarkup } : {}),
  });
}

async function answerCb(callbackQueryId, text = "") {
  return tgCall("answerCallbackQuery", {
    callback_query_id: callbackQueryId,
    ...(text ? { text } : {}),
  });
}

async function sendCsvDocument(chatId, filename, csvContent, caption = "") {
  const form = new FormData();
  form.append("chat_id", String(chatId));
  if (caption) {
    form.append("caption", caption);
    form.append("parse_mode", "HTML");
  }
  const bomCsv = "\uFEFF" + String(csvContent || "");
  form.append("document", new Blob([bomCsv], { type: "text/csv;charset=utf-8" }), filename);
  const res = await fetch(`${TG_API}/sendDocument`, { method: "POST", body: form });
  return res.json().catch(() => ({ ok: false }));
}

async function registerBotCommands() {
  await tgCall("setMyCommands", {
    commands: [
      { command: "menu", description: "Buka menu utama & tombol cepat" },
      { command: "cetak", description: "Cetak Ceklist Potong LQ-310" },
      { command: "buatspk", description: "Buat SPK Potong dari Foto Ceklist / Antrean Cetak" },
      { command: "beli", description: "Input Pembelian Kain Masuk & Roll (Preview + Konfirmasi)" },
      { command: "ringkasan", description: "Ringkasan operasional harian" },
      { command: "tutuphari", description: "Rekap Tutup Hari (Arus Kas, Omzet & Produksi)" },
      { command: "kain", description: "Semua stok kain & detail roll (Tersedia/Draft/Terpakai)" },
      { command: "bahan", description: "Semua stok bahan pendukung & aksesoris" },
      { command: "barang", description: "Semua stok barang jadi & rincian size" },
      { command: "tukang", description: "Semua tukang potong, total pcs & rekap upah" },
      { command: "cmt", description: "Semua vendor CMT, beban kerja & tarif" },
      { command: "potong", description: "Semua SPK Potong (Draft/Terbit) & cetak ulang" },
      { command: "po", description: "Semua PO / SPK Jahit (Aktif/Selesai) & cetak" },
      { command: "alur", description: "Progres Alur Produksi (CMT & Washing)" },
      { command: "pembelian", description: "Semua riwayat PO pembelian kain masuk" },
      { command: "online", description: "Pesanan penjualan online marketplace" },
      { command: "hutang", description: "Semua sisa hutang supplier & upah CMT (+ Bayar)" },
      { command: "bayar", description: "Bayar hutang per Invoice PO atau Total Supplier" },
      { command: "terima", description: "Catat penerimaan pembayaran piutang grosir" },
      { command: "keluar", description: "Catat biaya pengeluaran operasional" },
      { command: "acc", description: "ACC / Tolak laporan progres CMT & Washing" },
      { command: "minta", description: "ACC / Tolak permohonan Minta Kerjaan CMT" },
      { command: "washing", description: "Atur pembagian warna barang masuk Washing" },
      { command: "label", description: "Cetak label barcode ke printer Zebra" },
      { command: "deadline", description: "Cek & pengingat WA otomatis PO mendekati deadline" },
      { command: "gaji", description: "Rekap gaji Tukang Potong, semua Vendor & Kasbon" },
      { command: "kasbon", description: "Catat / edit / cicil piutang kasbon karyawan" },
      { command: "export", description: "Export laporan Excel (.csv) Gaji, Kain, Hutang & Kasbon" },
      { command: "piutang", description: "Piutang pelanggan grosir & escrow marketplace" },
      { command: "retur", description: "Daftar retur marketplace & online" },
      { command: "riwayat", description: "Riwayat cetak terakhir dari bot" },
      { command: "status", description: "Status printer LQ-310 & Zebra" },
      { command: "tes", description: "Tes cetak 1 baris ke LQ-310" },
      { command: "reset", description: "Bersihkan antrean printer nyangkut" },
      { command: "updatebot", description: "Update bot otomatis dari GitHub & restart (Owner)" },
      { command: "id", description: "Lihat Chat ID Telegram Anda" },
    ],
  });
}

function isPoActive(p) {
  const st = String(p.status || "").toLowerCase();
  const cmtSt = String(p.cmt_status || "").toLowerCase();
  return !p.cmt_selesai && cmtSt !== "selesai" && st !== "closed" && st !== "selesai" && st !== "batal" && st !== "draft";
}

// ── Ambil Data Master Real-Time & Hitung Beban CMT (Bertahap + Login Lock agar Anti fetch failed) ──
async function fetchMasterData(forceFresh = false) {
  // Pastikan sudah login dulu sebelum menembak API lain
  if (!sessionCookie && cfg.username && cfg.password) {
    await loginToApp();
  }
  const q = forceFresh ? `?_fresh=1&_t=${Date.now()}` : "";

  // Ambil dalam 2 batch kecil (4 + 4) agar tidak membebani Cloudflare Tunnel / socket Windows
  const [kainRes, tukangRes, katRes, queueRes] = await Promise.all([
    apiFetch(`/api/kain${q}`),
    apiFetch(`/api/tukang-potong${q}`),
    apiFetch(`/api/kategori${q}`),
    apiFetch(`/api/nota-potong-queue${q}`).catch(() => ({ lastPrintedNum: 0, queue: [] })),
  ]);
  const [vendorRes, potRes, poRes, pengRes] = await Promise.all([
    apiFetch(`/api/vendors${q}`),
    apiFetch(`/api/pemotongan${q}`),
    apiFetch(`/api/po-produksi${q}`).catch(() => []),
    apiFetch(`/api/pengaturan${q}`).catch(() => ({})),
  ]);

  const allKain = Array.isArray(kainRes) ? kainRes : [];
  const kainList = allKain.filter((k) => {
    const availRolls = (k.rolls || []).filter((r) => !r?.used && !r?.booked && Number(r?.meter || 0) > 0);
    return availRolls.length > 0 || Number(k.stok_meter || 0) > 0;
  });
  const tukangList = Array.isArray(tukangRes) ? tukangRes : [];
  const kategoriList = Array.isArray(katRes) ? katRes : [];
  const vendorList = Array.isArray(vendorRes) ? vendorRes : [];
  const potList = Array.isArray(potRes) ? potRes : [];
  const poList = Array.isArray(poRes) ? poRes : [];

  // Hitung beban PO & pcs aktif per vendor CMT (sama persis dengan halaman Atur Vendor CMT)
  const cmtLoadMap = new Map();
  for (const p of poList) {
    if (!isPoActive(p)) continue;
    const vid = String(p.vendorId ?? p.vendor_id ?? "");
    if (!vid) continue;
    const totalPcs = Number(p.jumlahTerbit ?? p.total_pcs ?? p.jumlah ?? 0);
    const selesai = Number(p.totalDisetujui ?? p.jumlah_selesai ?? p.totalDiambil ?? 0);
    const sisa = Math.max(0, totalPcs - selesai);
    const cur = cmtLoadMap.get(vid) || { pcs: 0, totalTerbit: 0, poCount: 0, poNos: [] };
    cur.pcs += sisa > 0 ? sisa : totalPcs;
    cur.totalTerbit += totalPcs;
    cur.poCount += 1;
    if (p.noPo) cur.poNos.push(p.noPo);
    cmtLoadMap.set(vid, cur);
  }

  const maxDbId = potList.reduce((mx, p) => Math.max(mx, Number(p.id) || 0), 0);
  const serverLastPrinted = Number(queueRes?.lastPrintedNum || 0);
  // Gunakan server (/api/nota-potong-queue) sebagai sumber kebenaran tunggal agar tombol Reset di web langsung sinkron ke Telegram!
  const nextSeq = (serverLastPrinted > 0 ? Math.max(maxDbId, serverLastPrinted) : Math.max(maxDbId, readLastSeq())) + 1;

  return {
    allKain,
    kainList,
    tukangList,
    kategoriList,
    vendorList,
    potList,
    poList,
    cmtLoadMap,
    pengaturan: pengRes || {},
    notaQueue: Array.isArray(queueRes?.queue) ? queueRes.queue : [],
    nextSeq,
  };
}

function filterSmartCmt(vendorList, modelNama, cmtLoadMap) {
  const cmtOnly = vendorList.filter((v) => {
    if (v.aktif === false) return false;
    const tipe = String(v.tipe || "cmt").toLowerCase();
    return tipe.includes("cmt") || tipe.includes("jahit") || !tipe;
  });
  const targetModel = String(modelNama || "").trim().toLowerCase();
  const withRate = cmtOnly
    .map((v) => {
      const tarifMap = v.tarifPotongan && typeof v.tarifPotongan === "object" ? v.tarifPotongan : {};
      let rate = Number(v.hargaPerPcs ?? v.tarif_per_pcs ?? 0);
      let matchedModel = !targetModel;

      if (targetModel) {
        for (const [k, val] of Object.entries(tarifMap)) {
          if (String(k).trim().toLowerCase() === targetModel) {
            matchedModel = true;
            if (Number(val) > 0) rate = Number(val);
            break;
          }
        }
      }
      const load = cmtLoadMap?.get(String(v.id)) || { pcs: 0, totalTerbit: 0, poCount: 0, poNos: [] };
      return {
        ...v,
        _rate: rate,
        _tarifEntries: Object.entries(tarifMap).filter(([, val]) => Number(val) > 0),
        _matched: matchedModel,
        _loadPcs: load.pcs,
        _loadPo: load.poCount,
        _loadNos: load.poNos,
      };
    })
    .filter((v) => v._matched);

  const list =
    withRate.length > 0
      ? withRate
      : cmtOnly.map((v) => {
          const tarifMap = v.tarifPotongan && typeof v.tarifPotongan === "object" ? v.tarifPotongan : {};
          const load = cmtLoadMap?.get(String(v.id)) || { pcs: 0, totalTerbit: 0, poCount: 0, poNos: [] };
          return {
            ...v,
            _rate: Number(v.hargaPerPcs ?? v.tarif_per_pcs ?? 0),
            _tarifEntries: Object.entries(tarifMap).filter(([, val]) => Number(val) > 0),
            _loadPcs: load.pcs,
            _loadPo: load.poCount,
            _loadNos: load.poNos,
          };
        });
  return list.sort((a, b) => (a._rate || 999999) - (b._rate || 999999));
}

async function getBridgeStatus() {
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 4000);
    const res = await fetch(`${cfg.bridgeUrl}/status`, { signal: ctrl.signal });
    clearTimeout(timer);
    if (res.ok) return await res.json();
  } catch {}
  return null;
}

// ── State Wizard per Chat Telegram ──
const sessions = new Map();
const bahanPhotoSessions = new Map();
const spkDraftSessions = new Map();
const lastPhotoByChat = new Map(); // Simpan foto terakhir agar bisa 1-klik "🔄 Scan Ulang AI"
const settingsAwaitingTime = new Set(); // Menunggu input jam custom HH:MM untuk Rekap Tutup Hari
const settingsAwaitingDeadline = new Map(); // chatId -> "days" | "watime"
const settingsAwaitingHeartbeat = new Set(); // Menunggu input URL Healthchecks.io / Cloud Heartbeat
const kasbonSessions = new Map(); // Sesi catat / edit / cicil Piutang & Kasbon Karyawan
const poDeadlineSessions = new Map(); // Sesi ubah tanggal target deadline PO (+ validasi & WA)
const reqTolakSessions = new Map(); // Sesi alasan tolak permohonan Minta Kerjaan CMT
const waPendingPayload = new Map(); // id -> { phone, vendor, title, text } untuk konfirmasi YES/NO kirim WA
const inFlightPrints = new Set(); // Anti double-click / double-print lock

function findLastPrintRecord(docCode) {
  const target = String(docCode || "").trim().toUpperCase();
  if (!target) return null;
  return readHistory().find((h) => String(h?.docNo || "").trim().toUpperCase() === target) || null;
}

function getUserRole(chatId) {
  const sid = String(chatId);
  if (cfg.allowedChatIds.length === 0) return "owner";
  if (cfg.allowedChatIds.includes(sid)) return "owner";
  if (cfg.adminChatIds.includes(sid)) return "admin";
  return null;
}

function isAuthorized(chatId) {
  return getUserRole(chatId) !== null;
}

function isOwner(chatId) {
  return getUserRole(chatId) === "owner";
}

function buildMainMenuKeyboard(chatId = null) {
  const owner = chatId === null ? true : isOwner(chatId);
  if (!owner) {
    // Menu ringkas & rapi khusus Admin Gudang / Kepala Potong
    return {
      inline_keyboard: [
        [
          { text: "🖨️ 1 Ceklist", callback_data: "qty:1" },
          { text: "🖨️ 2 Ceklist", callback_data: "qty:2" },
          { text: "🖨️ 3 Ceklist", callback_data: "qty:3" },
        ],
        [
          { text: "📸 Buat SPK (OCR)", callback_data: "spkdraft:start" },
          { text: "📥 Input Roll (Draft)", callback_data: "beli:start" },
        ],
        [
          { text: "🧵 Kain & Roll", callback_data: "kainpg:0" },
          { text: "🧷 Bahan Pendukung", callback_data: "bahanpg:0" },
        ],
        [
          { text: "📦 Barang Jadi", callback_data: "brgpg:0" },
          { text: "📄 SPK Potong", callback_data: "potpg:all:0" },
        ],
        [
          { text: "📋 PO Jahit", callback_data: "popg:aktif:0" },
          { text: "🏷️ Label Zebra", callback_data: "lbl:start" },
        ],
        [
          { text: "🖨️ Status Printer", callback_data: "cmd:status" },
        ],
      ],
    };
  }
  // Executive Command Center Hub (6 baris rapi & terstruktur)
  return {
    inline_keyboard: [
      [
        { text: "🖨️ 1 Ceklist", callback_data: "qty:1" },
        { text: "🖨️ 2 Ceklist", callback_data: "qty:2" },
        { text: "🖨️ 3 Ceklist", callback_data: "qty:3" },
      ],
      [
        { text: "📸 Buat SPK (OCR)", callback_data: "spkdraft:start" },
        { text: "📥 Input Roll Kain", callback_data: "beli:start" },
      ],
      [
        { text: "🏭 Produksi & SPK", callback_data: "hub:produksi" },
        { text: "📦 Gudang & Stok", callback_data: "hub:gudang" },
      ],
      [
        { text: "💰 Keuangan & Gaji", callback_data: "hub:keuangan" },
        { text: "📊 Laporan & Online", callback_data: "hub:laporan" },
      ],
      [
        { text: "📈 Ringkasan Hari Ini", callback_data: "cmd:ringkasan" },
        { text: "⏰ Deadline & WA", callback_data: "cmd:deadline" },
      ],
      [
        { text: "⚙️ Printer & Sistem", callback_data: "hub:sistem" },
      ],
    ],
  };
}

function buildTukangKeyboard(master) {
  const rows = [];
  for (let i = 0; i < master.tukangList.length; i += 2) {
    const pair = master.tukangList.slice(i, i + 2).map((t) => ({
      text: `✂️ ${t.kode ? `[${t.kode}] ` : ""}${t.nama}`,
      callback_data: `tk:${t.id}`,
    }));
    rows.push(pair);
  }
  rows.push([{ text: "📝 Kosong (Tulis Tangan)", callback_data: "tk:none" }]);
  rows.push([{ text: "❌ Batal", callback_data: "cancel" }]);
  return { inline_keyboard: rows };
}

function formatKainListDetail(kains) {
  return (Array.isArray(kains) ? kains : []).slice(0, 14).map((k, idx) => {
    const availRolls = (k.rolls || []).filter((r) => !r?.used && !r?.booked && Number(r?.meter || 0) > 0);
    const totalM = availRolls.reduce((s, r) => s + Number(r.meter || 0), 0) || Number(k.stok_meter || 0);
    const warnaPart = k.warna && k.warna !== "-" ? ` · ${escHtml(k.warna)}` : "";
    return `${idx + 1}. <b>${escHtml(k.nama_kain)}</b>${warnaPart}\n   └ <i>${availRolls.length} Roll Tersedia · ${Math.round(totalM).toLocaleString("id-ID")} m</i>`;
  }).join("\n");
}

function buildKainKeyboard(master) {
  const rows = master.kainList.slice(0, 14).map((k, idx) => [
    {
      text: `${idx + 1}. ${k.nama_kain}`,
      callback_data: `kn:${k.id}`,
    },
  ]);
  rows.push([{ text: "❌ Batal", callback_data: "cancel" }]);
  return { inline_keyboard: rows };
}

function buildModelKeyboard(master) {
  const rows = [];
  const cats = master.kategoriList.slice(0, 20);
  for (let i = 0; i < cats.length; i += 2) {
    rows.push(
      cats.slice(i, i + 2).map((c) => ({
        text: `👖 ${c.nama}`,
        callback_data: `md:${c.id}`,
      }))
    );
  }
  rows.push([{ text: "📝 Kosong (Tulis Tangan)", callback_data: "md:none" }]);
  rows.push([{ text: "❌ Batal", callback_data: "cancel" }]);
  return { inline_keyboard: rows };
}

function buildCmtKeyboard(master, modelNama) {
  const cmts = filterSmartCmt(master.vendorList, modelNama, master.cmtLoadMap).slice(0, 12);
  const rows = cmts.map((v) => {
    const rateStr = v._rate > 0 ? ` · Rp ${fmtNum(v._rate)}` : "";
    const loadStr = v._loadPcs > 0 ? ` · Beban ${fmtNum(v._loadPcs)} pcs` : " · Longgar";
    return [
      {
        text: `🏭 ${v.nama}${rateStr}${loadStr}`,
        callback_data: `cm:${v.id}`,
      },
    ];
  });
  rows.push([{ text: "⏭️ Lewati / Kosong (Opsional)", callback_data: "cm:none" }]);
  rows.push([{ text: "❌ Batal", callback_data: "cancel" }]);
  return { inline_keyboard: rows };
}

function buildSizeKeyboard() {
  const rows = SIZE_PRESETS.map((p) => [{ text: `📏 ${p.label}`, callback_data: `sz:${p.key}` }]);
  rows.push([{ text: "❌ Batal", callback_data: "cancel" }]);
  return { inline_keyboard: rows };
}

async function renderSummary(chatId, messageId, st) {
  const [bridge, qRes] = await Promise.all([
    getBridgeStatus(),
    apiFetch(`/api/nota-potong-queue?_fresh=1&_t=${Date.now()}`).catch(() => ({})),
  ]);
  const printerName = bridge?.detectedLq310 || "Belum terdeteksi";
  const startNo = formatPoNo(st.startSeq);
  const endNo = st.qty > 1 ? formatPoNo(st.startSeq + st.qty - 1) : startNo;
  const poRange = st.qty > 1 ? `${startNo} s/d ${endNo}` : startNo;
  const availRolls = (st.kain?.rolls || []).filter((r) => !r?.used && !r?.booked && Number(r?.meter || 0) > 0);
  const bookedRolls = (st.kain?.rolls || []).filter((r) => !r?.used && r?.booked === true);
  const totalM = availRolls.reduce((s, r) => s + Number(r.meter || 0), 0) || Number(st.kain?.stok_meter || 0);
  const paperLabel = st.paperSize === "full" ? '9.5" × 11" (Full)' : '9.5" × 5.5" (Bagi 2)';
  const tearLabel = st.tearOffMm > 0 ? `Auto-Sobek +${st.tearOffMm}mm` : "Auto-Sobek Off";

  // Deteksi duplikat nomor PO di rentang cetak terhadap SPK Potong (Draft/Terbit) & Antrean Cetak
  const potList = Array.isArray(st.master?.potList) ? st.master.potList : [];
  const qItems = Array.isArray(qRes?.queue) ? qRes.queue : Array.isArray(qRes?.items) ? qRes.items : [];
  const conflicts = [];
  for (let i = 0; i < st.qty; i++) {
    const n = st.startSeq + i;
    const hitPot = potList.find((p) => Number(p.id) === n);
    if (hitPot) {
      const stLbl = String(hitPot.status || "").toLowerCase() === "draft" ? "🟡 Draft" : "🟢 Terbit";
      conflicts.push(`<code>${formatPoNo(n)}</code> (${stLbl} · ${escHtml(hitPot.model || "-")})`);
      continue;
    }
    const hitQ = qItems.find((q) => Number(q.poNum) === n);
    if (hitQ) {
      conflicts.push(`<code>${formatPoNo(n)}</code> (🖨️ Sudah Dicetak)`);
    }
  }
  const safeNextSeq = Math.max(
    Number(qRes?.lastPrintedNum || 0) + 1,
    Number(qRes?.nextPoNum || 0),
    ...potList.map((p) => Number(p.id || 0) + 1),
    ...qItems.map((q) => Number(q.poNum || 0) + 1),
    1
  );
  st.safeNextSeq = safeNextSeq;

  const dupWarn =
    conflicts.length > 0
      ? `\n🔴 <b>PERINGATAN NOMOR PO GANDA!</b>\n` +
        `Nomor berikut sudah dipakai: ${conflicts.slice(0, 5).join(", ")}.\n` +
        `🚫 <i>Tombol Cetak dikunci agar tidak tercetak ganda. Klik tombol <b>🔄 Pakai No Aman</b> di bawah!</i>\n`
      : "";

  const text =
    `📋 <b>KONFIRMASI CETAK CEKLIST POTONG (LQ-310)</b>\n` +
    `━━━━━━━━━━━━━━━━━━━━━━\n` +
    `• <b>Jumlah Cetak</b> : ${st.qty} Lembar\n` +
    `• <b>No Urut PO</b>   : <code>${poRange}</code>\n` +
    `• <b>Tukang Potong</b>: ${escHtml(st.tukangNama || "(Tulis Tangan)")}\n` +
    `• <b>Nama Kain</b>    : ${escHtml(st.kain?.nama_kain || "-")}\n` +
    `  └ <i>Stok: ${availRolls.length} Roll Tersedia (${totalM.toLocaleString("id-ID", { maximumFractionDigits: 1 })} m)${bookedRolls.length > 0 ? ` · ${bookedRolls.length} Booked` : ""}</i>\n` +
    `• <b>Model Pola</b>   : ${escHtml(st.modelNama || "(Tulis Tangan)")}\n` +
    `• <b>Mitra CMT</b>    : ${escHtml(st.cmtNama || "(Opsional / Kosong)")}\n` +
    `• <b>Format Size</b>  : ${escHtml(st.sizePreset.label)}\n` +
    `• <b>Kertas / Feed</b>: ${paperLabel} · ${tearLabel}\n` +
    `• <b>Printer</b>      : ${bridge?.detectedLq310 ? "🟢" : "🔴"} ${escHtml(printerName)}\n` +
    dupWarn +
    `━━━━━━━━━━━━━━━━━━━━━━\n` +
    (conflicts.length > 0
      ? `Pilih nomor aman <code>${formatPoNo(safeNextSeq)}</code> untuk melanjutkan cetak.`
      : `Klik <b>✅ YES, CETAK</b> untuk mencetak otomatis ke Epson LQ-310.`);

  const kb = {
    inline_keyboard: [
      ...(conflicts.length > 0
        ? [
            [
              { text: `🔄 Pakai No Aman (${formatPoNo(safeNextSeq)})`, callback_data: "use_safe_seq" },
              { text: "❌ NO, BATAL", callback_data: "cancel" },
            ],
          ]
        : [
            [
              { text: `✅ YES, CETAK (${st.qty} Lembar)`, callback_data: "do_print" },
              { text: "❌ NO, BATAL", callback_data: "cancel" },
            ],
          ]),
      [
        { text: "👁️ Preview Nota", callback_data: "preview_ceklist" },
        { text: "✏️ Ubah No PO", callback_data: "edit_seq" },
        { text: "🔢 Jumlah", callback_data: "edit_qty" },
      ],
      [
        { text: `📄 Kertas: ${st.paperSize === "full" ? "Full" : "Bagi 2"}`, callback_data: "toggle_paper" },
        { text: `✂️ Sobek: ${st.tearOffMm > 0 ? `+${st.tearOffMm}mm` : "Off"}`, callback_data: "toggle_tear" },
      ],
    ],
  };

  if (messageId) await editMsg(chatId, messageId, text, kb);
  else await sendMsg(chatId, text, kb);
}

async function startWizard(chatId, qty, preselectKainId = null) {
  const loadingMsg = await sendMsg(chatId, `⏳ Mengambil data live dari server...`);
  try {
    const master = await fetchMasterData();
    const preKain = preselectKainId
      ? master.kainList.find((k) => String(k.id) === String(preselectKainId)) || null
      : null;

    const st = {
      step: "tukang",
      qty: Math.max(1, Math.min(20, Number(qty) || 1)),
      startSeq: master.nextSeq,
      master,
      tukangId: null,
      tukangKode: "",
      tukangNama: "",
      kain: preKain,
      modelNama: "",
      cmtNama: "",
      sizePreset: SIZE_PRESETS[0],
      paperSize: cfg.paperSize,
      tearOffMm: cfg.tearOffMm,
      awaitingText: null,
    };
    sessions.set(chatId, st);

    const msgId = loadingMsg?.result?.message_id;
    const text =
      `🖨️ <b>Cetak Ceklist Potong — ${st.qty} Lembar</b>\n` +
      `No PO berikutnya: <code>${formatPoNo(st.startSeq)}</code>` +
      (preKain ? `\nKain terpilih: <b>${escHtml(preKain.nama_kain)}</b>` : "") +
      `\n\n<b>1/5 · Pilih Tukang Potong:</b>`;
    if (msgId) await editMsg(chatId, msgId, text, buildTukangKeyboard(master));
    else await sendMsg(chatId, text, buildTukangKeyboard(master));
  } catch (err) {
    const msgId = loadingMsg?.result?.message_id;
    const errText = `❌ Gagal mengambil data dari server:\n<code>${escHtml(err.message)}</code>`;
    if (msgId) await editMsg(chatId, msgId, errText);
    else await sendMsg(chatId, errText);
  }
}

async function executePrintCeklist(chatId, messageId, st) {
  const bridge = await getBridgeStatus();
  if (!bridge?.detectedLq310) {
    await editMsg(
      chatId,
      messageId,
      `❌ <b>Printer Epson LQ-310 belum terdeteksi di Print Bridge (${escHtml(cfg.bridgeUrl)}).</b>\nPastikan kabel USB & printer menyala lalu coba lagi.`
    );
    return;
  }

  await editMsg(chatId, messageId, `⏳ <b>Mengirim ${st.qty} lembar ceklist ke ${escHtml(bridge.detectedLq310)}...</b>`);

  const printedNos = [];
  try {
    for (let i = 0; i < st.qty; i++) {
      const seqNum = st.startSeq + i;
      const paddedSeq = String(Math.max(1, Number(seqNum) || 1)).padStart(4, "0");
      const noPotong = st.tukangKode ? `${st.tukangKode}-${paddedSeq}` : formatPoNo(seqNum);

      const gen = await apiFetch("/api/print-lq310", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          docType: "ceklist_kain",
          kainList: [st.kain],
          pengaturan: st.master.pengaturan,
          sizes: st.sizePreset.sizes,
          tukangNama: st.tukangNama,
          cmtNama: st.cmtNama,
          modelNama: st.modelNama,
          tanggalBeli: st.kain?.tanggal_beli || "",
          noPotong,
          options: {
            paperSize: st.paperSize,
            tearOffMm: st.tearOffMm,
            returnRawBase64: true,
          },
        }),
      });

      if (!gen?.ok || !gen?.rawBase64) {
        throw new Error(gen?.error || `Gagal generate ESC/P untuk ${noPotong}`);
      }

      const pRes = await fetch(`${cfg.bridgeUrl}/print`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          printerName: bridge.detectedLq310,
          rawBase64: gen.rawBase64,
          docLabel: `Ceklist ${noPotong}`,
        }),
      });
      const pData = await pRes.json().catch(() => ({}));
      if (!pRes.ok || !pData?.ok) {
        throw new Error(pData?.error || `Print Bridge gagal mencetak ${noPotong}`);
      }

      // SINKRON REAL-TIME KE WEB: catat ke /api/nota-potong-queue agar langsung muncul di Form Order Pemotongan Kain!
      await apiFetch("/api/nota-potong-queue", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "record",
          poNum: seqNum,
          code: noPotong,
          tukangId: st.tukangId || null,
          tukangNama: st.tukangNama || "",
          modelNama: st.modelNama || "",
          kainNama: st.kain?.nama_kain || "",
        }),
      }).catch((e) => console.error("Sync nota-potong-queue err:", e.message));

      printedNos.push(noPotong);
      saveLastSeq(seqNum);
      if (i < st.qty - 1) await new Promise((r) => setTimeout(r, 1200));
    }
    apiCache.delete("/api/nota-potong-queue");

    pushHistory({
      type: "Ceklist Potong",
      docNo: printedNos.join(", "),
      detail: `${st.kain?.nama_kain || "-"} · ${st.tukangNama || "Tulis Tangan"} · ${st.modelNama || "-"}`,
    });

    sessions.delete(chatId);
    await editMsg(
      chatId,
      messageId,
      `✅ <b>BERHASIL DICETAK KE EPSON LQ-310!</b>\n` +
        `━━━━━━━━━━━━━━━━━━━━━━\n` +
        `• <b>Printer</b>      : ${escHtml(bridge.detectedLq310)}\n` +
        `• <b>Jumlah</b>       : ${printedNos.length} Lembar\n` +
        `• <b>No PO</b>        : <code>${printedNos.join(", ")}</code>\n` +
        `• <b>Tukang Potong</b>: ${escHtml(st.tukangNama || "-")}\n` +
        `• <b>Kain</b>         : ${escHtml(st.kain?.nama_kain || "-")}\n` +
        `• <b>Model Pola</b>   : ${escHtml(st.modelNama || "-")}\n` +
        `• <b>CMT</b>          : ${escHtml(st.cmtNama || "-")}\n` +
        `• <b>Format Size</b>  : ${escHtml(st.sizePreset.label)}\n` +
        `━━━━━━━━━━━━━━━━━━━━━━\n` +
        `Ketik angka (misal <code>1</code> atau <code>2</code>) untuk cetak berikutnya, atau <code>/menu</code>.`,
      {
        inline_keyboard: [
          [
            { text: "🖨️ Cetak Lagi (1)", callback_data: "qty:1" },
            { text: "📋 Menu Utama", callback_data: "cmd:menu" },
          ],
        ],
      }
    );
  } catch (err) {
    await editMsg(
      chatId,
      messageId,
      `❌ <b>Gagal saat mencetak!</b>\n` +
        (printedNos.length > 0 ? `Sudah tercetak: <code>${printedNos.join(", ")}</code>\n` : "") +
        `Error: <code>${escHtml(err.message)}</code>`
    );
  }
}

// ── Fitur Informatif & Cetak Ulang SPK Potong / PO Jahit ──
async function sendRingkasan(chatId) {
  const m = await sendMsg(chatId, "⏳ Menyusun ringkasan operasional harian...");
  const msgId = m?.result?.message_id;
  try {
    const [master, bridge] = await Promise.all([fetchMasterData(), getBridgeStatus()]);
    let totalAvailRolls = 0;
    let totalBookedRolls = 0;
    let totalUsedRolls = 0;
    let totalMeter = 0;

    for (const k of master.allKain) {
      const rolls = k.rolls || [];
      totalAvailRolls += rolls.filter((r) => !r?.used && !r?.booked && Number(r?.meter || 0) > 0).length;
      totalBookedRolls += rolls.filter((r) => !r?.used && r?.booked === true).length;
      totalUsedRolls += rolls.filter((r) => r?.used === true).length;
      totalMeter += Number(k.stok_meter || 0);
    }

    const draftPot = master.potList.filter((p) => p.status === "Draft").length;
    const readyPot = master.potList.filter((p) => {
      if (p.status === "Draft") return false;
      const sisa = (p.sizeBreakdown || []).reduce((s, x) => s + (x.sisa !== undefined ? Number(x.sisa) : Number(x.jumlah) || 0), 0);
      return sisa > 0;
    }).length;

    const activePo = master.poList.filter((p) => isPoActive(p));
    const totalActivePcs = activePo.reduce((s, p) => {
      const tot = Number(p.jumlahTerbit ?? p.total_pcs ?? p.jumlah ?? 0);
      const done = Number(p.totalDisetujui ?? p.jumlah_selesai ?? p.totalDiambil ?? 0);
      return s + Math.max(0, tot - done);
    }, 0);

    const todayStr = new Date().toISOString().slice(0, 10);
    const overduePo = activePo.filter((p) => {
      const dl = p.target_selesai || p.deadline || "";
      return dl && dl < todayStr;
    }).length;

    const namaUsaha = master.pengaturan?.nama_usaha || "KONVEKSI APPS";
    const text =
      `📊 <b>RINGKASAN HARIAN — ${escHtml(namaUsaha)}</b>\n` +
      `━━━━━━━━━━━━━━━━━━━━━━\n` +
      `🧵 <b>GUDANG KAIN MENTAH</b>\n` +
      `• Stok Siap Potong : <b>${totalMeter.toLocaleString("id-ID", { maximumFractionDigits: 1 })} m</b> (${totalAvailRolls} Roll)\n` +
      `• Roll Booked Draft: <b>${totalBookedRolls} Roll</b>\n` +
      `• Roll Terpakai    : ${totalUsedRolls} Roll · ${master.allKain.length} Jenis Kain\n\n` +
      `✂️ <b>PEMOTONGAN KAIN</b>\n` +
      `• Draft (Belum Terbit) : <b>${draftPot} SPK</b>\n` +
      `• Siap Dibagi ke CMT   : <b>${readyPot} SPK</b>\n` +
      `• No PO Potong Berikut : <code>${formatPoNo(master.nextSeq)}</code>\n\n` +
      `🏭 <b>PRODUKSI / CMT AKTIF</b>\n` +
      `• PO Jahit Berjalan : <b>${activePo.length} PO</b> (${fmtNum(totalActivePcs)} pcs sisa)\n` +
      `• Lewat Deadline    : ${overduePo > 0 ? `🔴 <b>${overduePo} PO</b>` : "🟢 0 PO"}\n\n` +
      `🖨️ <b>PRINTER KANTOR</b>\n` +
      `• Epson LQ-310 : ${bridge?.detectedLq310 ? `🟢 ${escHtml(bridge.detectedLq310)}` : "🔴 Offline"}\n` +
      `• Zebra Label  : ${bridge?.detectedZebra ? `🟢 ${escHtml(bridge.detectedZebra)}` : "⚪ Belum terdeteksi"}`;

    const kb = {
      inline_keyboard: [
        [
          { text: "🧵 Detail Kain", callback_data: "cmd:kain" },
          { text: "🏭 Beban CMT", callback_data: "cmd:cmt" },
        ],
        [
          { text: "🖨️ Cetak Ceklist", callback_data: "qty:1" },
          { text: "💰 Rekap Hutang", callback_data: "cmd:hutang" },
        ],
      ],
    };
    if (msgId) await editMsg(chatId, msgId, text, kb);
    else await sendMsg(chatId, text, kb);
  } catch (e) {
    const err = `❌ Gagal memuat ringkasan: <code>${escHtml(e.message)}</code>`;
    if (msgId) await editMsg(chatId, msgId, err);
    else await sendMsg(chatId, err);
  }
}

function buildPaginationRow(prefix, page, totalPages) {
  if (totalPages <= 1) return null;
  const row = [];
  if (page > 0) row.push({ text: "⬅️ Sebelumnya", callback_data: `${prefix}:${page - 1}` });
  row.push({ text: `📄 ${page + 1} / ${totalPages}`, callback_data: "noop" });
  if (page < totalPages - 1) row.push({ text: "Berikutnya ➡️", callback_data: `${prefix}:${page + 1}` });
  return row;
}

async function sendStokKain(chatId, messageId = null, page = 0) {
  let msgId = messageId;
  if (!msgId) {
    const m = await sendMsg(chatId, "⏳ Memuat seluruh katalog stok kain...");
    msgId = m?.result?.message_id;
  }
  try {
    const master = await fetchMasterData();
    const PER_PAGE = 6;
    const total = master.allKain.length;
    const totalPages = Math.max(1, Math.ceil(total / PER_PAGE));
    const safePage = Math.max(0, Math.min(page, totalPages - 1));
    const slice = master.allKain.slice(safePage * PER_PAGE, (safePage + 1) * PER_PAGE);

    const lines = slice.map((k, i) => {
      const idx = safePage * PER_PAGE + i + 1;
      const rolls = k.rolls || [];
      const avail = rolls.filter((r) => !r?.used && !r?.booked && Number(r?.meter || 0) > 0);
      const booked = rolls.filter((r) => !r?.used && r?.booked === true);
      const used = rolls.filter((r) => r?.used === true);
      const meterAvail = avail.reduce((s, r) => s + Number(r.meter || 0), 0);
      const meterBooked = booked.reduce((s, r) => s + Number(r.meter || 0), 0);
      const meterUsed = used.reduce((s, r) => s + Number(r.meter || 0), 0);
      const harga = Number(k.harga_beli || 0) > 0 ? ` · ${fmtRp(k.harga_beli)}/m` : "";
      return (
        `${idx}. <b>${escHtml(k.nama_kain)}</b> (${escHtml(k.warna || "-")})${harga}\n` +
        `   ├ 🟢 Tersedia: <b>${avail.length} Roll</b> (${meterAvail.toLocaleString("id-ID", { maximumFractionDigits: 1 })} m)\n` +
        `   ├ 🟣 Draft/Booked: <b>${booked.length} Roll</b> (${meterBooked.toLocaleString("id-ID", { maximumFractionDigits: 1 })} m)\n` +
        `   └ ⚪ Terpakai: <b>${used.length} Roll</b> (${meterUsed.toLocaleString("id-ID", { maximumFractionDigits: 1 })} m)`
      );
    });

    const text =
      `🧵 <b>SEMUA STOK KAIN GUDANG (${total} Jenis · Hal ${safePage + 1}/${totalPages})</b>\n` +
      `━━━━━━━━━━━━━━━━━━━━━━\n` +
      (lines.length ? lines.join("\n\n") : "<i>Belum ada data kain.</i>") +
      `\n\nKlik kain di bawah untuk <b>lihat rincian roll</b> atau <b>cetak ceklist</b>:`;

    const kbRows = slice.map((k) => [
      { text: `🔍 Roll: ${k.nama_kain}`, callback_data: `rolls:${k.id}:all:0` },
      { text: `🖨️ Ceklist`, callback_data: `quickkain:${k.id}` },
    ]);
    const pgRow = buildPaginationRow("kainpg", safePage, totalPages);
    if (pgRow) kbRows.push(pgRow);
    kbRows.push([
      { text: "🧷 Bahan Pendukung", callback_data: "bahanpg:0" },
      { text: "📋 Menu Utama", callback_data: "cmd:menu" },
    ]);

    if (msgId) await editMsg(chatId, msgId, text, { inline_keyboard: kbRows });
    else await sendMsg(chatId, text, { inline_keyboard: kbRows });
  } catch (e) {
    const err = `❌ Gagal memuat stok kain: <code>${escHtml(e.message)}</code>`;
    if (msgId) await editMsg(chatId, msgId, err);
    else await sendMsg(chatId, err);
  }
}

async function sendDetailRolls(chatId, messageId, kainId, filter = "all", page = 0) {
  try {
    const master = await fetchMasterData();
    const kain = master.allKain.find((k) => String(k.id) === String(kainId));
    if (!kain) {
      await editMsg(chatId, messageId, "❌ Data kain tidak ditemukan.");
      return;
    }
    const allRolls = (kain.rolls || []).map((r, i) => {
      const status = r?.used ? "used" : r?.booked ? "booked" : "avail";
      return { ...r, _idx: i + 1, _status: status };
    });
    const cntAvail = allRolls.filter((r) => r._status === "avail").length;
    const cntBooked = allRolls.filter((r) => r._status === "booked").length;
    const cntUsed = allRolls.filter((r) => r._status === "used").length;

    const filtered = filter === "all" ? allRolls : allRolls.filter((r) => r._status === filter);
    const PER_PAGE = 25;
    const totalPages = Math.max(1, Math.ceil(filtered.length / PER_PAGE));
    const safePage = Math.max(0, Math.min(page, totalPages - 1));
    const slice = filtered.slice(safePage * PER_PAGE, (safePage + 1) * PER_PAGE);

    const filterLabel =
      filter === "avail" ? "🟢 Tersedia" : filter === "booked" ? "🟣 Booked (Draft)" : filter === "used" ? "⚪ Terpakai" : "📋 Semua Roll";

    const lines = slice.map((r) => {
      const icon = r._status === "avail" ? "🟢" : r._status === "booked" ? "🟣" : "⚪";
      const stTxt = r._status === "avail" ? "Tersedia" : r._status === "booked" ? `Draft ${r.booked_po || ""}` : `Terpakai ${r.used_po || ""}`;
      const mVal = Number(r.meter || 0).toLocaleString("id-ID", { maximumFractionDigits: 2 });
      return `${icon} <b>#${r._idx}</b> · <code>${mVal} m</code> — ${escHtml(stTxt.trim())}`;
    });

    const totalM = filtered.reduce((s, r) => s + Number(r.meter || 0), 0);
    const text =
      `🔍 <b>RINCIAN ROLL: ${escHtml(kain.nama_kain)}</b>\n` +
      `Filter: <b>${filterLabel}</b> (${filtered.length} Roll · ${totalM.toLocaleString("id-ID", { maximumFractionDigits: 1 })} m)\n` +
      `Ringkasan: 🟢 ${cntAvail} Tersedia · 🟣 ${cntBooked} Draft · ⚪ ${cntUsed} Terpakai\n` +
      `━━━━━━━━━━━━━━━━━━━━━━\n` +
      (lines.length ? lines.join("\n") : "<i>Tidak ada roll pada filter ini.</i>") +
      `\n\n<i>Halaman ${safePage + 1} dari ${totalPages}</i>`;

    const kbRows = [
      [
        { text: `${filter === "all" ? "• " : ""}Semua (${allRolls.length})`, callback_data: `rolls:${kain.id}:all:0` },
        { text: `${filter === "avail" ? "• " : ""}🟢 Tersedia (${cntAvail})`, callback_data: `rolls:${kain.id}:avail:0` },
      ],
      [
        { text: `${filter === "booked" ? "• " : ""}🟣 Draft (${cntBooked})`, callback_data: `rolls:${kain.id}:booked:0` },
        { text: `${filter === "used" ? "• " : ""}⚪ Terpakai (${cntUsed})`, callback_data: `rolls:${kain.id}:used:0` },
      ],
    ];
    const pgRow = buildPaginationRow(`rolls:${kain.id}:${filter}`, safePage, totalPages);
    if (pgRow) kbRows.push(pgRow);
    kbRows.push([
      { text: "🖨️ Cetak Ceklist Kain Ini", callback_data: `quickkain:${kain.id}` },
      { text: "⬅️ Kembali ke Kain", callback_data: "kainpg:0" },
    ]);

    await editMsg(chatId, messageId, text, { inline_keyboard: kbRows });
  } catch (e) {
    await editMsg(chatId, messageId, `❌ Gagal memuat rincian roll: <code>${escHtml(e.message)}</code>`);
  }
}

async function sendBahanPendukung(chatId, messageId = null, page = 0) {
  let msgId = messageId;
  if (!msgId) {
    const m = await sendMsg(chatId, "⏳ Memuat seluruh stok bahan pendukung & aksesoris...");
    msgId = m?.result?.message_id;
  }
  try {
    const itemsRes = await apiFetch(`/api/item-pendukung?_t=${Date.now()}`);
    const list = Array.isArray(itemsRes) ? itemsRes : [];
    const PER_PAGE = 12;
    const totalPages = Math.max(1, Math.ceil(list.length / PER_PAGE));
    const safePage = Math.max(0, Math.min(page, totalPages - 1));
    const slice = list.slice(safePage * PER_PAGE, (safePage + 1) * PER_PAGE);

    const lines = slice.map((it, i) => {
      const idx = safePage * PER_PAGE + i + 1;
      const stok = Number(it.stok || 0);
      const minStok = Number(it.stok_minimum || 0);
      const icon = stok <= 0 ? "🔴" : minStok > 0 && stok <= minStok ? "🟡" : "🟢";
      const harga = Number(it.harga_beli || 0) > 0 ? ` · ${fmtRp(it.harga_beli)}/${escHtml(it.satuan || "pcs")}` : "";
      return (
        `${idx}. ${icon} <b>${escHtml(it.nama)}</b> [${escHtml(it.kategori || "-")}]\n` +
        `   └ Stok: <b>${fmtNum(stok)} ${escHtml(it.satuan || "pcs")}</b>${harga}`
      );
    });

    const text =
      `🧷 <b>SEMUA BAHAN PENDUKUNG &amp; AKSESORIS (${list.length} Item · Hal ${safePage + 1}/${totalPages})</b>\n` +
      `━━━━━━━━━━━━━━━━━━━━━━\n` +
      (lines.length ? lines.join("\n\n") : "<i>Belum ada data bahan pendukung.</i>");

    const kbRows = [];
    const pgRow = buildPaginationRow("bahanpg", safePage, totalPages);
    if (pgRow) kbRows.push(pgRow);
    kbRows.push([
      { text: "🧵 Semua Kain & Roll", callback_data: "kainpg:0" },
      { text: "📋 Menu Utama", callback_data: "cmd:menu" },
    ]);

    if (msgId) await editMsg(chatId, msgId, text, { inline_keyboard: kbRows });
    else await sendMsg(chatId, text, { inline_keyboard: kbRows });
  } catch (e) {
    const err = `❌ Gagal memuat bahan pendukung: <code>${escHtml(e.message)}</code>`;
    if (msgId) await editMsg(chatId, msgId, err);
    else await sendMsg(chatId, err);
  }
}

async function sendBebanCmt(chatId, messageId = null, page = 0) {
  let msgId = messageId;
  if (!msgId) {
    const m = await sendMsg(chatId, "⏳ Menghitung beban kerja seluruh CMT real-time...");
    msgId = m?.result?.message_id;
  }
  try {
    const master = await fetchMasterData();
    const cmts = filterSmartCmt(master.vendorList, "", master.cmtLoadMap).sort(
      (a, b) => b._loadPo - a._loadPo || b._loadPcs - a._loadPcs
    );
    const PER_PAGE = 8;
    const totalPages = Math.max(1, Math.ceil(cmts.length / PER_PAGE));
    const safePage = Math.max(0, Math.min(page, totalPages - 1));
    const slice = cmts.slice(safePage * PER_PAGE, (safePage + 1) * PER_PAGE);

    const lines = slice.map((v, i) => {
      const idx = safePage * PER_PAGE + i + 1;
      const badge = v._loadPo === 0 ? "🟢 Longgar" : v._loadPo <= 2 ? "🟡 Sedang" : "🔴 Padat";
      const tarifStr =
        v._tarifEntries.length > 0
          ? v._tarifEntries.map(([k, val]) => `${k}: ${fmtRp(val)}`).join(" · ")
          : v._rate > 0
            ? `Default: ${fmtRp(v._rate)}/pcs`
            : "Belum diatur";
      return (
        `${idx}. <b>${escHtml(v.nama)}</b> ${badge}\n` +
        `   ├ PO Aktif: <b>${v._loadPo} PO</b> (<b>${fmtNum(v._loadPcs)} pcs</b>)\n` +
        `   └ Tarif: <i>${escHtml(tarifStr)}</i>`
      );
    });
    const text =
      `🏭 <b>SEMUA MITRA CMT — BEBAN &amp; TARIF (${cmts.length} · Hal ${safePage + 1}/${totalPages})</b>\n` +
      `━━━━━━━━━━━━━━━━━━━━━━\n` +
      (lines.length ? lines.join("\n\n") : "<i>Belum ada vendor CMT aktif.</i>");

    const kbRows = [];
    const pgRow = buildPaginationRow("cmtpg", safePage, totalPages);
    if (pgRow) kbRows.push(pgRow);
    kbRows.push([
      { text: "🔄 Refresh", callback_data: `cmtpg:${safePage}` },
      { text: "🖨️ Cetak Ceklist", callback_data: "qty:1" },
    ]);
    kbRows.push([{ text: "📋 Menu Utama", callback_data: "cmd:menu" }]);

    if (msgId) await editMsg(chatId, msgId, text, { inline_keyboard: kbRows });
    else await sendMsg(chatId, text, { inline_keyboard: kbRows });
  } catch (e) {
    const err = `❌ Gagal memuat beban CMT: <code>${escHtml(e.message)}</code>`;
    if (msgId) await editMsg(chatId, msgId, err);
    else await sendMsg(chatId, err);
  }
}

async function sendDaftarPotong(chatId, messageId = null, filter = "all", page = 0) {
  let msgId = messageId;
  if (!msgId) {
    const m = await sendMsg(chatId, "⏳ Memuat seluruh SPK Potong...");
    msgId = m?.result?.message_id;
  }
  try {
    const master = await fetchMasterData();
    const allSorted = [...master.potList].sort((a, b) => Number(b.id || 0) - Number(a.id || 0));
    const cntDraft = allSorted.filter((p) => p.status === "Draft").length;
    const cntTerbit = allSorted.filter((p) => p.status !== "Draft").length;
    const filtered =
      filter === "draft"
        ? allSorted.filter((p) => p.status === "Draft")
        : filter === "terbit"
          ? allSorted.filter((p) => p.status !== "Draft")
          : allSorted;

    const PER_PAGE = 8;
    const totalPages = Math.max(1, Math.ceil(filtered.length / PER_PAGE));
    const safePage = Math.max(0, Math.min(page, totalPages - 1));
    const slice = filtered.slice(safePage * PER_PAGE, (safePage + 1) * PER_PAGE);

    const lines = slice.map((p) => {
      const no = formatPoNo(p.id);
      const totalPcs = (p.sizeBreakdown || []).reduce((s, x) => s + (Number(x.jumlah) || 0), 0);
      const icon = p.status === "Draft" ? "🟡 Draft" : "🟢 Terbit";
      return (
        `• <code>${no}</code> ${icon} (${escHtml(p.tanggal || "-")})\n` +
        `  ${escHtml(p.model || "-")} · ${escHtml(p.nama_barang || "-")} · <b>${fmtNum(totalPcs)} pcs</b> (${escHtml(p.tukang_potong_nama || "-")})`
      );
    });

    const text =
      `✂️ <b>SEMUA SPK POTONG (${filtered.length} · Hal ${safePage + 1}/${totalPages})</b>\n` +
      `Ringkasan: 🟡 ${cntDraft} Draft · 🟢 ${cntTerbit} Terbit\n` +
      `━━━━━━━━━━━━━━━━━━━━━━\n` +
      (lines.length ? lines.join("\n\n") : "<i>Tidak ada data pemotongan pada filter ini.</i>") +
      `\n\nKlik tombol untuk <b>cetak ulang SPK Potong</b> ke LQ-310:`;

    const kbRows = [
      [
        { text: `${filter === "all" ? "• " : ""}Semua (${allSorted.length})`, callback_data: "potpg:all:0" },
        { text: `${filter === "draft" ? "• " : ""}🟡 Draft (${cntDraft})`, callback_data: "potpg:draft:0" },
        { text: `${filter === "terbit" ? "• " : ""}🟢 Terbit (${cntTerbit})`, callback_data: "potpg:terbit:0" },
      ],
    ];
    for (let i = 0; i < slice.length; i += 2) {
      kbRows.push(
        slice.slice(i, i + 2).map((p) => ({
          text: `🖨️ ${formatPoNo(p.id)}`,
          callback_data: `printpot:${p.id}`,
        }))
      );
    }
    const pgRow = buildPaginationRow(`potpg:${filter}`, safePage, totalPages);
    if (pgRow) kbRows.push(pgRow);
    kbRows.push([{ text: "📋 Menu Utama", callback_data: "cmd:menu" }]);

    if (msgId) await editMsg(chatId, msgId, text, { inline_keyboard: kbRows });
    else await sendMsg(chatId, text, { inline_keyboard: kbRows });
  } catch (e) {
    const err = `❌ Gagal memuat SPK Potong: <code>${escHtml(e.message)}</code>`;
    if (msgId) await editMsg(chatId, msgId, err);
    else await sendMsg(chatId, err);
  }
}

async function previewExistingSpkPotong(chatId, messageId, potId) {
  try {
    const master = await fetchMasterData();
    const pot = master.potList.find((p) => String(p.id) === String(potId));
    if (!pot) {
      await editMsg(chatId, messageId, "⚠️ Data SPK Potong tidak ditemukan.");
      return;
    }
    const tukang = master.tukangList.find((t) => String(t.id) === String(pot.tukang_potong_id));
    const tkNama = tukang ? `${tukang.nama}${tukang.kode ? ` [${tukang.kode}]` : ""}` : pot.tukang_potong_nama || "-";
    const sb = Array.isArray(pot.sizeBreakdown) ? pot.sizeBreakdown : [];
    const totPcs = sb.reduce((s, x) => s + (Number(x.jumlah) || 0), 0);
    const sizeText = sb.length > 0 ? sb.map((x) => `${x.size}:${x.jumlah}`).join(" · ") : "-";
    const paperLbl = cfg.paperSize === "full" ? "Full A4 / 11\"" : "Half Letter (1/2 Kertas)";
    const docCode = formatPoNo(pot.id);
    const prevPrint = findLastPrintRecord(docCode);
    const prevWarn = prevPrint
      ? `\n⚠️ <b>PERINGATAN: <code>${escHtml(docCode)}</code> SUDAH PERNAH DICETAK</b> pada <code>${escHtml(prevPrint.at || "-")}</code>!\n<i>Hanya cetak lagi jika memang butuh salinan (kertas rusak/hilang).</i>\n`
      : "";

    await editMsg(
      chatId,
      messageId,
      `📄 <b>PREVIEW CETAK SPK POTONG (EPSON LQ-310)</b>\n` +
        `━━━━━━━━━━━━━━━━━━━━━━\n` +
        `• <b>No SPK</b>        : <code>${docCode}</code>\n` +
        `• <b>Tanggal</b>       : ${escHtml(pot.tanggal || "-")}\n` +
        `• <b>Tukang Potong</b> : <b>${escHtml(tkNama)}</b>\n` +
        `• <b>Nama Kain</b>     : ${escHtml(pot.nama_barang || "-")}\n` +
        `• <b>Model Pola</b>    : <b>${escHtml(pot.model || "-")}</b>\n` +
        `• <b>Total Potong</b>  : <b>${fmtNum(totPcs)} pcs</b>\n` +
        `• <b>Rincian Size</b>  : <code>${escHtml(sizeText)}</code>\n` +
        `• <b>Kertas</b>        : ${paperLbl} (<b>1× Cetak</b>)\n` +
        prevWarn +
        `━━━━━━━━━━━━━━━━━━━━━━\n` +
        `Apakah Anda yakin ingin <b>MENCETAK</b> SPK Potong ini sekarang?`,
      {
        inline_keyboard: [
          [
            { text: prevPrint ? "⚠️ YES, CETAK ULANG (COPY)" : "✅ YES, CETAK 1× SEKARANG", callback_data: `printpot_yes:${pot.id}` },
            { text: "❌ NO, BATAL", callback_data: "potpg:all:0" },
          ],
        ],
      }
    );
  } catch (e) {
    await editMsg(chatId, messageId, `❌ Gagal memuat preview SPK Potong: <code>${escHtml(e.message)}</code>`);
  }
}

async function printExistingSpkPotong(chatId, messageId, potId) {
  const lockKey = `pot:${potId}`;
  if (inFlightPrints.has(lockKey)) return; // Anti double-tap!
  inFlightPrints.add(lockKey);
  await editMsg(chatId, messageId, `⏳ Mencetak 1× <code>${formatPoNo(potId)}</code> ke Epson LQ-310...`);
  try {
    const [master, bridge] = await Promise.all([fetchMasterData(), getBridgeStatus()]);
    if (!bridge?.detectedLq310) throw new Error("Printer Epson LQ-310 belum terdeteksi di Print Bridge");
    const pot = master.potList.find((p) => String(p.id) === String(potId));
    if (!pot) throw new Error("Data SPK Potong tidak ditemukan");
    const tukang = master.tukangList.find((t) => String(t.id) === String(pot.tukang_potong_id)) || {
      nama: pot.tukang_potong_nama || "-",
      kode: "-",
    };

    const gen = await apiFetch("/api/print-lq310", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        docType: "po_potongan",
        pemotongan: pot,
        tukang,
        pengaturan: master.pengaturan,
        options: { paperSize: cfg.paperSize, ply: "ncr", tearOffMm: cfg.tearOffMm, returnRawBase64: true },
      }),
    });
    if (!gen?.ok || !gen?.rawBase64) throw new Error(gen?.error || "Gagal generate ESC/P SPK Potong");

    const pRes = await fetch(`${cfg.bridgeUrl}/print`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        printerName: bridge.detectedLq310,
        rawBase64: gen.rawBase64,
        docLabel: formatPoNo(pot.id),
      }),
    });
    const pData = await pRes.json().catch(() => ({}));
    if (!pRes.ok || !pData?.ok) throw new Error(pData?.error || "Print Bridge gagal mencetak");

    pushHistory({ type: "SPK Potong", docNo: formatPoNo(pot.id), detail: `${pot.model || "-"} · ${pot.nama_barang || "-"}` });
    await editMsg(
      chatId,
      messageId,
      `✅ <b>SPK Potong <code>${formatPoNo(pot.id)}</code> berhasil dicetak ke ${escHtml(bridge.detectedLq310)}!</b>`,
      { inline_keyboard: [[{ text: "✂️ Daftar SPK Potong", callback_data: "cmd:potong" }, { text: "📋 Menu Utama", callback_data: "cmd:menu" }]] }
    );
  } catch (e) {
    await editMsg(chatId, messageId, `❌ Gagal cetak SPK Potong: <code>${escHtml(e.message)}</code>`);
  } finally {
    inFlightPrints.delete(lockKey);
  }
}

async function sendDaftarPo(chatId, messageId = null, filter = "aktif", page = 0) {
  let msgId = messageId;
  if (!msgId) {
    const m = await sendMsg(chatId, "⏳ Memuat seluruh PO / SPK Jahit...");
    msgId = m?.result?.message_id;
  }
  try {
    const master = await fetchMasterData();
    const allSorted = [...master.poList].sort((a, b) => Number(b.id || 0) - Number(a.id || 0));
    const cntAktif = allSorted.filter((p) => isPoActive(p)).length;
    const cntSelesai = allSorted.length - cntAktif;
    const filtered =
      filter === "aktif"
        ? allSorted.filter((p) => isPoActive(p))
        : filter === "selesai"
          ? allSorted.filter((p) => !isPoActive(p))
          : allSorted;

    const PER_PAGE = 8;
    const totalPages = Math.max(1, Math.ceil(filtered.length / PER_PAGE));
    const safePage = Math.max(0, Math.min(page, totalPages - 1));
    const slice = filtered.slice(safePage * PER_PAGE, (safePage + 1) * PER_PAGE);

    const lines = slice.map((p) => {
      const no = p.noPo || `PO-${p.id}`;
      const vendorObj = master.vendorList.find((v) => Number(v.id) === Number(p.vendorId ?? p.vendor_id));
      const vNama = vendorObj?.nama || p.vendor_nama || p.vendorNama || "-";
      const tot = Number(p.jumlahTerbit ?? p.total_pcs ?? p.jumlah ?? 0);
      const done = Number(p.totalDisetujui ?? p.jumlah_selesai ?? 0);
      const pct = tot > 0 ? Math.round((done / tot) * 100) : 0;
      const dl = p.target_selesai || p.deadline || "";
      const icon = isPoActive(p) ? "🔵" : "✅";
      return (
        `${icon} <code>${escHtml(no)}</code> · <b>${escHtml(vNama)}</b>\n` +
        `  ${escHtml(p.model || p.nama_barang || "-")} · <b>${fmtNum(done)}/${fmtNum(tot)} pcs</b> (${pct}%)` +
        (dl ? ` · Target: ${escHtml(dl)}` : "")
      );
    });

    const text =
      `📋 <b>SEMUA PO / SPK JAHIT (${filtered.length} · Hal ${safePage + 1}/${totalPages})</b>\n` +
      `Ringkasan: 🔵 ${cntAktif} Aktif · ✅ ${cntSelesai} Selesai\n` +
      `━━━━━━━━━━━━━━━━━━━━━━\n` +
      (lines.length ? lines.join("\n\n") : "<i>Tidak ada PO pada filter ini.</i>") +
      `\n\nKlik tombol untuk cetak SPK Jahit ke Epson LQ-310:`;

    const kbRows = [
      [
        { text: `${filter === "aktif" ? "• " : ""}🔵 Aktif (${cntAktif})`, callback_data: "popg:aktif:0" },
        { text: `${filter === "selesai" ? "• " : ""}✅ Selesai (${cntSelesai})`, callback_data: "popg:selesai:0" },
        { text: `${filter === "all" ? "• " : ""}Semua (${allSorted.length})`, callback_data: "popg:all:0" },
      ],
    ];
    for (let i = 0; i < slice.length; i += 2) {
      kbRows.push(
        slice.slice(i, i + 2).map((p) => ({
          text: `🖨️ ${p.noPo || `PO-${p.id}`}`,
          callback_data: `printpo:${p.id}`,
        }))
      );
    }
    const pgRow = buildPaginationRow(`popg:${filter}`, safePage, totalPages);
    if (pgRow) kbRows.push(pgRow);
    kbRows.push([{ text: "🔄 Refresh", callback_data: `popg:${filter}:${safePage}` }, { text: "📋 Menu Utama", callback_data: "cmd:menu" }]);

    if (msgId) await editMsg(chatId, msgId, text, { inline_keyboard: kbRows });
    else await sendMsg(chatId, text, { inline_keyboard: kbRows });
  } catch (e) {
    const err = `❌ Gagal memuat PO Jahit: <code>${escHtml(e.message)}</code>`;
    if (msgId) await editMsg(chatId, msgId, err);
    else await sendMsg(chatId, err);
  }
}

async function previewExistingPoJahit(chatId, messageId, poId) {
  try {
    const master = await fetchMasterData();
    const po = master.poList.find((p) => String(p.id) === String(poId));
    if (!po) {
      await editMsg(chatId, messageId, "⚠️ Data PO / SPK Jahit tidak ditemukan.");
      return;
    }
    const vendor = master.vendorList.find((v) => String(v.id) === String(po.vendorId ?? po.vendor_id));
    const vNama = vendor?.nama || po.vendor_nama || "-";
    const tot = Number(po.jumlahTerbit || 0);
    const done = Number(po.jumlahSelesai || 0);
    const sisa = Math.max(0, tot - done);
    const sb = Array.isArray(po.sizeBreakdown) ? po.sizeBreakdown : [];
    const sizeText = sb.length > 0 ? sb.map((x) => `${x.size}:${x.jumlah}`).join(" · ") : "-";
    const paperLbl = cfg.paperSize === "full" ? "Full A4 / 11\"" : "Half Letter (1/2 Kertas)";
    const docCode = po.noPo || `PO-${po.id}`;
    const prevPrint = findLastPrintRecord(docCode);
    const prevWarn = prevPrint
      ? `\n⚠️ <b>PERINGATAN: <code>${escHtml(docCode)}</code> SUDAH PERNAH DICETAK</b> pada <code>${escHtml(prevPrint.at || "-")}</code>!\n<i>Hanya cetak lagi jika memang butuh salinan (kertas rusak/hilang).</i>\n`
      : "";

    await editMsg(
      chatId,
      messageId,
      `📋 <b>PREVIEW CETAK PO / SPK JAHIT (EPSON LQ-310)</b>\n` +
        `━━━━━━━━━━━━━━━━━━━━━━\n` +
        `• <b>No PO</b>         : <code>${escHtml(docCode)}</code>\n` +
        `• <b>Vendor CMT</b>    : <b>${escHtml(vNama)}</b>\n` +
        `• <b>Model Pola</b>    : <b>${escHtml(po.model || "-")}</b>\n` +
        `• <b>Jumlah / Sisa</b> : <b>${fmtNum(tot)} pcs</b> (Sisa ${fmtNum(sisa)} pcs)\n` +
        `• <b>Target Selesai</b>: ${escHtml(po.targetSelesai || po.target_selesai || "-")}\n` +
        `• <b>Rincian Size</b>  : <code>${escHtml(sizeText)}</code>\n` +
        `• <b>Kertas</b>        : ${paperLbl} (<b>1× Cetak</b>)\n` +
        prevWarn +
        `━━━━━━━━━━━━━━━━━━━━━━\n` +
        `Apakah Anda yakin ingin <b>MENCETAK</b> SPK Jahit ini sekarang?`,
      {
        inline_keyboard: [
          [
            { text: prevPrint ? "⚠️ YES, CETAK ULANG (COPY)" : "✅ YES, CETAK 1× SEKARANG", callback_data: `printpo_yes:${po.id}` },
            { text: "❌ NO, BATAL", callback_data: "popg:aktif:0" },
          ],
          ...(isOwner(chatId) ? [[{ text: "📅 Ubah Target Selesai PO Ini", callback_data: `podl:edit:${po.id}` }]] : []),
        ],
      }
    );
  } catch (e) {
    await editMsg(chatId, messageId, `❌ Gagal memuat preview PO Jahit: <code>${escHtml(e.message)}</code>`);
  }
}

async function printExistingPoJahit(chatId, messageId, poId) {
  const lockKey = `po:${poId}`;
  if (inFlightPrints.has(lockKey)) return; // Anti double-tap!
  inFlightPrints.add(lockKey);
  await editMsg(chatId, messageId, `⏳ Mencetak 1× SPK Jahit ke Epson LQ-310...`);
  try {
    const [master, bridge] = await Promise.all([fetchMasterData(), getBridgeStatus()]);
    if (!bridge?.detectedLq310) throw new Error("Printer Epson LQ-310 belum terdeteksi di Print Bridge");
    const po = master.poList.find((p) => String(p.id) === String(poId));
    if (!po) throw new Error("Data PO Jahit tidak ditemukan");
    const vendor = master.vendorList.find((v) => String(v.id) === String(po.vendorId ?? po.vendor_id)) || { nama: po.vendor_nama || "-" };
    const pemotongan = (po.pemotonganId ?? po.pemotongan_id)
      ? master.potList.find((pt) => String(pt.id) === String(po.pemotonganId ?? po.pemotongan_id))
      : null;

    const gen = await apiFetch("/api/print-lq310", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        docType: "po_jahit",
        po,
        vendor,
        pemotongan,
        pengaturan: master.pengaturan,
        options: { paperSize: cfg.paperSize, ply: "ncr", tearOffMm: cfg.tearOffMm, returnRawBase64: true },
      }),
    });
    if (!gen?.ok || !gen?.rawBase64) throw new Error(gen?.error || "Gagal generate ESC/P SPK Jahit");

    const pRes = await fetch(`${cfg.bridgeUrl}/print`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        printerName: bridge.detectedLq310,
        rawBase64: gen.rawBase64,
        docLabel: po.noPo || `PO-${po.id}`,
      }),
    });
    const pData = await pRes.json().catch(() => ({}));
    if (!pRes.ok || !pData?.ok) throw new Error(pData?.error || "Print Bridge gagal mencetak");

    pushHistory({ type: "SPK Jahit", docNo: po.noPo || `PO-${po.id}`, detail: `${vendor.nama || "-"} · ${po.model || "-"}` });
    await editMsg(
      chatId,
      messageId,
      `✅ <b>SPK Jahit <code>${escHtml(po.noPo || `PO-${po.id}`)}</code> berhasil dicetak ke ${escHtml(bridge.detectedLq310)}!</b>`,
      { inline_keyboard: [[{ text: "📋 Daftar PO Aktif", callback_data: "cmd:po" }, { text: "📋 Menu Utama", callback_data: "cmd:menu" }]] }
    );
  } catch (e) {
    await editMsg(chatId, messageId, `❌ Gagal cetak SPK Jahit: <code>${escHtml(e.message)}</code>`);
  } finally {
    inFlightPrints.delete(lockKey);
  }
}

async function sendRekapHutang(chatId, messageId = null, page = 0) {
  let msgId = messageId;
  if (!msgId) {
    const m = await sendMsg(chatId, "⏳ Menghitung seluruh rekap Buku Hutang real-time...");
    msgId = m?.result?.message_id;
  }
  try {
    const res = await apiFetch(`/api/hutang?includeUpah=true&_t=${Date.now()}`);
    const ring = res?.ringkasan || {};
    const rekapSup = (Array.isArray(res?.rekapSupplier) ? res.rekapSupplier : []).filter((s) => Number(s.sisa_hutang || 0) > 0);
    const upahList = (Array.isArray(res?.hutangUpah) ? res.hutangUpah : []).filter((u) => Number(u.sisaHutang || 0) > 0);

    const combined = [
      ...rekapSup.map((s) => ({
        tag: "🧵 Supplier",
        nama: s.supplier_nama,
        sisa: Number(s.sisa_hutang || 0),
        extra: `${s.po_belum_lunas || 0} PO belum lunas`,
      })),
      ...upahList.map((u) => ({
        tag: "🏭 Upah CMT",
        nama: u.namaVendor,
        sisa: Number(u.sisaHutang || 0),
        extra: `${fmtNum(u.totalPcsSelesai || 0)} pcs selesai`,
      })),
    ];

    const PER_PAGE = 12;
    const totalPages = Math.max(1, Math.ceil(combined.length / PER_PAGE));
    const safePage = Math.max(0, Math.min(page, totalPages - 1));
    const slice = combined.slice(safePage * PER_PAGE, (safePage + 1) * PER_PAGE);

    const lines = slice.map(
      (row, i) => `${safePage * PER_PAGE + i + 1}. ${row.tag} <b>${escHtml(row.nama)}</b>\n   └ <b>${fmtRp(row.sisa)}</b> <i>(${escHtml(row.extra)})</i>`
    );

    const text =
      `💰 <b>SEMUA REKAP BUKU HUTANG (${combined.length} · Hal ${safePage + 1}/${totalPages})</b>\n` +
      `━━━━━━━━━━━━━━━━━━━━━━\n` +
      `• Total Sisa Hutang : <b>${fmtRp(ring.totalSisaHutang || 0)}</b>\n` +
      `• Supplier Kain     : <b>${fmtRp(ring.sisaSupplier || 0)}</b> (${rekapSup.length})\n` +
      `• Upah CMT &amp; Vendor : <b>${fmtRp(ring.sisaUpah || 0)}</b> (${upahList.length})\n` +
      `━━━━━━━━━━━━━━━━━━━━━━\n` +
      (lines.length ? lines.join("\n\n") : "🟢 <i>Semua tagihan sudah lunas!</i>");

    const kbRows = [];
    // Tombol cepat bayar langsung per supplier yang belum lunas
    for (const s of rekapSup.slice(0, 5)) {
      kbRows.push([
        {
          text: `💸 Bayar ${s.supplier_nama} (${fmtRp(s.sisa_hutang)})`,
          callback_data: `paysup:${s.supplier_id}`,
        },
      ]);
    }
    const pgRow = buildPaginationRow("hutpg", safePage, totalPages);
    if (pgRow) kbRows.push(pgRow);
    kbRows.push([{ text: "🔄 Refresh", callback_data: `hutpg:${safePage}` }, { text: "📊 Ringkasan", callback_data: "cmd:ringkasan" }]);
    kbRows.push([{ text: "📋 Menu Utama", callback_data: "cmd:menu" }]);

    if (msgId) await editMsg(chatId, msgId, text, { inline_keyboard: kbRows });
    else await sendMsg(chatId, text, { inline_keyboard: kbRows });
  } catch (e) {
    const err = `⚠️ Rekap hutang tidak bisa dimuat (pastikan akun login di config adalah Owner):\n<code>${escHtml(e.message)}</code>`;
    if (msgId) await editMsg(chatId, msgId, err);
    else await sendMsg(chatId, err);
  }
}

async function sendRiwayatCetak(chatId) {
  const arr = readHistory().slice(0, 10);
  const lines = arr.map((r, i) => `${i + 1}. <b>${escHtml(r.type)}</b> <code>${escHtml(r.docNo)}</code>\n   └ ${escHtml(r.detail)} · <i>${escHtml(r.at)}</i>`);
  await sendMsg(
    chatId,
    `🕒 <b>10 RIWAYAT CETAK TERAKHIR (BOT)</b>\n━━━━━━━━━━━━━━━━━━━━━━\n` +
      (lines.length ? lines.join("\n\n") : "<i>Belum ada riwayat cetak dari bot.</i>"),
    { inline_keyboard: [[{ text: "🖨️ Cetak Ceklist", callback_data: "qty:1" }, { text: "📋 Menu Utama", callback_data: "cmd:menu" }]] }
  );
}

// ── Modul Tambahan Real-Time (Barang Jadi, Tukang Potong, Alur, Pembelian, Online, Piutang, Retur) ──
async function sendStokBarangJadi(chatId, messageId = null, page = 0) {
  let msgId = messageId;
  if (!msgId) {
    const m = await sendMsg(chatId, "⏳ Memuat semua stok Barang Jadi...");
    msgId = m?.result?.message_id;
  }
  try {
    const res = await apiFetch(`/api/barang?_t=${Date.now()}`);
    const list = Array.isArray(res) ? res : [];
    const totalAllPcs = list.reduce((s, b) => s + Number(b.stok || 0), 0);
    const PER_PAGE = 8;
    const totalPages = Math.max(1, Math.ceil(list.length / PER_PAGE));
    const safePage = Math.max(0, Math.min(page, totalPages - 1));
    const slice = list.slice(safePage * PER_PAGE, (safePage + 1) * PER_PAGE);

    const lines = slice.map((b, i) => {
      const idx = safePage * PER_PAGE + i + 1;
      const stok = Number(b.stok || 0);
      const sizeArr = Array.isArray(b.sizes) ? b.sizes.filter((x) => Number(x.jumlah || x.sisa || 0) > 0) : [];
      const sizeStr = sizeArr.length
        ? sizeArr.map((x) => `${x.size}:${x.jumlah ?? x.sisa}`).join(" · ")
        : "Belum ada rincian size";
      const harga = Number(b.harga_jual || 0) > 0 ? ` · ${fmtRp(b.harga_jual)}` : "";
      return (
        `${idx}. <b>${escHtml(b.nama_barang || b.nama || "-")}</b>${b.kode ? ` <code>${escHtml(b.kode)}</code>` : ""}\n` +
        `   ├ Stok: <b>${fmtNum(stok)} pcs</b>${harga}\n` +
        `   └ Size: <i>${escHtml(sizeStr)}</i>`
      );
    });

    const text =
      `📦 <b>SEMUA STOK BARANG JADI (${list.length} Produk · ${fmtNum(totalAllPcs)} pcs · Hal ${safePage + 1}/${totalPages})</b>\n` +
      `━━━━━━━━━━━━━━━━━━━━━━\n` +
      (lines.length ? lines.join("\n\n") : "<i>Belum ada data barang jadi.</i>");

    const kbRows = [];
    const pgRow = buildPaginationRow("brgpg", safePage, totalPages);
    if (pgRow) kbRows.push(pgRow);
    kbRows.push([{ text: "🔄 Refresh", callback_data: `brgpg:${safePage}` }, { text: "📋 Menu Utama", callback_data: "cmd:menu" }]);

    if (msgId) await editMsg(chatId, msgId, text, { inline_keyboard: kbRows });
    else await sendMsg(chatId, text, { inline_keyboard: kbRows });
  } catch (e) {
    const err = `❌ Gagal memuat Barang Jadi: <code>${escHtml(e.message)}</code>`;
    if (msgId) await editMsg(chatId, msgId, err);
    else await sendMsg(chatId, err);
  }
}

async function sendTukangPotong(chatId, messageId = null, page = 0) {
  let msgId = messageId;
  if (!msgId) {
    const m = await sendMsg(chatId, "⏳ Menghitung rekap Tukang Potong & upah...");
    msgId = m?.result?.message_id;
  }
  try {
    const master = await fetchMasterData();
    const rows = master.tukangList.map((t) => {
      const pots = master.potList.filter((p) => String(p.tukang_potong_id) === String(t.id));
      const terbit = pots.filter((p) => p.status !== "Draft");
      const draft = pots.filter((p) => p.status === "Draft");
      const totalPcsTerbit = terbit.reduce(
        (s, p) => s + (p.sizeBreakdown || []).reduce((s2, x) => s2 + (Number(x.jumlah) || 0), 0),
        0
      );
      const tarif = Number(t.tarif_per_pcs || 0);
      return {
        ...t,
        _terbitCount: terbit.length,
        _draftCount: draft.length,
        _totalPcs: totalPcsTerbit,
        _tarif: tarif,
        _totalUpah: tarif * totalPcsTerbit,
      };
    });

    const PER_PAGE = 8;
    const totalPages = Math.max(1, Math.ceil(rows.length / PER_PAGE));
    const safePage = Math.max(0, Math.min(page, totalPages - 1));
    const slice = rows.slice(safePage * PER_PAGE, (safePage + 1) * PER_PAGE);

    const lines = slice.map((t, i) => {
      const idx = safePage * PER_PAGE + i + 1;
      return (
        `${idx}. <b>${escHtml(t.nama)}</b>${t.kode ? ` <code>[${escHtml(t.kode)}]</code>` : ""}\n` +
        `   ├ SPK: <b>${t._terbitCount} Terbit</b>${t._draftCount > 0 ? ` · ${t._draftCount} Draft` : ""} · Total: <b>${fmtNum(t._totalPcs)} pcs</b>\n` +
        `   └ Tarif: <b>${t._tarif > 0 ? `${fmtRp(t._tarif)}/pcs` : "Belum diatur"}</b>` +
        (t._totalUpah > 0 ? ` · Est. Upah: <b>${fmtRp(t._totalUpah)}</b>` : "")
      );
    });

    const text =
      `✂️ <b>SEMUA TUKANG POTONG &amp; REKAP UPAH (${rows.length} · Hal ${safePage + 1}/${totalPages})</b>\n` +
      `━━━━━━━━━━━━━━━━━━━━━━\n` +
      (lines.length ? lines.join("\n\n") : "<i>Belum ada data tukang potong.</i>");

    const kbRows = [];
    const pgRow = buildPaginationRow("tkpg", safePage, totalPages);
    if (pgRow) kbRows.push(pgRow);
    kbRows.push([{ text: "🔄 Refresh", callback_data: `tkpg:${safePage}` }, { text: "📋 Menu Utama", callback_data: "cmd:menu" }]);

    if (msgId) await editMsg(chatId, msgId, text, { inline_keyboard: kbRows });
    else await sendMsg(chatId, text, { inline_keyboard: kbRows });
  } catch (e) {
    const err = `❌ Gagal memuat Tukang Potong: <code>${escHtml(e.message)}</code>`;
    if (msgId) await editMsg(chatId, msgId, err);
    else await sendMsg(chatId, err);
  }
}

async function sendAlurProduksi(chatId, messageId = null, page = 0) {
  let msgId = messageId;
  if (!msgId) {
    const m = await sendMsg(chatId, "⏳ Memuat progres Alur Produksi real-time...");
    msgId = m?.result?.message_id;
  }
  try {
    const master = await fetchMasterData();
    const active = master.poList
      .filter((p) => isPoActive(p))
      .sort((a, b) => Number(b.id || 0) - Number(a.id || 0));

    const PER_PAGE = 7;
    const totalPages = Math.max(1, Math.ceil(active.length / PER_PAGE));
    const safePage = Math.max(0, Math.min(page, totalPages - 1));
    const slice = active.slice(safePage * PER_PAGE, (safePage + 1) * PER_PAGE);

    const lines = slice.map((p) => {
      const no = p.noPo || `PO-${p.id}`;
      const vendorObj = master.vendorList.find((v) => Number(v.id) === Number(p.vendorId ?? p.vendor_id));
      const vNama = vendorObj?.nama || p.vendor_nama || "-";
      const tot = Number(p.jumlahTerbit || 0);
      const pctCmt = Number(p.pctCmt ?? 0);
      const pctAcc = Number(p.pctDisetujui ?? 0);
      const pctWash = Number(p.pctWashing ?? 0);
      const pctWashAcc = Number(p.pctWashingACC ?? 0);
      return (
        `🔄 <code>${escHtml(no)}</code> · <b>${escHtml(p.model || p.nama_barang || "-")}</b> (${fmtNum(tot)} pcs)\n` +
        `   ├ CMT: <b>${escHtml(vNama)}</b> · Lapor ${pctCmt}% · ACC ${pctAcc}%\n` +
        `   └ Washing: Kirim ${pctWash}% · Selesai ${pctWashAcc}%` +
        (p.target_selesai ? ` · Target: ${escHtml(p.target_selesai)}` : "")
      );
    });

    const text =
      `🔄 <b>ALUR PRODUKSI AKTIF (${active.length} PO · Hal ${safePage + 1}/${totalPages})</b>\n` +
      `━━━━━━━━━━━━━━━━━━━━━━\n` +
      (lines.length ? lines.join("\n\n") : "<i>Tidak ada PO produksi yang sedang berjalan.</i>");

    const kbRows = [];
    const pgRow = buildPaginationRow("alurpg", safePage, totalPages);
    if (pgRow) kbRows.push(pgRow);
    kbRows.push([{ text: "🔄 Refresh", callback_data: `alurpg:${safePage}` }, { text: "📋 Menu Utama", callback_data: "cmd:menu" }]);

    if (msgId) await editMsg(chatId, msgId, text, { inline_keyboard: kbRows });
    else await sendMsg(chatId, text, { inline_keyboard: kbRows });
  } catch (e) {
    const err = `❌ Gagal memuat Alur Produksi: <code>${escHtml(e.message)}</code>`;
    if (msgId) await editMsg(chatId, msgId, err);
    else await sendMsg(chatId, err);
  }
}

async function sendPembelianKain(chatId, messageId = null, page = 0) {
  let msgId = messageId;
  if (!msgId) {
    const m = await sendMsg(chatId, "⏳ Memuat semua riwayat PO Pembelian Kain...");
    msgId = m?.result?.message_id;
  }
  try {
    const res = await apiFetch(`/api/pembelian?_t=${Date.now()}`);
    const list = Array.isArray(res) ? res : [];
    const PER_PAGE = 7;
    const totalPages = Math.max(1, Math.ceil(list.length / PER_PAGE));
    const safePage = Math.max(0, Math.min(page, totalPages - 1));
    const slice = list.slice(safePage * PER_PAGE, (safePage + 1) * PER_PAGE);

    const lines = slice.map((p) => {
      const uid = p.uid || `POK-${String(p.id || 0).padStart(4, "0")}`;
      const items = Array.isArray(p.items) ? p.items : [];
      const totalRoll = items.reduce((s, it) => s + Number(it.roll || (it.roll_details || []).length || 0), 0);
      const totalM = items.reduce((s, it) => s + Number(it.meter || 0), 0);
      const totalRp = Number(p.total_belanja || items.reduce((s, it) => s + Number(it.subtotal || 0), 0));
      const kainSummary = items.map((it) => it.nama_kain).filter(Boolean).join(", ") || "-";
      return (
        `🛒 <code>${escHtml(uid)}</code> (${escHtml(p.tanggal || "-")}) · <b>${escHtml(p.supplier_nama || "-")}</b>\n` +
        `   ├ ${escHtml(kainSummary)} · <b>${totalRoll} Roll</b> (${totalM.toLocaleString("id-ID", { maximumFractionDigits: 1 })} m)\n` +
        `   └ <b>${fmtRp(totalRp)}</b> · ${escHtml(p.metode_pembayaran || "-")} · ${escHtml(p.status || "-")}`
      );
    });

    const text =
      `🛒 <b>SEMUA PO PEMBELIAN KAIN (${list.length} PO · Hal ${safePage + 1}/${totalPages})</b>\n` +
      `━━━━━━━━━━━━━━━━━━━━━━\n` +
      (lines.length ? lines.join("\n\n") : "<i>Belum ada riwayat pembelian kain.</i>");

    const kbRows = [];
    const pgRow = buildPaginationRow("belipg", safePage, totalPages);
    if (pgRow) kbRows.push(pgRow);
    kbRows.push([{ text: "🔄 Refresh", callback_data: `belipg:${safePage}` }, { text: "📋 Menu Utama", callback_data: "cmd:menu" }]);

    if (msgId) await editMsg(chatId, msgId, text, { inline_keyboard: kbRows });
    else await sendMsg(chatId, text, { inline_keyboard: kbRows });
  } catch (e) {
    const err = `❌ Gagal memuat Pembelian Kain: <code>${escHtml(e.message)}</code>`;
    if (msgId) await editMsg(chatId, msgId, err);
    else await sendMsg(chatId, err);
  }
}

async function sendPenjualanOnline(chatId, messageId = null, page = 0) {
  let msgId = messageId;
  if (!msgId) {
    const m = await sendMsg(chatId, "⏳ Memuat pesanan Penjualan Online Marketplace...");
    msgId = m?.result?.message_id;
  }
  try {
    const res = await apiFetch(`/api/penjualan-online?grouped=1&_t=${Date.now()}`);
    const list = (Array.isArray(res) ? res : []).sort((a, b) => String(b.order_date || b.tanggal || "").localeCompare(String(a.order_date || a.tanggal || "")));
    const totalPcs = list.reduce((s, o) => s + Number(o.total_qty || 0), 0);
    const totalOmzet = list.reduce((s, o) => s + Number(o.total_amount || 0), 0);
    const belumScan = list.filter((o) => String(o.status_kemas || "").toLowerCase().includes("belum")).length;

    const PER_PAGE = 7;
    const totalPages = Math.max(1, Math.ceil(list.length / PER_PAGE));
    const safePage = Math.max(0, Math.min(page, totalPages - 1));
    const slice = list.slice(safePage * PER_PAGE, (safePage + 1) * PER_PAGE);

    const lines = slice.map((o) => {
      const mp = o.shop_name || o.marketplace || o.platform || "Online";
      const icon = String(o.status_kemas || "").toLowerCase().includes("belum") ? "🟡" : "🟢";
      return (
        `${icon} <code>${escHtml(o.order_id || "-")}</code> · <b>${escHtml(mp)}</b>\n` +
        `   ├ ${fmtNum(o.total_qty || 0)} pcs · <b>${fmtRp(o.total_amount || 0)}</b>\n` +
        `   └ Status: <i>${escHtml(o.status || "-")}</i> · Kemas: <b>${escHtml(o.status_kemas || "-")}</b>`
      );
    });

    const text =
      `🛍️ <b>PENJUALAN ONLINE MARKETPLACE (${list.length} Order · Hal ${safePage + 1}/${totalPages})</b>\n` +
      `Total: <b>${fmtNum(totalPcs)} pcs</b> · <b>${fmtRp(totalOmzet)}</b> · Belum Scan: <b>${belumScan}</b>\n` +
      `━━━━━━━━━━━━━━━━━━━━━━\n` +
      (lines.length ? lines.join("\n\n") : "<i>Belum ada data pesanan online.</i>");

    const kbRows = [];
    const pgRow = buildPaginationRow("onlpg", safePage, totalPages);
    if (pgRow) kbRows.push(pgRow);
    kbRows.push([{ text: "🔄 Refresh", callback_data: `onlpg:${safePage}` }, { text: "📋 Menu Utama", callback_data: "cmd:menu" }]);

    if (msgId) await editMsg(chatId, msgId, text, { inline_keyboard: kbRows });
    else await sendMsg(chatId, text, { inline_keyboard: kbRows });
  } catch (e) {
    const err = `❌ Gagal memuat Penjualan Online: <code>${escHtml(e.message)}</code>`;
    if (msgId) await editMsg(chatId, msgId, err);
    else await sendMsg(chatId, err);
  }
}

async function sendPiutang(chatId, messageId = null, page = 0) {
  let msgId = messageId;
  if (!msgId) {
    const m = await sendMsg(chatId, "⏳ Memuat Buku Piutang & Escrow Marketplace...");
    msgId = m?.result?.message_id;
  }
  try {
    const res = await apiFetch(`/api/piutang?_t=${Date.now()}`);
    const sum = res?.summary || {};
    const grosir = (Array.isArray(res?.grosir) ? res.grosir : []).filter((p) => Number(p.sisa || 0) > 0);
    const escrow = Array.isArray(res?.escrowPerToko) ? res.escrowPerToko : [];

    const combined = [
      ...grosir.map((g) => ({
        tag: g.is_overdue ? "🔴 Jatuh Tempo" : "💳 Grosir",
        nama: `${g.pelanggan_nama || "-"} (${g.no_faktur || "-"})`,
        nilai: Number(g.sisa || 0),
        extra: `JT: ${g.jatuh_tempo || "-"}`,
      })),
      ...escrow.map((e) => ({
        tag: "🛍️ Escrow",
        nama: e.shop_name || e.marketplace || "Marketplace",
        nilai: Number(e.total_escrow || 0),
        extra: `${e.orders || 0} order · ${fmtNum(e.pcs || 0)} pcs`,
      })),
    ];

    const PER_PAGE = 10;
    const totalPages = Math.max(1, Math.ceil(combined.length / PER_PAGE));
    const safePage = Math.max(0, Math.min(page, totalPages - 1));
    const slice = combined.slice(safePage * PER_PAGE, (safePage + 1) * PER_PAGE);

    const lines = slice.map(
      (r, i) => `${safePage * PER_PAGE + i + 1}. ${r.tag} <b>${escHtml(r.nama)}</b>\n   └ <b>${fmtRp(r.nilai)}</b> <i>(${escHtml(r.extra)})</i>`
    );

    const text =
      `💳 <b>BUKU PIUTANG &amp; ESCROW (Hal ${safePage + 1}/${totalPages})</b>\n` +
      `━━━━━━━━━━━━━━━━━━━━━━\n` +
      `• Total Piutang : <b>${fmtRp(sum.totalPiutang || 0)}</b>\n` +
      `• Grosir        : <b>${fmtRp(sum.totalGrosir || 0)}</b> (${sum.fakturBelumLunas || 0} faktur, ${sum.fakturJatuhTempo || 0} lewat JT)\n` +
      `• Escrow Online : <b>${fmtRp(sum.totalEscrow || 0)}</b> (${sum.pesananEscrow || 0} order)\n` +
      `━━━━━━━━━━━━━━━━━━━━━━\n` +
      (lines.length ? lines.join("\n\n") : "🟢 <i>Tidak ada piutang aktif.</i>");

    const kbRows = [];
    const pgRow = buildPaginationRow("piupg", safePage, totalPages);
    if (pgRow) kbRows.push(pgRow);
    kbRows.push([{ text: "🔄 Refresh", callback_data: `piupg:${safePage}` }, { text: "📋 Menu Utama", callback_data: "cmd:menu" }]);

    if (msgId) await editMsg(chatId, msgId, text, { inline_keyboard: kbRows });
    else await sendMsg(chatId, text, { inline_keyboard: kbRows });
  } catch (e) {
    const err = `⚠️ Buku Piutang tidak bisa dimuat (pastikan akun login di config adalah Owner):\n<code>${escHtml(e.message)}</code>`;
    if (msgId) await editMsg(chatId, msgId, err);
    else await sendMsg(chatId, err);
  }
}

async function sendReturOnline(chatId, messageId = null, page = 0) {
  let msgId = messageId;
  if (!msgId) {
    const m = await sendMsg(chatId, "⏳ Memuat data Retur Marketplace...");
    msgId = m?.result?.message_id;
  }
  try {
    const res = await apiFetch(`/api/retur-marketplace?_t=${Date.now()}`);
    const list = Array.isArray(res?.list)
      ? res.list
      : Array.isArray(res?.retur_marketplace)
        ? res.retur_marketplace
        : Array.isArray(res)
          ? res
          : [];
    const PER_PAGE = 8;
    const totalPages = Math.max(1, Math.ceil(list.length / PER_PAGE));
    const safePage = Math.max(0, Math.min(page, totalPages - 1));
    const slice = list.slice(safePage * PER_PAGE, (safePage + 1) * PER_PAGE);

    const lines = slice.map((r, i) => {
      const idx = safePage * PER_PAGE + i + 1;
      return (
        `${idx}. <code>${escHtml(r.order_id || r.kode || "-")}</code> · <b>${escHtml(r.nama_barang || r.product_name || "-")}</b>\n` +
        `   └ Status: <b>${escHtml(r.status || r.kondisi || "-")}</b>` +
        (r.alasan ? ` · <i>${escHtml(r.alasan)}</i>` : "")
      );
    });

    const text =
      `↩️ <b>SEMUA DATA RETUR MARKETPLACE (${list.length} · Hal ${safePage + 1}/${totalPages})</b>\n` +
      `━━━━━━━━━━━━━━━━━━━━━━\n` +
      (lines.length ? lines.join("\n\n") : "🟢 <i>Tidak ada data retur marketplace.</i>");

    const kbRows = [];
    const pgRow = buildPaginationRow("retpg", safePage, totalPages);
    if (pgRow) kbRows.push(pgRow);
    kbRows.push([{ text: "🔄 Refresh", callback_data: `retpg:${safePage}` }, { text: "📋 Menu Utama", callback_data: "cmd:menu" }]);

    if (msgId) await editMsg(chatId, msgId, text, { inline_keyboard: kbRows });
    else await sendMsg(chatId, text, { inline_keyboard: kbRows });
  } catch (e) {
    const err = `❌ Gagal memuat Retur Marketplace: <code>${escHtml(e.message)}</code>`;
    if (msgId) await editMsg(chatId, msgId, err);
    else await sendMsg(chatId, err);
  }
}

async function sendMainMenu(chatId, messageId = null) {
  const roleLabel = isOwner(chatId) ? "👑 Owner" : "📦 Admin Gudang";
  const today = getJakartaDateStr();
  const body =
    `🏢 <b>VRSURFT ERP · COMMAND CENTER</b>\n` +
    `${roleLabel}  ·  📅 <code>${today}</code>\n` +
    `━━━━━━━━━━━━━━━━━━━━━━\n` +
    `⚡ <b>Akses Cepat AI &amp; Cetak:</b>\n` +
    `• Ketik angka (<code>1</code>–<code>3</code>) → Cetak Ceklist LQ-310\n` +
    `• Kirim <b>Foto Nota / Ceklist</b> → Scan AI Otomatis\n` +
    `• Kirim <b>Voice Note (VN)</b> → Perintah Suara AI\n\n` +
    `Pilih modul di bawah ini:`;
  const kb = buildMainMenuKeyboard(chatId);
  if (messageId) await editMsg(chatId, messageId, body, kb);
  else await sendMsg(chatId, body, kb);
}

async function sendSubMenuHub(chatId, messageId, hubKey) {
  if (!isOwner(chatId)) return sendMainMenu(chatId, messageId);
  const hubs = {
    produksi: {
      title: "🏭 MODUL PRODUKSI & SPK",
      desc: "Kelola SPK Potong, PO Jahit, ACC progres CMT, Washing, dan beban kerja mitra.",
      rows: [
        [
          { text: "📸 Buat SPK (Foto Ceklist)", callback_data: "spkdraft:start" },
          { text: "📄 Daftar SPK Potong", callback_data: "potpg:all:0" },
        ],
        [
          { text: "📋 PO Jahit Aktif", callback_data: "popg:aktif:0" },
          { text: "🔄 Alur Produksi", callback_data: "alurpg:0" },
        ],
        [
          { text: "✅ ACC Laporan CMT", callback_data: "cmd:acc" },
          { text: "📥 Minta Kerjaan CMT", callback_data: "req:list" },
        ],
        [
          { text: "🎨 Bagi Warna Washing", callback_data: "cmd:washing" },
          { text: "✂️ Tukang Potong", callback_data: "tkpg:0" },
        ],
        [
          { text: "🏭 Beban CMT", callback_data: "cmtpg:0" },
        ],
        [{ text: "⬅️ Kembali ke Menu Utama", callback_data: "cmd:menu" }],
      ],
    },
    gudang: {
      title: "📦 MODUL GUDANG & STOK",
      desc: "Input kain masuk & roll, cek stok kain, bahan pendukung, barang jadi, dan cetak label.",
      rows: [
        [
          { text: "📥 Input Roll Kain Masuk", callback_data: "beli:start" },
          { text: "🧵 Stok Kain & Roll", callback_data: "kainpg:0" },
        ],
        [
          { text: "🛒 Riwayat Pembelian Kain", callback_data: "belipg:0" },
          { text: "🧷 Bahan Pendukung", callback_data: "bahanpg:0" },
        ],
        [
          { text: "📦 Stok Barang Jadi", callback_data: "brgpg:0" },
          { text: "🏷️ Cetak Label Zebra", callback_data: "lbl:start" },
        ],
        [{ text: "⬅️ Kembali ke Menu Utama", callback_data: "cmd:menu" }],
      ],
    },
    keuangan: {
      title: "💰 MODUL KEUANGAN, GAJI & KASBON",
      desc: "Penggajian Tukang Potong & Vendor, Piutang/Kasbon, pembayaran hutang, dan operasional.",
      rows: [
        [
          { text: "💵 Gaji Tukang & Vendor", callback_data: "gaji:tukang" },
          { text: "💳 Piutang / Kasbon", callback_data: "kasbon:menu" },
        ],
        [
          { text: "💸 Bayar Hutang", callback_data: "pay:start" },
          { text: "💵 Terima Piutang", callback_data: "rcv:start" },
        ],
        [
          { text: "💰 Buku Hutang", callback_data: "hutpg:0" },
          { text: "📒 Buku Piutang", callback_data: "piupg:0" },
        ],
        [
          { text: "🧾 Catat Pengeluaran", callback_data: "opex:start" },
        ],
        [{ text: "⬅️ Kembali ke Menu Utama", callback_data: "cmd:menu" }],
      ],
    },
    laporan: {
      title: "📊 MODUL LAPORAN & ONLINE SHOP",
      desc: "Ringkasan harian, rekap tutup hari otomatis, pengingat deadline WA, dan penjualan online.",
      rows: [
        [
          { text: "📈 Ringkasan Harian", callback_data: "cmd:ringkasan" },
          { text: "🌙 Rekap Tutup Hari", callback_data: "cmd:tutuphari" },
        ],
        [
          { text: "⏰ Pengingat Deadline & WA", callback_data: "cmd:deadline" },
          { text: "🛍️ Penjualan Online", callback_data: "onlpg:0" },
        ],
        [
          { text: "↩️ Retur Online", callback_data: "retpg:0" },
          { text: "📊 Export Excel (.csv)", callback_data: "exp:menu" },
        ],
        [{ text: "⬅️ Kembali ke Menu Utama", callback_data: "cmd:menu" }],
      ],
    },
    sistem: {
      title: "⚙️ PRINTER & PENGATURAN SISTEM",
      desc: "Cek status LQ-310 & Zebra, riwayat cetak, bersihkan antrean, dan update bot.",
      rows: [
        [
          { text: "🖨️ Status Printer", callback_data: "cmd:status" },
          { text: "🕒 Riwayat Cetak", callback_data: "cmd:riwayat" },
        ],
        [
          { text: "🧪 Tes Cetak LQ-310", callback_data: "cmd:tes" },
          { text: "🧹 Reset Antrean Printer", callback_data: "cmd:reset" },
        ],
        [
          { text: "⚙️ Jadwal Tutup Hari", callback_data: "rekap:settime" },
          { text: "📲 Atur WA Deadline", callback_data: "dl:settings" },
        ],
        [
          { text: "🛡️ Monitor Server & Heartbeat", callback_data: "sys:monitor" },
          { text: "🔄 Update Bot (GitHub)", callback_data: "upd:ask" },
        ],
        [{ text: "⬅️ Kembali ke Menu Utama", callback_data: "cmd:menu" }],
      ],
    },
  };
  const h = hubs[hubKey];
  if (!h) return sendMainMenu(chatId, messageId);
  const body =
    `<b>${h.title}</b>\n` +
    `━━━━━━━━━━━━━━━━━━━━━━\n` +
    `<i>${h.desc}</i>\n\n` +
    `Pilih fitur di bawah ini:`;
  await editMsg(chatId, messageId, body, { inline_keyboard: h.rows });
}

// ── Smart Roll Parser (identik dengan Web: pisah desimal 130,8 vs pemisah roll ", ") ──
function parseSmartRolls(raw) {
  const s = String(raw || "").trim();
  if (!s) return [];
  // Pisah pada: spasi, baris baru, titik koma, garis miring, atau koma yang diikuti spasi
  const tokens = s
    .replace(/(\d+)\s+koma\s+(\d+)/gi, "$1.$2")
    .split(/(?:,\s+|\s+|;|\n|\|)+/)
    .map((t) => t.replace(/^,+|,+$/g, "").replace(",", ".").trim())
    .filter(Boolean);
  const out = [];
  for (const tok of tokens) {
    const n = Number(tok);
    if (Number.isFinite(n) && n > 0 && n <= 2000) {
      out.push(Math.round(n * 100) / 100);
    }
  }
  return out;
}

// ── State Input Pembelian Kain Masuk (Multi-Batch + Preview + Konfirmasi 2-Tahap) ──
const beliSessions = new Map();

async function startBeliWizard(chatId, messageId = null) {
  let msgId = messageId;
  if (!msgId) {
    const m = await sendMsg(chatId, "⏳ Memuat daftar Supplier & Katalog Kain...");
    msgId = m?.result?.message_id;
  }
  try {
    const [supRes, kainRes] = await Promise.all([apiFetch("/api/supplier"), apiFetch("/api/kain")]);
    const suppliers = Array.isArray(supRes) ? supRes : [];
    const kains = Array.isArray(kainRes) ? kainRes : [];
    const today = new Date().toISOString().slice(0, 10);
    const bst = {
      step: "supplier",
      tanggal: today,
      supplier_id: null,
      supplier_nama: "",
      nama_kain: "",
      warna: "",
      harga_meter: 0,
      metode_pembayaran: "Tempo",
      status: "Diterima",
      rolls: [],
      catatan: "Input via Bot Telegram",
      suppliers,
      kains,
      awaitingText: null,
    };
    beliSessions.set(chatId, bst);

    const drafts = readBeliDrafts();
    const rows = [];
    if (drafts.length > 0) {
      rows.push([{ text: `📂 Lanjutkan Draft Tersimpan (${drafts.length} Draft)`, callback_data: "beli:listdraft" }]);
    }
    suppliers.slice(0, 14).forEach((s) => {
      rows.push([{ text: `🏢 ${s.nama_supplier}`, callback_data: `bsup:${s.id}` }]);
    });
    rows.push([{ text: "❌ Batal", callback_data: "beli:cancel" }]);

    const text =
      `📥 <b>INPUT PEMBELIAN KAIN MASUK &amp; ROLL</b>\n` +
      `<i>Semua data melalui Preview &amp; Konfirmasi 2-Tahap (Draft / Permanen) sebelum masuk ke aplikasi.</i>\n\n` +
      (drafts.length > 0 ? `📂 Anda punya <b>${drafts.length} Draft</b> yang belum selesai.\n\n` : "") +
      `<b>1/3 · Pilih Supplier (atau lanjutkan Draft):</b>`;
    if (msgId) await editMsg(chatId, msgId, text, { inline_keyboard: rows });
    else await sendMsg(chatId, text, { inline_keyboard: rows });
  } catch (e) {
    const err = `❌ Gagal memuat data supplier: <code>${escHtml(e.message)}</code>`;
    if (msgId) await editMsg(chatId, msgId, err);
    else await sendMsg(chatId, err);
  }
}

// ── Parser Edit / Hapus Roll Tertentu (misal: "#3 105,5", "3=105, 12=110", "hapus 46-60", "hapus 5") ──
function applyRollEdits(rolls, rawText) {
  const next = [...rolls];
  const toDelete = new Set();
  const changes = [];
  const raw = String(rawText || "").trim();
  if (!raw) return { next, changes, deletedCount: 0, ok: false };

  // Cek format hapus rentang atau satuan: "hapus 46-60", "hapus 46, 48", "del 46-60"
  const delPrefix = raw.match(/^(?:hapus|delete|del|buang)\s+(.+)$/i);
  if (delPrefix) {
    const tokens = delPrefix[1].split(/[,;\s]+/).filter(Boolean);
    for (const tok of tokens) {
      const clean = tok.replace(/#/g, "");
      const rangeM = clean.match(/^(\d+)\s*[-–]\s*(\d+)$/);
      if (rangeM) {
        const a = Math.min(Number(rangeM[1]), Number(rangeM[2]));
        const b = Math.max(Number(rangeM[1]), Number(rangeM[2]));
        for (let idx = a; idx <= b; idx++) {
          if (idx >= 1 && idx <= next.length) toDelete.add(idx - 1);
        }
      } else if (/^\d+$/.test(clean)) {
        const idx = Number(clean);
        if (idx >= 1 && idx <= next.length) toDelete.add(idx - 1);
      }
    }
    if (toDelete.size > 0) {
      const filtered = next.filter((_, i) => !toDelete.has(i));
      const sortedNums = [...toDelete].map((i) => i + 1).sort((a, b) => a - b);
      const label =
        sortedNums.length > 3
          ? `#${sortedNums[0]}–#${sortedNums[sortedNums.length - 1]} (${sortedNums.length} roll)`
          : sortedNums.map((n) => `#${n}`).join(", ");
      changes.push(`🗑️ Hapus ${label}`);
      return { next: filtered, changes, deletedCount: toDelete.size, ok: true };
    }
    return { next, changes, deletedCount: 0, ok: false };
  }

  // Format edit satu atau banyak roll: "#3 105,5", "3=105,5", "#3 105, #12 112,5", "#46 0" (hapus)
  // Pisahkan berdasarkan newline, titik koma, atau koma yang diikuti # / angka= / angka spasi
  const segments = raw.split(/\n|;|,(?=\s*(?:#?\d+\s*[=:]|\s*#\d+\s+\d))/).map((s) => s.trim()).filter(Boolean);
  for (const seg of segments) {
    const m = seg.match(/^#?(\d+)\s*(?:[=:]|\s+)\s*([0-9]+(?:[.,][0-9]+)?)$/);
    if (!m) continue;
    const rollNo = Number(m[1]);
    const val = Math.round(Number(m[2].replace(",", ".")) * 100) / 100;
    if (rollNo < 1 || rollNo > next.length || !Number.isFinite(val)) continue;
    if (val <= 0) {
      toDelete.add(rollNo - 1);
      changes.push(`🗑️ Hapus #${rollNo}`);
    } else {
      const oldVal = next[rollNo - 1];
      next[rollNo - 1] = val;
      changes.push(`✏️ #${rollNo}: ${oldVal}m → <b>${val}m</b>`);
    }
  }

  if (changes.length === 0) return { next, changes, deletedCount: 0, ok: false };
  const finalRolls = toDelete.size > 0 ? next.filter((_, i) => !toDelete.has(i)) : next;
  return { next: finalRolls, changes, deletedCount: toDelete.size, ok: true };
}

function getEffectiveRolls(bst) {
  const raw = Array.isArray(bst?.rolls) ? bst.rolls : [];
  if (bst?.convertYardToMeter) {
    return raw.map((v) => Math.round(Number(v || 0) * 0.9144 * 100) / 100);
  }
  return raw.map((v) => Math.round(Number(v || 0) * 100) / 100);
}

function calcBeliTotals(bst) {
  const isYard = Boolean(bst.convertYardToMeter);
  const hasMulti = Array.isArray(bst.multiItems) && bst.multiItems.length > 1;
  const effRolls = getEffectiveRolls(bst);
  const totalRaw = Math.round(bst.rolls.reduce((s, v) => s + Number(v || 0), 0) * 100) / 100;
  const totalMeter = Math.round(effRolls.reduce((s, v) => s + Number(v || 0), 0) * 100) / 100;
  let totalRp = 0;
  if (hasMulti) {
    for (const it of bst.multiItems) {
      const itRaw = (it.rolls || []).reduce((s, v) => s + Number(v || 0), 0);
      const itPrice = Number(it.harga_satuan || bst.harga_meter || 0);
      totalRp += Math.round(itRaw * itPrice);
    }
  } else {
    const qtyForBill = isYard ? totalRaw : totalMeter;
    totalRp = Math.round(qtyForBill * (Number(bst.harga_meter) || 0));
  }
  return { isYard, hasMulti, effRolls, totalRaw, totalMeter, totalRp };
}

async function renderBeliPreview(chatId, messageId, bst, stage = "preview") {
  // stage: "preview" | "choose" | "confirm_draft" | "confirm_final"
  const { isYard, hasMulti, effRolls, totalRaw, totalMeter, totalRp } = calcBeliTotals(bst);
  const warnings = bst.rollWarnings && typeof bst.rollWarnings === "object" ? bst.rollWarnings : {};

  // Format daftar roll aman (multi-warna per baris atau single-item daftar roll)
  let rollPreview = "<i>Belum ada roll dimasukkan</i>";
  if (hasMulti) {
    const lines = bst.multiItems.map((it, idx) => {
      const rawArr = Array.isArray(it.rolls) ? it.rolls : [];
      const sumRaw = Math.round(rawArr.reduce((s, v) => s + Number(v || 0), 0) * 100) / 100;
      const sumM = isYard ? Math.round(sumRaw * 0.9144 * 100) / 100 : sumRaw;
      const hrg = Number(it.harga_satuan || bst.harga_meter || 0);
      const sub = Math.round(sumRaw * hrg);
      const rollStr = rawArr.map((v) => Number(v).toLocaleString("id-ID")).join(", ");
      return (
        `${idx + 1}. <b>${escHtml(it.nama_kain || bst.nama_kain || "KAIN")}</b> · <b>${escHtml(it.warna || "-")}</b>\n` +
        `   └ ${rawArr.length} Roll [<code>${escHtml(rollStr)}</code>] = <b>${sumRaw.toLocaleString("id-ID")} ${isYard ? "yd" : "m"}</b>` +
        (isYard ? ` (${sumM.toLocaleString("id-ID")} m)` : "") +
        (hrg > 0 ? ` × ${fmtRp(hrg)} = <b>${fmtRp(sub)}</b>` : "")
      );
    });
    rollPreview = lines.join("\n");
  } else if (effRolls.length > 0) {
    const items = effRolls.map((m, i) => {
      const warn = warnings[i] ? "⚠️" : "";
      return `#${i + 1}:${Number(m).toLocaleString("id-ID")}${warn}`;
    });
    const joined = items.join("  ");
    if (joined.length <= 2400) {
      rollPreview = `<code>${escHtml(joined)}</code>`;
    } else {
      const head = items.slice(0, 120).join("  ");
      const tail = items.slice(-15).join("  ");
      rollPreview =
        `<code>${escHtml(head)}</code>\n` +
        `<i>... (+${Math.max(0, items.length - 135)} roll di tengah) ...</i>\n` +
        `<code>${escHtml(tail)}</code>`;
    }
  }

  // Ringkasan roll yang meragukan / buram / dicoret agar user langsung tahu nomor berapa yang harus dicek
  const warnEntries = Object.entries(warnings)
    .map(([k, reason]) => ({ idx: Number(k), reason: String(reason || "Perlu dicek") }))
    .filter((w) => Number.isInteger(w.idx) && w.idx >= 0 && w.idx < bst.rolls.length)
    .sort((a, b) => a.idx - b.idx);
  const warnBlock =
    warnEntries.length > 0
      ? `\n\n⚠️ <b>PERINGATAN ROLL TIDAK JELAS / PERLU CEK (${warnEntries.length} Roll):</b>\n` +
        warnEntries
          .slice(0, 12)
          .map((w) => `• <b>#${w.idx + 1}</b> (<code>${Number(bst.rolls[w.idx]).toLocaleString("id-ID")}</code>): <i>${escHtml(w.reason)}</i>`)
          .join("\n") +
        (warnEntries.length > 12 ? `\n<i>...dan ${warnEntries.length - 12} roll lainnya bertanda ⚠️</i>` : "") +
        `\n💡 <i>Klik <b>✏️ Edit / Hapus Roll</b> lalu ketik misal <code>#${warnEntries[0].idx + 1} 105</code> untuk koreksi cepat.</i>`
      : "";

  const header =
    stage === "choose"
      ? `💾 <b>PILIH METODE PENYIMPANAN PEMBELIAN KAIN</b>`
      : stage === "confirm_draft"
        ? `📝 <b>KONFIRMASI SIMPAN SEBAGAI DRAFT?</b>`
        : stage === "confirm_final"
          ? `⚠️ <b>KONFIRMASI AKHIR — SIMPAN PERMANEN KE APLIKASI?</b>`
          : `📋 <b>PREVIEW INPUT PEMBELIAN KAIN MASUK</b>`;

  const kainSummaryLabel = hasMulti
    ? `${bst.multiItems.length} Warna (${bst.multiItems[0]?.nama_kain || bst.nama_kain || "Multi-Item"})`
    : `${bst.nama_kain || "-"} (${bst.warna || "-"})`;

  const missingFields = [];
  if (!bst.supplier_id) missingFields.push(bst.supplier_nama ? `Supplier "${bst.supplier_nama}" belum terdaftar` : "Supplier");
  if (!hasMulti && !bst.nama_kain) missingFields.push("Nama Kain");
  const missingNotice =
    missingFields.length > 0
      ? `\n⚠️ <b>Lengkapi dulu sebelum simpan:</b> <i>${escHtml(missingFields.join(", "))}</i>`
      : "";

  const impactLine =
    stage === "confirm_draft"
      ? `📝 <i>Dampak Draft: Belum masuk stok Gudang Kain &amp; belum menambah Buku Hutang. Bisa dilanjutkan kapan saja.</i>`
      : `📌 <i>Dampak Permanen: +${bst.rolls.length} Roll (${totalMeter.toLocaleString("id-ID")} m) ke Katalog ${escHtml(kainSummaryLabel)}` +
        (bst.metode_pembayaran === "Tempo" ? ` &amp; +Hutang ${fmtRp(totalRp)} ke ${escHtml(bst.supplier_nama || "-")}` : ` (${escHtml(bst.metode_pembayaran)} / Lunas)`) +
        `</i>`;

  let notaCheckLine = "";
  if (Number(bst.notaTargetRolls || 0) > 0 || Number(bst.notaTargetQty || 0) > 0) {
    const qtyCompare = isYard ? totalRaw : totalMeter;
    const rollOk = !bst.notaTargetRolls || bst.rolls.length === Number(bst.notaTargetRolls);
    const qtyOk = !bst.notaTargetQty || Math.abs(qtyCompare - Number(bst.notaTargetQty)) < 0.5;
    notaCheckLine =
      rollOk && qtyOk
        ? `\n✅ <b>CROSS-CHECK NOTA COCOK 100%</b> (${bst.rolls.length} Roll · ${qtyCompare.toLocaleString("id-ID")} ${isYard ? "Yds" : "m"})`
        : `\n⚠️ <i>Target Nota: ${bst.notaTargetRolls || "?"} Roll / ${Number(bst.notaTargetQty || 0).toLocaleString("id-ID")} · Saat ini: ${bst.rolls.length} Roll / ${qtyCompare.toLocaleString("id-ID")}</i>`;
  }
  if (Number(bst.notaGrandTotal || 0) > 0 && totalRp > 0) {
    const diffRp = Math.abs(totalRp - Number(bst.notaGrandTotal));
    notaCheckLine +=
      diffRp <= 500
        ? `\n✅ <b>GRAND TOTAL RUPIAH COCOK 100%</b> (${fmtRp(bst.notaGrandTotal)})`
        : `\n⚠️ <i>Grand Total Nota: ${fmtRp(bst.notaGrandTotal)} vs Hitung: ${fmtRp(totalRp)}</i>`;
  }

  const unitBadge = isYard
    ? `Yard → Meter (×0,9144 · Asli ${totalRaw.toLocaleString("id-ID")} Yds = ${totalMeter.toLocaleString("id-ID")} m)`
    : `Meter (1:1)`;

  const supLine = bst.supplier_id
    ? `<b>${escHtml(bst.supplier_nama)}</b>`
    : bst.supplier_nama
      ? `⚠️ <b>${escHtml(bst.supplier_nama)}</b> <i>(Belum ada di Master)</i>`
      : `⚠️ <i>Belum dipilih</i>`;

  const priceLabel = isYard ? "Harga / yd" : "Harga / m";
  const priceVal =
    isYard && Number(bst.harga_meter || 0) > 0
      ? `<b>${fmtRp(bst.harga_meter)}/yd</b> <i>(≈ ${fmtRp(Math.round(Number(bst.harga_meter) / 0.9144))}/m)</i>`
      : `<b>${fmtRp(bst.harga_meter)}</b>`;

  const text =
    `${header}\n` +
    `━━━━━━━━━━━━━━━━━━━━━━\n` +
    `• <b>Tanggal</b>     : ${escHtml(bst.tanggal)}\n` +
    `• <b>Supplier</b>    : ${supLine}\n` +
    `• <b>Nama Kain</b>   : <b>${escHtml(kainSummaryLabel)}</b>\n` +
    `• <b>${priceLabel}</b>  : ${priceVal}\n` +
    `• <b>Satuan</b>      : <b>${unitBadge}</b>\n` +
    `• <b>Pembayaran</b>  : <b>${escHtml(bst.metode_pembayaran)}</b> · ${escHtml(bst.status)}\n` +
    `━━━━━━━━━━━━━━━━━━━━━━\n` +
    `🧵 <b>${hasMulti ? `Rincian Multi-Warna (${bst.multiItems.length} Warna · ${effRolls.length} Roll · ${totalMeter.toLocaleString("id-ID")} m)` : `Daftar Roll (${effRolls.length} Roll · ${totalMeter.toLocaleString("id-ID")} m)`}:</b>\n` +
    `${rollPreview}${notaCheckLine}${warnBlock}${missingNotice}\n` +
    `━━━━━━━━━━━━━━━━━━━━━━\n` +
    `💰 <b>TOTAL TAGIHAN: ${fmtRp(totalRp)}</b>\n` +
    impactLine;

  const owner = isOwner(chatId);
  const readyToSave = bst.rolls.length > 0 && Boolean(bst.supplier_id) && (hasMulti || Boolean(bst.nama_kain));
  let kb;
  if (stage === "choose") {
    kb = {
      inline_keyboard: [
        [{ text: "📝 Simpan sebagai Draft (Bisa Lanjut Nanti)", callback_data: "beli:askdraft" }],
        ...(owner && readyToSave && totalRp > 0
          ? [[{ text: "✅ Simpan Data Permanen (Masuk Gudang & Hutang)", callback_data: "beli:askfinal" }]]
          : []),
        [{ text: "⬅️ Kembali ke Preview", callback_data: "beli:preview" }],
      ],
    };
  } else if (stage === "confirm_draft") {
    kb = {
      inline_keyboard: [
        [{ text: "📝 YA, SIMPAN SEBAGAI DRAFT", callback_data: "beli:savedraft" }],
        [{ text: "⬅️ TIDAK (Kembali)", callback_data: "beli:choose" }],
      ],
    };
  } else if (stage === "confirm_final") {
    kb = {
      inline_keyboard: [
        [{ text: "✅ YA, SIMPAN PERMANEN SEKARANG", callback_data: "beli:commit" }],
        [{ text: "⬅️ TIDAK (Kembali)", callback_data: "beli:choose" }],
        [{ text: "❌ Batalkan Semua", callback_data: "beli:cancel" }],
      ],
    };
  } else {
    kb = {
      inline_keyboard: [
        ...(readyToSave ? [[{ text: "💾 SIMPAN (Draft / Permanen)", callback_data: "beli:choose" }]] : []),
        ...(!bst.supplier_id && bst.supplier_nama
          ? [[{ text: `➕ Buat Supplier Baru: ${bst.supplier_nama.slice(0, 24)}`, callback_data: "beli:createsup" }]]
          : []),
        [
          { text: "🏭 Ganti Supplier", callback_data: "beli:picksup" },
          { text: "🧵 Pilih / Edit Kain", callback_data: "beli:pickkain" },
        ],
        [
          { text: `📅 Tgl: ${bst.tanggal}`, callback_data: "beli:edittgl" },
          { text: `💵 Harga: ${fmtRp(bst.harga_meter)}`, callback_data: "beli:editharga" },
        ],
        [
          { text: "➕ Tambah Roll (Ketik / VN)", callback_data: "beli:addroll" },
          { text: "✏️ Edit / Hapus Roll", callback_data: "beli:editroll" },
        ],
        [
          { text: isYard ? "📏 Mode: Yds→m (×0,9144)" : "📏 Mode: Meter (1:1)", callback_data: "beli:toggleunit" },
          { text: `💳 ${bst.metode_pembayaran}`, callback_data: "beli:togglepay" },
        ],
        [
          { text: "↩️ Hapus Roll Terakhir", callback_data: "beli:poproll" },
          ...(bst.fromPhoto ? [{ text: "🔄 Scan Ulang AI", callback_data: "photo:rescan" }] : []),
          { text: "❌ Batal", callback_data: "beli:cancel" },
        ],
      ],
    };
  }

  if (messageId) await editMsg(chatId, messageId, text, kb);
  else await sendMsg(chatId, text, kb);
}

async function saveBeliAsDraft(chatId, messageId, bst) {
  const drafts = readBeliDrafts();
  const draftId = bst.draftId || `DRF-${Date.now().toString(36).toUpperCase()}`;
  const totalMeter = Math.round(bst.rolls.reduce((s, v) => s + Number(v || 0), 0) * 100) / 100;
  const entry = {
    draftId,
    savedAt: new Date().toLocaleString("id-ID", { timeZone: "Asia/Jakarta" }),
    tanggal: bst.tanggal,
    supplier_id: bst.supplier_id,
    supplier_nama: bst.supplier_nama,
    nama_kain: bst.nama_kain,
    warna: bst.warna,
    harga_meter: bst.harga_meter,
    metode_pembayaran: bst.metode_pembayaran,
    status: bst.status,
    rolls: bst.rolls,
    catatan: bst.catatan,
  };
  const next = [entry, ...drafts.filter((d) => d.draftId !== draftId)];
  writeBeliDrafts(next);
  beliSessions.delete(chatId);

  await editMsg(
    chatId,
    messageId,
    `📝 <b>DRAFT PEMBELIAN KAIN BERHASIL DISIMPAN!</b>\n` +
      `━━━━━━━━━━━━━━━━━━━━━━\n` +
      `• <b>ID Draft</b>    : <code>${draftId}</code>\n` +
      `• <b>Supplier</b>    : ${escHtml(bst.supplier_nama)}\n` +
      `• <b>Kain</b>        : ${escHtml(bst.nama_kain)} (${bst.rolls.length} Roll · ${totalMeter.toLocaleString("id-ID")} m)\n` +
      `━━━━━━━━━━━━━━━━━━━━━━\n` +
      `Stok Gudang &amp; Buku Hutang <b>belum berubah</b>. Klik tombol di bawah kapan saja untuk melanjutkan input roll:`,
    {
      inline_keyboard: [
        [{ text: `📂 Lanjutkan Draft ${draftId}`, callback_data: `beli:loaddraft:${draftId}` }],
        [{ text: "📥 Input Baru", callback_data: "beli:start" }, { text: "📋 Menu Utama", callback_data: "cmd:menu" }],
      ],
    }
  );
}

async function commitBeliToServer(chatId, messageId, bst) {
  if (!isOwner(chatId)) {
    await editMsg(chatId, messageId, "🔒 Hanya <b>Owner</b> yang dapat menyimpan permanen ke Gudang &amp; Buku Hutang. Silakan pilih <b>Simpan sebagai Draft</b>.");
    return;
  }
  await editMsg(chatId, messageId, "⏳ Menyimpan PO Pembelian Kain & menyinkronkan Gudang + Buku Hutang...");
  try {
    const { isYard, hasMulti, effRolls, totalMeter, totalRp } = calcBeliTotals(bst);
    const itemsPayload = hasMulti
      ? bst.multiItems.map((it) => {
          const rawArr = Array.isArray(it.rolls) ? it.rolls : [];
          const mArr = isYard ? rawArr.map((v) => Math.round(Number(v) * 0.9144 * 100) / 100) : rawArr;
          const hrgInput = Number(it.harga_satuan || bst.harga_meter || 0);
          const hrgPerMeter = isYard && hrgInput > 0 ? Math.round((hrgInput / 0.9144) * 100) / 100 : hrgInput;
          return {
            nama_kain: it.nama_kain || bst.nama_kain || "KAIN",
            warna: it.warna || "-",
            harga_meter: hrgPerMeter,
            roll_details: mArr.map((v) => String(v)),
          };
        })
      : [
          {
            nama_kain: bst.nama_kain,
            warna: bst.warna || "-",
            harga_meter: isYard && Number(bst.harga_meter || 0) > 0 ? Math.round((Number(bst.harga_meter) / 0.9144) * 100) / 100 : Number(bst.harga_meter) || 0,
            roll_details: effRolls.map((v) => String(v)),
          },
        ];

    const payload = {
      tanggal: bst.tanggal,
      supplier_id: Number(bst.supplier_id),
      status: bst.status || "Diterima",
      metode_pembayaran: bst.metode_pembayaran || "Tempo",
      catatan: (bst.catatan || "Input via Bot Telegram") + (isYard ? " [Konversi Yard→Meter ×0.9144]" : ""),
      items: itemsPayload,
    };
    const res = await apiFetch("/api/pembelian", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    // Bersihkan cache agar data web & Telegram langsung sinkron real-time!
    apiCache.delete("/api/kain");
    apiCache.delete("/api/pembelian");
    apiCache.delete("/api/hutang");
    apiCache.delete("/api/hutang?includeUpah=true");

    const uid = res?.uid || res?.po?.uid || "POK-BARU";
    const finalTotal = Number(res?.total || totalRp || 0);
    const kainDesc = hasMulti ? `${itemsPayload.length} Warna (${itemsPayload[0]?.nama_kain})` : `${bst.nama_kain} (${bst.warna || "-"})`;

    // Jika berasal dari Draft, hapus otomatis dari daftar draft setelah sukses simpan permanen
    if (bst.draftId) {
      writeBeliDrafts(readBeliDrafts().filter((d) => d.draftId !== bst.draftId));
    }

    beliSessions.delete(chatId);
    await editMsg(
      chatId,
      messageId,
      `✅ <b>PEMBELIAN KAIN BERHASIL DISIMPAN KE APLIKASI!</b>\n` +
        `━━━━━━━━━━━━━━━━━━━━━━\n` +
        `• <b>No PO</b>       : <code>${escHtml(uid)}</code>\n` +
        `• <b>Tanggal</b>     : ${escHtml(bst.tanggal)}\n` +
        `• <b>Supplier</b>    : ${escHtml(bst.supplier_nama)}\n` +
        `• <b>Kain</b>        : ${escHtml(kainDesc)}\n` +
        `• <b>Roll Masuk</b>  : <b>${bst.rolls.length} Roll</b> (${totalMeter.toLocaleString("id-ID")} m)\n` +
        `• <b>Total</b>       : <b>${fmtRp(finalTotal)}</b> (${escHtml(bst.metode_pembayaran)})\n` +
        `━━━━━━━━━━━━━━━━━━━━━━\n` +
        `Stok Gudang Kain &amp; Buku Hutang sudah otomatis diperbarui real-time!`,
      {
        inline_keyboard: [
          [
            { text: "🧵 Cek Stok Kain", callback_data: "kainpg:0" },
            { text: "📥 Input Pembelian Lagi", callback_data: "beli:start" },
          ],
          [{ text: "📋 Menu Utama", callback_data: "cmd:menu" }],
        ],
      }
    );
  } catch (e) {
    await editMsg(chatId, messageId, `❌ Gagal menyimpan pembelian kain: <code>${escHtml(e.message)}</code>`);
  }
}

// ── Mesin Voice Note (VN) AI Gemini (Multimodal Audio Native + Wajib Konfirmasi!) ──
// ── Helper Gemini AI dengan Multi-Model Auto-Fallback (Anti Error "High Demand") ──
const GEMINI_VOICE_MODELS = [
  "gemini-3.8-flash",
  "gemini-3.5-flash-lite",
  "gemini-2.5-flash",
];

const GEMINI_VISION_MODELS = [
  "gemini-3.8-flash",
  "gemini-3.5-flash",
  "gemini-3.5-flash-lite",
  "gemini-2.5-flash",
];

async function callGeminiJson(parts, timeoutMs = 35000, models = GEMINI_VOICE_MODELS) {
  let lastErr = "AI tidak mengembalikan hasil";
  for (let round = 0; round < 2; round++) {
    for (const model of models) {
      try {
        const res = await fetchWithRetry(
          `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
          {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "x-goog-api-key": cfg.geminiApiKey,
            },
            body: JSON.stringify({
              contents: [{ role: "user", parts }],
              generationConfig: {
                responseMimeType: "application/json",
                temperature: 0.1,
              },
            }),
          },
          1,
          timeoutMs
        );
        const data = await res.json().catch(() => ({}));
        const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text || "";
        if (rawText) {
          const clean = rawText.replace(/^```json\s*/i, "").replace(/```\s*$/i, "").trim();
          return { parsed: JSON.parse(clean), model };
        }
        const errMsg = data?.error?.message || `HTTP ${res.status}`;
        lastErr = `${model}: ${errMsg}`;
        const retryable =
          res.status === 429 ||
          res.status === 503 ||
          res.status === 500 ||
          res.status === 404 ||
          /high demand|overload|quota|rate|unavailable|not found/i.test(errMsg);
        if (!retryable) throw new Error(errMsg);
      } catch (e) {
        lastErr = `${model}: ${e.message}`;
      }
    }
    if (round === 0) await new Promise((r) => setTimeout(r, 1500));
  }
  throw new Error(lastErr);
}

async function handleVoiceMessage(msg) {
  const chatId = msg.chat?.id;
  if (!chatId || !isAuthorized(chatId)) return;

  if (!cfg.geminiApiKey) {
    await sendMsg(
      chatId,
      `🎙️ <b>Fitur Voice Note (VN) AI Siap Diaktifkan!</b>\n\n` +
        `Untuk mengaktifkan perintah suara (input roll kain, cetak PO-SJ, rekap laporan, dll.), cukup tambahkan <code>"geminiApiKey"</code> gratis dari Google AI Studio (<code>aistudio.google.com/apikey</code>) ke file <code>telegram-bot-config.json</code> di PC Windows lalu restart bot.`
    );
    return;
  }

  const waitMsg = await sendMsg(chatId, "🎙️ <i>Mendengarkan Voice Note &amp; mencocokkan dengan data aplikasi...</i>");
  const waitId = waitMsg?.result?.message_id;

  try {
    // 1. Unduh file audio .ogg dari Telegram
    const fileInfo = await tgCall("getFile", { file_id: msg.voice.file_id });
    const filePath = fileInfo?.result?.file_path;
    if (!filePath) throw new Error("Gagal mengambil file Voice Note dari Telegram");
    const audioRes = await fetchWithRetry(`https://api.telegram.org/file/bot${cfg.botToken}/${filePath}`);
    const audioBuf = Buffer.from(await audioRes.arrayBuffer());
    const audioBase64 = audioBuf.toString("base64");

    // 2. Ambil konteks master (dari SWR cache instan!) + ringkasan hutang & kasbon live
    const [master, supRes, hutangRes, kasbonRes] = await Promise.all([
      fetchMasterData(),
      apiFetch("/api/supplier").catch(() => []),
      apiFetch("/api/hutang?includeUpah=true").catch(() => ({})),
      apiFetch("/api/piutang-karyawan").catch(() => ({})),
    ]);
    const suppliers = Array.isArray(supRes) ? supRes : [];
    const kasbonAccounts = Array.isArray(kasbonRes?.accounts) ? kasbonRes.accounts : [];
    const kasbonRekap = Array.isArray(kasbonRes?.rekapAkun) ? kasbonRes.rekapAkun : [];
    const activeBeli = beliSessions.get(chatId);
    const rekapHutang = (Array.isArray(hutangRes?.rekapSupplier) ? hutangRes.rekapSupplier : []).filter(
      (s) => Number(s.sisa_hutang || 0) > 0
    );

    const sysContext = {
      sedang_input_roll_beli: activeBeli
        ? { supplier: activeBeli.supplier_nama, kain: activeBeli.nama_kain, roll_saat_ini: activeBeli.rolls.length }
        : null,
      suppliers: suppliers.map((s) => ({ id: s.id, nama: s.nama_supplier })),
      ringkasan_hutang: rekapHutang.map((s) => ({
        supplier: s.supplier_nama,
        sisa_hutang: Number(s.sisa_hutang || 0),
        jumlah_po: Number(s.jumlah_po || 0),
      })),
      kasbon_accounts: kasbonAccounts.map((a) => ({ tipe_akun: a.tipe_akun, akun_id: a.akun_id, nama_akun: a.nama_akun })),
      total_kasbon_aktif: Number(kasbonRes?.totalSisaAktif || 0),
      total_hutang_semua: Number(hutangRes?.totalHutang || 0),
      total_stok_kain_meter: Math.round(master.kainList.reduce((s, k) => s + Number(k.stok_meter || 0), 0)),
      po_jahit_aktif: master.poList.filter((p) => Number(p.sisa_pcs ?? p.jumlahTerbit ?? 0) > 0).length,
      kains: master.allKain.map((k) => ({ id: k.id, nama: k.nama_kain, warna: k.warna, harga: k.harga_beli, stok_m: Math.round(Number(k.stok_meter || 0)) })),
      tukang_potong: master.tukangList.map((t) => ({ id: t.id, kode: t.kode, nama: t.nama })),
      models: master.kategoriList.map((c) => c.nama),
      kategori_opex: KATEGORI_OPEX,
      contoh_po_potong: master.potList.slice(-15).map((p) => ({ id: p.id, no: formatPoNo(p.id), tukang: p.tukang_potong_nama, model: p.model })),
      contoh_po_jahit: master.poList.slice(-15).map((p) => ({ id: p.id, noPo: p.noPo, vendor: p.vendor_nama, model: p.model, sisa: Number(p.sisa_pcs ?? p.jumlahTerbit ?? 0) })),
    };

    const prompt =
      `Kamu adalah asisten ERP Konveksi Jeans Indonesia yang cerdas & akurat. Dengarkan rekaman suara pemilik konveksi ini dengan teliti.\n` +
      `Cocokkan nama supplier, kain, tukang potong, model, hutang, atau nomor PO dengan data live berikut:\n${JSON.stringify(sysContext)}\n\n` +
      `Kembalikan HANYA JSON valid (tanpa markdown) dengan format:\n` +
      `{\n` +
      `  "transcript": "transkrip teks apa yang diucapkan",\n` +
      `  "intent": "tambah_roll_beli" | "input_beli_kain" | "bayar_hutang" | "catat_pengeluaran" | "catat_kasbon" | "tanya_ai" | "cetak_po_potong" | "cetak_po_jahit" | "cetak_ceklist" | "buka_menu" | "unknown",\n` +
      `  "menu": "ringkasan" | "kain" | "bahan" | "barang" | "tukang" | "cmt" | "potong" | "po" | "alur" | "pembelian" | "online" | "hutang" | "piutang" | "retur" | "deadline" | "acc" | "washing" | "bayar" | "keluar" | "terima" | "label" | "gaji" | "kasbon" | null,\n` +
      `  "nama_akun": string | null,\n` +
      `  "supplier_id": number | null,\n` +
      `  "supplier_nama": string | null,\n` +
      `  "kain_id": number | null,\n` +
      `  "nama_kain": string | null,\n` +
      `  "harga_meter": number | null,\n` +
      `  "nominal_rupiah": number | null,\n` +
      `  "kategori_opex": string | null,\n` +
      `  "keterangan": string | null,\n` +
      `  "metode_pembayaran": "Tempo" | "Tunai" | "Transfer Bank" | null,\n` +
      `  "rolls": number[],\n` +
      `  "po_number": string | null,\n` +
      `  "qty_ceklist": number | null,\n` +
      `  "tukang_id": number | null,\n` +
      `  "model_nama": string | null,\n` +
      `  "jawaban_ai": string | null\n` +
      `}\n` +
      `Aturan penting:\n` +
      `- Jika sedang_input_roll_beli tidak null dan user hanya menyebutkan angka-angka meteran roll, gunakan intent "tambah_roll_beli". Angka seperti "seratus tiga puluh koma delapan" ubah jadi 130.8.\n` +
      `- Jika user ingin membayar hutang supplier (misal "bayar hutang HW Textile 50 juta"), gunakan intent "bayar_hutang", isi supplier_nama (cocokkan dengan ringkasan_hutang) dan nominal_rupiah.\n` +
      `- Jika user ingin mencatat biaya/pengeluaran operasional (misal "catat ongkir 250 ribu ke CMT Supri" atau "beli lakban 150 ribu"), gunakan intent "catat_pengeluaran", isi nominal_rupiah, kategori_opex (pilih dari kategori_opex), dan keterangan.\n` +
      `- Jika user ingin mencatat piutang / kasbon / pinjaman karyawan, tukang potong, supir, atau vendor (misal "catat kasbon Sujaka 500 ribu buat keperluan keluarga" atau "CMT Roni pinjam 1 juta"), gunakan intent "catat_kasbon", isi nama_akun (cocokkan dengan kasbon_accounts jika ada, atau tulis nama yang disebutkan), nominal_rupiah, dan keterangan.\n` +
      `- Jika user ingin melihat rekap gaji tukang potong / vendor, gunakan intent "buka_menu" dengan menu "gaji".\n` +
      `- Jika user bertanya bebas tentang kondisi konveksi (misal "berapa total hutang ke HW Textile?" atau "kain mana stok terbanyak?"), gunakan intent "tanya_ai" dan tulis jawaban singkat, akurat, berbasis data live di field "jawaban_ai".`;

    const { parsed } = await callGeminiJson(
      [
        { text: prompt },
        { inline_data: { mime_type: "audio/ogg", data: audioBase64 } },
      ],
      28000
    );

    const transcriptLine = `🎙️ <i>"${escHtml(parsed.transcript || "-")}"</i>\n\n`;

    // 1. Tambah roll ke sesi pembelian kain yang sedang aktif
    if (parsed.intent === "tambah_roll_beli" && activeBeli && Array.isArray(parsed.rolls) && parsed.rolls.length > 0) {
      activeBeli.rolls.push(...parsed.rolls.map((n) => Math.round(Number(n) * 100) / 100).filter((n) => n > 0));
      activeBeli.awaitingText = null;
      await editMsg(chatId, waitId, `${transcriptLine}✅ Menambahkan <b>+${parsed.rolls.length} Roll</b> dari Voice Note.`);
      await renderBeliPreview(chatId, null, activeBeli, "preview");
      return;
    }

    // 2. Input Pembelian Kain Masuk baru dari VN (WAJIB Preview, tidak langsung simpan!)
    if (parsed.intent === "input_beli_kain") {
      const sup = suppliers.find((s) => Number(s.id) === Number(parsed.supplier_id)) || suppliers[0];
      const kain = master.allKain.find((k) => Number(k.id) === Number(parsed.kain_id));
      const bst = {
        step: "preview",
        tanggal: new Date().toISOString().slice(0, 10),
        supplier_id: sup?.id || null,
        supplier_nama: sup?.nama_supplier || "",
        nama_kain: kain?.nama_kain || parsed.nama_kain || "",
        warna: kain?.warna || "-",
        harga_meter: Number(parsed.harga_meter) || Number(kain?.harga_beli || 0),
        metode_pembayaran: parsed.metode_pembayaran === "Tunai" ? "Tunai" : "Tempo",
        status: "Diterima",
        rolls: (Array.isArray(parsed.rolls) ? parsed.rolls : []).map((n) => Math.round(Number(n) * 100) / 100).filter((n) => n > 0),
        catatan: `VN Telegram: ${String(parsed.transcript || "").slice(0, 120)}`,
        suppliers,
        kains: master.allKain,
        awaitingText: null,
      };
      beliSessions.set(chatId, bst);
      await editMsg(chatId, waitId, `${transcriptLine}📋 <b>Preview berhasil disusun dari Voice Note. Periksa sebelum simpan:</b>`);
      await renderBeliPreview(chatId, null, bst, "preview");
      return;
    }

    // 3. Cetak SPK Potong / PO Jahit by nomor (misal "PO-SJ 0533" / "0542")
    if (parsed.intent === "cetak_po_potong" || parsed.intent === "cetak_po_jahit") {
      const digits = String(parsed.po_number || parsed.transcript || "").replace(/[^0-9]/g, "");
      const numId = Number(digits);
      const hitPo = master.poList.find(
        (p) => (digits && String(p.noPo || "").includes(digits)) || (numId > 0 && Number(p.id) === numId)
      );
      const hitPot = master.potList.find((p) => numId > 0 && Number(p.id) === numId);

      if (parsed.intent === "cetak_po_jahit" && hitPo) {
        const tot = Number(hitPo.jumlahTerbit || 0);
        await editMsg(
          chatId,
          waitId,
          `${transcriptLine}📋 <b>PREVIEW CETAK PO JAHIT</b>\n• No PO: <code>${escHtml(hitPo.noPo || `PO-${hitPo.id}`)}</code>\n• CMT: <b>${escHtml(hitPo.vendor_nama || "-")}</b>\n• Model: ${escHtml(hitPo.model || "-")} (${fmtNum(tot)} pcs)\n\nKonfirmasi cetak ke Epson LQ-310?`,
          { inline_keyboard: [[{ text: `✅ YES, CETAK ${hitPo.noPo || `PO-${hitPo.id}`}`, callback_data: `printpo_yes:${hitPo.id}` }, { text: "❌ NO, BATAL", callback_data: "cancel" }]] }
        );
        return;
      }
      if (hitPot) {
        const tot = (hitPot.sizeBreakdown || []).reduce((s, x) => s + (Number(x.jumlah) || 0), 0);
        await editMsg(
          chatId,
          waitId,
          `${transcriptLine}✂️ <b>PREVIEW CETAK SPK POTONG</b>\n• No: <code>${formatPoNo(hitPot.id)}</code>\n• Tukang: <b>${escHtml(hitPot.tukang_potong_nama || "-")}</b>\n• Kain: ${escHtml(hitPot.nama_barang || "-")} · Model: ${escHtml(hitPot.model || "-")}\n• Total: <b>${fmtNum(tot)} pcs</b>\n\nKonfirmasi cetak ke Epson LQ-310?`,
          { inline_keyboard: [[{ text: `✅ YES, CETAK ${formatPoNo(hitPot.id)}`, callback_data: `printpot_yes:${hitPot.id}` }, { text: "❌ NO, BATAL", callback_data: "cancel" }]] }
        );
        return;
      }
      if (hitPo) {
        const tot = Number(hitPo.jumlahTerbit || 0);
        await editMsg(
          chatId,
          waitId,
          `${transcriptLine}📋 <b>PREVIEW CETAK PO JAHIT</b>\n• No PO: <code>${escHtml(hitPo.noPo || `PO-${hitPo.id}`)}</code>\n• CMT: <b>${escHtml(hitPo.vendor_nama || "-")}</b>\n• Model: ${escHtml(hitPo.model || "-")} (${fmtNum(tot)} pcs)\n\nKonfirmasi cetak ke Epson LQ-310?`,
          { inline_keyboard: [[{ text: `✅ YES, CETAK ${hitPo.noPo || `PO-${hitPo.id}`}`, callback_data: `printpo_yes:${hitPo.id}` }, { text: "❌ NO, BATAL", callback_data: "cancel" }]] }
        );
        return;
      }
      await editMsg(chatId, waitId, `${transcriptLine}⚠️ Nomor PO <code>${escHtml(parsed.po_number || digits || "-")}</code> tidak ditemukan.`);
      return;
    }

    // 4. Cetak Ceklist Potong dari VN
    if (parsed.intent === "cetak_ceklist") {
      const tukang = master.tukangList.find((t) => Number(t.id) === Number(parsed.tukang_id));
      const kain = master.kainList.find((k) => Number(k.id) === Number(parsed.kain_id)) || master.kainList[0];
      const st = {
        step: "confirm",
        qty: Math.max(1, Math.min(20, Number(parsed.qty_ceklist) || 1)),
        startSeq: master.nextSeq,
        master,
        tukangId: tukang?.id || null,
        tukangKode: tukang?.kode ? String(tukang.kode).trim().toUpperCase() : "",
        tukangNama: tukang ? `${tukang.nama}${tukang.kode ? ` [${tukang.kode}]` : ""}` : "",
        kain,
        modelNama: parsed.model_nama || "",
        cmtNama: "",
        sizePreset: SIZE_PRESETS[0],
        paperSize: cfg.paperSize,
        tearOffMm: cfg.tearOffMm,
        awaitingText: null,
      };
      sessions.set(chatId, st);
      await editMsg(chatId, waitId, `${transcriptLine}📋 <b>Konfirmasi Cetak Ceklist dari Voice Note:</b>`);
      await renderSummary(chatId, null, st);
      return;
    }

    // 5. Bayar Hutang Supplier dari VN (WAJIB Preview Simulasi Alokasi, tidak langsung potong!)
    if (parsed.intent === "bayar_hutang") {
      const targetName = String(parsed.supplier_nama || "").toLowerCase();
      const hitSup =
        rekapHutang.find((s) => String(s.supplier_nama || "").toLowerCase() === targetName) ||
        rekapHutang.find((s) => targetName && String(s.supplier_nama || "").toLowerCase().includes(targetName));
      if (!hitSup) {
        await editMsg(chatId, waitId, `${transcriptLine}⚠️ Supplier tidak ditemukan di daftar hutang aktif. Membuka menu /bayar...`);
        await startPayHutang(chatId);
        return;
      }
      const freshHutang = await apiFetch(`/api/hutang?includeUpah=true&_fresh=1&_t=${Date.now()}`);
      const unpaidPos = (Array.isArray(freshHutang?.hutangSupplier) ? freshHutang.hutangSupplier : [])
        .filter((h) => Number(h.supplier_id) === Number(hitSup.supplier_id) && Number(h.sisa || 0) > 0)
        .sort((a, b) => String(a.tanggal || "").localeCompare(String(b.tanggal || "")) || Number(a.id) - Number(b.id));
      const totalSisa = unpaidPos.reduce((s, h) => s + Number(h.sisa || 0), 0);
      const nom = Math.min(totalSisa, Math.max(0, Number(parsed.nominal_rupiah || 0)));

      const pst = {
        supplier_id: Number(hitSup.supplier_id),
        supplier_nama: hitSup.supplier_nama,
        unpaidPos,
        totalSisa,
        mode: "supplier",
        selectedPo: null,
        priority: "fifo",
        bayar_amount: nom,
        metode: parsed.metode_pembayaran === "Tunai" ? "Tunai" : "Transfer Bank",
        tanggal: new Date().toISOString().slice(0, 10),
        catatan: `VN Telegram: ${String(parsed.transcript || "").slice(0, 100)}`,
        awaitingText: nom > 0 ? null : "nominal",
      };
      paySessions.set(chatId, pst);
      await editMsg(chatId, waitId, `${transcriptLine}💸 <b>Preview Simulasi Pembayaran Hutang dari Voice Note:</b>`);
      if (nom > 0) {
        await renderPayPreview(chatId, null, pst, false);
      } else {
        await promptNominalBayar(chatId, null, pst);
      }
      return;
    }

    // 6. Catat Pengeluaran Operasional dari VN (WAJIB Preview, tidak langsung simpan!)
    if (parsed.intent === "catat_pengeluaran") {
      const amt = Number(parsed.nominal_rupiah || 0);
      const kat = KATEGORI_OPEX.find((k) => k === parsed.kategori_opex) || KATEGORI_OPEX[KATEGORI_OPEX.length - 1];
      const ost = {
        step: amt > 0 ? "preview" : "nominal_ket",
        tanggal: new Date().toISOString().slice(0, 10),
        kategori: kat,
        nominal: amt,
        keterangan: parsed.keterangan || parsed.transcript || kat,
        metode: parsed.metode_pembayaran === "Transfer Bank" ? "Transfer Bank" : "Tunai",
        awaitingText: amt > 0 ? null : "nominal_ket",
      };
      opexSessions.set(chatId, ost);
      await editMsg(chatId, waitId, `${transcriptLine}🧾 <b>Preview Pengeluaran Operasional dari Voice Note:</b>`);
      if (amt > 0) {
        await renderOpexPreview(chatId, null, ost, false);
      } else {
        await sendMsg(chatId, `Kategori: <b>${escHtml(kat)}</b>\nKetik nominal &amp; keterangan (contoh: <code>250rb Ongkir supir</code>):`);
      }
      return;
    }

    // 6b. Catat Piutang / Kasbon Karyawan dari VN (WAJIB Preview & bisa diedit, tidak langsung simpan!)
    if (parsed.intent === "catat_kasbon") {
      if (!isOwner(chatId)) {
        await editMsg(chatId, waitId, `${transcriptLine}🔒 Pencatatan Piutang / Kasbon khusus <b>Owner</b>.`);
        return;
      }
      const rawName = String(parsed.nama_akun || "").trim();
      const matchedAcc =
        kasbonAccounts.find((a) => rawName && String(a.nama_akun || "").toLowerCase() === rawName.toLowerCase()) ||
        kasbonAccounts.find((a) => rawName && String(a.nama_akun || "").toLowerCase().includes(rawName.toLowerCase())) ||
        null;
      const tipeAkun = matchedAcc ? matchedAcc.tipe_akun : "karyawan";
      const akunId = matchedAcc ? matchedAcc.akun_id : null;
      const namaAkun = matchedAcc ? matchedAcc.nama_akun : rawName;
      const nom = Math.max(0, Math.round(Number(parsed.nominal_rupiah || 0)));
      const prevRec = kasbonRekap.find(
        (r) =>
          (akunId != null && r.tipe_akun === tipeAkun && Number(r.akun_id) === Number(akunId)) ||
          (namaAkun && String(r.nama_akun || "").toLowerCase() === namaAkun.toLowerCase())
      );
      const kst = {
        mode: "create",
        editId: null,
        tanggal: getJakartaDateStr(),
        tipe_akun: tipeAkun,
        akun_id: akunId,
        nama_akun: namaAkun,
        nominal: nom,
        keterangan: String(parsed.keterangan || `Kasbon via VN: ${parsed.transcript || ""}`).slice(0, 150),
        prevSisaAkun: Number(prevRec?.total_sisa || 0),
        accounts: kasbonAccounts,
        rekapAkun: kasbonRekap,
        awaitingText: null,
      };
      kasbonSessions.set(chatId, kst);
      await editMsg(chatId, waitId, `${transcriptLine}💳 <b>Preview Piutang / Kasbon dari Voice Note:</b>`);
      if (!kst.nama_akun) {
        await startKasbonPickAccount(chatId, null, kst);
      } else if (kst.nominal <= 0) {
        kst.awaitingText = "nominal";
        await sendMsg(
          chatId,
          `👤 Akun: <b>${escHtml(kst.nama_akun)}</b>\nKetik nominal kasbon (contoh: <code>500000</code> atau <code>500rb</code>):`,
          { inline_keyboard: [[{ text: "❌ Batal", callback_data: "kasbon:cancel" }]] }
        );
      } else {
        await renderKasbonPreview(chatId, null, kst, false);
      }
      return;
    }

    // 7. Tanya Jawab Bisnis Bebas (AI Q&A berbasis data live)
    if (parsed.intent === "tanya_ai" && parsed.jawaban_ai) {
      await editMsg(
        chatId,
        waitId,
        `${transcriptLine}🤖 <b>JAWABAN ASISTEN ERP (LIVE DATA)</b>\n━━━━━━━━━━━━━━━━━━━━━━\n${escHtml(parsed.jawaban_ai)}`,
        { inline_keyboard: [[{ text: "📊 Ringkasan Harian", callback_data: "cmd:ringkasan" }, { text: "📋 Menu Utama", callback_data: "cmd:menu" }]] }
      );
      return;
    }

    // 8. Minta Rekap / Laporan dari VN
    if (parsed.intent === "buka_menu" && parsed.menu) {
      await editMsg(chatId, waitId, `${transcriptLine}📊 Membuka <code>/${parsed.menu}</code>...`);
      await handleMessage({ chat: { id: chatId }, text: `/${parsed.menu}` });
      return;
    }

    await editMsg(
      chatId,
      waitId,
      `${transcriptLine}🤔 Maaf, perintah suara belum jelas. Contoh:\n` +
        `• <i>"Input kain masuk dari HW Textile, Indigo Hitam, roll 120, 130 koma 8"</i>\n` +
        `• <i>"Bayar hutang HW Textile 50 juta"</i>\n` +
        `• <i>"Catat ongkir supir 250 ribu ke CMT Supri"</i>\n` +
        `• <i>"Berapa total hutang kita sekarang?"</i>\n` +
        `• <i>"Cetakkan PO-SJ 0542"</i>`
    );
  } catch (e) {
    await editMsg(chatId, waitId, `❌ Gagal memproses Voice Note: <code>${escHtml(e.message)}</code>`);
  }
}

// ── Parser Nominal Rupiah Pintar (mendukung "50jt", "125,5jt", "500rb", "150.000.000") ──
function parseRupiahText(raw) {
  const s = String(raw || "").trim().toLowerCase().replace(/^rp\.?\s*/i, "");
  if (!s) return 0;
  const jtMatch = s.match(/^([0-9]+(?:[.,][0-9]+)?)\s*(jt|juta)$/);
  if (jtMatch) return Math.round(Number(jtMatch[1].replace(",", ".")) * 1_000_000);
  const rbMatch = s.match(/^([0-9]+(?:[.,][0-9]+)?)\s*(rb|ribu|k)$/);
  if (rbMatch) return Math.round(Number(rbMatch[1].replace(",", ".")) * 1_000);
  const digits = s.replace(/[^0-9]/g, "");
  return digits ? Number(digits) : 0;
}

// ── State Pembayaran Hutang Interaktif (Per Invoice PO & Total Supplier Auto-Bagi) ──
const paySessions = new Map();
const lastReceiptByChat = new Map();
const washSessions = new Map();
const opexSessions = new Map();
const rcvSessions = new Map();
const labelSessions = new Map();

const KATEGORI_OPEX = [
  "Iklan & Ads Marketplace (Shopee/TikTok Ads)",
  "Plastik, Polymailer & Lakban Packing",
  "Listrik, Air & Internet Workshop",
  "Gaji Admin, Gudang & Operasional",
  "Solar / Gas Boiler & Bahan Cuci",
  "Servis & Sparepart Mesin Jahit",
  "Ekspedisi & Kargo Bahan",
  "Biaya Operasional Lainnya",
];

async function startPayHutang(chatId, messageId = null) {
  let msgId = messageId;
  if (!msgId) {
    const m = await sendMsg(chatId, "⏳ Memuat daftar tagihan supplier yang belum lunas...");
    msgId = m?.result?.message_id;
  }
  try {
    const res = await apiFetch(`/api/hutang?includeUpah=true&_fresh=1&_t=${Date.now()}`);
    const rekapSup = (Array.isArray(res?.rekapSupplier) ? res.rekapSupplier : []).filter(
      (s) => Number(s.sisa_hutang || 0) > 0
    );
    if (rekapSup.length === 0) {
      const txt = "🟢 <b>Semua hutang supplier kain sudah LUNAS!</b>";
      const kb = { inline_keyboard: [[{ text: "📋 Menu Utama", callback_data: "cmd:menu" }]] };
      if (msgId) await editMsg(chatId, msgId, txt, kb);
      else await sendMsg(chatId, txt, kb);
      return;
    }

    const lines = rekapSup.map(
      (s, i) =>
        `${i + 1}. <b>${escHtml(s.supplier_nama)}</b>\n   └ Sisa: <b>${fmtRp(s.sisa_hutang)}</b> (${s.po_belum_lunas || 0} Invoice PO belum lunas)`
    );
    const kbRows = rekapSup.slice(0, 10).map((s) => [
      { text: `💸 ${s.supplier_nama} · ${fmtRp(s.sisa_hutang)}`, callback_data: `paysup:${s.supplier_id}` },
    ]);
    kbRows.push([{ text: "📋 Menu Utama", callback_data: "cmd:menu" }]);

    const text =
      `💸 <b>PEMBAYARAN HUTANG SUPPLIER KAIN</b>\n` +
      `<i>Pilih supplier untuk melihat rincian tiap Invoice PO &amp; memilih cara bayar (Per Invoice PO atau Total Supplier Auto-Bagi):</i>\n` +
      `━━━━━━━━━━━━━━━━━━━━━━\n` +
      lines.join("\n\n");

    if (msgId) await editMsg(chatId, msgId, text, { inline_keyboard: kbRows });
    else await sendMsg(chatId, text, { inline_keyboard: kbRows });
  } catch (e) {
    const err = `❌ Gagal memuat tagihan hutang: <code>${escHtml(e.message)}</code>`;
    if (msgId) await editMsg(chatId, msgId, err);
    else await sendMsg(chatId, err);
  }
}

async function openSupplierHutangDetail(chatId, messageId, supplierId) {
  try {
    const res = await apiFetch(`/api/hutang?includeUpah=true&_fresh=1&_t=${Date.now()}`);
    const unpaidPos = (Array.isArray(res?.hutangSupplier) ? res.hutangSupplier : [])
      .filter((h) => Number(h.supplier_id) === Number(supplierId) && Number(h.sisa || 0) > 0)
      .sort((a, b) => String(a.tanggal || "").localeCompare(String(b.tanggal || "")) || Number(a.id) - Number(b.id));

    if (unpaidPos.length === 0) {
      await editMsg(chatId, messageId, "🟢 Semua tagihan untuk supplier ini sudah lunas.", {
        inline_keyboard: [[{ text: "⬅️ Kembali", callback_data: "pay:start" }]],
      });
      return;
    }

    const supNama = unpaidPos[0].supplier_nama || "Supplier";
    const totalSisa = unpaidPos.reduce((s, h) => s + Number(h.sisa || 0), 0);

    const pst = {
      supplier_id: Number(supplierId),
      supplier_nama: supNama,
      unpaidPos,
      totalSisa,
      mode: "supplier", // "supplier" | "po"
      selectedPo: null,
      priority: "fifo", // "fifo" | "smallest"
      bayar_amount: 0,
      metode: "Transfer Bank",
      tanggal: new Date().toISOString().slice(0, 10),
      catatan: "Dibayar via Bot Telegram",
      awaitingText: null,
    };
    paySessions.set(chatId, pst);

    const lines = unpaidPos.map((h, i) => {
      const poCode = h.po_uid || `PO-${h.po_id || h.id}`;
      const umur = Number(h.umur_hari || 0);
      const umurBadge = umur >= 30 ? `🔴 ${umur} hr` : umur >= 14 ? `🟠 ${umur} hr` : `${umur} hr`;
      const kainInfo = h.kain_ringkasan ? `\n   ├ <i>${escHtml(String(h.kain_ringkasan).slice(0, 90))}</i>` : "";
      const dibayarInfo = Number(h.jumlah_dibayar || 0) > 0 ? ` (Sudah bayar ${fmtRp(h.jumlah_dibayar)})` : "";
      return (
        `${i + 1}. <code>${escHtml(poCode)}</code> · ${escHtml(h.tanggal || "-")} (${umurBadge})${kainInfo}\n` +
        `   └ Sisa: <b>${fmtRp(h.sisa)}</b> / ${fmtRp(h.total_tagihan)}${dibayarInfo}`
      );
    });

    const text =
      `🏢 <b>TAGIHAN SUPPLIER: ${escHtml(supNama)}</b>\n` +
      `Total Belum Lunas: <b>${fmtRp(totalSisa)}</b> (${unpaidPos.length} Invoice PO)\n` +
      `━━━━━━━━━━━━━━━━━━━━━━\n` +
      lines.join("\n\n") +
      `\n━━━━━━━━━━━━━━━━━━━━━━\n` +
      `<b>Pilih Metode Pembayaran:</b>`;

    const kbRows = [
      [{ text: `🏦 Bayar Total Supplier (Auto-Bagi ke ${unpaidPos.length} PO)`, callback_data: "pay:modesup" }],
      [{ text: `📄 Bayar Per 1 Invoice PO Spesifik`, callback_data: "pay:modepo" }],
      [{ text: "⬅️ Pilih Supplier Lain", callback_data: "pay:start" }, { text: "❌ Batal", callback_data: "pay:cancel" }],
    ];

    await editMsg(chatId, messageId, text, { inline_keyboard: kbRows });
  } catch (e) {
    await editMsg(chatId, messageId, `❌ Gagal memuat rincian PO supplier: <code>${escHtml(e.message)}</code>`);
  }
}

async function promptNominalBayar(chatId, messageId, pst) {
  const maxAmt = pst.mode === "po" && pst.selectedPo ? Number(pst.selectedPo.sisa || 0) : Number(pst.totalSisa || 0);
  const q25 = Math.round(maxAmt * 0.25);
  const q50 = Math.round(maxAmt * 0.5);
  pst.awaitingText = "nominal";

  const targetLabel =
    pst.mode === "po" && pst.selectedPo
      ? `Invoice <code>${escHtml(pst.selectedPo.po_uid || `PO-${pst.selectedPo.po_id || pst.selectedPo.id}`)}</code>`
      : `Total Tagihan <b>${escHtml(pst.supplier_nama)}</b> (Auto-Bagi ${pst.priority === "smallest" ? "Sisa Terkecil" : "FIFO Terlama"})`;

  const text =
    `💵 <b>MASUKKAN DANA PEMBAYARAN</b>\n` +
    `━━━━━━━━━━━━━━━━━━━━━━\n` +
    `• <b>Target</b>        : ${targetLabel}\n` +
    `• <b>Sisa Tagihan</b>  : <b>${fmtRp(maxAmt)}</b>\n\n` +
    `Ketik nominal dana Anda (contoh: <code>50jt</code>, <code>125,5jt</code>, atau <code>50000000</code>), atau klik tombol cepat di bawah:`;

  const kbRows = [
    [{ text: `💯 Lunas Penuh (${fmtRp(maxAmt)})`, callback_data: `payamt:${maxAmt}` }],
    [
      { text: `50% (${fmtRp(q50)})`, callback_data: `payamt:${q50}` },
      { text: `25% (${fmtRp(q25)})`, callback_data: `payamt:${q25}` },
    ],
    [{ text: "⬅️ Kembali", callback_data: `paysup:${pst.supplier_id}` }, { text: "❌ Batal", callback_data: "pay:cancel" }],
  ];

  if (messageId) await editMsg(chatId, messageId, text, { inline_keyboard: kbRows });
  else await sendMsg(chatId, text, { inline_keyboard: kbRows });
}

function simulateAllocation(pst) {
  const amt = Number(pst.bayar_amount || 0);
  if (pst.mode === "po" && pst.selectedPo) {
    const h = pst.selectedPo;
    const sisaSblm = Number(h.sisa || 0);
    const alok = Math.min(amt, sisaSblm);
    const sisaSsdh = Math.max(0, sisaSblm - alok);
    return [
      {
        po_uid: h.po_uid || `PO-${h.po_id || h.id}`,
        tanggal: h.tanggal || "-",
        sisaSblm,
        alok,
        sisaSsdh,
        lunas: sisaSsdh <= 0,
      },
    ];
  }
  const ordered = [...pst.unpaidPos].sort((a, b) => {
    if (pst.priority === "smallest") {
      if (Number(a.sisa) !== Number(b.sisa)) return Number(a.sisa) - Number(b.sisa);
    }
    return String(a.tanggal || "").localeCompare(String(b.tanggal || "")) || Number(a.id) - Number(b.id);
  });
  let rem = amt;
  const rows = [];
  for (const h of ordered) {
    if (rem <= 0) break;
    const sisaSblm = Number(h.sisa || 0);
    const alok = Math.min(rem, sisaSblm);
    const sisaSsdh = Math.max(0, sisaSblm - alok);
    rows.push({
      po_uid: h.po_uid || `PO-${h.po_id || h.id}`,
      tanggal: h.tanggal || "-",
      sisaSblm,
      alok,
      sisaSsdh,
      lunas: sisaSsdh <= 0,
    });
    rem -= alok;
  }
  return rows;
}

async function renderPayPreview(chatId, messageId, pst, finalConfirm = false) {
  const sim = simulateAllocation(pst);
  const sisaSupplierSesudah = Math.max(0, Number(pst.totalSisa || 0) - Number(pst.bayar_amount || 0));

  const simLines = sim.map(
    (r, i) =>
      `${i + 1}. <code>${escHtml(r.po_uid)}</code> (${escHtml(r.tanggal)})\n` +
      `   └ Dibayar: <b>${fmtRp(r.alok)}</b> → ${r.lunas ? "✅ <b>LUNAS</b>" : `🟡 Sisa ${fmtRp(r.sisaSsdh)}`}`
  );

  const header = finalConfirm
    ? `⚠️ <b>KONFIRMASI AKHIR — CATAT PEMBAYARAN HUTANG?</b>`
    : `📋 <b>PREVIEW SIMULASI PEMBAGIAN PEMBAYARAN</b>`;

  const modeLabel =
    pst.mode === "po"
      ? `Per 1 Invoice PO (${pst.selectedPo?.po_uid || "-"})`
      : `Total Supplier Auto-Bagi (${pst.priority === "smallest" ? "Sisa Terkecil Dulu" : "FIFO PO Terlama Dulu"})`;

  const text =
    `${header}\n` +
    `━━━━━━━━━━━━━━━━━━━━━━\n` +
    `• <b>Supplier</b>     : <b>${escHtml(pst.supplier_nama)}</b>\n` +
    `• <b>Mode Bayar</b>   : ${escHtml(modeLabel)}\n` +
    `• <b>Nominal Dana</b> : <b>${fmtRp(pst.bayar_amount)}</b>\n` +
    `• <b>Metode</b>       : ${escHtml(pst.metode)}\n` +
    `• <b>Tanggal</b>      : ${escHtml(pst.tanggal)}\n` +
    `━━━━━━━━━━━━━━━━━━━━━━\n` +
    `🧮 <b>Simulasi Alokasi Otomatis (${sim.length} Invoice PO):</b>\n` +
    simLines.join("\n") +
    `\n━━━━━━━━━━━━━━━━━━━━━━\n` +
    `• Sisa Hutang Sebelum : ${fmtRp(pst.totalSisa)}\n` +
    `• <b>Sisa Hutang Sesudah : ${fmtRp(sisaSupplierSesudah)}</b>`;

  const kb = finalConfirm
    ? {
        inline_keyboard: [
          [{ text: "✅ YA, CATAT PEMBAYARAN SEKARANG", callback_data: "pay:commit" }],
          [{ text: "⬅️ TIDAK (Kembali ke Preview)", callback_data: "pay:preview" }],
          [{ text: "❌ Batalkan", callback_data: "pay:cancel" }],
        ],
      }
    : {
        inline_keyboard: [
          [{ text: "✅ SETUJU & LANJUT KONFIRMASI", callback_data: "pay:askconfirm" }],
          [
            { text: `🏦 ${pst.metode}`, callback_data: "pay:togglemetode" },
            ...(pst.mode === "supplier"
              ? [{ text: `📊 ${pst.priority === "fifo" ? "FIFO Terlama" : "Sisa Terkecil"}`, callback_data: "pay:toggleprio" }]
              : []),
          ],
          [
            { text: "✏️ Ubah Nominal", callback_data: "pay:editamt" },
            { text: "❌ Batal", callback_data: "pay:cancel" },
          ],
        ],
      };

  if (messageId) await editMsg(chatId, messageId, text, kb);
  else await sendMsg(chatId, text, kb);
}

async function commitPayHutang(chatId, messageId, pst) {
  await editMsg(chatId, messageId, "⏳ Mencatat pembayaran hutang & menerbitkan nomor kuitansi di aplikasi...");
  try {
    const payload =
      pst.mode === "supplier"
        ? {
            mode: "supplier",
            supplier_id: pst.supplier_id,
            priority: pst.priority,
            bayar_amount: pst.bayar_amount,
            metode: pst.metode,
            tanggal: pst.tanggal,
            catatan: pst.catatan,
          }
        : {
            mode: "po",
            id: pst.selectedPo.id,
            bayar_amount: pst.bayar_amount,
            metode: pst.metode,
            tanggal: pst.tanggal,
            catatan: pst.catatan,
          };

    const res = await apiFetch("/api/hutang", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });

    // Bersihkan cache hutang agar langsung sinkron real-time!
    apiCache.delete("/api/hutang");
    apiCache.delete("/api/hutang?includeUpah=true");

    const inv = res?.invoice || {};
    const alokLines = (Array.isArray(inv.alokasi) ? inv.alokasi : []).map(
      (a, i) =>
        `${i + 1}. <code>${escHtml(a.po_uid)}</code> → <b>${fmtRp(a.dibayar_tahap_ini)}</b> (${a.status_sesudah === "Lunas" ? "✅ LUNAS" : `Sisa ${fmtRp(a.sisa_po_sesudah)}`})`
    );

    // Simpan teks kuitansi siap forward WA untuk 1-klik tombol
    lastReceiptByChat.set(chatId,
      `KUITANSI PEMBAYARAN HUTANG\n` +
      `No Invoice : ${inv.no_invoice || "INV-HTG"} (Tahap #${inv.tahap || 1})\n` +
      `Tanggal    : ${pst.tanggal}\n` +
      `Supplier   : ${pst.supplier_nama}\n` +
      `Metode     : ${pst.metode}\n` +
      `Nominal    : ${fmtRp(pst.bayar_amount)}\n` +
      `Sisa Hutang: ${fmtRp(res?.sisa ?? inv.sisa_hutang_supplier_sesudah ?? 0)}\n` +
      (Array.isArray(inv.alokasi) && inv.alokasi.length
        ? `\nRincian Alokasi:\n` + inv.alokasi.map((a, i) => `${i + 1}. ${a.po_uid} -> ${fmtRp(a.dibayar_tahap_ini)} (${a.status_sesudah})`).join("\n")
        : "") +
      `\n\nTerima kasih.`
    );

    paySessions.delete(chatId);
    await editMsg(
      chatId,
      messageId,
      `✅ <b>PEMBAYARAN HUTANG BERHASIL DICATAT!</b>\n` +
        `━━━━━━━━━━━━━━━━━━━━━━\n` +
        `• <b>No Invoice</b>  : <code>${escHtml(inv.no_invoice || "INV-HTG")}</code> (Tahap #${inv.tahap || 1})\n` +
        `• <b>Supplier</b>    : <b>${escHtml(pst.supplier_nama)}</b>\n` +
        `• <b>Nominal</b>     : <b>${fmtRp(pst.bayar_amount)}</b> (${escHtml(pst.metode)})\n` +
        `• <b>Sisa Hutang</b> : <b>${fmtRp(res?.sisa ?? inv.sisa_hutang_supplier_sesudah ?? 0)}</b>\n` +
        (alokLines.length ? `━━━━━━━━━━━━━━━━━━━━━━\n📄 <b>Rincian Alokasi PO:</b>\n${alokLines.join("\n")}\n` : "") +
        `━━━━━━━━━━━━━━━━━━━━━━\n` +
        `Buku Hutang di aplikasi web otomatis terbarui &amp; kuitansi siap diteruskan ke WA supplier!`,
      {
        inline_keyboard: [
          [{ text: "📄 Kirim Kuitansi Siap Forward WA", callback_data: "pay:receipt" }],
          [
            { text: "💰 Cek Buku Hutang", callback_data: "hutpg:0" },
            { text: "💸 Bayar Lagi", callback_data: "pay:start" },
          ],
          [{ text: "📋 Menu Utama", callback_data: "cmd:menu" }],
        ],
      }
    );
  } catch (e) {
    await editMsg(chatId, messageId, `❌ Gagal mencatat pembayaran hutang: <code>${escHtml(e.message)}</code>`);
  }
}

// ── Pengingat Deadline PO Jahit & Washing (Manual /deadline + Otomatis Harian WIB) ──
function getJakartaDateStr() {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const y = parts.find((p) => p.type === "year")?.value;
  const m = parts.find((p) => p.type === "month")?.value;
  const d = parts.find((p) => p.type === "day")?.value;
  return `${y}-${m}-${d}`;
}

async function getWaBridgeStatus() {
  try {
    const res = await fetch(`${cfg.waBridgeUrl}/status`, { signal: AbortSignal.timeout(2500) });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

async function sendWaMessage(phone, message) {
  const res = await fetch(`${cfg.waBridgeUrl}/send`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ phone, text: message, message }),
    signal: AbortSignal.timeout(15000),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.ok) {
    throw new Error(data?.error || `HTTP ${res.status}`);
  }
  return data;
}

function formatWaReminderText(vendorName, items) {
  const lines = [
    `Halo *${vendorName}*,`,
    `Ini pengingat otomatis jadwal deadline produksi dari *Konveksi*:\n`,
  ];
  for (const x of items) {
    const statusTag =
      x.diffDays < 0
        ? `⚠️ LEWAT ${Math.abs(x.diffDays)} HARI`
        : x.diffDays === 0
          ? `⏰ JATUH TEMPO HARI INI`
          : `⏳ H-${x.diffDays} (${x.dl})`;
    lines.push(
      `• *${x.noPo}* — ${x.model}`,
      `  Sisa: *${fmtNum(x.sisaPcs)} / ${fmtNum(x.tot)} pcs* · Tahap: ${x.tahap}`,
      `  Target Selesai: *${x.dl}* (${statusTag})`
    );
  }
  lines.push(
    `\nMohon konfirmasi progres pengerjaannya ya 🙏`,
    `_Pesan ini dikirim otomatis oleh Sistem ERP Konveksi._`
  );
  return lines.join("\n");
}

async function buildDeadlineReport(forceFresh = true, daysOverride = null) {
  const master = await fetchMasterData(forceFresh);
  const bset = readBotSettings();
  const daysBefore =
    Number.isFinite(Number(daysOverride)) && Number(daysOverride) >= 1
      ? Math.round(Number(daysOverride))
      : bset.deadlineDaysBefore || 3;
  const todayStr = getJakartaDateStr();
  const todayMs = new Date(`${todayStr}T00:00:00+07:00`).getTime();

  const active = master.poList.filter((p) => isPoActive(p));
  const overdue = [];
  const near = [];
  const safe = [];
  const stalled = []; // PO Macet: progres 0% (belum dimulai) & umur >= 3 hari atau sisa <= 10 hari

  for (const p of active) {
    const dl = String(p.target_selesai || p.deadline || "").slice(0, 10);
    const createdStr = String(p.tanggal || p.createdAt || "").slice(0, 10);
    const createdMs = /^\d{4}-\d{2}-\d{2}$/.test(createdStr) ? new Date(`${createdStr}T00:00:00+07:00`).getTime() : todayMs;
    const ageDays = Math.max(0, Math.round((todayMs - createdMs) / 86400000));
    const vendorObj = master.vendorList.find((v) => Number(v.id) === Number(p.vendorId ?? p.vendor_id));
    const vNama = vendorObj?.nama || p.vendor_nama || "-";
    const vKontak = String(vendorObj?.kontak || vendorObj?.no_wa || vendorObj?.telepon || "").trim();
    const vTipe = String(vendorObj?.tipe || "CMT").toUpperCase();
    const tot = Number(p.jumlahTerbit ?? p.total_pcs ?? p.jumlah ?? 0);
    const done = Number(p.totalDisetujui ?? p.jumlah_selesai ?? 0);
    const reported = Number(p.totalDilaporkan ?? done);
    const sisaPcs = Math.max(0, tot - done);
    const pctCmt = Number(p.pctDisetujui ?? (tot > 0 ? Math.round((done / tot) * 100) : 0));
    const pctWash = Number(p.pctWashing ?? 0);
    const pctWashAcc = Number(p.pctWashingACC ?? 0);
    const tahap = pctWash > 0 && pctWashAcc < 100 ? `Washing (${pctWashAcc}%)` : `Jahit CMT (${pctCmt}%)`;
    const hasDl = Boolean(dl && /^\d{4}-\d{2}-\d{2}$/.test(dl));
    const dlMs = hasDl ? new Date(`${dl}T00:00:00+07:00`).getTime() : null;
    const diffDays = dlMs !== null ? Math.round((dlMs - todayMs) / 86400000) : 999;

    const item = {
      id: p.id,
      noPo: p.noPo || `PO-${p.id}`,
      vendorId: vendorObj?.id ?? p.vendorId ?? p.vendor_id ?? null,
      vendor: vNama,
      vendorKontak: vKontak,
      vendorTipe: vTipe,
      model: p.model || p.nama_barang || "-",
      dl: hasDl ? dl : "-",
      diffDays,
      ageDays,
      sisaPcs,
      tot,
      tahap,
    };

    if (reported === 0 && done === 0 && tot > 0 && (ageDays >= 3 || (hasDl && diffDays <= 10))) {
      stalled.push(item);
    }

    if (!hasDl) continue;
    if (diffDays < 0) overdue.push(item);
    else if (diffDays <= daysBefore) near.push(item);
    else safe.push(item);
  }

  overdue.sort((a, b) => a.diffDays - b.diffDays);
  near.sort((a, b) => a.diffDays - b.diffDays);
  safe.sort((a, b) => a.diffDays - b.diffDays);
  stalled.sort((a, b) => a.diffDays - b.diffDays);

  return { todayStr, daysBefore, overdue, near, safe, stalled, totalActive: active.length };
}

async function sendDeadlineReminder(chatId, messageId = null, isAutoAlert = false) {
  let msgId = messageId;
  if (!msgId && !isAutoAlert) {
    const m = await sendMsg(chatId, "⏳ Memindai seluruh jadwal deadline PO Jahit & Washing...");
    msgId = m?.result?.message_id;
  }
  try {
    const [rep, waStatus] = await Promise.all([buildDeadlineReport(true), getWaBridgeStatus()]);
    const bset = readBotSettings();
    if (isAutoAlert && rep.overdue.length === 0 && rep.near.length === 0) {
      return; // Jangan spam notifikasi otomatis jika semua PO aman!
    }

    const fmtRow = (x) => {
      const hariTag =
        x.diffDays < 0
          ? `🔴 <b>LEWAT ${Math.abs(x.diffDays)} HARI</b>`
          : x.diffDays === 0
            ? `🟠 <b>JATUH TEMPO HARI INI!</b>`
            : `🟠 <b>H-${x.diffDays}</b> (${x.dl})`;
      const waTag = x.vendorKontak ? `📱 ${escHtml(x.vendorKontak)}` : `⚠️ <i>No WA belum diisi</i>`;
      return (
        `• <code>${escHtml(x.noPo)}</code> · <b>${escHtml(x.vendor)}</b> (${escHtml(x.vendorTipe)})\n` +
        `  ├ ${escHtml(x.model)} · Sisa <b>${fmtNum(x.sisaPcs)}/${fmtNum(x.tot)} pcs</b> · ${escHtml(x.tahap)}\n` +
        `  └ ${hariTag} · ${waTag}`
      );
    };

    const waBadge = waStatus?.connected
      ? `🟢 WA Baileys: <b>Terhubung</b>`
      : waStatus
        ? `🟡 WA Baileys: <b>Belum Scan QR</b>`
        : `🔴 WA Baileys: <b>Offline</b>`;

    let body =
      `${isAutoAlert ? "🔔 <b>PENGINGAT OTOMATIS DEADLINE PRODUKSI</b>" : "⏰ <b>MONITORING DEADLINE PO &amp; PENGINGAT WA</b>"}\n` +
      `Tanggal: <b>${rep.todayStr}</b> · Ambang: <b>H-${rep.daysBefore}</b> · PO Aktif: <b>${rep.totalActive}</b>\n` +
      `${waBadge} · Auto WA: <b>${bset.waAutoEnabled ? `ON (${bset.waAutoTime} WIB)` : "OFF"}</b>\n` +
      `━━━━━━━━━━━━━━━━━━━━━━\n`;

    if (rep.overdue.length > 0) {
      body += `🔴 <b>LEWAT DEADLINE — WAJIB TAGIH (${rep.overdue.length} PO):</b>\n` + rep.overdue.slice(0, 8).map(fmtRow).join("\n\n") + `\n\n`;
    }
    if (rep.near.length > 0) {
      body += `🟠 <b>MENDEKATI DEADLINE H-${rep.daysBefore} s/d HARI INI (${rep.near.length} PO):</b>\n` + rep.near.slice(0, 8).map(fmtRow).join("\n\n") + `\n\n`;
    }
    if (rep.overdue.length === 0 && rep.near.length === 0) {
      body += `🟢 <b>Semua PO aktif aman!</b> Tidak ada PO yang lewat atau mendekati deadline (H-${rep.daysBefore}).\n\n`;
    }
    if (rep.stalled.length > 0) {
      body +=
        `🚨 <b>PO MACET / BELUM DIMULAI 0% (${rep.stalled.length} PO):</b>\n` +
        rep.stalled
          .slice(0, 6)
          .map(
            (x) =>
              `• <code>${escHtml(x.noPo)}</code> · <b>${escHtml(x.vendor)}</b> (${fmtNum(x.tot)} pcs · ${escHtml(x.model)})\n` +
              `  └ Umur ${x.ageDays}h · Progres <b>0%</b> · Target: <b>${escHtml(x.dl)}</b>${x.diffDays < 900 ? ` (Sisa ${x.diffDays}h)` : ""}`
          )
          .join("\n") +
        (rep.stalled.length > 6 ? `\n<i>...dan ${rep.stalled.length - 6} PO 0% lainnya.</i>` : "") +
        `\n\n`;
    }
    if (rep.safe.length > 0) {
      const nextClosest = rep.safe[0];
      body += `🟢 <b>PO Aman (&gt; H-${rep.daysBefore}):</b> ${rep.safe.length} PO · Terdekat: <code>${escHtml(nextClosest.noPo)}</code> (${escHtml(nextClosest.vendor)}, H-${nextClosest.diffDays} · ${nextClosest.dl})`;
    }

    const kbRows = [];
    const urgentAll = [...rep.overdue, ...rep.near];
    if (urgentAll.length > 0 && isOwner(chatId)) {
      kbRows.push([{ text: `📲 Kirim WA Pengingat (${urgentAll.length} PO) — Preview`, callback_data: "dl:wa:ask" }]);
    }
    if (rep.stalled.length > 0 && isOwner(chatId)) {
      kbRows.push([{ text: `🚨 Follow-up WA PO Macet 0% (${rep.stalled.length} PO) — Preview`, callback_data: "dl:stalled:ask" }]);
    }
    if (isOwner(chatId)) {
      kbRows.push([{ text: `⚙️ Atur H-${rep.daysBefore} & Jadwal WA Auto`, callback_data: "dl:settings" }]);
    }
    const editablePos = [...urgentAll, ...rep.stalled, ...rep.safe]
      .filter((x, idx, arr) => arr.findIndex((y) => y.id === x.id) === idx)
      .slice(0, 4);
    for (let i = 0; i < editablePos.length; i += 2) {
      kbRows.push(
        editablePos.slice(i, i + 2).map((u) => ({
          text: `📅 Ubah Target ${u.noPo}`,
          callback_data: `podl:edit:${u.id}`,
        }))
      );
    }
    kbRows.push([
      { text: "🔄 Cek Ulang", callback_data: "cmd:deadline" },
      { text: "🔄 Alur Produksi", callback_data: "alurpg:0" },
    ]);
    kbRows.push([{ text: "📋 Menu Utama", callback_data: "cmd:menu" }]);

    if (msgId) await editMsg(chatId, msgId, body, { inline_keyboard: kbRows });
    else await sendMsg(chatId, body, { inline_keyboard: kbRows });
  } catch (e) {
    if (!isAutoAlert) {
      const err = `❌ Gagal memuat pengingat deadline: <code>${escHtml(e.message)}</code>`;
      if (msgId) await editMsg(chatId, msgId, err);
      else await sendMsg(chatId, err);
    }
  }
}

async function sendDeadlineSettings(chatId, messageId = null) {
  if (!isOwner(chatId)) return sendMsg(chatId, "🔒 Pengaturan Deadline & WA khusus Owner.");
  const bset = readBotSettings();
  const waStatus = await getWaBridgeStatus();
  const waText = waStatus?.connected
    ? `🟢 Terhubung (${escHtml(waStatus.user || "WhatsApp")})`
    : waStatus
      ? `🟡 Bridge hidup, belum scan QR di PC Server`
      : `🔴 Bridge WA offline (<code>${escHtml(cfg.waBridgeUrl)}</code>)`;

  const txt =
    `⚙️ <b>PENGATURAN PENGINGAT DEADLINE &amp; WA OTOMATIS (BAILEYS)</b>\n` +
    `━━━━━━━━━━━━━━━━━━━━━━\n` +
    `• Ambang Pengingat : <b>H-${bset.deadlineDaysBefore}</b> sebelum target selesai\n` +
    `• Kirim WA Otomatis : <b>${bset.waAutoEnabled ? "✅ AKTIF (ON)" : "⏸️ NONAKTIF (OFF)"}</b>\n` +
    `• Jam Kirim WA Auto : <b>${escHtml(bset.waAutoTime)} WIB</b> (anti-spam max 1×/PO/hari)\n` +
    `• Auto Follow-up 0% : <b>${bset.waAutoStalledEnabled ? "✅ AKTIF (ON)" : "⏸️ NONAKTIF (OFF)"}</b>\n` +
    `• Auto WA Event PO/Gaji: <b>${bset.waAutoNotifyEvents ? "✅ AKTIF (ON)" : "⏸️ MANUAL PREVIEW (OFF)"}</b>\n` +
    `• Status WA Bridge  : ${waText}\n\n` +
    `Pilih ambang hari pengingat (H-N) atau jadwal WA otomatis:`;

  const d = bset.deadlineDaysBefore;
  const kbRows = [];
  if (waStatus && !waStatus.connected) {
    kbRows.push([{ text: "📷 Tampilkan QR WhatsApp di Telegram (Scan dari HP)", callback_data: "dl:wa:qr" }]);
  }
  kbRows.push(
    [1, 2, 3, 5, 7].map((n) => ({
      text: `${d === n ? "✅ " : ""}H-${n}`,
      callback_data: `dl:days:${n}`,
    })),
    [{ text: "✏️ Ketik H-N Custom (1–30 hari)", callback_data: "dl:days:custom" }],
    [
      {
        text: bset.waAutoEnabled ? "⏸️ Matikan WA Auto" : "▶️ Aktifkan WA Auto",
        callback_data: "dl:watoggle",
      },
      {
        text: bset.waAutoStalledEnabled ? "🚨 Auto Follow-up 0%: ON" : "🚨 Auto Follow-up 0%: OFF",
        callback_data: "dl:wastalledtoggle",
      },
    ],
    [
      {
        text: bset.waAutoNotifyEvents ? "🔔 Auto WA PO/Gaji: ON" : "🔕 Auto WA PO/Gaji: OFF",
        callback_data: "dl:waevtoggle",
      },
    ],
    ["08:00", "09:00", "16:00"].map((jam) => ({
      text: `${bset.waAutoTime === jam ? "✅ " : ""}${jam} WIB`,
      callback_data: `dl:watime:${jam}`,
    })),
    [{ text: "✏️ Ketik Jam WA Custom (HH:MM)", callback_data: "dl:watime:custom" }],
    [
      { text: "⬅️ Kembali ke Deadline", callback_data: "cmd:deadline" },
      { text: "📋 Menu Utama", callback_data: "cmd:menu" },
    ]
  );
  const kb = { inline_keyboard: kbRows };

  if (messageId) await editMsg(chatId, messageId, txt, kb);
  else await sendMsg(chatId, txt, kb);
}

function groupUrgentByVendor(rep) {
  const urgent = [...rep.overdue, ...rep.near];
  const byVendor = new Map();
  for (const x of urgent) {
    const key = `${x.vendorId ?? x.vendor}`;
    if (!byVendor.has(key)) {
      byVendor.set(key, {
        vendor: x.vendor,
        vendorTipe: x.vendorTipe,
        kontak: x.vendorKontak,
        items: [],
      });
    }
    byVendor.get(key).items.push(x);
  }
  return [...byVendor.values()];
}

async function renderWaDeadlinePreview(chatId, messageId) {
  if (!isOwner(chatId)) return;
  const [rep, waStatus] = await Promise.all([buildDeadlineReport(true), getWaBridgeStatus()]);
  const groups = groupUrgentByVendor(rep);
  const ready = groups.filter((g) => g.kontak);
  const missing = groups.filter((g) => !g.kontak);

  if (groups.length === 0) {
    return editMsg(chatId, messageId, `🟢 Tidak ada PO yang lewat atau mendekati deadline (H-${rep.daysBefore}).`, {
      inline_keyboard: [[{ text: "⬅️ Kembali", callback_data: "cmd:deadline" }]],
    });
  }

  let body =
    `📲 <b>PREVIEW KIRIM WA PENGINGAT DEADLINE (H-${rep.daysBefore})</b>\n` +
    `Status Baileys: ${waStatus?.connected ? "🟢 <b>Terhubung</b>" : "🔴 <b>Belum Terhubung / Offline</b>"}\n` +
    `━━━━━━━━━━━━━━━━━━━━━━\n`;

  if (ready.length > 0) {
    body += `✅ <b>Siap Dikirim (${ready.length} Vendor):</b>\n`;
    for (const g of ready) {
      const poListStr = g.items.map((x) => `${x.noPo} (${x.diffDays < 0 ? `Lewat ${Math.abs(x.diffDays)}h` : `H-${x.diffDays}`})`).join(", ");
      body += `• <b>${escHtml(g.vendor)}</b> (<code>${escHtml(g.kontak)}</code>)\n  └ ${escHtml(poListStr)}\n`;
    }
  }
  if (missing.length > 0) {
    body += `\n⚠️ <b>Dilewati — No WA Kosong di Master Vendor (${missing.length}):</b>\n`;
    body += missing.map((g) => `• ${escHtml(g.vendor)} (${g.items.length} PO)`).join("\n") + "\n";
  }

  if (ready.length > 0) {
    const sample = formatWaReminderText(ready[0].vendor, ready[0].items);
    body += `\n📝 <b>Contoh Isi Pesan WA:</b>\n<pre>${escHtml(sample.slice(0, 700))}</pre>\n\n`;
    body += `Konfirmasi kirim WhatsApp ke <b>${ready.length} vendor</b> di atas?`;
  }

  const kbRows = [];
  if (ready.length > 0 && waStatus?.connected) {
    kbRows.push([
      { text: `✅ YES, KIRIM WA (${ready.length} Vendor)`, callback_data: "dl:wa:send" },
      { text: "❌ NO, BATAL", callback_data: "cmd:deadline" },
    ]);
  } else if (ready.length > 0) {
    kbRows.push([{ text: "⚠️ WA Bridge Offline — Cek Ulang", callback_data: "dl:wa:ask" }]);
    kbRows.push([{ text: "⬅️ Kembali", callback_data: "cmd:deadline" }]);
  } else {
    kbRows.push([{ text: "⬅️ Kembali", callback_data: "cmd:deadline" }]);
  }
  await editMsg(chatId, messageId, body, { inline_keyboard: kbRows });
}

async function executeWaDeadlineBlast(chatId, messageId = null, isAuto = false) {
  const rep = await buildDeadlineReport(true);
  const waStatus = await getWaBridgeStatus();
  if (!waStatus?.connected) {
    if (!isAuto && chatId) {
      const msg = `🔴 <b>WA Bridge (Baileys) belum terhubung!</b>\nPastikan <code>wa-baileys-bridge.mjs</code> berjalan di PC Server dan sudah scan QR WhatsApp.`;
      if (messageId) await editMsg(chatId, messageId, msg, { inline_keyboard: [[{ text: "⬅️ Kembali", callback_data: "cmd:deadline" }]] });
      else await sendMsg(chatId, msg);
    }
    return;
  }

  const bset = readBotSettings();
  const today = rep.todayStr;
  const sentToday = new Set(Array.isArray(bset.waSentLog?.[today]) ? bset.waSentLog[today] : []);
  const groups = groupUrgentByVendor(rep).filter((g) => g.kontak);

  const toSend = [];
  for (const g of groups) {
    const items = isAuto ? g.items.filter((x) => !sentToday.has(x.noPo)) : g.items;
    if (items.length > 0) toSend.push({ ...g, items });
  }
  if (toSend.length === 0) {
    if (!isAuto && chatId) {
      const msg = `ℹ️ Tidak ada vendor dengan nomor WA aktif yang perlu dikirimi pengingat saat ini.`;
      if (messageId) await editMsg(chatId, messageId, msg, { inline_keyboard: [[{ text: "⬅️ Kembali", callback_data: "cmd:deadline" }]] });
      else await sendMsg(chatId, msg);
    }
    return;
  }

  if (!isAuto && messageId) {
    await editMsg(chatId, messageId, `⏳ Mengirim WhatsApp pengingat ke <b>${toSend.length} vendor</b> via Baileys...`);
  }

  const results = [];
  for (let i = 0; i < toSend.length; i++) {
    const g = toSend[i];
    const msgText = formatWaReminderText(g.vendor, g.items);
    try {
      await sendWaMessage(g.kontak, msgText);
      for (const it of g.items) sentToday.add(it.noPo);
      results.push(`✅ <b>${escHtml(g.vendor)}</b> (${escHtml(g.kontak)}) · ${g.items.length} PO`);
    } catch (e) {
      results.push(`❌ <b>${escHtml(g.vendor)}</b> (${escHtml(g.kontak)}): <code>${escHtml(e.message)}</code>`);
    }
    if (i < toSend.length - 1) {
      await new Promise((r) => setTimeout(r, 2500));
    }
  }

  // Simpan log anti-spam harian (simpan hanya 3 hari terakhir agar file kecil)
  const nextLog = { [today]: [...sentToday] };
  writeBotSettings({ waSentLog: nextLog });

  const summary =
    `${isAuto ? "🤖 <b>LAPORAN KIRIM WA PENGINGAT OTOMATIS</b>" : "✅ <b>HASIL KIRIM WA PENGINGAT DEADLINE</b>"}\n` +
    `Tanggal: <b>${today}</b> · Ambang: <b>H-${rep.daysBefore}</b>\n` +
    `━━━━━━━━━━━━━━━━━━━━━━\n` +
    results.join("\n");

  if (chatId) {
    const kb = { inline_keyboard: [[{ text: "⏰ Kembali ke Deadline", callback_data: "cmd:deadline" }, { text: "📋 Menu Utama", callback_data: "cmd:menu" }]] };
    if (messageId) await editMsg(chatId, messageId, summary, kb);
    else await sendMsg(chatId, summary, kb);
  }
}

// ── 3a-2. 🚨 FOLLOW-UP WA PO MACET (0% / BELUM DIMULAI) — PREVIEW + YES/NO ──
function formatWaStalledText(vendorName, items) {
  const lines = [
    `Halo *${vendorName}*,`,
    `Kami memantau ada PO yang sudah diserahkan namun progresnya masih *0% (belum dimulai)*:\n`,
  ];
  for (const x of items) {
    lines.push(
      `• *${x.noPo}* — ${x.model} (${fmtNum(x.tot)} pcs)`,
      `  Diserahkan ${x.ageDays} hari lalu · Target selesai: *${x.dl}*`
    );
  }
  lines.push(
    `\nMohon konfirmasi kapan mulai dikerjakan atau kendala di lapangan ya 🙏`,
    `_Sistem ERP Konveksi_`
  );
  return lines.join("\n");
}

async function renderStalledWaPreview(chatId, messageId) {
  if (!isOwner(chatId)) return;
  const [rep, waStatus] = await Promise.all([buildDeadlineReport(true), getWaBridgeStatus()]);
  const byVendor = new Map();
  for (const x of rep.stalled) {
    const key = `${x.vendorId ?? x.vendor}`;
    if (!byVendor.has(key)) byVendor.set(key, { vendor: x.vendor, kontak: x.vendorKontak, items: [] });
    byVendor.get(key).items.push(x);
  }
  const groups = [...byVendor.values()];
  const ready = groups.filter((g) => g.kontak);
  if (ready.length === 0) {
    return editMsg(chatId, messageId, "⚠️ Tidak ada PO macet 0% dengan nomor WA vendor yang terdaftar.", {
      inline_keyboard: [[{ text: "⬅️ Kembali ke Deadline", callback_data: "cmd:deadline" }]],
    });
  }
  const sample = formatWaStalledText(ready[0].vendor, ready[0].items);
  const body =
    `🚨 <b>PREVIEW FOLLOW-UP WA PO MACET (0% / BELUM DIMULAI)</b>\n` +
    `Status Baileys: ${waStatus?.connected ? "🟢 <b>Terhubung</b>" : "🔴 <b>Offline</b>"}\n` +
    `━━━━━━━━━━━━━━━━━━━━━━\n` +
    ready.map((g) => `• <b>${escHtml(g.vendor)}</b> (<code>${escHtml(g.kontak)}</code>) — ${g.items.map((x) => x.noPo).join(", ")}`).join("\n") +
    `\n\n📝 <b>Contoh Pesan WA:</b>\n<pre>${escHtml(sample.slice(0, 650))}</pre>\n\n` +
    `Konfirmasi kirim follow-up WA ke <b>${ready.length} vendor</b>?`;
  const kbRows = waStatus?.connected
    ? [[{ text: `✅ YES, KIRIM FOLLOW-UP (${ready.length} Vendor)`, callback_data: "dl:stalled:send" }, { text: "❌ NO, BATAL", callback_data: "cmd:deadline" }]]
    : [[{ text: "⬅️ Kembali ke Deadline", callback_data: "cmd:deadline" }]];
  await editMsg(chatId, messageId, body, { inline_keyboard: kbRows });
}

async function executeStalledWaBlast(chatId, messageId = null, isAuto = false) {
  const waStatus = await getWaBridgeStatus();
  if (!waStatus?.connected) {
    if (!isAuto && chatId) {
      const err = `🔴 <b>WA Bridge (Baileys) belum terhubung!</b>`;
      if (messageId) await editMsg(chatId, messageId, err);
      else await sendMsg(chatId, err);
    }
    return;
  }
  const rep = await buildDeadlineReport(true);
  const bset = readBotSettings();
  const today = rep.todayStr;
  const sentToday = new Set(Array.isArray(bset.waStalledSentLog?.[today]) ? bset.waStalledSentLog[today] : []);
  const byVendor = new Map();
  for (const x of rep.stalled) {
    if (!x.vendorKontak) continue;
    if (isAuto && sentToday.has(x.noPo)) continue;
    const key = `${x.vendorId ?? x.vendor}`;
    if (!byVendor.has(key)) byVendor.set(key, { vendor: x.vendor, kontak: x.vendorKontak, items: [] });
    byVendor.get(key).items.push(x);
  }
  const ready = [...byVendor.values()];
  if (ready.length === 0) {
    if (!isAuto && chatId && messageId) {
      await editMsg(chatId, messageId, "ℹ️ Tidak ada PO macet 0% yang perlu di-follow-up saat ini.");
    }
    return;
  }
  if (!isAuto && messageId) {
    await editMsg(chatId, messageId, `⏳ Mengirim follow-up WA PO Macet ke <b>${ready.length} vendor</b>...`);
  }
  const results = [];
  for (let i = 0; i < ready.length; i++) {
    const g = ready[i];
    try {
      await sendWaMessage(g.kontak, formatWaStalledText(g.vendor, g.items));
      for (const it of g.items) sentToday.add(it.noPo);
      results.push(`✅ <b>${escHtml(g.vendor)}</b> (${escHtml(g.kontak)}) · ${g.items.length} PO`);
    } catch (e) {
      results.push(`❌ <b>${escHtml(g.vendor)}</b>: <code>${escHtml(e.message)}</code>`);
    }
    if (i < ready.length - 1) await new Promise((r) => setTimeout(r, 2500));
  }
  writeBotSettings({ waStalledSentLog: { [today]: [...sentToday] } });
  const summary =
    `${isAuto ? "🤖 <b>LAPORAN AUTO FOLLOW-UP WA PO MACET (0%)</b>" : "✅ <b>HASIL FOLLOW-UP WA PO MACET (0%)</b>"}\n` +
    `Tanggal: <b>${today}</b>\n━━━━━━━━━━━━━━━━━━━━━━\n${results.join("\n")}`;
  if (chatId) {
    const kb = { inline_keyboard: [[{ text: "⏰ Kembali ke Deadline", callback_data: "cmd:deadline" }, { text: "📋 Menu Utama", callback_data: "cmd:menu" }]] };
    if (messageId) await editMsg(chatId, messageId, summary, kb);
    else await sendMsg(chatId, summary, kb);
  }
}

// ── 3a-3. 📅 UBAH TARGET DEADLINE PO LANGSUNG DARI TELEGRAM (+ VALIDASI + CASCADE + WA) ──
function addDaysToDateStr(baseDateStr, days) {
  const d = /^\d{4}-\d{2}-\d{2}$/.test(String(baseDateStr || "")) ? new Date(`${baseDateStr}T00:00:00+07:00`) : new Date();
  d.setDate(d.getDate() + Number(days || 0));
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

async function startEditPoDeadline(chatId, messageId, poId) {
  if (!isOwner(chatId)) return sendMsg(chatId, "🔒 Hanya Owner yang dapat mengubah tanggal target PO.");
  const master = await fetchMasterData(true);
  const po = master.poList.find((p) => String(p.id) === String(poId));
  if (!po) return editMsg(chatId, messageId, "⚠️ PO tidak ditemukan.");
  const vendor = master.vendorList.find((v) => Number(v.id) === Number(po.vendorId ?? po.vendor_id));
  const curTarget = String(po.target_selesai || po.deadline || "").slice(0, 10) || getJakartaDateStr();
  const st = {
    poId: Number(po.id),
    noPo: po.noPo || `PO-${po.id}`,
    model: po.model || "-",
    jumlah: Number(po.jumlahTerbit || 0),
    vendorNama: vendor?.nama || po.vendor_nama || "-",
    vendorKontak: String(vendor?.kontak || "").trim(),
    oldTarget: curTarget,
    newTarget: "",
    awaitingText: "newdate",
  };
  poDeadlineSessions.set(chatId, st);

  const d3 = addDaysToDateStr(curTarget, 3);
  const d7 = addDaysToDateStr(curTarget, 7);
  const d14 = addDaysToDateStr(curTarget, 14);
  const body =
    `📅 <b>UBAH TARGET SELESAI PO: <code>${escHtml(st.noPo)}</code></b>\n` +
    `━━━━━━━━━━━━━━━━━━━━━━\n` +
    `• Vendor CMT    : <b>${escHtml(st.vendorNama)}</b>${st.vendorKontak ? ` (📱 ${escHtml(st.vendorKontak)})` : ""}\n` +
    `• Model / Qty   : <b>${escHtml(st.model)}</b> (${fmtNum(st.jumlah)} pcs)\n` +
    `• Target Saat Ini: <b>${escHtml(st.oldTarget)}</b>\n\n` +
    `Pilih perpanjangan cepat di bawah atau <b>ketik tanggal baru</b> format <code>YYYY-MM-DD</code> (contoh: <code>2027-01-20</code>):`;
  const kb = {
    inline_keyboard: [
      [
        { text: `+3 Hari (${d3})`, callback_data: `podl:pick:${d3}` },
        { text: `+7 Hari (${d7})`, callback_data: `podl:pick:${d7}` },
      ],
      [{ text: `+14 Hari (${d14})`, callback_data: `podl:pick:${d14}` }],
      [{ text: "❌ Batal", callback_data: "podl:cancel" }],
    ],
  };
  if (messageId) await editMsg(chatId, messageId, body, kb);
  else await sendMsg(chatId, body, kb);
}

async function renderPoDeadlinePreview(chatId, messageId, st) {
  const today = getJakartaDateStr();
  const isPast = st.newTarget < today;
  const warnPast = isPast ? `\n⚠️ <b>PERINGATAN:</b> Tanggal <code>${escHtml(st.newTarget)}</code> sudah lewat hari ini (${today})! Pastikan bukan salah ketik.` : "";
  const body =
    `📅 <b>PREVIEW PERUBAHAN TARGET DEADLINE PO</b>\n` +
    `━━━━━━━━━━━━━━━━━━━━━━\n` +
    `• No PO        : <code>${escHtml(st.noPo)}</code> (${escHtml(st.model)})\n` +
    `• Vendor CMT   : <b>${escHtml(st.vendorNama)}</b>\n` +
    `• Target Lama  : <s>${escHtml(st.oldTarget)}</s>\n` +
    `• <b>Target Baru</b>  : <b>${escHtml(st.newTarget)}</b>${warnPast}\n` +
    `━━━━━━━━━━━━━━━━━━━━━━\n` +
    `🔄 <i>Perubahan otomatis sinkron ke: Daftar SPK, Alur Produksi, SPK Potong, dan Portal CMT!</i>\n\n` +
    `Konfirmasi simpan perubahan target ini?`;
  const kbRows = [];
  if (st.vendorKontak) {
    kbRows.push([{ text: "✅ YES, UBAH & KABARI WA VENDOR", callback_data: "podl:commit:wa" }]);
  }
  kbRows.push([
    { text: "✅ YES, UBAH SAJA (Tanpa WA)", callback_data: "podl:commit:nowa" },
    { text: "❌ NO, BATAL", callback_data: "podl:cancel" },
  ]);
  if (messageId) await editMsg(chatId, messageId, body, { inline_keyboard: kbRows });
  else await sendMsg(chatId, body, { inline_keyboard: kbRows });
}

async function commitPoDeadline(chatId, messageId, sendWa) {
  const st = poDeadlineSessions.get(chatId);
  if (!st || !st.newTarget) return editMsg(chatId, messageId, "⚠️ Sesi ubah deadline sudah kedaluwarsa.");
  await editMsg(chatId, messageId, `⏳ Menyimpan target baru <b>${escHtml(st.newTarget)}</b> & menyinkronkan Portal CMT...`);
  try {
    const res = await apiFetch("/api/po-produksi", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: st.poId, target_selesai: st.newTarget, sync_pemotongan: true }),
    });
    apiCache.clear();
    let waNote = "";
    if (sendWa && st.vendorKontak) {
      try {
        const waMsg =
          `Halo *${st.vendorNama}*,\n` +
          `Ada pembaruan jadwal target selesai untuk PO *${st.noPo}* (${st.model} · ${fmtNum(st.jumlah)} pcs):\n\n` +
          `• Target Lama: ~${st.oldTarget}~\n` +
          `• *Target Baru: ${st.newTarget}*\n\n` +
          `Jadwal di Portal Mitra Anda sudah otomatis diperbarui. Terima kasih 🙏`;
        await sendWaMessage(st.vendorKontak, waMsg);
        waNote = `\n📲 <i>Notifikasi WhatsApp terkirim ke ${escHtml(st.vendorNama)} (${escHtml(st.vendorKontak)}).</i>`;
      } catch (e) {
        waNote = `\n⚠️ <i>Target tersimpan, namun gagal kirim WA: ${escHtml(e.message)}</i>`;
      }
    }
    poDeadlineSessions.delete(chatId);
    const syncInfo = res?.deadlineSync;
    await editMsg(
      chatId,
      messageId,
      `✅ <b>TARGET DEADLINE <code>${escHtml(st.noPo)}</code> BERHASIL DIUBAH!</b>\n` +
        `• Target Baru : <b>${escHtml(st.newTarget)}</b> (sebelumnya ${escHtml(st.oldTarget)})\n` +
        `• Sinkronisasi: PO + ${Number(syncInfo?.updatedTransfers || 0)} Transfer + ${syncInfo?.updatedPemotongan ? "SPK Potong" : "Portal CMT"}` +
        waNote,
      { inline_keyboard: [[{ text: "⏰ Cek Deadline", callback_data: "cmd:deadline" }, { text: "📋 Menu Utama", callback_data: "cmd:menu" }]] }
    );
  } catch (e) {
    await editMsg(chatId, messageId, `❌ Gagal mengubah target deadline: <code>${escHtml(e.message)}</code>`);
  }
}

// ── 3a-4. 📲 QUEUE & PREVIEW KIRIM WA EVENT (PO BARU / SLIP GAJI / TARGET) ──
function registerWaPending(payload) {
  const key = `w${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
  waPendingPayload.set(key, payload);
  if (waPendingPayload.size > 40) {
    const firstKey = waPendingPayload.keys().next().value;
    if (firstKey) waPendingPayload.delete(firstKey);
  }
  return key;
}

async function renderWaSinglePreview(chatId, messageId, key) {
  const p = waPendingPayload.get(key);
  if (!p) return editMsg(chatId, messageId, "⚠️ Preview WA sudah kedaluwarsa.");
  const body =
    `📲 <b>PREVIEW KIRIM WHATSAPP: ${escHtml(p.title)}</b>\n` +
    `• Tujuan: <b>${escHtml(p.vendor)}</b> (<code>${escHtml(p.phone)}</code>)\n` +
    `━━━━━━━━━━━━━━━━━━━━━━\n` +
    `<pre>${escHtml(p.text)}</pre>\n\n` +
    `Konfirmasi kirim pesan WhatsApp ini sekarang?`;
  await editMsg(chatId, messageId, body, {
    inline_keyboard: [
      [
        { text: "✅ YES, KIRIM WA SEKARANG", callback_data: `wasend:do:${key}` },
        { text: "❌ NO, BATAL", callback_data: "cmd:menu" },
      ],
    ],
  });
}

async function executeWaSingleSend(chatId, messageId, key) {
  const p = waPendingPayload.get(key);
  if (!p) return editMsg(chatId, messageId, "⚠️ Sesi kirim WA sudah kedaluwarsa.");
  await editMsg(chatId, messageId, `⏳ Mengirim WhatsApp ke <b>${escHtml(p.vendor)}</b>...`);
  try {
    await sendWaMessage(p.phone, p.text);
    waPendingPayload.delete(key);
    await editMsg(
      chatId,
      messageId,
      `✅ <b>WHATSAPP TERKIRIM!</b>\n• Tujuan: <b>${escHtml(p.vendor)}</b> (<code>${escHtml(p.phone)}</code>)\n• Perihal: ${escHtml(p.title)}`,
      { inline_keyboard: [[{ text: "📋 Menu Utama", callback_data: "cmd:menu" }]] }
    );
  } catch (e) {
    await editMsg(chatId, messageId, `❌ Gagal kirim WA: <code>${escHtml(e.message)}</code>`);
  }
}

// ── 3a-5. 📥 ACC / TOLAK PERMOHONAN MINTA KERJAAN CMT (/minta — Anti Double-Click + Validasi) ──
async function sendVendorRequestList(chatId, messageId = null) {
  if (!isOwner(chatId)) return sendMsg(chatId, "🔒 Persetujuan Minta Kerjaan CMT khusus Owner.");
  let msgId = messageId;
  if (!msgId) {
    const m = await sendMsg(chatId, "⏳ Memuat permohonan Minta Kerjaan CMT yang menunggu ACC...");
    msgId = m?.result?.message_id;
  }
  try {
    const [reqRes, master] = await Promise.all([
      apiFetch(`/api/cmt-request?_fresh=1&_t=${Date.now()}`),
      fetchMasterData(true),
    ]);
    const list = (Array.isArray(reqRes) ? reqRes : []).filter((r) => r.status === "Pending" || r.status === "Sebagian Dipenuhi");
    if (list.length === 0) {
      const txt = "🟢 <b>Tidak ada permohonan Minta Kerjaan CMT yang menunggu persetujuan saat ini.</b>";
      const kb = { inline_keyboard: [[{ text: "🔄 Refresh", callback_data: "req:list" }, { text: "📋 Menu Utama", callback_data: "cmd:menu" }]] };
      if (msgId) await editMsg(chatId, msgId, txt, kb);
      else await sendMsg(chatId, txt, kb);
      return;
    }

    let body = `📥 <b>PERMOHONAN MINTA KERJAAN CMT (${list.length} Pending)</b>\n━━━━━━━━━━━━━━━━━━━━━━\n`;
    const kbRows = [];
    for (const r of list.slice(0, 6)) {
      const v = master.vendorList.find((x) => Number(x.id) === Number(r.vendor_id));
      const vNama = v?.nama || r.vendor_nama || `Vendor #${r.vendor_id}`;
      const dispBadge = r.is_dispensasi ? ` ⚠️ <b>DISPENSASI (${r.progress_at_request ?? 0}% / Target ${r.target_pct_at_request ?? 70}%)</b>` : "";
      body +=
        `• <b>#${r.id} · ${escHtml(vNama)}</b>${dispBadge}\n` +
        `  ├ Meminta: <b>${fmtNum(r.total_request || 0)} pcs</b> (Dipenuhi: ${fmtNum(r.total_dipenuhi || 0)} pcs)\n` +
        `  └ Catatan: <i>${escHtml(r.catatan || "-")}</i>\n\n`;
      kbRows.push([
        { text: `✅ ACC #${r.id} (${vNama.slice(0, 12)})`, callback_data: `req:ask:acc:${r.id}` },
        { text: `❌ Tolak #${r.id}`, callback_data: `req:ask:tolak:${r.id}` },
      ]);
    }
    kbRows.push([{ text: "🔄 Refresh", callback_data: "req:list" }, { text: "📋 Menu Utama", callback_data: "cmd:menu" }]);
    if (msgId) await editMsg(chatId, msgId, body, { inline_keyboard: kbRows });
    else await sendMsg(chatId, body, { inline_keyboard: kbRows });
  } catch (e) {
    const err = `❌ Gagal memuat permohonan Minta Kerjaan: <code>${escHtml(e.message)}</code>`;
    if (msgId) await editMsg(chatId, msgId, err);
    else await sendMsg(chatId, err);
  }
}

async function askVendorRequestAction(chatId, messageId, action, reqId) {
  if (!isOwner(chatId)) return;
  if (action === "acc") {
    await editMsg(
      chatId,
      messageId,
      `⚠️ <b>KONFIRMASI SETUJUI PERMOHONAN #${escHtml(reqId)}</b>\n` +
        `Status permohonan akan diubah menjadi <b>Disetujui</b> &amp; langsung tersinkron ke Portal CMT dan Web Admin.\n\nLanjutkan?`,
      {
        inline_keyboard: [
          [
            { text: "✅ YES, SETUJUI SEKARANG", callback_data: `req:do:acc:${reqId}` },
            { text: "❌ NO, BATAL", callback_data: "req:list" },
          ],
        ],
      }
    );
    return;
  }
  await editMsg(
    chatId,
    messageId,
    `❌ <b>TOLAK PERMOHONAN MINTA KERJAAN #${escHtml(reqId)}</b>\nPilih alasan penolakan (akan langsung tampil di Portal CMT):`,
    {
      inline_keyboard: [
        [{ text: "1️⃣ Progres PO aktif belum tercapai", callback_data: `req:tolak:${reqId}:progres` }],
        [{ text: "2️⃣ Stok kain sedang dialihkan / habis", callback_data: `req:tolak:${reqId}:stok` }],
        [{ text: "✍️ Ketik Alasan Penolakan Custom", callback_data: `req:tolak:${reqId}:custom` }],
        [{ text: "⬅️ Kembali", callback_data: "req:list" }],
      ],
    }
  );
}

async function commitVendorRequestAction(chatId, messageId, action, reqId, reason = "") {
  try {
    const payload =
      action === "acc"
        ? { id: Number(reqId), status: "Disetujui" }
        : { id: Number(reqId), status: "Ditolak", alasan_tolak: reason || "Permohonan belum dapat disetujui saat ini." };
    await apiFetch("/api/cmt-request", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    apiCache.clear();
    await editMsg(
      chatId,
      messageId,
      action === "acc"
        ? `✅ <b>Permohonan #${escHtml(reqId)} DISETUJUI!</b>\nStatus Portal CMT &amp; Alur Produksi Web sudah diperbarui real-time.`
        : `❌ <b>Permohonan #${escHtml(reqId)} DITOLAK.</b>\nAlasan: <i>${escHtml(payload.alasan_tolak)}</i>`,
      { inline_keyboard: [[{ text: "📥 Cek Permohonan Lain", callback_data: "req:list" }, { text: "📋 Menu Utama", callback_data: "cmd:menu" }]] }
    );
  } catch (e) {
    await editMsg(
      chatId,
      messageId,
      `⚠️ <b>Gagal memproses #${escHtml(reqId)}:</b> <code>${escHtml(e.message)}</code>\n<i>(Kemungkinan sudah diproses di Web — data tetap aman dari duplikasi!)</i>`,
      { inline_keyboard: [[{ text: "🔄 Refresh Daftar", callback_data: "req:list" }]] }
    );
  }
}

// ── 3a-6. 📊 EXPORT LAPORAN EXCEL (.CSV) INSTAN KE CHAT TELEGRAM (/export) ──
async function sendExportMenu(chatId, messageId = null) {
  if (!isOwner(chatId)) return sendMsg(chatId, "🔒 Export laporan khusus Owner.");
  const body =
    `📊 <b>EXPORT LAPORAN EXCEL (.CSV) REAL-TIME</b>\n` +
    `━━━━━━━━━━━━━━━━━━━━━━\n` +
    `Pilih laporan yang ingin diunduh (langsung bisa dibuka di Excel / Google Sheets / HP):`;
  const kb = {
    inline_keyboard: [
      [
        { text: "💵 Export Gaji Tukang & Vendor", callback_data: "exp:gaji" },
        { text: "💳 Export Piutang / Kasbon", callback_data: "exp:kasbon" },
      ],
      [
        { text: "🧵 Export Stok Kain & Roll", callback_data: "exp:kain" },
        { text: "💰 Export Buku Hutang", callback_data: "exp:hutang" },
      ],
      [{ text: "⬅️ Kembali ke Laporan", callback_data: "hub:laporan" }, { text: "📋 Menu Utama", callback_data: "cmd:menu" }],
    ],
  };
  if (messageId) await editMsg(chatId, messageId, body, kb);
  else await sendMsg(chatId, body, kb);
}

function csvCell(v) {
  const s = String(v ?? "");
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

async function executeCsvExport(chatId, messageId, kind) {
  if (!isOwner(chatId)) return;
  const today = getJakartaDateStr();
  if (messageId) await editMsg(chatId, messageId, `⏳ Menyusun file Excel (.csv) <b>${escHtml(kind.toUpperCase())}</b> dari data live...`);
  try {
    let filename = `konveksi-${kind}-${today}.csv`;
    let rows = [];
    let caption = "";

    if (kind === "gaji") {
      const res = await apiFetch(`/api/gaji-rekap?_fresh=1&_t=${Date.now()}`);
      rows.push(["Tipe", "Kode", "Nama", "Total Pcs", "Total Hak Upah (Rp)", "Sudah Dibayar (Rp)", "Sisa Hak (Rp)", "Kasbon Aktif (Rp)", "Siap Cair Bersih (Rp)"]);
      for (const t of res?.tukangPotong || []) {
        rows.push(["TUKANG POTONG", t.kode, t.nama, t.totalPcs, t.totalBruto, t.totalSudahDibayar || 0, t.sisaHakGaji ?? t.totalBruto, t.kasbonAktif, t.gajiBersih]);
      }
      for (const v of res?.vendors || []) {
        rows.push([v.tipe, v.kode, v.nama, v.totalPcsSelesai, v.totalHakUpah, v.totalDibayar, v.sisaHak, v.kasbonAktif, v.siapCairBersih]);
      }
      caption = `💵 <b>Export Rekap Gaji Tukang &amp; Vendor</b> (${today})`;
    } else if (kind === "kasbon") {
      const res = await apiFetch(`/api/piutang-karyawan?_fresh=1&_t=${Date.now()}`);
      rows.push(["ID", "Tanggal", "Tipe Akun", "Nama Akun", "Nominal (Rp)", "Dibayar (Rp)", "Sisa (Rp)", "Status", "Keterangan"]);
      for (const it of res?.items || []) {
        rows.push([it.id, it.tanggal, it.tipe_akun, it.nama_akun, it.nominal, it.jumlah_dibayar, it.sisa, it.status, it.keterangan]);
      }
      caption = `💳 <b>Export Piutang / Kasbon Karyawan</b> (${today})`;
    } else if (kind === "kain") {
      const master = await fetchMasterData(true);
      rows.push(["ID", "Nama Kain", "Warna", "Harga/m (Rp)", "Stok Meter", "Jumlah Roll Tersedia"]);
      for (const k of master.allKain || []) {
        const availRolls = (Array.isArray(k.roll_list) ? k.roll_list : []).filter((r) => String(r.status || "Tersedia") === "Tersedia").length;
        rows.push([k.id, k.nama_kain, k.warna || "-", k.harga_beli || 0, Math.round(Number(k.stok_meter || 0) * 100) / 100, availRolls]);
      }
      caption = `🧵 <b>Export Stok Kain &amp; Roll</b> (${today})`;
    } else if (kind === "hutang") {
      const res = await apiFetch(`/api/hutang?includeUpah=true&_fresh=1&_t=${Date.now()}`);
      rows.push(["Supplier", "Jumlah PO Aktif", "Total Tagihan (Rp)", "Sudah Dibayar (Rp)", "Sisa Hutang (Rp)"]);
      for (const s of res?.rekapSupplier || []) {
        rows.push([s.supplier_nama, s.jumlah_po || 0, s.total_tagihan || 0, s.total_dibayar || 0, s.sisa_hutang || 0]);
      }
      caption = `💰 <b>Export Rekap Buku Hutang Supplier</b> (${today})`;
    }

    const csvText = rows.map((r) => r.map(csvCell).join(",")).join("\r\n");
    await sendCsvDocument(chatId, filename, csvText, caption);
    if (messageId) await sendExportMenu(chatId, messageId);
  } catch (e) {
    const err = `❌ Gagal export CSV: <code>${escHtml(e.message)}</code>`;
    if (messageId) await editMsg(chatId, messageId, err);
    else await sendMsg(chatId, err);
  }
}

// ── 3b. 💵 REKAP GAJI TUKANG POTONG & SEMUA VENDOR (/gaji) ──
const gajiPaySessions = new Map(); // chatId -> pending payout preview (Tukang Potong / Vendor + Potong Kasbon)

async function sendRekapGaji(chatId, messageId = null, tab = "tukang") {
  if (!isOwner(chatId)) {
    const deny = "🔒 Menu Rekap Gaji & Kasbon khusus <b>Owner</b>.";
    if (messageId) await editMsg(chatId, messageId, deny);
    else await sendMsg(chatId, deny);
    return;
  }
  let msgId = messageId;
  if (!msgId) {
    const m = await sendMsg(chatId, "⏳ Menghitung rekap gaji Tukang Potong, semua Vendor & Kasbon...");
    msgId = m?.result?.message_id;
  }
  try {
    const [gajiRes, kasbonRes] = await Promise.all([
      apiFetch(`/api/gaji-rekap?_fresh=1&_t=${Date.now()}`),
      apiFetch(`/api/piutang-karyawan?status=aktif&_fresh=1&_t=${Date.now()}`),
    ]);

    const tukang = Array.isArray(gajiRes?.tukangPotong) ? gajiRes.tukangPotong : [];
    const vendors = Array.isArray(gajiRes?.vendors) ? gajiRes.vendors : [];
    const kasbonItems = Array.isArray(kasbonRes?.items) ? kasbonRes.items : [];
    const kasbonRekap = Array.isArray(kasbonRes?.rekapAkun) ? kasbonRes.rekapAkun.filter((r) => Number(r.total_sisa || 0) > 0) : [];

    let body =
      `💵 <b>REKAP GAJI &amp; KASBON (REAL-TIME)</b>\n` +
      `• Sisa Hak Tukang   : <b>${fmtRp(gajiRes?.totalGajiTukangSisa ?? gajiRes?.totalGajiTukangBruto ?? 0)}</b> (Bruto ${fmtRp(gajiRes?.totalGajiTukangBruto || 0)})\n` +
      `• Sisa Hak Vendor   : <b>${fmtRp(gajiRes?.totalGajiVendorSisa || 0)}</b>\n` +
      `• Total Kasbon Aktif: <b>${fmtRp(gajiRes?.totalKasbonAktif || 0)}</b>\n` +
      `━━━━━━━━━━━━━━━━━━━━━━\n`;

    const extraRows = [];

    if (tab === "tukang") {
      body += `✂️ <b>GAJI TUKANG POTONG (${tukang.length}):</b>\n`;
      if (tukang.length === 0) {
        body += `<i>Belum ada data tukang potong.</i>\n`;
      } else {
        for (const t of tukang) {
          const sisa = Number(t.sisaHakGaji ?? t.totalBruto ?? 0);
          const paid = Number(t.totalSudahDibayar || 0);
          body +=
            `• <b>${escHtml(t.nama)}</b> [${escHtml(t.kode)}]\n` +
            `  ├ ${t.totalSpk} PO Potong · <b>${fmtNum(t.totalPcs)} pcs</b> × ${fmtRp(t.tarifPerPcs)}/pcs\n` +
            `  ├ Hak: ${fmtRp(t.totalBruto)} · Dibayar: ${fmtRp(paid)} · Sisa: <b>${fmtRp(sisa)}</b>\n` +
            `  └ ${t.kasbonAktif > 0 ? `Kasbon: <b>-${fmtRp(t.kasbonAktif)}</b> → ` : ""}Siap Cair Bersih: <b>${fmtRp(t.gajiBersih)}</b>\n`;
        }
        body += `\n<i>Klik nama tukang di bawah untuk lihat breakdown per PO Potongan &amp; bayar gaji / potong kasbon:</i>`;
        for (let i = 0; i < tukang.length; i += 2) {
          extraRows.push(
            tukang.slice(i, i + 2).map((t) => ({
              text: `✂️ Detail ${t.nama.slice(0, 16)}`,
              callback_data: `gaji:tk:${t.id}`,
            }))
          );
        }
      }
    } else if (tab === "vendor") {
      const sorted = [...vendors].sort((a, b) => Number(b.sisaHak || 0) - Number(a.sisaHak || 0));
      const activeV = sorted.filter((v) => v.sisaHak > 0 || v.kasbonAktif > 0 || v.totalHakUpah > 0);
      body += `🏭 <b>GAJI SEMUA VENDOR (${activeV.length}/${vendors.length}):</b>\n`;
      if (activeV.length === 0) {
        body += `<i>Belum ada tagihan gaji vendor berjalan.</i>\n`;
      } else {
        for (const v of activeV.slice(0, 15)) {
          body +=
            `• <b>${escHtml(v.nama)}</b> (${escHtml(v.tipe)})\n` +
            `  ├ Selesai: <b>${fmtNum(v.totalPcsSelesai)} pcs</b> · Hak: ${fmtRp(v.totalHakUpah)} · Dibayar: ${fmtRp(v.totalDibayar)}\n` +
            `  ├ Sisa Hak: <b>${fmtRp(v.sisaHak)}</b>${v.kasbonAktif > 0 ? ` · Kasbon: <b>-${fmtRp(v.kasbonAktif)}</b>` : ""}\n` +
            `  └ Siap Cair Bersih: <b>${fmtRp(v.siapCairBersih)}</b>\n`;
        }
        if (activeV.length > 15) body += `<i>...dan ${activeV.length - 15} vendor lainnya di Web.</i>\n`;
        const payableV = activeV.filter((v) => v.sisaHak > 0).slice(0, 4);
        for (let i = 0; i < payableV.length; i += 2) {
          extraRows.push(
            payableV.slice(i, i + 2).map((v) => ({
              text: `💸 Bayar ${v.nama.slice(0, 14)}${v.kasbonAktif > 0 ? " (-Kasbon)" : ""}`,
              callback_data: `gaji:pay:vendor:${v.id}:${v.kasbonAktif > 0 ? 1 : 0}`,
            }))
          );
        }
      }
    } else {
      body += `💳 <b>PIUTANG / KASBON AKTIF (${kasbonRekap.length} Akun · ${kasbonItems.length} Catatan):</b>\n`;
      if (kasbonRekap.length === 0) {
        body += `🟢 <i>Tidak ada kasbon / piutang karyawan aktif.</i>\n`;
      } else {
        for (const r of kasbonRekap.slice(0, 15)) {
          body +=
            `• <b>${escHtml(r.nama_akun)}</b> (${escHtml(r.tipe_akun)})\n` +
            `  └ Sisa Kasbon: <b>${fmtRp(r.total_sisa)}</b> (${r.jumlah_transaksi}x transaksi)\n`;
        }
      }
    }

    const kb = {
      inline_keyboard: [
        [
          { text: `${tab === "tukang" ? "✅ " : ""}✂️ Tukang Potong`, callback_data: "gaji:tukang" },
          { text: `${tab === "vendor" ? "✅ " : ""}🏭 Vendor`, callback_data: "gaji:vendor" },
          { text: `${tab === "kasbon" ? "✅ " : ""}💳 Kasbon`, callback_data: "gaji:kasbon" },
        ],
        ...extraRows,
        [
          { text: "➕ Catat / Edit Kasbon", callback_data: "kasbon:menu" },
          { text: "🔄 Refresh", callback_data: `gaji:${tab}` },
        ],
        [{ text: "📋 Menu Utama", callback_data: "cmd:menu" }],
      ],
    };
    if (msgId) await editMsg(chatId, msgId, body, kb);
    else await sendMsg(chatId, body, kb);
  } catch (e) {
    const err = `❌ Gagal memuat rekap gaji: <code>${escHtml(e.message)}</code>`;
    if (msgId) await editMsg(chatId, msgId, err);
    else await sendMsg(chatId, err);
  }
}

async function sendDetailGajiTukang(chatId, messageId, tukangId) {
  if (!isOwner(chatId)) return;
  try {
    const gajiRes = await apiFetch(`/api/gaji-rekap?_fresh=1&_t=${Date.now()}`);
    const t = (Array.isArray(gajiRes?.tukangPotong) ? gajiRes.tukangPotong : []).find(
      (x) => Number(x.id) === Number(tukangId)
    );
    if (!t) return editMsg(chatId, messageId, "⚠️ Data tukang potong tidak ditemukan.");

    const pos = Array.isArray(t.poBreakdown) ? t.poBreakdown : [];
    const kasbons = Array.isArray(t.kasbonItems) ? t.kasbonItems : [];
    const sisa = Number(t.sisaHakGaji ?? t.totalBruto ?? 0);

    let body =
      `✂️ <b>DETAIL GAJI TUKANG POTONG: ${escHtml(t.nama)}</b> [${escHtml(t.kode)}]\n` +
      `━━━━━━━━━━━━━━━━━━━━━━\n` +
      `• Tarif Upah     : <b>${fmtRp(t.tarifPerPcs)}/pcs</b>\n` +
      `• Total Output   : <b>${t.totalSpk} PO Potong · ${fmtNum(t.totalPcs)} pcs</b> (${t.totalMeter} m)\n` +
      `• Total Hak Upah : <b>${fmtRp(t.totalBruto)}</b>\n` +
      `• Sudah Dibayar  : <b>${fmtRp(t.totalSudahDibayar || 0)}</b>\n` +
      `• Sisa Hak Upah  : <b>${fmtRp(sisa)}</b>\n` +
      (t.kasbonAktif > 0
        ? `• 💳 Piutang/Kasbon: <b>-${fmtRp(t.kasbonAktif)}</b>\n• <b>SIAP CAIR BERSIH</b>: <b>${fmtRp(t.gajiBersih)}</b>\n`
        : "") +
      `━━━━━━━━━━━━━━━━━━━━━━\n` +
      `📋 <b>BREAKDOWN PO POTONGAN (${pos.length} PO):</b>\n`;

    if (pos.length === 0) {
      body += `<i>Belum ada PO potongan terbit.</i>\n`;
    } else {
      for (const p of pos.slice(0, 15)) {
        const stIcon = p.statusBayar === "Lunas" ? "✅" : p.statusBayar === "Sebagian Dibayar" ? "🟡" : "🔴";
        body +=
          `${stIcon} <code>${escHtml(p.noPo)}</code> · <b>${escHtml(p.model)}</b>\n` +
          `   └ ${fmtNum(p.pcsSelesai)} pcs · Hak ${fmtRp(p.subtotal)} · Sisa: <b>${fmtRp(p.sisaHak)}</b>\n`;
      }
      if (pos.length > 15) body += `<i>...dan ${pos.length - 15} PO lainnya di Web /laporan-spk.</i>\n`;
    }

    if (kasbons.length > 0) {
      body += `\n💳 <b>RINCIAN PIUTANG / KASBON AKTIF (${kasbons.length}):</b>\n`;
      for (const k of kasbons.slice(0, 5)) {
        body += `• #${k.id} (${escHtml(k.tanggal)}): Sisa <b>${fmtRp(k.sisa)}</b> — <i>${escHtml(k.keterangan || "-")}</i>\n`;
      }
    }

    const kbRows = [];
    if (sisa > 0) {
      if (t.kasbonAktif > 0) {
        kbRows.push([{ text: `✂️ Bayar Gaji & Potong Kasbon (${fmtRp(t.gajiBersih)})`, callback_data: `gaji:pay:tukang:${t.id}:1` }]);
      }
      kbRows.push([{ text: `💸 Bayar Sisa Gaji Penuh (${fmtRp(sisa)})`, callback_data: `gaji:pay:tukang:${t.id}:0` }]);
    }
    if (kasbons.length > 0) {
      kbRows.push([{ text: `💵 Cicil / Bayar Piutang Bertahap (#${kasbons[0].id})`, callback_data: `kasbon:cicil:${kasbons[0].id}` }]);
    }
    kbRows.push([
      { text: "⬅️ Kembali ke Rekap Gaji", callback_data: "gaji:tukang" },
      { text: "📋 Menu Utama", callback_data: "cmd:menu" },
    ]);

    await editMsg(chatId, messageId, body, { inline_keyboard: kbRows });
  } catch (e) {
    await editMsg(chatId, messageId, `❌ Gagal memuat detail gaji tukang: <code>${escHtml(e.message)}</code>`);
  }
}

async function renderGajiPayPreview(chatId, messageId, entityType, entityId, usePotong) {
  if (!isOwner(chatId)) return;
  try {
    const gajiRes = await apiFetch(`/api/gaji-rekap?_fresh=1&_t=${Date.now()}`);
    const isTk = entityType === "tukang";
    const obj = isTk
      ? (gajiRes?.tukangPotong || []).find((x) => Number(x.id) === Number(entityId))
      : (gajiRes?.vendors || []).find((x) => Number(x.id) === Number(entityId));
    if (!obj) return editMsg(chatId, messageId, "⚠️ Data penerima gaji tidak ditemukan.");

    const sisa = Number(isTk ? obj.sisaHakGaji : obj.sisaHak) || 0;
    const kasbon = Number(obj.kasbonAktif || 0);
    const potong = usePotong ? Math.min(kasbon, sisa) : 0;
    const netTransfer = Math.max(0, sisa - potong);
    const totalPcs = Number(isTk ? obj.totalPcs : obj.totalPcsSelesai) || 0;

    gajiPaySessions.set(chatId, {
      entityType: isTk ? "tukang_potong" : "vendor",
      tukangPotongId: isTk ? Number(obj.id) : null,
      cmtId: isTk ? `TP-${obj.id}` : Number(obj.id),
      nama: obj.nama,
      totalGaji: sisa,
      potongKasbon: potong,
      netTransfer,
      jumlahPcs: totalPcs,
      kasbonAktif: kasbon,
      kontak: String(obj.kontak || "").trim(),
    });

    const body =
      `💸 <b>PREVIEW PEMBAYARAN GAJI ${isTk ? "TUKANG POTONG" : "VENDOR"}</b>\n` +
      `━━━━━━━━━━━━━━━━━━━━━━\n` +
      `• Penerima       : <b>${escHtml(obj.nama)}</b>\n` +
      `• Total Gaji     : <b>${fmtRp(sisa)}</b> (${fmtNum(totalPcs)} pcs)\n` +
      `• Piutang/Kasbon : <b>${fmtRp(kasbon)}</b>\n` +
      `• Potong Kasbon  : <b>${potong > 0 ? `-${fmtRp(potong)} (Otomatis FIFO)` : "Rp 0 (Tidak dipotong)"}</b>\n` +
      `• <b>TRANSFER BERSIH</b>: <b>${fmtRp(netTransfer)}</b>\n` +
      `━━━━━━━━━━━━━━━━━━━━━━\n` +
      `Konfirmasi catat pembayaran gaji ini? Aplikasi Web (<code>/laporan-spk</code> &amp; <code>/piutang</code>) akan langsung terperbarui real-time.`;

    const kbRows = [
      [
        { text: "✅ YES, BAYAR SEKARANG", callback_data: "gaji:commit" },
        { text: "❌ NO, BATAL", callback_data: isTk ? `gaji:tk:${obj.id}` : "gaji:vendor" },
      ],
    ];
    if (kasbon > 0) {
      kbRows.push([
        {
          text: usePotong ? "🔄 Ubah: Jangan Potong Kasbon" : "✂️ Ubah: Potong Kasbon Langsung",
          callback_data: `gaji:pay:${entityType}:${entityId}:${usePotong ? 0 : 1}`,
        },
      ]);
    }
    await editMsg(chatId, messageId, body, { inline_keyboard: kbRows });
  } catch (e) {
    await editMsg(chatId, messageId, `❌ Gagal menyiapkan preview pembayaran: <code>${escHtml(e.message)}</code>`);
  }
}

async function commitGajiPay(chatId, messageId) {
  const st = gajiPaySessions.get(chatId);
  if (!st) return editMsg(chatId, messageId, "⚠️ Sesi pembayaran gaji sudah kedaluwarsa.");
  await editMsg(chatId, messageId, "⏳ Mencatat pembayaran gaji & menyinkronkan piutang...");
  try {
    await apiFetch("/api/gaji-cmt", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        entityType: st.entityType,
        tukangPotongId: st.tukangPotongId,
        cmtId: st.cmtId,
        jumlahPcs: st.jumlahPcs,
        totalGaji: st.totalGaji,
        potongKasbon: st.potongKasbon,
        metode: "Transfer Bank",
        status: "Lunas",
        tanggal: getJakartaDateStr(),
      }),
    });
    gajiPaySessions.delete(chatId);
    const kbRows = [];
    if (st.kontak) {
      const slipText =
        `Halo *${st.nama}*,\n` +
        `Berikut bukti pencairan upah / gaji dari *Konveksi* (${getJakartaDateStr()}):\n\n` +
        `• Total Upah     : *${fmtRp(st.totalGaji)}* (${fmtNum(st.jumlahPcs)} pcs)\n` +
        (st.potongKasbon > 0
          ? `• Potong Kasbon  : *-${fmtRp(st.potongKasbon)}*\n• *Transfer Bersih : ${fmtRp(st.netTransfer)}*\n`
          : `• *Transfer Bersih : ${fmtRp(st.totalGaji)}*\n`) +
        `\nTerima kasih atas kerja samanya 🙏`;
      const waKey = registerWaPending({ phone: st.kontak, vendor: st.nama, title: `Slip Gaji ${st.nama}`, text: slipText });
      kbRows.push([{ text: `📲 Kirim Slip Gaji ke WA ${st.nama.slice(0, 16)}`, callback_data: `wasend:ask:${waKey}` }]);
    }
    kbRows.push([
      { text: "💵 Rekap Gaji", callback_data: st.entityType === "tukang_potong" ? "gaji:tukang" : "gaji:vendor" },
      { text: "📋 Menu Utama", callback_data: "cmd:menu" },
    ]);
    await editMsg(
      chatId,
      messageId,
      `✅ <b>PEMBAYARAN GAJI BERHASIL DICATAT!</b>\n` +
        `• Penerima       : <b>${escHtml(st.nama)}</b>\n` +
        `• Gaji Dicairkan : <b>${fmtRp(st.totalGaji)}</b>\n` +
        (st.potongKasbon > 0 ? `• Potong Kasbon  : <b>-${fmtRp(st.potongKasbon)}</b>\n• Transfer Bersih: <b>${fmtRp(st.netTransfer)}</b>\n` : "") +
        `\n🔄 <i>Laporan Produksi &amp; Penggajian (/laporan-spk) serta Buku Piutang (/piutang) sudah tersinkron otomatis!</i>`,
      { inline_keyboard: kbRows }
    );
  } catch (e) {
    await editMsg(chatId, messageId, `❌ Gagal mencatat pembayaran gaji: <code>${escHtml(e.message)}</code>`);
  }
}

// ── 3c. 💳 PIUTANG / KASBON KARYAWAN & VENDOR (/kasbon — Real-Time Sync + Preview + Editable) ──
async function startKasbonMenu(chatId, messageId = null) {
  if (!isOwner(chatId)) {
    const deny = "🔒 Menu Piutang / Kasbon Karyawan khusus <b>Owner</b>.";
    if (messageId) await editMsg(chatId, messageId, deny);
    else await sendMsg(chatId, deny);
    return;
  }
  let msgId = messageId;
  if (!msgId) {
    const m = await sendMsg(chatId, "⏳ Memuat data Piutang / Kasbon Karyawan...");
    msgId = m?.result?.message_id;
  }
  try {
    const res = await apiFetch(`/api/piutang-karyawan?_fresh=1&_t=${Date.now()}`);
    const items = (Array.isArray(res?.items) ? res.items : []).filter((x) => Number(x.sisa || 0) > 0);
    const totalSisa = Number(res?.totalSisaAktif || 0);

    let body =
      `💳 <b>PIUTANG / KASBON KARYAWAN &amp; VENDOR</b>\n` +
      `Total Sisa Aktif: <b>${fmtRp(totalSisa)}</b> (${items.length} catatan aktif)\n` +
      `━━━━━━━━━━━━━━━━━━━━━━\n`;

    if (items.length === 0) {
      body += `🟢 <i>Belum ada piutang / kasbon aktif.</i>\n`;
    } else {
      for (const it of items.slice(0, 8)) {
        body +=
          `• <b>#${it.id} · ${escHtml(it.nama_akun)}</b> (${escHtml(it.tanggal)})\n` +
          `  ├ Nominal: ${fmtRp(it.nominal)} · Sisa: <b>${fmtRp(it.sisa)}</b>\n` +
          `  └ <i>${escHtml(it.keterangan || "-")}</i>\n`;
      }
      if (items.length > 8) body += `<i>...dan ${items.length - 8} catatan lainnya di Web /piutang.</i>\n`;
    }
    body += `\n💡 <i>Bisa juga kirim Voice Note: "Catat kasbon Sujaka 500 ribu keperluan keluarga".</i>`;

    const kbRows = [
      [{ text: "➕ Catat Kasbon Baru", callback_data: "kasbon:new" }],
    ];
    for (const it of items.slice(0, 5)) {
      kbRows.push([
        { text: `✏️ Edit #${it.id} (${it.nama_akun.slice(0, 14)})`, callback_data: `kasbon:edit:${it.id}` },
        { text: `💵 Cicil #${it.id}`, callback_data: `kasbon:cicil:${it.id}` },
      ]);
    }
    kbRows.push([
      { text: "💵 Rekap Gaji", callback_data: "gaji:tukang" },
      { text: "🔄 Refresh", callback_data: "kasbon:menu" },
    ]);
    kbRows.push([{ text: "📋 Menu Utama", callback_data: "cmd:menu" }]);

    if (msgId) await editMsg(chatId, msgId, body, { inline_keyboard: kbRows });
    else await sendMsg(chatId, body, { inline_keyboard: kbRows });
  } catch (e) {
    const err = `❌ Gagal memuat kasbon: <code>${escHtml(e.message)}</code>`;
    if (msgId) await editMsg(chatId, msgId, err);
    else await sendMsg(chatId, err);
  }
}

async function startKasbonPickAccount(chatId, messageId, kst, page = 0) {
  const accounts = Array.isArray(kst.accounts) ? kst.accounts : [];
  const PAGE = 10;
  const totalPages = Math.max(1, Math.ceil(accounts.length / PAGE));
  const pg = Math.max(0, Math.min(page, totalPages - 1));
  const slice = accounts.slice(pg * PAGE, pg * PAGE + PAGE);

  const kbRows = [];
  for (let i = 0; i < slice.length; i += 2) {
    kbRows.push(
      slice.slice(i, i + 2).map((a, j) => ({
        text: a.label.slice(0, 30),
        callback_data: `kasbon:acc:${pg * PAGE + i + j}`,
      }))
    );
  }
  if (totalPages > 1) {
    const nav = [];
    if (pg > 0) nav.push({ text: "◀️ Prev", callback_data: `kasbon:accpg:${pg - 1}` });
    nav.push({ text: `${pg + 1}/${totalPages}`, callback_data: "noop" });
    if (pg < totalPages - 1) nav.push({ text: "Next ▶️", callback_data: `kasbon:accpg:${pg + 1}` });
    kbRows.push(nav);
  }
  kbRows.push([{ text: "✍️ Ketik Nama Karyawan Manual", callback_data: "kasbon:acc:manual" }]);
  if (kst.nama_akun && kst.nominal > 0) {
    kbRows.push([{ text: "⬅️ Kembali ke Preview", callback_data: "kasbon:backprev" }]);
  } else {
    kbRows.push([{ text: "❌ Batal", callback_data: "kasbon:cancel" }]);
  }

  const txt =
    `👤 <b>PILIH AKUN PIUTANG / KASBON</b>\n` +
    `Pilih nama Tukang Potong, Vendor, Supir, atau ketik manual nama karyawan:`;
  if (messageId) await editMsg(chatId, messageId, txt, { inline_keyboard: kbRows });
  else await sendMsg(chatId, txt, { inline_keyboard: kbRows });
}

async function renderKasbonPreview(chatId, messageId, kst, confirmStep = false) {
  const isEdit = kst.mode === "edit" && kst.editId;
  const oldSisa = Number(kst.prevSisaAkun || 0);
  const nom = Number(kst.nominal || 0);
  const alreadyPaid = Number(kst.jumlah_dibayar || 0);
  const newSisaItem = Math.max(0, nom - alreadyPaid);
  const newTotalAkun = isEdit
    ? Math.max(0, oldSisa - Number(kst.origSisaItem || 0) + newSisaItem)
    : oldSisa + nom;

  const title = isEdit
    ? `✏️ <b>PREVIEW EDIT KASBON #${kst.editId}</b>`
    : `📋 <b>PREVIEW CATAT PIUTANG / KASBON BARU</b>`;

  const body =
    `${title}\n` +
    `━━━━━━━━━━━━━━━━━━━━━━\n` +
    `• Tanggal     : <b>${escHtml(kst.tanggal)}</b>\n` +
    `• Nama Akun   : <b>${escHtml(kst.nama_akun)}</b> (${escHtml(kst.tipe_akun)})\n` +
    `• Nominal     : <b>${fmtRp(nom)}</b>${isEdit && alreadyPaid > 0 ? ` (Sudah dibayar: ${fmtRp(alreadyPaid)} → Sisa: <b>${fmtRp(newSisaItem)}</b>)` : ""}\n` +
    `• Keterangan  : <i>${escHtml(kst.keterangan || "-")}</i>\n` +
    `━━━━━━━━━━━━━━━━━━━━━━\n` +
    `📊 <b>SIMULASI PERHITUNGAN PIUTANG AKUN:</b>\n` +
    `• Sisa Kasbon Sebelumnya : <b>${fmtRp(oldSisa)}</b>\n` +
    `• ${isEdit ? "Perubahan Nominal" : "Kasbon Baru"}         : <b>${isEdit ? fmtRp(newSisaItem - Number(kst.origSisaItem || 0)) : `+${fmtRp(nom)}`}</b>\n` +
    `• <b>TOTAL SISA BARU</b>     : <b>${fmtRp(newTotalAkun)}</b>\n\n` +
    (confirmStep
      ? `⚠️ <b>KONFIRMASI FINAL:</b> Simpan ke server &amp; perbarui aplikasi Web <code>/piutang</code> secara real-time sekarang?`
      : `Periksa detail di atas. Anda masih bisa mengedit nominal, akun, atau keterangan sebelum menyimpan:`);

  const kbRows = confirmStep
    ? [
        [
          { text: "✅ YES, SIMPAN SEKARANG", callback_data: "kasbon:commit" },
          { text: "❌ NO, KEMBALI", callback_data: "kasbon:backprev" },
        ],
      ]
    : [
        [{ text: "💾 SIMPAN KASBON (Konfirmasi)", callback_data: "kasbon:confirm" }],
        [
          { text: "✏️ Edit Nominal", callback_data: "kasbon:editnom" },
          { text: "👤 Ganti Akun", callback_data: "kasbon:pickacc" },
        ],
        [
          { text: "📝 Edit Keterangan", callback_data: "kasbon:editket" },
          { text: "❌ Batal", callback_data: "kasbon:cancel" },
        ],
      ];

  if (messageId) await editMsg(chatId, messageId, body, { inline_keyboard: kbRows });
  else await sendMsg(chatId, body, { inline_keyboard: kbRows });
}

async function commitKasbon(chatId, messageId, kst) {
  await editMsg(chatId, messageId, "⏳ Menyimpan data Piutang / Kasbon ke server...");
  try {
    const isEdit = kst.mode === "edit" && kst.editId;
    const res = await apiFetch("/api/piutang-karyawan", {
      method: isEdit ? "PUT" : "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(
        isEdit
          ? {
              id: kst.editId,
              tanggal: kst.tanggal,
              tipe_akun: kst.tipe_akun,
              akun_id: kst.akun_id,
              nama_akun: kst.nama_akun,
              nominal: kst.nominal,
              keterangan: kst.keterangan,
            }
          : {
              tanggal: kst.tanggal,
              tipe_akun: kst.tipe_akun,
              akun_id: kst.akun_id,
              nama_akun: kst.nama_akun,
              nominal: kst.nominal,
              keterangan: kst.keterangan,
            }
      ),
    });
    kasbonSessions.delete(chatId);
    const saved = res?.item || {};
    await editMsg(
      chatId,
      messageId,
      `✅ <b>PIUTANG / KASBON BERHASIL ${isEdit ? "DIPERBARUI" : "DISIMPAN"}!</b>\n` +
        `━━━━━━━━━━━━━━━━━━━━━━\n` +
        `• ID Catatan : <code>#${saved.id || kst.editId || "-"}</code>\n` +
        `• Akun       : <b>${escHtml(saved.nama_akun || kst.nama_akun)}</b>\n` +
        `• Nominal    : <b>${fmtRp(saved.nominal ?? kst.nominal)}</b>\n` +
        `• Sisa Aktif : <b>${fmtRp(saved.sisa ?? kst.nominal)}</b>\n` +
        `• Status     : <b>${escHtml(saved.status || "Belum Lunas")}</b>\n\n` +
        `🔄 <i>Aplikasi Web (/piutang) &amp; Rekap Gaji sudah tersinkron otomatis secara real-time!</i>`,
      {
        inline_keyboard: [
          [
            { text: "💳 Daftar Kasbon", callback_data: "kasbon:menu" },
            { text: "💵 Rekap Gaji", callback_data: "gaji:tukang" },
          ],
          [{ text: "📋 Menu Utama", callback_data: "cmd:menu" }],
        ],
      }
    );
  } catch (e) {
    await editMsg(chatId, messageId, `❌ Gagal menyimpan kasbon: <code>${escHtml(e.message)}</code>`, {
      inline_keyboard: [[{ text: "⬅️ Kembali ke Preview", callback_data: "kasbon:backprev" }]],
    });
  }
}

async function renderKasbonCicilPreview(chatId, messageId, kst, confirmStep = false) {
  const sisaBaru = Math.max(0, Number(kst.origSisaItem || 0) - Number(kst.cicilNominal || 0));
  const body =
    `💵 <b>PREVIEW CICIL / POTONG GAJI KASBON #${kst.editId}</b>\n` +
    `━━━━━━━━━━━━━━━━━━━━━━\n` +
    `• Akun           : <b>${escHtml(kst.nama_akun)}</b>\n` +
    `• Sisa Sebelumnya: <b>${fmtRp(kst.origSisaItem)}</b>\n` +
    `• Bayar / Potong : <b>${fmtRp(kst.cicilNominal)}</b>\n` +
    `• Metode         : <b>${escHtml(kst.cicilMetode || "Potong Gaji")}</b>\n` +
    `• <b>SISA BARU</b>      : <b>${fmtRp(sisaBaru)}</b> ${sisaBaru === 0 ? "(✅ LUNAS)" : ""}\n\n` +
    (confirmStep ? `⚠️ Konfirmasi simpan pembayaran kasbon ini ke aplikasi?` : `Pilih metode atau ubah nominal lalu simpan:`);

  const kbRows = confirmStep
    ? [
        [
          { text: "✅ YES, SIMPAN CICILAN", callback_data: "kasbon:cicil:commit" },
          { text: "❌ NO, KEMBALI", callback_data: "kasbon:cicil:back" },
        ],
      ]
    : [
        [{ text: "💾 SIMPAN PEMBAYARAN (Konfirmasi)", callback_data: "kasbon:cicil:confirm" }],
        [
          { text: "🔄 Ganti Metode", callback_data: "kasbon:cicil:metode" },
          { text: "✏️ Ubah Nominal", callback_data: "kasbon:cicil:editnom" },
        ],
        [{ text: "❌ Batal", callback_data: "kasbon:cancel" }],
      ];
  if (messageId) await editMsg(chatId, messageId, body, { inline_keyboard: kbRows });
  else await sendMsg(chatId, body, { inline_keyboard: kbRows });
}

async function commitKasbonCicil(chatId, messageId, kst) {
  await editMsg(chatId, messageId, "⏳ Menyimpan pembayaran / potong gaji kasbon...");
  try {
    const res = await apiFetch("/api/piutang-karyawan", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        id: kst.editId,
        action: "bayar",
        nominal_bayar: kst.cicilNominal,
        metode: kst.cicilMetode || "Potong Gaji",
        catatan: "Pembayaran via Bot Telegram",
      }),
    });
    kasbonSessions.delete(chatId);
    const saved = res?.item || {};
    await editMsg(
      chatId,
      messageId,
      `✅ <b>PEMBAYARAN KASBON #${kst.editId} BERHASIL!</b>\n` +
        `• Akun : <b>${escHtml(saved.nama_akun || kst.nama_akun)}</b>\n` +
        `• Bayar: <b>${fmtRp(kst.cicilNominal)}</b> (${escHtml(kst.cicilMetode || "Potong Gaji")})\n` +
        `• Sisa : <b>${fmtRp(saved.sisa ?? 0)}</b> (${escHtml(saved.status || "-")})\n\n` +
        `🔄 <i>Aplikasi Web (/piutang) sudah tersinkron real-time!</i>`,
      {
        inline_keyboard: [
          [{ text: "💳 Daftar Kasbon", callback_data: "kasbon:menu" }, { text: "💵 Rekap Gaji", callback_data: "gaji:tukang" }],
        ],
      }
    );
  } catch (e) {
    await editMsg(chatId, messageId, `❌ Gagal menyimpan pembayaran: <code>${escHtml(e.message)}</code>`);
  }
}

// ── 4. 🌙 REKAP TUTUP HARI OTOMATIS (20:00 WIB) & MANUAL (/tutuphari) ──
async function sendRekapTutupHari(chatId, messageId = null, isAuto = false) {
  if (!isOwner(chatId)) {
    const deny = "🔒 Laporan Tutup Hari & Arus Kas khusus <b>Owner</b>.";
    if (messageId) await editMsg(chatId, messageId, deny);
    else await sendMsg(chatId, deny);
    return;
  }
  let msgId = messageId;
  if (!msgId && !isAuto) {
    const m = await sendMsg(chatId, "⏳ Menyusun Rekap Tutup Hari (Omzet, Arus Kas & Produksi)...");
    msgId = m?.result?.message_id;
  }
  try {
    const today = getJakartaDateStr();
    const [master, onlineRes, piutangRes, hutangRes, opexRes] = await Promise.all([
      fetchMasterData(true),
      apiFetch("/api/penjualan-online").catch(() => []),
      apiFetch("/api/piutang").catch(() => ({})),
      apiFetch("/api/hutang?includeUpah=true").catch(() => ({})),
      apiFetch("/api/pengeluaran").catch(() => []),
    ]);

    const onlList = Array.isArray(onlineRes) ? onlineRes : Array.isArray(onlineRes?.orders) ? onlineRes.orders : [];
    const todayOnl = onlList.filter((o) => String(o.tanggal || o.createdAt || "").slice(0, 10) === today);
    const omzetOnlineToday = todayOnl.reduce((s, o) => s + Number(o.total_harga || o.total || o.net_amount || 0), 0);

    const piutangList = Array.isArray(piutangRes?.piutangGrosir) ? piutangRes.piutangGrosir : Array.isArray(piutangRes) ? piutangRes : [];
    let masukPiutangToday = 0;
    for (const p of piutangList) {
      for (const r of Array.isArray(p.riwayat_pembayaran) ? p.riwayat_pembayaran : []) {
        if (String(r.tanggal || r.createdAt || "").slice(0, 10) === today) {
          masukPiutangToday += Number(r.jumlah || r.nominal || 0);
        }
      }
    }

    const hutangSup = Array.isArray(hutangRes?.hutangSupplier) ? hutangRes.hutangSupplier : [];
    let bayarHutangToday = 0;
    for (const h of hutangSup) {
      for (const r of Array.isArray(h.riwayat_pembayaran) ? h.riwayat_pembayaran : []) {
        if (String(r.tanggal || r.createdAt || "").slice(0, 10) === today) {
          bayarHutangToday += Number(r.jumlah || r.nominal || 0);
        }
      }
    }

    const opexList = Array.isArray(opexRes) ? opexRes : [];
    const todayOpex = opexList.filter((x) => String(x.tanggal || x.createdAt || "").slice(0, 10) === today);
    const totalOpexToday = todayOpex.reduce((s, x) => s + Number(x.nominal || 0), 0);

    const totalMasuk = omzetOnlineToday + masukPiutangToday;
    const totalKeluar = bayarHutangToday + totalOpexToday;
    const netKas = totalMasuk - totalKeluar;

    const potToday = master.potList.filter((p) => String(p.tanggal || p.createdAt || "").slice(0, 10) === today);
    const potPcsToday = potToday.reduce((s, p) => s + (p.sizeBreakdown || []).reduce((a, b) => a + Number(b.jumlah || 0), 0), 0);
    const activePo = master.poList.filter((p) => isPoActive(p));
    const lowKain = master.kainList.filter((k) => Number(k.stok_meter || 0) > 0 && Number(k.stok_meter || 0) < 100);
    const rekapSup = Array.isArray(hutangRes?.rekapSupplier) ? hutangRes.rekapSupplier : [];
    const totalSisaHutang =
      Number(hutangRes?.totalHutang || 0) ||
      rekapSup.reduce((s, x) => s + Number(x.sisa_hutang || 0), 0) ||
      hutangSup.reduce((s, x) => s + Number(x.sisa || 0), 0);
    const bset = readBotSettings();
    const jadwalLbl = bset.tutupHariEnabled ? `${bset.tutupHariTime} WIB` : "Nonaktif";

    const text =
      `${isAuto ? `🌙 <b>REKAP TUTUP HARI OTOMATIS (${bset.tutupHariTime} WIB)</b>` : "🌙 <b>REKAP TUTUP HARI KONVEKSI</b>"}\n` +
      `Tanggal: <b>${today}</b> · Jadwal Auto: <code>${jadwalLbl}</code>\n` +
      `━━━━━━━━━━━━━━━━━━━━━━\n` +
      `💰 <b>ARUS KAS HARI INI</b>\n` +
      `• Omzet Online (${todayOnl.length} order) : <b>${fmtRp(omzetOnlineToday)}</b>\n` +
      `• Terima Piutang Grosir     : <b>${fmtRp(masukPiutangToday)}</b>\n` +
      `• Bayar Hutang Supplier     : <b>-${fmtRp(bayarHutangToday)}</b>\n` +
      `• Pengeluaran Opex (${todayOpex.length}x)    : <b>-${fmtRp(totalOpexToday)}</b>\n` +
      `• <b>Selisih Kas Hari Ini</b>    : <b>${netKas >= 0 ? "+" : "-"}${fmtRp(Math.abs(netKas))}</b>\n` +
      `━━━━━━━━━━━━━━━━━━━━━━\n` +
      `🏭 <b>PRODUKSI &amp; GUDANG</b>\n` +
      `• Pemotongan Hari Ini  : <b>${potToday.length} SPK (${fmtNum(potPcsToday)} pcs)</b>\n` +
      `• PO Jahit Aktif       : <b>${activePo.length} PO</b>\n` +
      `• Total Sisa Hutang    : <b>${fmtRp(totalSisaHutang)}</b>\n` +
      (lowKain.length > 0
        ? `• ⚠️ Kain Menipis (&lt;100m): <b>${lowKain.length} jenis</b> (${escHtml(lowKain.slice(0, 3).map((k) => `${k.nama_kain} ${Math.round(k.stok_meter)}m`).join(", "))})`
        : `• 🟢 Stok Kain Gudang  : <b>Aman</b>`);

    const kb = {
      inline_keyboard: [
        [
          { text: "⏰ Cek Deadline PO", callback_data: "cmd:deadline" },
          { text: "💰 Buku Hutang", callback_data: "hutpg:0" },
        ],
        [
          { text: `🕒 Atur Jam Auto (${jadwalLbl})`, callback_data: "rekap:settime" },
          { text: "🔄 Refresh Rekap", callback_data: "cmd:tutuphari" },
        ],
        [{ text: "📋 Menu Utama", callback_data: "cmd:menu" }],
      ],
    };

    if (msgId) await editMsg(chatId, msgId, text, kb);
    else await sendMsg(chatId, text, kb);
  } catch (e) {
    if (!isAuto) {
      const err = `❌ Gagal menyusun Rekap Tutup Hari: <code>${escHtml(e.message)}</code>`;
      if (msgId) await editMsg(chatId, msgId, err);
      else await sendMsg(chatId, err);
    }
  }
}

// ── 2. 🔄 SELF-UPDATE BOT 1-KLIK LANGSUNG DARI TELEGRAM (/updatebot) ──
async function executeSelfUpdate(chatId, messageId) {
  if (!isOwner(chatId)) {
    await editMsg(chatId, messageId, "🔒 Hanya <b>Owner</b> yang boleh menjalankan update bot.");
    return;
  }
  await editMsg(chatId, messageId, "⏳ Mengunduh versi terbaru bot dari GitHub...");
  try {
    const rawUrl = `https://raw.githubusercontent.com/Tirta7/konveksiApps/master/scripts/telegram-print-bot.mjs?_t=${Date.now()}`;
    const res = await fetchWithRetry(rawUrl, {}, 2, 20000);
    if (!res.ok) throw new Error(`GitHub HTTP ${res.status}`);
    const newCode = await res.text();
    if (!newCode || newCode.length < 40000 || !newCode.includes("KONVEKSI TELEGRAM")) {
      throw new Error("File unduhan tidak valid / terpotong");
    }
    const selfPath = fileURLToPath(import.meta.url);
    const tmpPath = `${selfPath}.new`;
    fs.writeFileSync(tmpPath, newCode, "utf8");
    fs.renameSync(tmpPath, selfPath);

    await editMsg(
      chatId,
      messageId,
      `✅ <b>Update Bot Berhasil Diunduh (${Math.round(newCode.length / 1024)} KB)!</b>\nBot sedang restart otomatis (tunggu ±3 detik lalu ketik <code>/menu</code>)...`
    );

    // Jika berjalan di bawah watchdog, cukup exit(0) agar watchdog menyalakan 1 proses baru (anti 2 proses!)
    setTimeout(() => {
      if (process.env.KONVEKSI_WATCHDOG !== "1") {
        try {
          const child = spawn(process.execPath, [selfPath], {
            detached: true,
            stdio: "ignore",
            windowsHide: true,
          });
          child.unref();
        } catch (e) {
          console.error("Gagal spawn restart:", e);
        }
      }
      process.exit(0);
    }, 800);
  } catch (e) {
    await editMsg(chatId, messageId, `❌ Gagal update bot: <code>${escHtml(e.message)}</code>`);
  }
}

// ── 5. 🧷 SIMPAN NOTA FOTO BAHAN PENDUKUNG KE /api/item-pendukung ──
async function commitBahanPhoto(chatId, messageId, st) {
  await editMsg(chatId, messageId, "⏳ Menyimpan stok bahan pendukung ke aplikasi...");
  try {
    let updated = 0;
    let created = 0;
    for (const it of st.items) {
      if (it.item_id) {
        await apiFetch("/api/item-pendukung", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            id: Number(it.item_id),
            tambah_stok: Number(it.qty) || 0,
            harga_beli_baru: Number(it.harga_satuan) || 0,
            supplier_id: st.supplier_id || null,
            catatan: `Scan Foto Nota Telegram (${st.supplier_nama || "-"})`,
          }),
        });
        updated++;
      } else {
        await apiFetch("/api/item-pendukung", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            nama: it.nama,
            kategori: it.kategori || "Aksesoris",
            satuan: it.satuan || "Pcs",
            stok: Number(it.qty) || 0,
            harga_beli: Number(it.harga_satuan) || 0,
            supplier_id: st.supplier_id || null,
            catatan: `Scan Foto Nota Telegram (${st.supplier_nama || "-"})`,
          }),
        });
        created++;
      }
    }
    apiCache.delete("/api/item-pendukung");
    bahanPhotoSessions.delete(chatId);
    await editMsg(
      chatId,
      messageId,
      `✅ <b>STOK BAHAN PENDUKUNG BERHASIL DIPERBARUI!</b>\n` +
        `━━━━━━━━━━━━━━━━━━━━━━\n` +
        `• Restock item lama : <b>${updated} item</b>\n` +
        `• Tambah item baru  : <b>${created} item</b>\n` +
        `• Total Nilai Nota  : <b>${fmtRp(st.totalRp)}</b>\n` +
        `━━━━━━━━━━━━━━━━━━━━━━\n` +
        `Data di Web Konveksi sudah tersinkronisasi real-time.`,
      { inline_keyboard: [[{ text: "🧷 Cek Bahan Pendukung", callback_data: "bahanpg:0" }, { text: "📋 Menu Utama", callback_data: "cmd:menu" }]] }
    );
  } catch (e) {
    await editMsg(chatId, messageId, `❌ Gagal menyimpan bahan pendukung: <code>${escHtml(e.message)}</code>`);
  }
}

// ── Parser Edit Rincian Size SPK Potong (misal: "S 80, M 120, L 100" atau "28=40, 29=60") ──
function parseSizeBreakdownText(rawText) {
  const s = String(rawText || "").trim();
  if (!s) return [];
  const parts = s.split(/[,;\n]+/).map((p) => p.trim()).filter(Boolean);
  const out = [];
  for (const part of parts) {
    const m = part.match(/^([A-Za-z0-9/+-]{1,8})\s*(?:[=:]|\s+)\s*(\d+)\s*(?:pcs)?$/i);
    if (!m) continue;
    const sz = m[1].toUpperCase();
    const qty = Number(m[2]);
    if (sz && qty > 0 && qty <= 50000) {
      const existing = out.find((x) => x.size === sz);
      if (existing) existing.jumlah = qty;
      else out.push({ size: sz, jumlah: qty });
    }
  }
  return out;
}

function getKategoriTechSpecs(kategoriList, modelNama) {
  const kat = (Array.isArray(kategoriList) ? kategoriList : []).find(
    (k) => String(k.nama || "").trim().toLowerCase() === String(modelNama || "").trim().toLowerCase()
  );
  if (!kat) return { jenis_jahitan: "", tipe_benang: "", tipe_resleting: "", catatan_jahitan: "", target_warna: "" };
  const warnaArr = Array.isArray(kat.template_warna) && kat.template_warna.length > 0
    ? kat.template_warna
    : Array.isArray(kat.warna_options)
      ? kat.warna_options
      : [];
  return {
    jenis_jahitan: kat.default_jenis_jahitan || kat.jenis_jahitan || "",
    tipe_benang: kat.default_tipe_benang || kat.tipe_benang || "",
    tipe_resleting: kat.default_tipe_resleting || kat.tipe_resleting || "",
    catatan_jahitan: kat.default_catatan_jahitan || kat.catatan_jahitan || "",
    target_warna: warnaArr.join(", "),
  };
}

// ── Cocokkan meteran roll dari Foto Ceklist dengan Roll Tersedia di Gudang Kain ──
function matchAvailableRollsForKain(kainObj, requestedMeters) {
  const avail = (Array.isArray(kainObj?.rolls) ? kainObj.rolls : []).filter((r) => {
    const st = String(r?.status || "Tersedia").toLowerCase();
    return !r?.used && st !== "terpakai" && st !== "habis";
  });
  const usedIds = new Set();
  const matched = [];
  for (const mRaw of Array.isArray(requestedMeters) ? requestedMeters : []) {
    const target = Math.round(Number(mRaw || 0) * 100) / 100;
    if (!(target > 0)) continue;
    // Cari roll tersedia yang meterannya paling mendekati (toleransi 0.2m untuk exact match)
    let hit = avail.find((r) => !usedIds.has(String(r.id)) && Math.abs(Number(r.meter || 0) - target) <= 0.25);
    if (hit) {
      usedIds.add(String(hit.id));
      matched.push({ id: hit.id, meter: Number(hit.meter || target), kode: hit.kode || "", matchedGudang: true });
    } else {
      matched.push({ id: null, meter: target, kode: "", matchedGudang: false });
    }
  }
  return matched;
}

async function startSpkFromCeklist(chatId, messageId = null) {
  let msgId = messageId;
  if (!msgId) {
    const m = await sendMsg(chatId, "⏳ Memuat antrean Ceklist Potong yang sudah tercetak...");
    msgId = m?.result?.message_id;
  }
  try {
    const [master, qRes] = await Promise.all([
      fetchMasterData(),
      apiFetch(`/api/nota-potong-queue?_fresh=1&_t=${Date.now()}`).catch(() => ({})),
    ]);
    const queueItems = Array.isArray(qRes?.queue) ? qRes.queue : Array.isArray(qRes?.items) ? qRes.items : [];
    const kbRows = [];
    for (let i = 0; i < Math.min(queueItems.length, 10); i += 2) {
      kbRows.push(
        queueItems.slice(i, i + 2).map((q) => {
          const code = q.code || q.noPo || formatPoNo(q.poNum);
          return {
            text: `📄 ${code}${q.modelNama ? ` · ${String(q.modelNama).slice(0, 10)}` : ""}`,
            callback_data: `spkdq:${q.poNum}`,
          };
        })
      );
    }
    kbRows.push([
      { text: "🔄 Refresh Antrean", callback_data: "spkdraft:start" },
      { text: "📋 Menu Utama", callback_data: "cmd:menu" },
    ]);

    const qText =
      queueItems.length > 0
        ? `\n📋 <b>Nota Kain Sudah Dicetak &amp; Belum Diinput (${queueItems.length} lembar) — Klik untuk isi otomatis:</b>\n` +
          queueItems
            .slice(0, 10)
            .map((q) => {
              const code = q.code || q.noPo || formatPoNo(q.poNum);
              return `• <code>${escHtml(code)}</code> · ${escHtml(q.tukangNama || "-")} · ${escHtml(q.kainNama || "-")} (${escHtml(q.modelNama || "-")})`;
            })
            .join("\n")
        : `\n<i>(Belum ada nota ceklist tercetak yang belum diinput — tetap bisa langsung kirim foto Ceklist Potong!)</i>`;

    const text =
      `📸 <b>BUAT SPK POTONG DARI FOTO CEKLIST</b>\n` +
      `━━━━━━━━━━━━━━━━━━━━━━\n` +
      `<b>Cara Tercepat:</b> Langsung <b>foto &amp; kirim</b> lembar Ceklist Potong yang sudah diisi tukang potong ke chat ini sekarang!\n` +
      `AI OCR otomatis membaca No PO, Tukang, Kain, Model, Roll dipakai, &amp; Rincian Size → tampilkan Preview + tombol Edit &amp; Simpan (Draft / Terbitkan).` +
      qText;

    if (msgId) await editMsg(chatId, msgId, text, { inline_keyboard: kbRows });
    else await sendMsg(chatId, text, { inline_keyboard: kbRows });
  } catch (e) {
    const err = `❌ Gagal memuat antrean ceklist: <code>${escHtml(e.message)}</code>`;
    if (msgId) await editMsg(chatId, msgId, err);
    else await sendMsg(chatId, err);
  }
}

// ── Deteksi Anomali cm/pcs Per Baris Ikat (menangkap error 1 digit seperti #4: 150m padahal 100m!) ──
function detectIkatRowAnomalies(ikatRows) {
  const rows = Array.isArray(ikatRows) ? ikatRows : [];
  const measured = rows
    .map((r, idx) => {
      const m = Number(r?.roll_m || 0);
      const p = Number(r?.pcs || 0) || Object.values(r?.sizes || {}).reduce((s, q) => s + Number(q || 0), 0);
      if (m > 0 && p > 0) return { idx, no: Number(r?.no || idx + 1), m, p, cm: Math.round(((m * 100) / p) * 10) / 10 };
      return null;
    })
    .filter(Boolean);
  if (measured.length < 3) return [];
  const sorted = measured.map((x) => x.cm).sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)];
  if (!(median > 0)) return [];
  const out = [];
  for (const x of measured) {
    const ratioDiff = Math.abs(x.cm - median) / median;
    if (ratioDiff > 0.22) {
      out.push({
        idx: x.idx,
        no: x.no,
        roll_m: x.m,
        pcs: x.p,
        cm: x.cm,
        medianCm: median,
        reason: `Baris #${x.no} (${x.m}m / ${x.p} pcs = ${x.cm} cm/pcs) menyimpang dari rata-rata ~${median} cm/pcs — cek angka roll #${x.no}!`,
      });
    }
  }
  return out;
}

async function renderSpkDraftPreview(chatId, messageId, dst, stage = "preview") {
  // stage: "preview" | "choose" | "confirm_draft" | "confirm_final"
  const sb = Array.isArray(dst.sizeBreakdown) ? dst.sizeBreakdown : [];
  const totalPcs = sb.reduce((s, x) => s + Number(x.jumlah || 0), 0);
  const warnings = dst.sizeWarnings && typeof dst.sizeWarnings === "object" ? dst.sizeWarnings : {};
  const sizeLines =
    sb.length > 0
      ? sb.map((x) => `${escHtml(x.size)}: <b>${fmtNum(x.jumlah)}</b>${warnings[x.size] ? "⚠️" : ""}`).join(" · ")
      : "<i>Belum ada size (klik ✏️ Edit Size)</i>";

  const rollsArr = Array.isArray(dst.rollsUsed) ? dst.rollsUsed : [];
  const ikatRows = Array.isArray(dst.ikatRows) ? dst.ikatRows : [];
  const rowAnomalies = detectIkatRowAnomalies(ikatRows);
  const anomalyIdxSet = new Set(rowAnomalies.map((a) => a.idx));
  const totalMeterRolls = Math.round(rollsArr.reduce((s, r) => s + Number(r.meter || 0), 0) * 100) / 100;
  const effMeter = totalMeterRolls > 0 ? totalMeterRolls : Number(dst.meter_kain || 0);
  const pemakaianCm = effMeter > 0 && totalPcs > 0 ? Math.round(((effMeter * 100) / totalPcs) * 10) / 10 : 0;
  const totalTikel = ikatRows.reduce((s, r) => s + Number(r.tikel || 0), 0);
  const totalIkat = ikatRows.length > 0 ? ikatRows.length : rollsArr.length;

  const rollLines =
    rollsArr.length > 0
      ? `<code>${escHtml(rollsArr.map((r, i) => `#${i + 1}:${Number(r.meter).toLocaleString("id-ID")}m${r.matchedGudang ? "✓" : ""}${anomalyIdxSet.has(i) ? "⚠️" : ""}`).join("  "))}</code>`
      : effMeter > 0
        ? `<code>${effMeter.toLocaleString("id-ID")} m</code>`
        : "<i>Belum ada roll (opsional untuk Draft; klik 🧵 Edit Roll)</i>";

  // Tabel Target Hasil Potong (Ikat per Roll / Tikel) seperti Section 5 Web!
  let ikatTableBlock = "";
  if (ikatRows.length > 0) {
    const rowLines = ikatRows.slice(0, 14).map((r, i) => {
      const szParts =
        r.sizes && typeof r.sizes === "object"
          ? Object.entries(r.sizes)
              .filter(([, q]) => Number(q) > 0)
              .map(([k, q]) => `${k}:${q}`)
              .join(" ")
          : "";
      const warnMark = anomalyIdxSet.has(i) ? " ⚠️" : "";
      return `${String(r.no || i + 1).padStart(2, " ")}. ${String(r.roll_m || 0).padStart(5, " ")}m | ${String(r.tikel || 0).padStart(2, " ")} tkl | ${String(r.pcs || 0).padStart(3, " ")} pcs${szParts ? ` (${szParts})` : ""}${warnMark}`;
    });
    ikatTableBlock =
      `<code>${escHtml(rowLines.join("\n"))}</code>\n` +
      `<b>Total: ${totalIkat} Ikat · ${totalTikel} tkl · ${fmtNum(totalPcs)} pcs</b>\n`;
  }

  const anomalyBlock =
    rowAnomalies.length > 0
      ? `\n⚠️ <b>ANOMALI ROLL PER BARIS (${rowAnomalies.length} Baris):</b>\n` +
        rowAnomalies.map((a) => `• ${escHtml(a.reason)}`).join("\n") +
        `\n💡 <i>Klik <b>🧵 Edit / Hapus Roll</b> lalu ketik misal <code>#${rowAnomalies[0].no} ${Math.round((rowAnomalies[0].pcs * rowAnomalies[0].medianCm) / 100)}</code></i>\n`
      : "";

  // Analisis Efisiensi Kain & Estimasi Full HPP (Section 6 Web)
  let efisBadge = "ℹ️ Isi Roll & Size untuk hitung efisiensi";
  if (pemakaianCm > 0) {
    if (pemakaianCm >= 95 && pemakaianCm <= 130) efisBadge = `🟢 <b>Wajar &amp; Optimal</b> (${pemakaianCm} cm/pcs · standar 95–130 cm)`;
    else if (pemakaianCm < 95) efisBadge = `🟠 <b>Sangat Irit / Cek Size</b> (${pemakaianCm} cm/pcs · di bawah 95 cm)`;
    else efisBadge = `🔴 <b>Boros / Cek Roll</b> (${pemakaianCm} cm/pcs · di atas 130 cm)`;
  }

  const hargaKainM = Number(dst.kain_obj?.harga_beli || 0);
  const biayaKain = Math.round(effMeter * hargaKainM);
  const tkObj = (dst.master?.tukangList || []).find((t) => Number(t.id) === Number(dst.tukang_potong_id));
  const tarifPotong = Number(tkObj?.upah_per_pcs ?? tkObj?.tarif_per_pcs ?? tkObj?.gaji_per_pcs ?? 550);
  const cmtRates = (dst.master?.vendorList || [])
    .filter((v) => String(v.tipe || "").toLowerCase() === "cmt")
    .map((v) => Number(v.tarifPotongan?.[dst.model] ?? v.hargaPerPcs ?? v.tarif_per_pcs ?? 0))
    .filter((n) => n > 0);
  const avgCmt = cmtRates.length > 0 ? Math.round(cmtRates.reduce((s, n) => s + n, 0) / cmtRates.length) : 5000;
  const washRates = (dst.master?.vendorList || [])
    .filter((v) => String(v.tipe || "").toLowerCase() === "washing")
    .map((v) => Number(v.hargaPerPcs ?? v.tarif_per_pcs ?? 0))
    .filter((n) => n > 0);
  const avgWash = washRates.length > 0 ? Math.round(washRates.reduce((s, n) => s + n, 0) / washRates.length) : 5000;

  const warnEntries = Object.entries(warnings).filter(([sz]) => sb.some((x) => x.size === sz));
  const warnBlock =
    warnEntries.length > 0
      ? `\n⚠️ <b>PERLU CEK TULISAN SIZE:</b>\n` +
        warnEntries.map(([sz, r]) => `• Size <b>${escHtml(sz)}</b>: <i>${escHtml(r)}</i>`).join("\n") +
        `\n`
      : "";

  const poLabel = dst.custom_po_number ? formatPoNo(dst.custom_po_number) : "(Auto Nomor Berikutnya)";
  const existingPo = dst.custom_po_number
    ? (dst.master?.potList || []).find((p) => Number(p.id) === Number(dst.custom_po_number))
    : null;
  let dupBlock = "";
  if (existingPo) {
    const isDraftDup = String(existingPo.status || "").toLowerCase() === "draft";
    const dupTot = (Array.isArray(existingPo.sizeBreakdown) ? existingPo.sizeBreakdown : []).reduce((s, x) => s + Number(x.jumlah || 0), 0);
    dupBlock =
      `\n${isDraftDup ? "🟡" : "🔴"} <b>PERINGATAN DUPLIKAT — ${escHtml(poLabel)} SUDAH ADA (${isDraftDup ? "DRAFT" : "SUDAH DITERBITKAN"})!</b>\n` +
      `• Data tersimpan: ${escHtml(existingPo.tanggal || "-")} · <b>${escHtml(existingPo.model || "-")}</b> · ${fmtNum(dupTot || existingPo.total_pcs || 0)} pcs (${escHtml(existingPo.tukang_potong_nama || "-")})\n` +
      `🚫 <i>Tombol Simpan dikunci otomatis agar tidak terjadi input ganda. Klik <b>🔢 Ubah No PO</b> jika ingin memakai nomor lain, atau klik <b>❌ Batal</b> jika foto ini sudah pernah diinput.</i>\n`;
  }
  const techLines = [];
  if (dst.jenis_jahitan) techLines.push(`Jahit: ${dst.jenis_jahitan}`);
  if (dst.tipe_benang) techLines.push(`Benang: ${dst.tipe_benang}`);
  if (dst.tipe_resleting) techLines.push(`Resleting: ${dst.tipe_resleting}`);
  const techSpecs = techLines.join(" · ");

  const bahanUsed = Array.isArray(dst.item_pendukung_used) ? dst.item_pendukung_used : [];
  const totalBahanRp = bahanUsed.reduce((s, b) => s + Math.round(Number(b.qty || 0) * Number(b.harga_beli || 0)), 0);
  const bahanPerPcs = totalPcs > 0 && totalBahanRp > 0 ? Math.round(totalBahanRp / totalPcs) : 0;
  const bahanBlock =
    bahanUsed.length > 0
      ? `<b>4. 🧷 Bahan Pendukung (${bahanUsed.length} item · Est. ${fmtRp(totalBahanRp)}${bahanPerPcs ? ` / ${fmtRp(bahanPerPcs)} per pcs` : ""}):</b>\n` +
        bahanUsed
          .map((b, i) => {
            const srcLbl = b.sumber === "gudang" ? "📦Gudang" : b.sumber === "cmt" ? "🏭CMT" : "🛒Beli Order";
            return `  ${i + 1}. ${escHtml(b.nama_item)}: <b>${fmtNum(b.qty)} ${escHtml(b.satuan || "Pcs")}</b> (${srcLbl})`;
          })
          .join("\n") +
        `\n`
      : `<b>4. 🧷 Bahan Pendukung:</b> <i>Belum dipilih (opsional — klik 🧷 Bahan Pendukung)</i>\n`;

  const canSave = Boolean(!existingPo && dst.tukang_potong_id && dst.nama_barang && dst.model && totalPcs > 0);
  const canPublish = Boolean(canSave && effMeter > 0 && isOwner(chatId));

  const header =
    stage === "choose"
      ? `💾 <b>PILIH MODE SIMPAN SPK POTONG</b>`
      : stage === "confirm_draft"
        ? `📝 <b>KONFIRMASI SIMPAN SEBAGAI DRAFT SPK?</b>`
        : stage === "confirm_final"
          ? `⚠️ <b>KONFIRMASI AKHIR — TERBITKAN SPK POTONG SEKARANG?</b>`
          : `✂️ <b>PREVIEW SPK POTONG (DARI FOTO CEKLIST)</b>`;

  const statusNote =
    stage === "confirm_final"
      ? `🟢 <i>Dampak TERBITKAN: Roll yang cocok otomatis berstatus <b>Terpakai</b>, stok kain gudang terpotong <b>-${effMeter.toLocaleString("id-ID")} m</b>, dan SPK langsung siap diteruskan ke PO Jahit CMT!</i>`
      : `🟡 <i>Dampak DRAFT: Masuk ke menu <b>Pemotongan Kain</b> sebagai Draft (roll ditandai <b>BOOKED</b>, belum memotong stok permanen). Bisa di-posting / terbitkan kapan saja.</i>`;

  const targetSelesaiDefault = (() => {
    if (dst.target_selesai) return dst.target_selesai;
    const base = new Date(`${dst.tanggal || getJakartaDateStr()}T00:00:00`);
    if (Number.isNaN(base.getTime())) return "-";
    base.setDate(base.getDate() + 30);
    return base.toISOString().slice(0, 10);
  })();

  const kainPerPcs = totalPcs > 0 && biayaKain > 0 ? Math.round(biayaKain / totalPcs) : 0;
  const estFullHppPerPcs = totalPcs > 0 ? kainPerPcs + bahanPerPcs + tarifPotong + avgCmt + avgWash : 0;
  const estTotalBiaya = totalPcs > 0 ? biayaKain + totalBahanRp + totalPcs * (tarifPotong + avgCmt + avgWash) : 0;
  const hppLine =
    totalPcs > 0 && estFullHppPerPcs > 0
      ? `• 💰 <b>Est. Full HPP: ${fmtRp(estFullHppPerPcs)}/pcs</b> (Total: ${fmtRp(estTotalBiaya)})\n` +
        `  <i>Kain ${fmtRp(kainPerPcs)} + Aksesoris ${fmtRp(bahanPerPcs)} + Potong ${fmtRp(tarifPotong)} + CMT ~${fmtRp(avgCmt)} + Wash ~${fmtRp(avgWash)}</i>\n`
      : "";

  const text =
    `${header}\n` +
    `━━━━━━━━━━━━━━━━━━━━━━\n` +
    `<b>1. 📄 INFORMASI DOKUMEN</b>\n` +
    `• No SPK       : <code>${escHtml(poLabel)}</code>${dst.fromQueue ? " <i>(Sinkron Antrean ✅)</i>" : ""}\n` +
    `• Tgl Potong   : ${escHtml(dst.tanggal)} · Target Jahit: <b>${escHtml(targetSelesaiDefault)}</b>\n` +
    `• Tukang Potong: <b>${escHtml(dst.tukang_nama || "⚠️ Belum dipilih")}</b>${dst.supir_nama ? ` · Supir: <b>${escHtml(dst.supir_nama)}</b>` : ""}\n` +
    `• Model Pola   : <b>${escHtml(dst.model || "⚠️ Belum dipilih")}</b>${dst.cmt_nama ? ` · CMT: ${escHtml(dst.cmt_nama)}` : ""}\n` +
    (dst.target_warna ? `• Warna Washing: <i>${escHtml(dst.target_warna.slice(0, 110))}</i>\n` : "") +
    `━━━━━━━━━━━━━━━━━━━━━━\n` +
    `<b>2. 🧵 ALOKASI KAIN (${escHtml(dst.nama_barang || "⚠️")} · ${rollsArr.length} Roll · ${effMeter.toLocaleString("id-ID")} m):</b>\n${rollLines}\n` +
    `<b>3. 🪡 SPESIFIKASI TEKNIS:</b> ${techSpecs ? `<i>${escHtml(techSpecs.slice(0, 180))}</i>` : "<i>Otomatis dari Kategori / belum diatur</i>"}\n` +
    bahanBlock +
    `━━━━━━━━━━━━━━━━━━━━━━\n` +
    `<b>5. 📐 TARGET HASIL POTONG (SIZE BREAKDOWN · ${fmtNum(totalPcs)} pcs):</b>\n` +
    ikatTableBlock +
    `• Total per Size: ${sizeLines}\n` +
    `<b>6. 📊 ANALISIS EFISIENSI &amp; HPP:</b> ${efisBadge}\n` +
    hppLine +
    anomalyBlock +
    warnBlock +
    dupBlock +
    `━━━━━━━━━━━━━━━━━━━━━━\n` +
    statusNote;

  let kb;
  if (stage === "choose") {
    kb = {
      inline_keyboard: [
        [{ text: "📝 Simpan sebagai Draft (BOOKED)", callback_data: "spkdraft:askdraft" }],
        ...(canPublish
          ? [[{ text: "✅ Simpan & Terbitkan (Potong Stok Gudang)", callback_data: "spkdraft:askfinal" }]]
          : []),
        [{ text: "⬅️ Kembali ke Preview", callback_data: "spkdraft:preview" }],
      ],
    };
  } else if (stage === "confirm_draft") {
    kb = {
      inline_keyboard: [
        [
          { text: "✅ YES, SIMPAN DRAFT", callback_data: "spkdraft:commit:draft" },
          { text: "❌ NO, KEMBALI", callback_data: "spkdraft:choose" },
        ],
      ],
    };
  } else if (stage === "confirm_final") {
    kb = {
      inline_keyboard: [
        [
          { text: "✅ YES, TERBITKAN SEKARANG", callback_data: "spkdraft:commit:final" },
          { text: "❌ NO, KEMBALI", callback_data: "spkdraft:choose" },
        ],
      ],
    };
  } else {
    kb = {
      inline_keyboard: [
        ...(existingPo
          ? [
              [
                { text: `👁️ Lihat Detail ${poLabel}`, callback_data: `potdetail:${existingPo.id}` },
                { text: "🌐 Buka di Web", url: `${cfg.appUrl}/pemotongan-kain` },
              ],
            ]
          : []),
        ...(canSave ? [[{ text: "💾 SIMPAN SPK (Draft / Terbitkan)", callback_data: "spkdraft:choose" }]] : []),
        [
          { text: "✏️ Edit Size", callback_data: "spkdraft:editsize" },
          { text: "🧵 Edit / Hapus Roll", callback_data: "spkdraft:editroll" },
        ],
        [
          { text: `🧷 Bahan Pendukung (${bahanUsed.length})`, callback_data: "spkdraft:bahan" },
          { text: "🔢 Ubah No PO", callback_data: "spkdraft:editpo" },
        ],
        [
          { text: "✂️ Ganti Tukang", callback_data: "spkdraft:picktk" },
          { text: "🧵 Ganti Kain", callback_data: "spkdraft:pickkain" },
        ],
        [
          { text: "📅 Tgl / Target", callback_data: "spkdraft:edittgl" },
          { text: `🚚 Supir${dst.supir_nama ? `: ${String(dst.supir_nama).slice(0, 8)}` : ""}`, callback_data: "spkdraft:picksupir" },
        ],
        [
          { text: "📐 Ganti Model", callback_data: "spkdraft:pickmodel" },
          ...(dst.fromPhoto ? [{ text: "🔄 Scan Ulang AI", callback_data: "photo:rescan" }] : []),
        ],
        [{ text: "❌ Batal", callback_data: "spkdraft:cancel" }],
      ],
    };
  }

  if (messageId) await editMsg(chatId, messageId, text, kb);
  else await sendMsg(chatId, text, kb);
}

async function sendPotongDetail(chatId, messageId, potId) {
  try {
    const potList = await apiFetch(`/api/pemotongan?_fresh=1&_t=${Date.now()}`);
    const p = (Array.isArray(potList) ? potList : []).find((x) => Number(x.id) === Number(potId));
    if (!p) {
      await editMsg(chatId, messageId, `⚠️ Data <code>${formatPoNo(potId)}</code> tidak ditemukan.`);
      return;
    }
    const code = formatPoNo(p.id);
    const isDraft = String(p.status || "").toLowerCase() === "draft";
    const sb = Array.isArray(p.sizeBreakdown) ? p.sizeBreakdown : [];
    const totPcs = sb.reduce((s, x) => s + Number(x.jumlah || 0), 0) || Number(p.total_pcs || 0);
    const sisaPcs = sb.reduce((s, x) => s + Number(x.sisa ?? x.jumlah ?? 0), 0);
    const sizeText = sb.length > 0 ? sb.map((x) => `${x.size}:${x.jumlah} (sisa ${x.sisa ?? x.jumlah})`).join(" · ") : "-";
    const rolls = Array.isArray(p.selectedRolls) ? p.selectedRolls : [];
    const rollText =
      rolls.length > 0
        ? rolls.map((r, i) => `#${i + 1}:${Number(r.meter || 0).toLocaleString("id-ID")}m`).join("  ")
        : `${Number(p.meter_kain || 0).toLocaleString("id-ID")} m`;
    const dist = Array.isArray(p.distribusi) ? p.distribusi : [];
    const distBlock =
      dist.length > 0
        ? `\n🏭 <b>Sudah Terdistribusi ke PO Jahit CMT (${dist.length} PO):</b>\n` +
          dist.map((d) => `• <code>${escHtml(d.noPo)}</code> · <b>${escHtml(d.vendor_nama)}</b> (${fmtNum(d.jumlahTerbit)} pcs · ${escHtml(d.tanggal || "-")})`).join("\n") +
          `\n`
        : `\n🏭 <b>Distribusi CMT:</b> <i>Belum diterbitkan ke PO Jahit (Sisa siap jahit: ${fmtNum(sisaPcs)} pcs)</i>\n`;
    const bahanUsed = Array.isArray(p.item_pendukung_used) ? p.item_pendukung_used : [];
    const bahanText =
      bahanUsed.length > 0
        ? bahanUsed.map((b) => `${b.nama_item} (${fmtNum(b.qty)} ${b.satuan || "Pcs"})`).join(", ")
        : "-";

    const text =
      `📄 <b>DETAIL SPK POTONG: <code>${code}</code></b>\n` +
      `━━━━━━━━━━━━━━━━━━━━━━\n` +
      `• <b>Status</b>        : ${isDraft ? "🟡 <b>DRAFT</b>" : "🟢 <b>TERBIT / SELESAI</b>"}\n` +
      `• <b>Tanggal</b>       : ${escHtml(p.tanggal || "-")}\n` +
      `• <b>Tukang Potong</b> : <b>${escHtml(p.tukang_potong_nama || "-")}</b>${p.tukang_potong_kode ? ` [${escHtml(p.tukang_potong_kode)}]` : ""}\n` +
      `• <b>Nama Kain</b>     : <b>${escHtml(p.nama_barang || "-")}</b>\n` +
      `• <b>Model Pola</b>    : <b>${escHtml(p.model || "-")}</b>\n` +
      `• <b>Meter / Pakai</b> : <b>${Number(p.meter_kain || 0).toLocaleString("id-ID")} m</b>${p.pemakaian_cm ? ` (~${p.pemakaian_cm} cm/pcs)` : ""}\n` +
      `• <b>Total / Sisa</b>  : <b>${fmtNum(totPcs)} pcs</b> (Sisa: ${fmtNum(sisaPcs)} pcs)\n` +
      `━━━━━━━━━━━━━━━━━━━━━━\n` +
      `🧵 <b>Roll (${rolls.length} Roll):</b> <code>${escHtml(rollText.slice(0, 400))}</code>\n` +
      `📐 <b>Size:</b> <code>${escHtml(sizeText)}</code>\n` +
      `🧷 <b>Bahan Pendukung:</b> ${escHtml(bahanText.slice(0, 200))}` +
      distBlock;

    const kbRows = [
      [
        { text: `🖨️ Cetak ${code} (Preview)`, callback_data: `printpot:${p.id}` },
        { text: "🌐 Buka di Web Aplikasi", url: `${cfg.appUrl}/pemotongan-kain` },
      ],
    ];
    if (dist.length > 0) {
      kbRows.push(
        dist.slice(0, 2).map((d) => ({
          text: `📋 Cetak PO ${d.noPo}`,
          callback_data: `printpo:${d.po_id}`,
        }))
      );
    }
    kbRows.push([
      { text: "📄 Semua SPK Potong", callback_data: "potpg:all:0" },
      { text: "📋 Menu Utama", callback_data: "cmd:menu" },
    ]);

    await editMsg(chatId, messageId, text, { inline_keyboard: kbRows });
  } catch (e) {
    await editMsg(chatId, messageId, `❌ Gagal memuat detail SPK Potong: <code>${escHtml(e.message)}</code>`);
  }
}

async function commitSpkDraftToServer(chatId, messageId, dst, targetStatus = "Draft") {
  const isFinal = targetStatus === "Selesai";
  if (isFinal && !isOwner(chatId)) {
    await editMsg(chatId, messageId, "🔒 Hanya <b>Owner</b> yang boleh langsung menerbitkan SPK Potong. Silakan pilih <b>Simpan sebagai Draft</b>.");
    return;
  }
  await editMsg(chatId, messageId, isFinal ? "⏳ Menerbitkan SPK Potong & memotong stok gudang..." : "⏳ Menyimpan Draft SPK Potong ke aplikasi & menyinkronkan Web...");
  try {
    const sb = (Array.isArray(dst.sizeBreakdown) ? dst.sizeBreakdown : []).map((x) => ({
      size: String(x.size),
      jumlah: Number(x.jumlah) || 0,
      sisa: Number(x.jumlah) || 0,
    }));
    const totalPcs = sb.reduce((s, x) => s + x.jumlah, 0);
    const rollsArr = Array.isArray(dst.rollsUsed) ? dst.rollsUsed : [];
    const totalMeterRolls = Math.round(rollsArr.reduce((s, r) => s + Number(r.meter || 0), 0) * 100) / 100;
    const meterKain = totalMeterRolls > 0 ? totalMeterRolls : Number(dst.meter_kain) || 0;
    const pemakaianCm = meterKain > 0 && totalPcs > 0 ? Math.round((meterKain * 100) / totalPcs) : 0;
    const selectedRolls = rollsArr
      .filter((r) => r.id)
      .map((r) => ({ id: r.id, meter: Number(r.meter), kode: r.kode || "" }));
    const catatanParts = [];
    if (dst.cmt_nama) catatanParts.push(`Rencana CMT: ${dst.cmt_nama}`);
    if (dst.catatan_jahitan) catatanParts.push(dst.catatan_jahitan);
    catatanParts.push(`${isFinal ? "Terbit" : "Draft"} dari Foto Ceklist Telegram`);

    const ikatRows = Array.isArray(dst.ikatRows) ? dst.ikatRows : [];
    const rollBreakdownPayload = ikatRows.map((r, i) => ({
      ikat: Number(r.no || i + 1),
      roll_meter: Number(r.roll_m || 0),
      tikel: Number(r.tikel || 0),
      pcs: Number(r.pcs || 0),
      sizes: r.sizes && typeof r.sizes === "object" ? r.sizes : {},
    }));
    const targetSelesai = (() => {
      if (dst.target_selesai) return dst.target_selesai;
      const base = new Date(`${dst.tanggal || getJakartaDateStr()}T00:00:00`);
      if (Number.isNaN(base.getTime())) return null;
      base.setDate(base.getDate() + 30);
      return base.toISOString().slice(0, 10);
    })();

    const payload = {
      tanggal: dst.tanggal || getJakartaDateStr(),
      target_selesai: targetSelesai,
      nama_barang: dst.nama_barang,
      meter_kain: meterKain,
      pemakaian_cm: pemakaianCm,
      tukang_potong_id: Number(dst.tukang_potong_id),
      supir_id: dst.supir_id ? Number(dst.supir_id) : null,
      supir_nama: dst.supir_nama || "",
      model: dst.model,
      total_pcs: totalPcs,
      sizeBreakdown: sb,
      status: isFinal ? "Selesai" : "Draft",
      selectedRolls,
      roll_breakdown: rollBreakdownPayload,
      target_warna: dst.target_warna || "",
      item_pendukung_used: Array.isArray(dst.item_pendukung_used) ? dst.item_pendukung_used : [],
      ...(dst.custom_po_number ? { custom_po_number: Number(dst.custom_po_number) } : {}),
      jenis_jahitan: dst.jenis_jahitan || "",
      tipe_benang: dst.tipe_benang || "",
      tipe_resleting: dst.tipe_resleting || "",
      catatan_jahitan: catatanParts.join(" | "),
    };

    const res = await apiFetch("/api/pemotongan", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });

    apiCache.delete("/api/pemotongan");
    apiCache.delete("/api/kain");
    apiCache.delete("/api/nota-potong-queue");
    spkDraftSessions.delete(chatId);

    const savedId = res?.id || dst.custom_po_number || 1;
    const savedNo = formatPoNo(savedId);
    await editMsg(
      chatId,
      messageId,
      `✅ <b>${isFinal ? "SPK POTONG BERHASIL DITERBITKAN!" : "DRAFT SPK POTONG BERHASIL DISIMPAN!"}</b>\n` +
        `━━━━━━━━━━━━━━━━━━━━━━\n` +
        `• <b>No SPK Potong</b> : <code>${savedNo}</code> (${isFinal ? "🟢 Terbit" : "🟡 Draft"})\n` +
        `• <b>Tukang Potong</b> : <b>${escHtml(dst.tukang_nama)}</b>\n` +
        `• <b>Kain &amp; Model</b>  : ${escHtml(dst.nama_barang)} · <b>${escHtml(dst.model)}</b>\n` +
        `• <b>Meter &amp; Pcs</b>   : <b>${meterKain.toLocaleString("id-ID")} m</b> · <b>${fmtNum(totalPcs)} pcs</b>\n` +
        `━━━━━━━━━━━━━━━━━━━━━━\n` +
        (isFinal
          ? `Stok Gudang Kain &amp; Web <b>Pemotongan Kain</b> sudah otomatis diperbarui real-time!`
          : `Data sudah muncul real-time di Web menu <b>Pemotongan Kain (Draft)</b>. Saat siap, tinggal klik <b>Terbitkan / Posting</b>!`),
      {
        inline_keyboard: [
          [
            { text: `🖨️ Cetak ${savedNo} (Preview)`, callback_data: `printpot:${savedId}` },
            { text: isFinal ? "📄 Lihat SPK Potong" : "🟡 Lihat Draft SPK", callback_data: isFinal ? "potpg:all:0" : "potpg:draft:0" },
          ],
          [{ text: "📋 Menu Utama", callback_data: "cmd:menu" }],
        ],
      }
    );
  } catch (e) {
    await editMsg(
      chatId,
      messageId,
      `❌ Gagal menyimpan SPK Potong: <code>${escHtml(e.message)}</code>\n\n<i>Tip: jika nomor PO sudah dipakai, klik 🔢 Ubah No PO lalu coba simpan lagi.</i>`,
      { inline_keyboard: [[{ text: "⬅️ Kembali ke Preview", callback_data: "spkdraft:preview" }]] }
    );
  }
}

async function sendRekapTimeSettings(chatId, messageId = null) {
  if (!isOwner(chatId)) {
    const deny = "🔒 Pengaturan jadwal Rekap Tutup Hari khusus <b>Owner</b>.";
    if (messageId) await editMsg(chatId, messageId, deny);
    else await sendMsg(chatId, deny);
    return;
  }
  const s = readBotSettings();
  const statusLbl = s.tutupHariEnabled ? `🟢 AKTIF (Setiap ${s.tutupHariTime} WIB)` : `🔴 NONAKTIF`;
  const text =
    `🕒 <b>ATUR JADWAL REKAP TUTUP HARI OTOMATIS</b>\n` +
    `━━━━━━━━━━━━━━━━━━━━━━\n` +
    `• Status Saat Ini : <b>${statusLbl}</b>\n\n` +
    `Pilih jam otomatis (WIB) di bawah ini atau klik <b>✏️ Ketik Jam Custom</b> (misal <code>21:30</code>):`;
  const kb = {
    inline_keyboard: [
      [
        { text: "17:00", callback_data: "rekap:time:17:00" },
        { text: "18:00", callback_data: "rekap:time:18:00" },
        { text: "19:00", callback_data: "rekap:time:19:00" },
      ],
      [
        { text: "20:00", callback_data: "rekap:time:20:00" },
        { text: "21:00", callback_data: "rekap:time:21:00" },
        { text: "22:00", callback_data: "rekap:time:22:00" },
      ],
      [
        { text: "✏️ Ketik Jam Custom (HH:MM)", callback_data: "rekap:custom" },
        { text: s.tutupHariEnabled ? "🔕 Matikan Auto" : "🔔 Aktifkan Auto", callback_data: "rekap:toggle" },
      ],
      [{ text: "⬅️ Kembali ke Rekap", callback_data: "cmd:tutuphari" }, { text: "📋 Menu Utama", callback_data: "cmd:menu" }],
    ],
  };
  if (messageId) await editMsg(chatId, messageId, text, kb);
  else await sendMsg(chatId, text, kb);
}

// ── Lapis 3: Mathematical Constraint Solvers (Packing List Subtotals & Ceklist SPK Row/TOT Audit) ──
function findMismatchedColumns(rolls, columnSubtotals) {
  if (!Array.isArray(rolls) || !Array.isArray(columnSubtotals) || columnSubtotals.length === 0) return [];
  const bad = [];
  for (const col of columnSubtotals) {
    const fromNo = Math.max(1, Number(col?.from_no || 0));
    const toNo = Math.min(rolls.length, Number(col?.to_no || 0));
    const expected = Math.round(Number(col?.subtotal || 0) * 100) / 100;
    if (!(toNo >= fromNo && expected > 0)) continue;
    const actual = Math.round(rolls.slice(fromNo - 1, toNo).reduce((s, v) => s + Number(v || 0), 0) * 100) / 100;
    const diff = Math.round((actual - expected) * 100) / 100;
    if (Math.abs(diff) >= 0.5) {
      bad.push({ fromNo, toNo, expected, actual, diff });
    }
  }
  return bad;
}

function auditCeklistIkatRows(ikatRows, totMeter, totPcs) {
  const issues = [];
  const rows = Array.isArray(ikatRows) ? ikatRows : [];
  for (const r of rows) {
    const szSum = Object.values(r?.sizes || {}).reduce((s, q) => s + Number(q || 0), 0);
    const pcs = Number(r?.pcs || 0);
    if (pcs > 0 && szSum > 0 && szSum !== pcs) {
      issues.push(`Baris #${r.no}: jumlah size (${szSum}) != kolom PCS (${pcs})`);
    }
  }
  const sumMeter = Math.round(rows.reduce((s, r) => s + Number(r?.roll_m || 0), 0) * 100) / 100;
  const sumPcs = rows.reduce((s, r) => {
    const szSum = Object.values(r?.sizes || {}).reduce((a, q) => a + Number(q || 0), 0);
    return s + (szSum > 0 ? szSum : Number(r?.pcs || 0));
  }, 0);
  if (Number(totMeter || 0) > 0 && sumMeter > 0 && Math.abs(sumMeter - Number(totMeter)) >= 0.5) {
    issues.push(`Total Meter baris (${sumMeter}m) != TOT tertulis (${totMeter}m)`);
  }
  if (Number(totPcs || 0) > 0 && sumPcs > 0 && sumPcs !== Number(totPcs)) {
    issues.push(`Total PCS baris (${sumPcs}) != TOT tertulis (${totPcs})`);
  }
  return { ok: issues.length === 0, issues, sumMeter, sumPcs };
}

// ── 1. 📸 FOTO NOTA ROLL SUPPLIER, BAHAN PENDUKUNG & CEKLIST POTONG (4-LAYER SMART VISION AI) ──
async function handlePhotoMessage(msg, opts = {}) {
  const chatId = msg.chat?.id;
  if (!chatId || !isAuthorized(chatId)) return;

  if (!cfg.geminiApiKey) {
    await sendMsg(chatId, `📸 Untuk membaca <b>Foto Nota Roll</b> otomatis, pastikan <code>geminiApiKey</code> sudah diisi di <code>telegram-bot-config.json</code>.`);
    return;
  }

  // Mendukung foto biasa (msg.photo) DAN foto HD tanpa kompresi yang dikirim sebagai File/Dokumen (msg.document image/*)
  const photos = Array.isArray(msg.photo) ? msg.photo : [];
  const docImg = msg.document && /^image\//i.test(String(msg.document.mime_type || "")) ? msg.document : null;
  if (photos.length === 0 && !docImg) return;
  const targetFileId = docImg ? docImg.file_id : photos[photos.length - 1].file_id;
  const targetMime = docImg?.mime_type || "image/jpeg";
  const prevBeli = beliSessions.get(chatId);
  if (!opts.isRescan) {
    lastPhotoByChat.set(chatId, {
      msg,
      hadActiveBeli: Boolean(prevBeli),
      prevRollsSnapshot: prevBeli ? [...prevBeli.rolls] : [],
      prevWarningsSnapshot: prevBeli?.rollWarnings ? { ...prevBeli.rollWarnings } : {},
    });
  }
  const waitMsg = await sendMsg(
    chatId,
    opts.isRescan
      ? "🔄 <i>Memindai ulang (Generate Ulang) foto dengan Gemini 3.8 Vision AI...</i>"
      : "📸 <i>Membaca foto dokumen dengan Gemini 3.8 Vision AI + Verifikasi Matematis...</i>"
  );
  const waitId = waitMsg?.result?.message_id;

  try {
    const fileInfo = await tgCall("getFile", { file_id: targetFileId });
    const filePath = fileInfo?.result?.file_path;
    if (!filePath) throw new Error("Gagal mengambil file foto dari Telegram");
    const imgRes = await fetchWithRetry(`https://api.telegram.org/file/bot${cfg.botToken}/${filePath}`);
    const imgBase64 = Buffer.from(await imgRes.arrayBuffer()).toString("base64");

    const [master, supRes, bahanRes, queueRes] = await Promise.all([
      fetchMasterData(),
      apiFetch("/api/supplier").catch(() => []),
      apiFetch("/api/item-pendukung").catch(() => []),
      apiFetch("/api/nota-potong-queue").catch(() => ({})),
    ]);
    const suppliers = Array.isArray(supRes) ? supRes : [];
    const bahanList = Array.isArray(bahanRes) ? bahanRes : [];
    const queueItems = Array.isArray(queueRes?.queue) ? queueRes.queue : Array.isArray(queueRes?.items) ? queueRes.items : [];
    const activeBeli = beliSessions.get(chatId);

    const ctx = {
      suppliers: suppliers.map((s) => ({ id: s.id, nama: s.nama_supplier })),
      kains: master.allKain.map((k) => ({ id: k.id, nama: k.nama_kain, warna: k.warna, harga: k.harga_beli })),
      tukang_potong: master.tukangList.map((t) => ({ id: t.id, kode: t.kode, nama: t.nama })),
      models: master.kategoriList.map((c) => c.nama),
      vendors_cmt: master.vendorList.map((v) => v.nama),
      antrean_ceklist_tercetak: queueItems.slice(0, 25).map((q) => ({
        poNum: q.poNum,
        noPo: q.code || q.noPo || formatPoNo(q.poNum),
        tukang: q.tukangNama,
        kain: q.kainNama,
        model: q.modelNama,
        cmt: q.cmtNama || "",
      })),
      bahan_pendukung: bahanList.slice(0, 60).map((b) => ({ id: b.id, nama: b.nama, kategori: b.kategori, satuan: b.satuan, harga: b.harga_beli })),
      sedang_input_kain: Boolean(activeBeli),
      caption: msg.caption || "",
    };

    const prompt =
      `Baca foto dokumen konveksi ini dengan sangat teliti (perhatikan jika foto miring/terputar 90 derajat, baca dalam orientasi tegak yang benar!).\n` +
      `Tentukan jenis dokumen ("doc_type"):\n` +
      `1. "ceklist_potong": lembar CEKLIST POTONG / NOTA KAIN & SPK POTONG yang berisi Nomor PO Potong (misal SJ-0518 / PO-POT-0518), Tukang Potong, Kain, Model, CMT, kolom ROLL/TIKEL/PCS, dan tabel ukuran (XS, S, M, L, XL, XXL, 3XL, 4L, 5L atau 28-36) beserta angka pcs hasil potongan tulisan tangan.\n` +
      `2. "kain_roll": nota pembelian / packing list roll kain dari supplier.\n` +
      `3. "bahan_pendukung": nota pembelian aksesoris/bahan pendukung (resleting, kancing, benang, plastik, hangtag).\n` +
      `PENTING: Deteksi "doc_type" murni berdasarkan isi foto! Jika foto adalah lembar NOTA KAIN & SPK POTONG / CEKLIST POTONG, WAJIB gunakan "ceklist_potong" walaupun sedang_input_kain=true.\n` +
      `Cocokkan dengan daftar master:\n${JSON.stringify(ctx)}\n` +
      `Kembalikan HANYA JSON valid:\n` +
      `{\n` +
      `  "doc_type": "ceklist_potong" | "kain_roll" | "bahan_pendukung",\n` +
      `  "supplier_id": number | null,\n` +
      `  "supplier_nama": string | null,\n` +
      `  "kain_id": number | null,\n` +
      `  "nama_kain": string | null,\n` +
      `  "harga_meter": number | null,\n` +
      `  "harga_satuan": number | null,\n` +
      `  "tanggal_nota": "YYYY-MM-DD" | null,\n` +
      `  "supplier_nama_nota": string | null,\n` +
      `  "grand_total_nota": number | null,\n` +
      `  "status_pembayaran_nota": "Lunas" | "Tempo" | null,\n` +
      `  "metode_pembayaran_nota": "Transfer Bank" | "Tunai" | "Tempo" | null,\n` +
      `  "satuan": "Meter" | "Yds",\n` +
      `  "kain_items": [{ "nama_kain": string, "warna": string, "harga_satuan": number, "rolls": number[] }],\n` +
      `  "total_roll_nota": number | null,\n` +
      `  "total_qty_nota": number | null,\n` +
      `  "column_subtotals": [{ "from_no": number, "to_no": number, "subtotal": number }],\n` +
      `  "roll_pairs": [{ "no": number, "val": number }],\n` +
      `  "rolls": number[],\n` +
      `  "uncertain_rolls": [{ "index": number, "value": number, "reason": string }],\n` +
      `  "bahan_items": [{ "item_id": number | null, "nama": string, "kategori": string, "satuan": string, "qty": number, "harga_satuan": number }],\n` +
      `  "po_num": number | null,\n` +
      `  "tanggal_potong": string | null,\n` +
      `  "tukang_id": number | null,\n` +
      `  "tukang_nama": string | null,\n` +
      `  "model_nama": string | null,\n` +
      `  "cmt_nama": string | null,\n` +
      `  "meter_kain": number | null,\n` +
      `  "rolls_used": number[],\n` +
      `  "ikat_rows": [{ "no": number, "roll_m": number, "tikel": number, "pcs": number, "sizes": { [sizeName: string]: number } }],\n` +
      `  "tot_meter_tertulis": number | null,\n` +
      `  "tot_pcs_tertulis": number | null,\n` +
      `  "size_breakdown": [{ "size": string, "jumlah": number }],\n` +
      `  "uncertain_sizes": [{ "size": string, "reason": string }],\n` +
      `  "ringkasan": string\n` +
      `}\n` +
      `ATURAN KHUSUS CEKLIST POTONG ("ceklist_potong"):\n` +
      `- Baca Nomor PO (ambil angkanya saja ke "po_num", misal "SJ-0518" atau "PO-POT-0518" -> 518) dan cocokkan dengan antrean_ceklist_tercetak jika ada.\n` +
      `- Baca SETIAP BARIS tabel yang terisi (NO 1..N) ke "ikat_rows": nomor baris ("no"), panjang roll ("roll_m"), jumlah tikel/lapisan ("tikel"), total pcs baris ("pcs"), dan rincian size pada baris itu ("sizes", HANYA kolom size yang benar-benar ada tulisannya — JANGAN isi kolom kosong!). Pastikan jumlah angka di "sizes" tiap baris cocok dengan kolom "pcs" baris tersebut!\n` +
      `- Masukkan semua angka meteran roll dari baris 1..N ke "rolls_used" (JANGAN masukkan baris TOT ke rolls_used).\n` +
      `- Masukkan total per size dari baris TOT (atau penjumlahan vertikal tiap kolom size yang terisi) ke "size_breakdown". HANYA kolom size yang benar-benar ada angka tulisannya — JANGAN mengkopi angka ke kolom size kosong!\n` +
      `- Jika baris "TOT" di bagian bawah tabel diisi angka total pcs (contoh: 735), masukkan ke "tot_pcs_tertulis". Jika ada total meter tertulis, masukkan ke "tot_meter_tertulis" (jangan tertukar antara total pcs 735 dengan total meter!).\n` +
      `- Baca semua baris ukuran yang ada angka pcs-nya ke "size_breakdown" (contoh: [{"size":"S","jumlah":80},{"size":"M","jumlah":120}]). Abaikan baris size yang kosong/0.\n` +
      `- Jika ada tulisan tangan jumlah pcs pada size tertentu yang buram/dicoret/ragu, masukkan ke "uncertain_sizes".\n` +
      `ATURAN WAJIB PACKING LIST & NOTA TULISAN TANGAN:\n` +
      `- Jika tabel memiliki beberapa kolom berdampingan (misal No 1-15, 16-30, 31-45, 46-60 atau 5 kolom tulisan tangan), baca SEMUA kolom yang TERISI angka Yds/Meter saja.\n` +
      `- SANGAT PENTING: Jika tabel memiliki kolom nomor urut (No. 1, 2, 3, ..., 45), WAJIB isi "roll_pairs" berpasangan persis per nomor baris: [{"no":1,"val":80},{"no":2,"val":82},...,{"no":22,"val":137},{"no":23,"val":139}] agar baris yang angkanya berulang sama persis (misal 137 empat kali berturut-turut) TIDAK PERNAH terlewat atau tergeser!\n` +
      `- Jika ada baris subtotal per kolom ("Ttl" di bawah tiap kolom, misal Kolom 1 No 1-15 = 1.540, Kolom 2 No 16-30 = 2.043, Kolom 3 No 31-45 = 2.202), WAJIB isi "column_subtotals" dan pastikan penjumlahan setiap kolom 100% cocok dengan subtotal kolom dan Total Qty!\n` +
      `- Jika baris No 46-60 (atau baris lain) kolom Yds/Meter-nya KOSONG, JANGAN masukkan nomor baris (46, 47, 48...) ke array "rolls" maupun "roll_pairs"! Hanya ambil baris yang benar-benar ada angka panjang Yds/Meter-nya.\n` +
      `- Jika ada angka yang dicoret/diganti, ambil angka revisinya dan tandai di "uncertain_rolls".\n` +
      `- SANGAT PENTING UNTUK AKURASI: Setiap roll yang tulisannya buram, tulisan tangan kurang jelas, terpotong, dilingkari, dicoret, atau meragukan (misal ragu antara 60/66 atau 92/82), WAJIB masukkan ke array "uncertain_rolls" dengan "index" (urutan 1-based di array rolls), "value", dan "reason" singkat bahasa Indonesia (misal "tulisan tangan buram", "angka dilingkari/dicoret").\n` +
      `- Ambil HANYA kolom panjang roll (Yds / Meter / Panjang), JANGAN ambil nomor urut, Lot, Grade, atau baris Ttl/Subtotal/Total Qty.\n` +
      `- Ubah koma desimal jadi titik (misal 130,80 -> 130.8). Isi total_roll_nota dari angka jumlah roll yang tercetak/tertulis di nota (misal "56 roll") dan total_qty_nota dari total Yds/Meter di nota untuk cross-check akurasi.\n` +
      `- WAJIB UNTUK NOTA PENJUALAN KAIN (seperti nota toko kain / invoice supplier): baca nama supplier di kop nota ke "supplier_nama_nota" (JANGAN paksa cocokkan ke supplier lain jika beda!), tanggal nota ke "tanggal_nota" (YYYY-MM-DD), harga per yard/meter ke "harga_satuan", grand total rupiah ke "grand_total_nota", serta jika ada tulisan LUNAS / TRANSFER / Sisa Bayar Rp 0 set "status_pembayaran_nota":"Lunas" & "metode_pembayaran_nota":"Transfer Bank" (atau "Tunai"). Jika nota memiliki beberapa baris warna/kain (misal "RAYON TWILL / WINE [100.5]", "RAYON TWILL / BLACK [126.9] [105.8]"), WAJIB isi "kain_items" per warna dengan daftar panjang tiap roll-nya!`;

    let { parsed, model: usedModel } = await callGeminiJson(
      [
        { text: prompt },
        { inline_data: { mime_type: targetMime, data: imgBase64 } },
      ],
      45000,
      GEMINI_VISION_MODELS
    );

    const extractRollsFromParsed = (p) => {
      if (Array.isArray(p?.roll_pairs) && p.roll_pairs.length > 0) {
        const cleaned = p.roll_pairs
          .map((x) => ({ no: Number(x?.no || 0), val: Math.round(Number(x?.val || 0) * 100) / 100 }))
          .filter((x) => Number.isFinite(x.val) && x.val > 0 && x.val <= 2000)
          .sort((a, b) => (a.no || 9999) - (b.no || 9999));
        if (cleaned.length > 0) return cleaned.map((x) => x.val);
      }
      return (Array.isArray(p?.rolls) ? p.rolls : [])
        .map((n) => Math.round(Number(n) * 100) / 100)
        .filter((n) => Number.isFinite(n) && n > 0 && n <= 2000);
    };

    // 1) Jika foto terdeteksi sebagai LEMBAR CEKLIST POTONG -> Otomatis susun DRAFT SPK POTONG (Sinkron Antrean Cetak!)
    const rawSizes = Array.isArray(parsed.size_breakdown)
      ? parsed.size_breakdown
          .map((x) => ({ size: String(x?.size || "").trim().toUpperCase(), jumlah: Math.round(Number(x?.jumlah || 0)) }))
          .filter((x) => x.size && x.jumlah > 0)
      : [];
    const isCeklistDoc =
      parsed.doc_type === "ceklist_potong" ||
      rawSizes.length > 0 ||
      /ceklist|spk potong|po-pot/i.test(String(parsed.ringkasan || ""));
    if (isCeklistDoc) {
      beliSessions.delete(chatId); // Tutup sesi input beli kain lama jika belum dibatalkan
      const poNum = Number(parsed.po_num || 0) || null;
      const qHit = poNum ? queueItems.find((q) => Number(q.poNum) === poNum) : null;

      // Prioritaskan data akurat dari antrean cetak (nota-potong-queue) bila nomor PO cocok!
      const tukang =
        master.tukangList.find((t) => Number(t.id) === Number(parsed.tukang_id)) ||
        (qHit?.tukangNama
          ? master.tukangList.find((t) => String(qHit.tukangNama).toLowerCase().includes(String(t.nama || "").toLowerCase()))
          : null) ||
        (parsed.tukang_nama
          ? master.tukangList.find((t) => String(t.nama || "").toLowerCase().includes(String(parsed.tukang_nama).toLowerCase()))
          : null) ||
        master.tukangList[0];

      const kain =
        master.allKain.find((k) => Number(k.id) === Number(parsed.kain_id)) ||
        (qHit?.kainNama
          ? master.allKain.find((k) => String(k.nama_kain || "").toLowerCase() === String(qHit.kainNama).toLowerCase())
          : null) ||
        (parsed.nama_kain
          ? master.allKain.find((k) => String(k.nama_kain || "").toLowerCase().includes(String(parsed.nama_kain).toLowerCase()))
          : null);

      const modelNama = qHit?.modelNama || parsed.model_nama || "";
      const specs = getKategoriTechSpecs(master.kategoriList, modelNama);
      const sizeWarnings = {};
      for (const u of Array.isArray(parsed.uncertain_sizes) ? parsed.uncertain_sizes : []) {
        const sz = String(u?.size || "").trim().toUpperCase();
        if (sz) sizeWarnings[sz] = String(u.reason || "Tulisan tangan kurang jelas").slice(0, 60);
      }

      const normalizeIkatRows = (arr) =>
        (Array.isArray(arr) ? arr : [])
          .map((r, i) => ({
            no: Number(r?.no || i + 1),
            roll_m: Math.round(Number(r?.roll_m || 0) * 100) / 100,
            tikel: Number(r?.tikel || 0),
            pcs: Math.round(Number(r?.pcs || 0)),
            sizes:
              r?.sizes && typeof r.sizes === "object"
                ? Object.fromEntries(
                    Object.entries(r.sizes)
                      .map(([k, v]) => [String(k).trim().toUpperCase(), Math.round(Number(v || 0))])
                      .filter(([k, v]) => k && v > 0)
                  )
                : {},
          }))
          .filter((r) => r.roll_m > 0 || r.pcs > 0 || r.tikel > 0);

      let ikatRows = normalizeIkatRows(parsed.ikat_rows);

      // Lapis 3 & 4 untuk Ceklist SPK Potong: audit matematis horizontal (per baris) & vertikal (TOT), lalu self-correct jika ada selisih!
      const cekAudit1 = auditCeklistIkatRows(ikatRows, parsed.tot_meter_tertulis, parsed.tot_pcs_tertulis);
      if (ikatRows.length > 0 && !cekAudit1.ok) {
        try {
          await editMsg(chatId, waitId, `🔍 <i>Menemukan kejanggalan matematis pada tabel Ceklist (${escHtml(cekAudit1.issues[0])}), AI sedang memverifikasi ulang baris demi baris...</i>`);
          const recheckSpkPrompt =
            `VERIFIKASI ULANG TABEL CEKLIST POTONG! Ditemukan selisih matematis pada bacaan awalmu:\n` +
            cekAudit1.issues.map((x) => `- ${x}`).join("\n") +
            `\nBacaan awalmu: ${JSON.stringify(ikatRows)}\n` +
            `Periksa kembali foto Ceklist Potong baris demi baris (NO 1..N). Pastikan tiap baris: sum(sizes) == pcs, dan total vertikal == baris TOT. JANGAN mengisi kolom size yang kosong!\n` +
            `Kembalikan JSON perbaikan: { "ikat_rows": [{ "no": number, "roll_m": number, "tikel": number, "pcs": number, "sizes": { [sizeName: string]: number } }], "uncertain_sizes": [{ "size": string, "reason": string }] }`;
          const recheckSpk = await callGeminiJson(
            [{ text: recheckSpkPrompt }, { inline_data: { mime_type: targetMime, data: imgBase64 } }],
            45000,
            GEMINI_VISION_MODELS
          );
          const fixedRows = normalizeIkatRows(recheckSpk.parsed?.ikat_rows);
          const cekAudit2 = auditCeklistIkatRows(fixedRows, parsed.tot_meter_tertulis, parsed.tot_pcs_tertulis);
          if (fixedRows.length > 0 && cekAudit2.issues.length <= cekAudit1.issues.length) {
            ikatRows = fixedRows;
            usedModel = `${recheckSpk.model} (2× Verified)`;
            for (const u of Array.isArray(recheckSpk.parsed?.uncertain_sizes) ? recheckSpk.parsed.uncertain_sizes : []) {
              const sz = String(u?.size || "").trim().toUpperCase();
              if (sz) sizeWarnings[sz] = String(u.reason || "Perlu dicek ulang").slice(0, 60);
            }
          }
        } catch {}
      }

      // Jika ikatRows punya rincian size per baris, gunakan penjumlahan vertikal yang 100% konsisten dengan baris (anti kolom kosong ikut terisi!)
      let finalSizes = rawSizes;
      if (ikatRows.length > 0) {
        const sumMap = new Map();
        for (const r of ikatRows) {
          for (const [sz, qty] of Object.entries(r.sizes || {})) {
            sumMap.set(sz, (sumMap.get(sz) || 0) + Number(qty || 0));
          }
        }
        if (sumMap.size > 0) {
          finalSizes = [...sumMap.entries()].map(([size, jumlah]) => ({ size, jumlah }));
        }
      }

      const rawRollsUsed = (
        Array.isArray(parsed.rolls_used) && parsed.rolls_used.length > 0
          ? parsed.rolls_used
          : ikatRows.map((r) => r.roll_m)
      )
        .map((n) => Math.round(Number(n) * 100) / 100)
        .filter((n) => Number.isFinite(n) && n > 0 && n <= 2000);
      const rollsUsed = matchAvailableRollsForKain(kain, rawRollsUsed);
      const sumRollMeter = Math.round(rollsUsed.reduce((s, r) => s + Number(r.meter || 0), 0) * 100) / 100;

      const parsedTgl = /^\d{4}-\d{2}-\d{2}$/.test(String(parsed.tanggal_potong || "").trim())
        ? String(parsed.tanggal_potong).trim()
        : getJakartaDateStr();

      const dst = {
        tanggal: parsedTgl,
        target_selesai: null,
        supir_id: null,
        supir_nama: "",
        custom_po_number: poNum,
        fromQueue: Boolean(qHit),
        fromPhoto: true,
        tukang_potong_id: tukang?.id || null,
        tukang_nama: tukang ? `${tukang.nama}${tukang.kode ? ` [${tukang.kode}]` : ""}` : qHit?.tukangNama || parsed.tukang_nama || "",
        kain_obj: kain || null,
        nama_barang: kain?.nama_kain || qHit?.kainNama || parsed.nama_kain || "",
        model: modelNama,
        cmt_nama: qHit?.cmtNama || parsed.cmt_nama || "",
        meter_kain: sumRollMeter > 0 ? sumRollMeter : Number(parsed.meter_kain || 0) || 0,
        rollsUsed,
        ikatRows,
        sizeBreakdown: finalSizes,
        sizeWarnings,
        ...specs,
        awaitingText: null,
        master,
      };
      const totMeterTertulis = Number(parsed.tot_meter_tertulis || 0);
      const totPcsTertulis = Number(parsed.tot_pcs_tertulis || 0);
      const sumSizePcs = finalSizes.reduce((s, x) => s + Number(x.jumlah || 0), 0);
      let totCheckLine = "";
      if (totMeterTertulis > 0 || totPcsTertulis > 0) {
        const mOk = !totMeterTertulis || Math.abs(totMeterTertulis - (sumRollMeter || Number(parsed.meter_kain || 0))) < 0.5;
        const pOk = !totPcsTertulis || totPcsTertulis === sumSizePcs;
        totCheckLine =
          mOk && pOk
            ? `\n✅ <b>CROSS-CHECK BARIS TOT COCOK 100%!</b>`
            : `\n⚠️ <b>CEK SELISIH BARIS TOT:</b> Tertulis TOT ${totMeterTertulis ? `${totMeterTertulis}m` : "-"} / ${totPcsTertulis ? `${totPcsTertulis} pcs` : "-"}, terbaca ${sumRollMeter}m / ${sumSizePcs} pcs. Cek &amp; edit di preview!`;
      }

      spkDraftSessions.set(chatId, dst);
      await editMsg(
        chatId,
        waitId,
        `📸 <b>Foto Ceklist Potong Terbaca!</b> (Model: <code>${escHtml(usedModel)}</code>)` +
          (qHit ? `\n🔗 <i>Otomatis sinkron dengan antrean cetak <code>${escHtml(qHit.noPo || formatPoNo(poNum))}</code>!</i>` : "") +
          totCheckLine
      );
      await renderSpkDraftPreview(chatId, null, dst, "preview");
      return;
    }

    // 2) Jika foto terdeteksi sebagai NOTA BAHAN PENDUKUNG (Resleting, Kancing, Benang, Plastik, dll.)
    const bahanItems = Array.isArray(parsed.bahan_items)
      ? parsed.bahan_items.filter((x) => x && x.nama && Number(x.qty) > 0)
      : [];
    if (!activeBeli && parsed.doc_type === "bahan_pendukung" && bahanItems.length > 0) {
      const sup = suppliers.find((s) => Number(s.id) === Number(parsed.supplier_id));
      const totalRp = bahanItems.reduce((s, it) => s + Math.round(Number(it.qty || 0) * Number(it.harga_satuan || 0)), 0);
      const st = {
        supplier_id: sup?.id || null,
        supplier_nama: sup?.nama_supplier || parsed.supplier_nama || "-",
        items: bahanItems,
        totalRp,
      };
      bahanPhotoSessions.set(chatId, st);
      const lines = bahanItems.map((it, i) => {
        const badge = it.item_id ? "🔄 Restock" : "🆕 Baru";
        return `${i + 1}. <b>${escHtml(it.nama)}</b> (${badge})\n   └ +<b>${fmtNum(it.qty)} ${escHtml(it.satuan || "Pcs")}</b> × ${fmtRp(it.harga_satuan || 0)} = ${fmtRp(Math.round(Number(it.qty || 0) * Number(it.harga_satuan || 0)))}`;
      });
      await editMsg(
        chatId,
        waitId,
        `🧷 <b>PREVIEW SCAN NOTA BAHAN PENDUKUNG</b>\n` +
          `━━━━━━━━━━━━━━━━━━━━━━\n` +
          `• Supplier : <b>${escHtml(st.supplier_nama)}</b>\n` +
          `• Model AI : <code>${escHtml(usedModel)}</code>\n` +
          `━━━━━━━━━━━━━━━━━━━━━━\n` +
          lines.join("\n\n") +
          `\n━━━━━━━━━━━━━━━━━━━━━━\n` +
          `💰 <b>Estimasi Total: ${fmtRp(totalRp)}</b>\n\n` +
          `Setuju simpan ke Stok Bahan Pendukung di aplikasi?`,
        {
          inline_keyboard: [
            ...(isOwner(chatId) ? [[{ text: "✅ YA, SIMPAN KE STOK BAHAN", callback_data: "bahanphoto:commit" }]] : []),
            [
              { text: "🔄 Scan Ulang AI", callback_data: "photo:rescan" },
              { text: "❌ Batal", callback_data: "bahanphoto:cancel" },
            ],
          ],
        }
      );
      return;
    }

    let rolls = extractRollsFromParsed(parsed);
    const firstPassRolls = [...rolls];
    const dualDiffIndices = new Map(); // idx0 -> "Scan 1: X vs Scan 2: Y"

    // Lapis 3 & 4 untuk Packing List Roll: Column Subtotal Constraint Solver + Focused Re-Scan + Dual-Scan Diff!
    const preNotaRoll = Number(parsed.total_roll_nota || 0);
    const preNotaQty = Number(parsed.total_qty_nota || 0);
    const preSum = Math.round(rolls.reduce((s, v) => s + v, 0) * 100) / 100;
    const badCols = findMismatchedColumns(rolls, parsed.column_subtotals);
    const hasMismatch =
      rolls.length > 0 &&
      (badCols.length > 0 ||
        (preNotaRoll > 0 && rolls.length !== preNotaRoll) ||
        (preNotaQty > 0 && Math.abs(preSum - preNotaQty) >= 0.5));
    if (hasMismatch) {
      try {
        const colHint = badCols.length > 0
          ? `Kolom bermasalah: ` + badCols.map((c) => `#${c.fromNo}–#${c.toNo} (terbaca ${c.actual} vs Ttl ${c.expected}, selisih ${c.diff > 0 ? "+" : ""}${c.diff})`).join("; ")
          : `Total terbaca ${preSum} vs nota ${preNotaQty} (selisih ${Math.round((preSum - preNotaQty) * 100) / 100})`;
        await editMsg(chatId, waitId, `🔍 <i>Lapis 3 Verifikasi Matematis mendeteksi selisih (${escHtml(colHint)}). AI sedang mengoreksi ulang secara fokus...</i>`);
        const verifyPrompt =
          `VERIFIKASI ULANG PACKING LIST (FOKUS KOREKSI SELISIH)!\n` +
          `${colHint}\n` +
          `Bacaan awalmu: ${JSON.stringify(rolls.map((v, i) => ({ no: i + 1, val: v })))}.\n` +
          `Periksa kembali foto baris demi baris — KHUSUSNYA rentang nomor yang selisih, angka yang kena tanda centang pulpen (✓), dan baris angka kembar berulang — sampai jumlah tiap kolom 100% persis sama dengan subtotal Ttl dan Grand Total ${preNotaQty}!\n` +
          `Kembalikan JSON perbaikan: { "roll_pairs": [{ "no": number, "val": number }], "rolls": number[], "uncertain_rolls": [{ "index": number, "value": number, "reason": string }] }`;
        const recheck = await callGeminiJson(
          [{ text: verifyPrompt }, { inline_data: { mime_type: targetMime, data: imgBase64 } }],
          45000,
          GEMINI_VISION_MODELS
        );
        const fixedRolls = extractRollsFromParsed(recheck.parsed);
        const fixedSum = Math.round(fixedRolls.reduce((s, v) => s + v, 0) * 100) / 100;
        const oldDiff = preNotaQty > 0 ? Math.abs(preSum - preNotaQty) : 999999;
        const newDiff = preNotaQty > 0 ? Math.abs(fixedSum - preNotaQty) : 999999;
        if (fixedRolls.length > 0) {
          // Lapis 4: Catat setiap roll yang berbeda antara Scan 1 vs Scan 2 agar ditandai ⚠️ jika masih ada selisih
          const maxLen = Math.min(firstPassRolls.length, fixedRolls.length);
          for (let i = 0; i < maxLen; i++) {
            if (Math.abs(firstPassRolls[i] - fixedRolls[i]) >= 0.01) {
              dualDiffIndices.set(i, `Beda 2× scan (${firstPassRolls[i]} vs ${fixedRolls[i]}) — cek angka ini`);
            }
          }
          if (newDiff < oldDiff || (preNotaRoll > 0 && fixedRolls.length === preNotaRoll && rolls.length !== preNotaRoll)) {
            rolls = fixedRolls;
            if (Array.isArray(recheck.parsed?.uncertain_rolls)) parsed.uncertain_rolls = recheck.parsed.uncertain_rolls;
            usedModel = `${recheck.model} (2× Verified)`;
          }
        }
      } catch {}
    }

    if (rolls.length === 0) {
      await editMsg(chatId, waitId, `⚠️ Tidak ditemukan angka panjang roll yang jelas pada foto tersebut. Coba foto lebih dekat & terang.\n<i>${escHtml(parsed.ringkasan || "")}</i>`);
      return;
    }

    // Kumpulkan peringatan dari AI + deteksi otomatis angka anomali (terlalu kecil/besar dibanding median roll)
    const sortedVals = [...rolls].sort((a, b) => a - b);
    const medianVal = sortedVals[Math.floor(sortedVals.length / 2)] || 100;
    const rawUncertain = Array.isArray(parsed.uncertain_rolls) ? parsed.uncertain_rolls : [];
    const buildWarningsForOffset = (offset) => {
      const map = {};
      for (const u of rawUncertain) {
        const idx0 = Number(u?.index) - 1;
        if (Number.isInteger(idx0) && idx0 >= 0 && idx0 < rolls.length) {
          map[offset + idx0] = String(u.reason || "Angka kurang jelas / meragukan").slice(0, 60);
        }
      }
      // Jika setelah 2× scan masih ada selisih dengan total nota, tandai roll yang beda antar scan dengan ⚠️
      const finalSumForWarn = Math.round(rolls.reduce((s, v) => s + v, 0) * 100) / 100;
      const stillHasDiff = preNotaQty > 0 && Math.abs(finalSumForWarn - preNotaQty) >= 0.5;
      if (stillHasDiff) {
        for (const [idx0, msgDiff] of dualDiffIndices.entries()) {
          if (!map[offset + idx0]) map[offset + idx0] = msgDiff;
        }
      }
      rolls.forEach((v, i) => {
        if (!map[offset + i]) {
          if (v < 25 || (medianVal >= 60 && v < medianVal * 0.35)) {
            map[offset + i] = `Angka terlalu kecil (${v}m) — cek takut salah baca`;
          } else if (v > 300 || (medianVal <= 160 && v > medianVal * 2.2)) {
            map[offset + i] = `Angka terlalu besar (${v}m) — cek takut salah baca`;
          }
        }
      });
      return map;
    };

    const sumRolls = Math.round(rolls.reduce((s, v) => s + v, 0) * 100) / 100;
    const notaRoll = Number(parsed.total_roll_nota || 0);
    const notaQty = Number(parsed.total_qty_nota || 0);
    const satuanLbl = parsed.satuan === "Yds" ? "Yds" : "m";
    let checkLine = `\n🤖 Model: <code>${escHtml(usedModel)}</code> · Total dibaca: <b>${rolls.length} Roll (${fmtNum(sumRolls)} ${satuanLbl})</b>`;
    if (notaRoll > 0 || notaQty > 0) {
      const rollOk = !notaRoll || notaRoll === rolls.length;
      const qtyOk = !notaQty || Math.abs(notaQty - sumRolls) < 0.5;
      if (rollOk && qtyOk) {
        checkLine += `\n✅ <b>CROSS-CHECK NOTA COCOK 100%</b> (${notaRoll || rolls.length} Roll · ${fmtNum(notaQty || sumRolls)} ${satuanLbl})`;
      } else {
        checkLine += `\n⚠️ <b>CEK SELISIH OCR:</b> Di nota tertulis <b>${notaRoll || "?"} Roll / ${fmtNum(notaQty)} ${satuanLbl}</b>, terbaca <b>${rolls.length} Roll / ${fmtNum(sumRolls)} ${satuanLbl}</b>. Harap periksa ulang di preview!`;
      }
    }

    if (activeBeli) {
      const offset = activeBeli.rolls.length;
      const newWarnings = buildWarningsForOffset(offset);
      activeBeli.rolls.push(...rolls);
      activeBeli.fromPhoto = true;
      activeBeli.rollWarnings = { ...(activeBeli.rollWarnings || {}), ...newWarnings };
      if (notaRoll > 0) activeBeli.notaTargetRolls = (Number(activeBeli.notaTargetRolls || 0) || offset) + notaRoll;
      if (notaQty > 0) activeBeli.notaTargetQty = Math.round(((Number(activeBeli.notaTargetQty || 0) || 0) + notaQty) * 100) / 100;
      activeBeli.awaitingText = null;
      await editMsg(chatId, waitId, `📸 Berhasil membaca <b>+${rolls.length} Roll</b> dari foto nota!${checkLine}`);
      await renderBeliPreview(chatId, null, activeBeli, "preview");
      return;
    }

    // Cocokkan supplier dari nota secara akurat (JANGAN asal jatuh ke suppliers[0] jika nama supplier di nota berbeda!)
    const rawSupNota = String(parsed.supplier_nama_nota || parsed.supplier_nama || "").trim();
    const matchedSup =
      (parsed.supplier_id ? suppliers.find((s) => Number(s.id) === Number(parsed.supplier_id)) : null) ||
      (rawSupNota
        ? suppliers.find(
            (s) =>
              String(s.nama_supplier || "").toLowerCase() === rawSupNota.toLowerCase() ||
              String(s.nama_supplier || "").toLowerCase().includes(rawSupNota.toLowerCase()) ||
              rawSupNota.toLowerCase().includes(String(s.nama_supplier || "").toLowerCase())
          )
        : null);

    // Bangun multi-item kain per warna jika nota memuat beberapa baris warna/item
    const parsedMultiItems = Array.isArray(parsed.kain_items)
      ? parsed.kain_items
          .map((it) => {
            const itRolls = (Array.isArray(it?.rolls) ? it.rolls : [])
              .map((n) => Math.round(Number(n) * 100) / 100)
              .filter((n) => Number.isFinite(n) && n > 0 && n <= 2000);
            return {
              nama_kain: String(it?.nama_kain || parsed.nama_kain || "").trim().toUpperCase(),
              warna: String(it?.warna || "-").trim().toUpperCase(),
              harga_satuan: Number(it?.harga_satuan || parsed.harga_satuan || parsed.harga_meter || 0),
              rolls: itRolls,
            };
          })
          .filter((it) => it.nama_kain && it.rolls.length > 0)
      : [];

    const kain = master.allKain.find((k) => Number(k.id) === Number(parsed.kain_id));
    const detectedHarga =
      Number(parsed.harga_satuan || parsed.harga_meter || 0) ||
      Number(parsedMultiItems[0]?.harga_satuan || 0) ||
      Number(kain?.harga_beli || 0);
    const detectedDate = /^\d{4}-\d{2}-\d{2}$/.test(String(parsed.tanggal_nota || ""))
      ? String(parsed.tanggal_nota)
      : getJakartaDateStr();
    const isLunasNota = String(parsed.status_pembayaran_nota || "").toLowerCase() === "lunas";
    const detectedMetode =
      parsed.metode_pembayaran_nota === "Transfer Bank" || parsed.metode_pembayaran_nota === "Tunai"
        ? parsed.metode_pembayaran_nota
        : isLunasNota
          ? "Transfer Bank"
          : "Tempo";
    const isYardNota = String(parsed.satuan || "").toLowerCase().startsWith("y");

    const bst = {
      step: "preview",
      tanggal: detectedDate,
      supplier_id: matchedSup?.id || null,
      supplier_nama: matchedSup?.nama_supplier || rawSupNota || "",
      nama_kain: kain?.nama_kain || parsedMultiItems[0]?.nama_kain || String(parsed.nama_kain || "").trim().toUpperCase() || "",
      warna: kain?.warna || parsedMultiItems[0]?.warna || "-",
      harga_meter: detectedHarga,
      convertYardToMeter: isYardNota,
      metode_pembayaran: detectedMetode,
      status: "Diterima",
      rolls,
      multiItems: parsedMultiItems.length > 1 ? parsedMultiItems : [],
      notaGrandTotal: Number(parsed.grand_total_nota || 0),
      fromPhoto: true,
      rollWarnings: buildWarningsForOffset(0),
      notaTargetRolls: notaRoll || 0,
      notaTargetQty: notaQty || 0,
      catatan: `Scan Foto Nota Telegram (${rolls.length} Roll${rawSupNota ? ` · ${rawSupNota}` : ""})`,
      suppliers,
      kains: master.allKain,
      awaitingText: null,
    };
    beliSessions.set(chatId, bst);
    await editMsg(chatId, waitId, `📸 <b>Berhasil membaca ${rolls.length} Roll dari Foto Nota!</b>${checkLine}\n\nPeriksa detail sebelum simpan:`);
    await renderBeliPreview(chatId, null, bst, "preview");
  } catch (e) {
    await editMsg(chatId, waitId, `❌ Gagal membaca foto nota: <code>${escHtml(e.message)}</code>`);
  }
}

// ── 2. ✅ ACC / TOLAK LAPORAN PROGRES CMT & WASHING (/acc) ──
async function sendAccPendingList(chatId, messageId = null) {
  let msgId = messageId;
  if (!msgId) {
    const m = await sendMsg(chatId, "⏳ Memuat laporan progres CMT & Washing yang menunggu ACC...");
    msgId = m?.result?.message_id;
  }
  try {
    const res = await apiFetch(`/api/cmt-progres?status=Menunggu&_fresh=1&_t=${Date.now()}`);
    const list = Array.isArray(res) ? res : [];
    if (list.length === 0) {
      const txt = "🟢 <b>Tidak ada laporan progres CMT / Washing yang menunggu ACC saat ini.</b>";
      const kb = { inline_keyboard: [[{ text: "🔄 Refresh", callback_data: "cmd:acc" }, { text: "📋 Menu Utama", callback_data: "cmd:menu" }]] };
      if (msgId) await editMsg(chatId, msgId, txt, kb);
      else await sendMsg(chatId, txt, kb);
      return;
    }

    const lines = list.slice(0, 8).map((r, i) => {
      const sz = (r.items || []).map((x) => `${x.size}:${x.jumlah}`).join(" · ");
      return (
        `${i + 1}. <b>${escHtml(r.vendor_nama)}</b> [${escHtml(r.tahap_nama || r.vendor_tipe || "CMT")}]\n` +
        `   ├ PO: <code>${escHtml(r.noPo)}</code> · ${escHtml(r.model)} · <b>${fmtNum(r.totalJumlah)} pcs</b>\n` +
        `   └ Size: <i>${escHtml(sz || "-")}</i>`
      );
    });

    const kbRows = list.slice(0, 6).map((r) => [
      { text: `✅ ACC #${r.id} (${r.noPo} · ${r.totalJumlah}pcs)`, callback_data: `acc:ask:terima:${r.id}` },
      { text: `❌ Tolak`, callback_data: `acc:ask:tolak:${r.id}` },
    ]);
    kbRows.push([{ text: "🔄 Refresh", callback_data: "cmd:acc" }, { text: "📋 Menu Utama", callback_data: "cmd:menu" }]);

    const text =
      `✅ <b>LAPORAN MENUNGGU ACC (${list.length})</b>\n` +
      `━━━━━━━━━━━━━━━━━━━━━━\n` +
      lines.join("\n\n") +
      `\n\nKlik tombol untuk ACC atau Tolak (dengan konfirmasi):`;

    if (msgId) await editMsg(chatId, msgId, text, { inline_keyboard: kbRows });
    else await sendMsg(chatId, text, { inline_keyboard: kbRows });
  } catch (e) {
    const err = `❌ Gagal memuat laporan ACC: <code>${escHtml(e.message)}</code>`;
    if (msgId) await editMsg(chatId, msgId, err);
    else await sendMsg(chatId, err);
  }
}

async function executeAccLaporan(chatId, messageId, action, laporanId) {
  await editMsg(chatId, messageId, `⏳ Memproses ${action === "terima" ? "ACC" : "Penolakan"} laporan #${laporanId}...`);
  try {
    await apiFetch("/api/cmt-progres", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: Number(laporanId), action }),
    });
    apiCache.delete("/api/po-produksi");
    apiCache.delete("/api/cmt-progres");
    await editMsg(
      chatId,
      messageId,
      `${action === "terima" ? "✅ <b>Laporan berhasil di-ACC!</b>" : "❌ <b>Laporan berhasil ditolak!</b>"}\nProgres di aplikasi web &amp; Portal Vendor otomatis terbarui real-time.`,
      { inline_keyboard: [[{ text: "✅ Cek Laporan Lain", callback_data: "cmd:acc" }, { text: "📋 Menu Utama", callback_data: "cmd:menu" }]] }
    );
  } catch (e) {
    await editMsg(chatId, messageId, `❌ Gagal memproses laporan: <code>${escHtml(e.message)}</code>`);
  }
}

// ── 3. 🎨 PEMBAGIAN WARNA WASHING LANGSUNG DARI TELEGRAM (/washing) ──
async function sendWashingList(chatId, messageId = null) {
  let msgId = messageId;
  if (!msgId) {
    const m = await sendMsg(chatId, "⏳ Memuat antrean barang masuk Washing...");
    msgId = m?.result?.message_id;
  }
  try {
    const [tfRes, katRes] = await Promise.all([
      apiFetch(`/api/produksi-transfer?ke=washing&_fresh=1&_t=${Date.now()}`),
      apiFetch("/api/kategori").catch(() => []),
    ]);
    const list = (Array.isArray(tfRes) ? tfRes : []).filter(
      (t) => !["Selesai", "Ditolak", "Ditarik Penuh"].includes(String(t.status || ""))
    );
    if (list.length === 0) {
      const txt = "🟢 <b>Tidak ada kiriman Washing aktif saat ini.</b>";
      const kb = { inline_keyboard: [[{ text: "🔄 Refresh", callback_data: "cmd:washing" }, { text: "📋 Menu Utama", callback_data: "cmd:menu" }]] };
      if (msgId) await editMsg(chatId, msgId, txt, kb);
      else await sendMsg(chatId, txt, kb);
      return;
    }

    const lines = list.slice(0, 8).map((t, i) => {
      const warnaList = Array.isArray(t.washing_warna_breakdown) ? t.washing_warna_breakdown : [];
      const warnaStr = warnaList.length
        ? warnaList
            .map((w) => {
              const sb = w?.size_breakdown && typeof w.size_breakdown === "object"
                ? Object.entries(w.size_breakdown).filter(([, q]) => Number(q) > 0).map(([sz, q]) => `${sz}:${q}`).join(" ")
                : "";
              return `${w.warna}: ${w.jumlah}${sb ? ` (${sb})` : ""}`;
            })
            .join(", ")
        : "⚠️ Belum dibagi warna (Washing terkunci)";
      return (
        `${i + 1}. <code>${escHtml(t.noPo)}</code> · <b>${escHtml(t.vendor_nama)}</b>\n` +
        `   ├ ${escHtml(t.model)} · <b>${fmtNum(t.jumlah_kirim)} pcs</b> · Status: ${escHtml(t.status || "-")}\n` +
        `   └ Warna: <i>${escHtml(warnaStr)}</i>`
      );
    });

    const kbRows = list.slice(0, 8).map((t) => {
      const hasColor = Array.isArray(t.washing_warna_breakdown) && t.washing_warna_breakdown.length > 0;
      return [
        {
          text: `${hasColor ? "✏️ Ubah" : "🎨 Bagi"} Warna: ${t.noPo} (${t.jumlah_kirim} pcs)`,
          callback_data: `washpick:${t.id}`,
        },
      ];
    });
    kbRows.push([{ text: "🔄 Refresh", callback_data: "cmd:washing" }, { text: "📋 Menu Utama", callback_data: "cmd:menu" }]);

    const text =
      `🎨 <b>PEMBAGIAN WARNA WASHING (${list.length} Kiriman Aktif)</b>\n` +
      `━━━━━━━━━━━━━━━━━━━━━━\n` +
      lines.join("\n\n") +
      `\n\nPilih kiriman di bawah untuk membagi warna Washing secara real-time:`;

    if (msgId) await editMsg(chatId, msgId, text, { inline_keyboard: kbRows });
    else await sendMsg(chatId, text, { inline_keyboard: kbRows });
  } catch (e) {
    const err = `❌ Gagal memuat antrean Washing: <code>${escHtml(e.message)}</code>`;
    if (msgId) await editMsg(chatId, msgId, err);
    else await sendMsg(chatId, err);
  }
}

function parseColorBreakdownText(raw, defaultModel = "") {
  // Mendukung 2 format:
  // 1) Per-Size spesifik: "Abu Jazz: S 40 M 60 L 50, Dark Indigo: S 60 M 90 L 100"
  // 2) Total per Warna : "Snow Black 100, Dark Indigo 150, Light Blue 80"
  const parts = String(raw || "").split(/[,;\n]+/).map((s) => s.trim()).filter(Boolean);
  const out = [];
  for (const p of parts) {
    // Cek format per-size: "Nama Warna: S 40 M 60 L 50" (atau "Nama Warna: S=40 M=60")
    const colonIdx = p.indexOf(":");
    if (colonIdx > 0) {
      const warna = p.slice(0, colonIdx).trim();
      const rhs = p.slice(colonIdx + 1).trim();
      const sizePairs = [...rhs.matchAll(/([A-Za-z0-9/+-]{1,6})\s*[=:\s]\s*(\d+)/g)];
      if (warna && sizePairs.length > 0 && !/^\d+\s*(?:pcs)?$/i.test(rhs)) {
        const sb = {};
        let sum = 0;
        for (const sm of sizePairs) {
          const sz = sm[1].toUpperCase();
          const qty = Math.round(Number(sm[2]) || 0);
          if (sz && qty > 0) {
            sb[sz] = (sb[sz] || 0) + qty;
            sum += qty;
          }
        }
        if (sum > 0) {
          out.push({ warna, model: defaultModel, jumlah: sum, size_breakdown: sb, sumber: "manual" });
          continue;
        }
      }
    }
    const m = p.match(/^(.+?)[\s:=]+(\d+)\s*(?:pcs)?$/i);
    if (m) {
      const warna = m[1].trim();
      const jumlah = Math.round(Number(m[2]) || 0);
      if (warna && jumlah > 0) out.push({ warna, model: defaultModel, jumlah, sumber: "manual" });
    }
  }
  return out;
}

// ── 4. 🧾 CATAT PENGELUARAN OPERASIONAL (/keluar) ──
async function startOpexWizard(chatId, messageId = null) {
  opexSessions.set(chatId, {
    kategori: KATEGORI_OPEX[7],
    nominal: 0,
    keterangan: "",
    metode: "Transfer Bank",
    tanggal: getJakartaDateStr(),
    awaitingText: null,
  });
  const rows = KATEGORI_OPEX.map((k, idx) => [{ text: `🧾 ${k}`, callback_data: `opexcat:${idx}` }]);
  rows.push([{ text: "❌ Batal", callback_data: "opex:cancel" }]);
  const text = `🧾 <b>CATAT PENGELUARAN OPERASIONAL</b>\n<i>Langsung masuk ke Laporan Keuangan setelah konfirmasi.</i>\n\n<b>1/2 · Pilih Kategori Biaya:</b>`;
  if (messageId) await editMsg(chatId, messageId, text, { inline_keyboard: rows });
  else await sendMsg(chatId, text, { inline_keyboard: rows });
}

async function renderOpexPreview(chatId, messageId, ost, finalConfirm = false) {
  const text =
    `${finalConfirm ? "⚠️ <b>KONFIRMASI AKHIR — SIMPAN PENGELUARAN?</b>" : "📋 <b>PREVIEW PENGELUARAN OPERASIONAL</b>"}\n` +
    `━━━━━━━━━━━━━━━━━━━━━━\n` +
    `• <b>Tanggal</b>    : ${escHtml(ost.tanggal)}\n` +
    `• <b>Kategori</b>   : ${escHtml(ost.kategori)}\n` +
    `• <b>Nominal</b>    : <b>${fmtRp(ost.nominal)}</b>\n` +
    `• <b>Keterangan</b> : ${escHtml(ost.keterangan || ost.kategori)}\n` +
    `• <b>Metode</b>     : ${escHtml(ost.metode)}`;
  const kb = finalConfirm
    ? {
        inline_keyboard: [
          [{ text: "✅ YA, CATAT PENGELUARAN SEKARANG", callback_data: "opex:commit" }],
          [{ text: "⬅️ TIDAK (Kembali)", callback_data: "opex:preview" }],
        ],
      }
    : {
        inline_keyboard: [
          [{ text: "✅ SETUJU & LANJUT KONFIRMASI", callback_data: "opex:askconfirm" }],
          [{ text: `💳 ${ost.metode}`, callback_data: "opex:togglemetode" }, { text: "❌ Batal", callback_data: "opex:cancel" }],
        ],
      };
  if (messageId) await editMsg(chatId, messageId, text, kb);
  else await sendMsg(chatId, text, kb);
}

// ── 5. 💵 TERIMA PEMBAYARAN PIUTANG GROSIR (/terima) ──
async function startTerimaPiutang(chatId, messageId = null) {
  let msgId = messageId;
  if (!msgId) {
    const m = await sendMsg(chatId, "⏳ Memuat faktur piutang grosir yang belum lunas...");
    msgId = m?.result?.message_id;
  }
  try {
    const res = await apiFetch(`/api/piutang?_fresh=1&_t=${Date.now()}`);
    const grosir = (Array.isArray(res?.grosir) ? res.grosir : []).filter((p) => Number(p.sisa || 0) > 0);
    if (grosir.length === 0) {
      const txt = "🟢 <b>Semua faktur piutang pelanggan grosir sudah LUNAS!</b>";
      const kb = { inline_keyboard: [[{ text: "📋 Menu Utama", callback_data: "cmd:menu" }]] };
      if (msgId) await editMsg(chatId, msgId, txt, kb);
      else await sendMsg(chatId, txt, kb);
      return;
    }
    const lines = grosir.slice(0, 10).map(
      (g, i) => `${i + 1}. <code>${escHtml(g.no_faktur)}</code> · <b>${escHtml(g.pelanggan_nama)}</b>\n   └ Sisa: <b>${fmtRp(g.sisa)}</b> (JT: ${escHtml(g.jatuh_tempo || "-")})`
    );
    const kbRows = grosir.slice(0, 10).map((g) => [
      { text: `💵 ${g.pelanggan_nama} · ${fmtRp(g.sisa)}`, callback_data: `rcvpick:${g.id}` },
    ]);
    kbRows.push([{ text: "📋 Menu Utama", callback_data: "cmd:menu" }]);
    const text = `💵 <b>TERIMA PEMBAYARAN PIUTANG GROSIR</b>\n━━━━━━━━━━━━━━━━━━━━━━\n${lines.join("\n\n")}\n\nPilih faktur yang dibayar pelanggan:`;
    if (msgId) await editMsg(chatId, msgId, text, { inline_keyboard: kbRows });
    else await sendMsg(chatId, text, { inline_keyboard: kbRows });
  } catch (e) {
    const err = `❌ Gagal memuat piutang: <code>${escHtml(e.message)}</code>`;
    if (msgId) await editMsg(chatId, msgId, err);
    else await sendMsg(chatId, err);
  }
}

// ── 6. 🏷️ CETAK LABEL BARCODE KE PRINTER ZEBRA (/label) ──
async function startLabelZebra(chatId, messageId = null) {
  let msgId = messageId;
  if (!msgId) {
    const m = await sendMsg(chatId, "⏳ Memuat katalog Barang Jadi & status Printer Zebra...");
    msgId = m?.result?.message_id;
  }
  try {
    const [brgRes, bridge] = await Promise.all([apiFetch("/api/barang"), getBridgeStatus()]);
    const list = Array.isArray(brgRes) ? brgRes : [];
    const zebraName = bridge?.detectedZebra || "Belum terdeteksi";
    labelSessions.set(chatId, { list, barang: null, size: "", qty: 10, awaitingText: null });
    const kbRows = list.slice(0, 10).map((b) => [
      { text: `🏷️ ${b.nama_barang || b.nama} (Stok ${fmtNum(b.stok || 0)})`, callback_data: `lblbrg:${b.id}` },
    ]);
    kbRows.push([{ text: "❌ Batal", callback_data: "lbl:cancel" }]);
    const text =
      `🏷️ <b>CETAK LABEL BARCODE PRINTER ZEBRA</b>\n` +
      `Printer Zebra: ${bridge?.detectedZebra ? "🟢" : "🔴"} <b>${escHtml(zebraName)}</b>\n\n` +
      `<b>1/3 · Pilih Produk Barang Jadi:</b>`;
    if (msgId) await editMsg(chatId, msgId, text, { inline_keyboard: kbRows });
    else await sendMsg(chatId, text, { inline_keyboard: kbRows });
  } catch (e) {
    const err = `❌ Gagal memuat produk label: <code>${escHtml(e.message)}</code>`;
    if (msgId) await editMsg(chatId, msgId, err);
    else await sendMsg(chatId, err);
  }
}

// ── 7. 🔔 REAL-TIME SSE LISTENER (/api/events -> NOTIFIKASI INSTAN CMT & WASHING) ──
function startRealtimeEventWatcher() {
  if (cfg.allowedChatIds.length === 0) return;
  const connect = async () => {
    try {
      const res = await fetch(`${cfg.appUrl}/api/events`, {
        headers: { Accept: "text/event-stream" },
      });
      if (!res.ok || !res.body) throw new Error(`SSE HTTP ${res.status}`);
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buf = "";
      let currentEvent = "message";
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += decoder.decode(value, { stream: true });
        const lines = buf.split("\n");
        buf = lines.pop() || "";
        for (const rawLine of lines) {
          const line = rawLine.trim();
          if (line.startsWith("event:")) {
            currentEvent = line.slice(6).trim();
          } else if (line.startsWith("data:")) {
            const payloadStr = line.slice(5).trim();
            if (currentEvent === "dataChanged") {
              apiCache.clear();
            } else if (currentEvent === "progressReported") {
              try {
                const d = JSON.parse(payloadStr);
                for (const cid of cfg.allowedChatIds) {
                  await sendMsg(
                    cid,
                    `🔔 <b>LAPORAN PROGRES BARU!</b>\n• Vendor: <b>${escHtml(d.vendor_nama || "Vendor")}</b>\n• PO: <code>${escHtml(d.no_po || "-")}</code>\n• Jumlah: <b>${fmtNum(d.jumlah || 0)} pcs</b>\n\nMenunggu ACC Admin:`,
                    {
                      inline_keyboard: [
                        [
                          { text: `✅ ACC Laporan #${d.id}`, callback_data: `acc:ask:terima:${d.id}` },
                          { text: `❌ Tolak`, callback_data: `acc:ask:tolak:${d.id}` },
                        ],
                      ],
                    }
                  );
                }
              } catch {}
            } else if (currentEvent === "vendorRequest") {
              try {
                const d = JSON.parse(payloadStr);
                const dispTag = d.is_dispensasi
                  ? `\n⚠️ <b>PERMOHONAN DISPENSASI</b> (Progres ${Number(d.overall_pct || 0)}% / Target ${Number(d.effective_min_pct || 70)}%${Number(d.overdue_count || 0) > 0 ? ` · ${d.overdue_count} PO telat` : ""})`
                  : "";
                for (const cid of cfg.allowedChatIds) {
                  await sendMsg(
                    cid,
                    `📥 <b>PERMINTAAN STOK VENDOR (#${d.id})</b>\n• Vendor: <b>${escHtml(d.vendor_nama || "Vendor")}</b>\n• PO: <code>${escHtml(d.no_po || "-")}</code>\n• Meminta: <b>${fmtNum(d.total || d.total_request || 0)} pcs</b>${dispTag}`,
                    {
                      inline_keyboard: [
                        ...(isOwner(cid) && d.id
                          ? [[{ text: `✅ ACC #${d.id}`, callback_data: `req:ask:acc:${d.id}` }, { text: `❌ Tolak #${d.id}`, callback_data: `req:ask:tolak:${d.id}` }]]
                          : []),
                        [{ text: "🏭 Cek Beban CMT", callback_data: "cmtpg:0" }, { text: "🔄 Alur Produksi", callback_data: "alurpg:0" }],
                      ],
                    }
                  );
                }
              } catch {}
            } else if (currentEvent === "poCreated") {
              try {
                const d = JSON.parse(payloadStr);
                const bset = readBotSettings();
                const portalPath = String(d.vendor_tipe || "cmt").toLowerCase() === "washing" ? "washing" : "cmt";
                const portalLink = d.vendor_id ? `${cfg.appUrl}/${portalPath}/${d.vendor_id}` : cfg.appUrl;
                const waText =
                  `Halo *${d.vendor_nama || "Mitra"}*,\n` +
                  `PO baru telah diterbitkan untuk Anda:\n\n` +
                  `• No PO : *${d.no_po || "-"}*\n` +
                  `• Model : *${d.model || "-"}* (${fmtNum(d.jumlah || 0)} pcs)\n` +
                  `• Target Selesai : *${d.target_selesai || "-"}*\n` +
                  `• Portal Mitra : ${portalLink}\n\n` +
                  `Silakan cek detail size & mulai pengerjaan di Portal Mitra ya 🙏`;
                let autoSent = false;
                if (bset.waAutoNotifyEvents && d.vendor_kontak) {
                  try {
                    await sendWaMessage(d.vendor_kontak, waText);
                    autoSent = true;
                  } catch {}
                }
                const waKey = !autoSent && d.vendor_kontak
                  ? registerWaPending({ phone: d.vendor_kontak, vendor: d.vendor_nama || "Vendor", title: `PO Baru ${d.no_po}`, text: waText })
                  : null;
                for (const cid of getOwnerChatIds()) {
                  await sendMsg(
                    cid,
                    `🆕 <b>PO BARU DITERBITKAN: <code>${escHtml(d.no_po || "-")}</code></b>\n` +
                      `• Vendor : <b>${escHtml(d.vendor_nama || "-")}</b>\n` +
                      `• Model  : <b>${escHtml(d.model || "-")}</b> (${fmtNum(d.jumlah || 0)} pcs)\n` +
                      `• Target : <b>${escHtml(d.target_selesai || "-")}</b>` +
                      (autoSent ? `\n📲 <i>Detail PO otomatis terkirim ke WA ${escHtml(d.vendor_nama)}.</i>` : ""),
                    waKey ? { inline_keyboard: [[{ text: `📲 Kirim Detail PO ke WA ${String(d.vendor_nama || "").slice(0, 14)}`, callback_data: `wasend:ask:${waKey}` }]] } : undefined
                  );
                }
              } catch {}
            } else if (currentEvent === "poUpdated") {
              try {
                const d = JSON.parse(payloadStr);
                if (!d.target_selesai || d.old_target_selesai === d.target_selesai) continue;
                const bset = readBotSettings();
                const waText =
                  `Halo *${d.vendor_nama || "Mitra"}*,\n` +
                  `Jadwal target selesai PO *${d.no_po || "-"}* (${d.model || "-"}) telah diperbarui:\n\n` +
                  `• Target Baru: *${d.target_selesai}*\n\n` +
                  `Jadwal di Portal Mitra Anda sudah otomatis diperbarui 🙏`;
                let autoSent = false;
                if (bset.waAutoNotifyEvents && d.vendor_kontak) {
                  try {
                    await sendWaMessage(d.vendor_kontak, waText);
                    autoSent = true;
                  } catch {}
                }
                if (autoSent) {
                  for (const cid of getOwnerChatIds()) {
                    await sendMsg(cid, `📲 Perubahan target <code>${escHtml(d.no_po)}</code> (→ <b>${escHtml(d.target_selesai)}</b>) otomatis dikirim ke WA <b>${escHtml(d.vendor_nama)}</b>.`);
                  }
                }
              } catch {}
            } else if (currentEvent === "salaryPaid") {
              try {
                const d = JSON.parse(payloadStr);
                const bset = readBotSettings();
                if (!d.kontak) continue;
                const slipText =
                  `Halo *${d.vendor_nama || "Mitra"}*,\n` +
                  `Pencairan upah / gaji telah dicatat (${getJakartaDateStr()}):\n\n` +
                  `• Total Upah : *${fmtRp(d.total || 0)}*\n` +
                  (Number(d.potongKasbon || 0) > 0
                    ? `• Potong Kasbon : *-${fmtRp(d.potongKasbon)}*\n• *Transfer Bersih : ${fmtRp(d.netTransfer ?? d.total)}*\n`
                    : `• *Transfer Bersih : ${fmtRp(d.total || 0)}*\n`) +
                  `• Metode : ${d.metode || "Transfer Bank"}\n\nTerima kasih 🙏`;
                if (bset.waAutoNotifyEvents) {
                  await sendWaMessage(d.kontak, slipText).catch(() => {});
                }
              } catch {}
            } else if (currentEvent === "vendorWorking") {
              try {
                const d = JSON.parse(payloadStr);
                const isDiterima = String(d.action || "").includes("terima");
                if (isDiterima) {
                  for (const cid of cfg.allowedChatIds) {
                    await sendMsg(
                      cid,
                      `🎨 <b>WASHING MENERIMA BARANG — SIAP DIBAGI WARNA!</b>\n• Vendor: <b>${escHtml(d.vendor_nama || "Washing")}</b>\n• PO: <code>${escHtml(d.no_po || "-")}</code>`,
                      { inline_keyboard: [[{ text: "🎨 Bagi Warna Washing Sekarang", callback_data: "cmd:washing" }]] }
                    );
                  }
                }
              } catch {}
            }
            currentEvent = "message";
          }
        }
      }
    } catch {
      // Auto-reconnect SSE secara senyap setiap 8 detik
    }
    setTimeout(connect, 8000);
  };
  connect();
}

// ── Message & Callback Handlers ──
async function handleMessage(msg) {
  const chatId = msg.chat?.id;
  if (!chatId) return;

  if ((msg.photo && msg.photo.length > 0) || (msg.document && /^image\//i.test(String(msg.document.mime_type || "")))) {
    return handlePhotoMessage(msg);
  }
  if (msg.voice) {
    return handleVoiceMessage(msg);
  }

  const text = String(msg.text || "").trim();

  if (text === "/id") {
    await sendMsg(chatId, `🆔 Chat ID Telegram Anda: <code>${chatId}</code>`);
    return;
  }

  if (!isAuthorized(chatId)) {
    await sendMsg(
      chatId,
      `🔒 Akses ditolak. Tambahkan Chat ID <code>${chatId}</code> ke <code>allowedChatIds</code> di PC Windows jika ingin mengizinkan akun ini.`
    );
    return;
  }

  // Jika user mengetik perintah slash (/start, /menu, /bayar, dll.), langsung batalkan mode input teks agar tidak pernah terjebak!
  if (text.startsWith("/")) {
    settingsAwaitingTime.delete(chatId);
    settingsAwaitingDeadline.delete(chatId);
    settingsAwaitingHeartbeat.delete(chatId);
    reqTolakSessions.delete(chatId);
    for (const mp of [sessions, beliSessions, paySessions, washSessions, opexSessions, rcvSessions, labelSessions, spkDraftSessions, kasbonSessions, poDeadlineSessions]) {
      const s = mp.get(chatId);
      if (s && s.awaitingText) s.awaitingText = null;
    }
  }

  // Input teks tanggal baru YYYY-MM-DD untuk Ubah Target Deadline PO
  const pdl = poDeadlineSessions.get(chatId);
  if (pdl?.awaitingText === "newdate") {
    const m = text.trim().match(/^(\d{4}-\d{2}-\d{2})$/);
    if (!m) {
      await sendMsg(chatId, "⚠️ Format tanggal harus <code>YYYY-MM-DD</code> (contoh: <code>2027-01-20</code>):");
      return;
    }
    if (m[1] === pdl.oldTarget) {
      await sendMsg(chatId, `⚠️ Tanggal <code>${m[1]}</code> sama persis dengan target saat ini. Ketik tanggal yang berbeda:`);
      return;
    }
    pdl.newTarget = m[1];
    pdl.awaitingText = null;
    await renderPoDeadlinePreview(chatId, null, pdl);
    return;
  }

  // Input teks alasan penolakan custom untuk Minta Kerjaan CMT
  if (reqTolakSessions.has(chatId)) {
    const reqId = reqTolakSessions.get(chatId);
    const reason = text.trim();
    if (reason.length < 3) {
      await sendMsg(chatId, "⚠️ Ketik alasan penolakan minimal 3 huruf:");
      return;
    }
    reqTolakSessions.delete(chatId);
    const m = await sendMsg(chatId, "⏳ Memproses penolakan permohonan...");
    await commitVendorRequestAction(chatId, m?.result?.message_id, "tolak", reqId, reason);
    return;
  }

  // Input URL Cloud Heartbeat (Healthchecks.io) untuk deteksi PC Server mati / internet putus
  if (settingsAwaitingHeartbeat.has(chatId)) {
    const val = text.trim();
    if (/^(hapus|off|clear)$/i.test(val)) {
      writeBotSettings({ heartbeatUrl: "" });
      settingsAwaitingHeartbeat.delete(chatId);
      await sendMsg(chatId, "✅ URL Cloud Heartbeat dihapus.");
      await sendMonitorSettings(chatId, null);
      return;
    }
    if (!/^https?:\/\/\S+/i.test(val)) {
      await sendMsg(chatId, "⚠️ URL tidak valid. Paste URL ping dari Healthchecks.io (contoh: <code>https://hc-ping.com/xxxx-xxxx</code>) atau ketik <code>hapus</code>:");
      return;
    }
    writeBotSettings({ heartbeatUrl: val });
    settingsAwaitingHeartbeat.delete(chatId);
    let pingOk = false;
    try {
      const r = await fetch(val, { signal: AbortSignal.timeout(6000) });
      pingOk = r.ok;
    } catch {}
    await sendMsg(
      chatId,
      pingOk
        ? `✅ <b>Cloud Heartbeat Aktif &amp; Tes Ping Berhasil!</b>\nMulai sekarang bot akan mengirim sinyal hidup tiap 60 detik. Jika PC Server mati listrik / internet putus, Healthchecks.io akan langsung melapor ke Telegram Anda.`
        : `⚠️ URL disimpan, namun tes ping gagal merespons (cek kembali URL-nya).`
    );
    await sendMonitorSettings(chatId, null);
    return;
  }

  // Input teks custom H-N hari atau jam WA Auto untuk Pengingat Deadline
  if (settingsAwaitingDeadline.has(chatId)) {
    const mode = settingsAwaitingDeadline.get(chatId);
    if (mode === "days") {
      const n = Number(text.replace(/[^0-9]/g, ""));
      if (!Number.isFinite(n) || n < 1 || n > 30) {
        await sendMsg(chatId, "⚠️ Masukkan angka antara <code>1</code> sampai <code>30</code> hari (contoh: <code>4</code>):");
        return;
      }
      writeBotSettings({ deadlineDaysBefore: Math.round(n) });
      settingsAwaitingDeadline.delete(chatId);
      await sendMsg(chatId, `✅ Ambang pengingat deadline diubah menjadi <b>H-${Math.round(n)}</b>!`);
      await sendDeadlineSettings(chatId, null);
      return;
    }
    if (mode === "watime") {
      const m = text.match(/^(\d{1,2})[:.](\d{2})$/);
      const hh = m ? Number(m[1]) : -1;
      const mm = m ? Number(m[2]) : -1;
      if (!m || hh < 0 || hh > 23 || mm < 0 || mm > 59) {
        await sendMsg(chatId, "⚠️ Format jam tidak valid. Ketik format 24 jam <code>HH:MM</code> (contoh: <code>08:30</code>):");
        return;
      }
      const formatted = `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}`;
      writeBotSettings({ waAutoTime: formatted, waAutoEnabled: true });
      settingsAwaitingDeadline.delete(chatId);
      await sendMsg(chatId, `✅ Jadwal kirim WA pengingat otomatis diubah menjadi <b>${formatted} WIB</b>!`);
      await sendDeadlineSettings(chatId, null);
      return;
    }
  }

  // Input teks untuk Piutang / Kasbon Karyawan (/kasbon)
  const kst = kasbonSessions.get(chatId);
  if (kst?.awaitingText === "custom_akun") {
    const nm = text.trim();
    if (!nm || nm.length < 2) {
      await sendMsg(chatId, "⚠️ Ketik nama karyawan minimal 2 huruf:");
      return;
    }
    kst.tipe_akun = "karyawan";
    kst.akun_id = null;
    kst.nama_akun = nm;
    const prevRec = (kst.rekapAkun || []).find((r) => String(r.nama_akun || "").toLowerCase() === nm.toLowerCase());
    kst.prevSisaAkun = Number(prevRec?.total_sisa || 0);
    if (kst.nominal > 0) {
      kst.awaitingText = null;
      await renderKasbonPreview(chatId, null, kst, false);
    } else {
      kst.awaitingText = "nominal";
      await sendMsg(
        chatId,
        `👤 Akun: <b>${escHtml(nm)}</b>\nKetik nominal kasbon (contoh: <code>500000</code> atau <code>500rb</code> atau <code>500rb keperluan keluarga</code>):`,
        { inline_keyboard: [[{ text: "❌ Batal", callback_data: "kasbon:cancel" }]] }
      );
    }
    return;
  }
  if (kst?.awaitingText === "nominal") {
    const parts = text.trim().split(/\s+/);
    const nom = parseRupiahText(parts[0] || text);
    if (!nom || nom <= 0) {
      await sendMsg(chatId, "⚠️ Nominal tidak valid. Contoh ketik: <code>500000</code>, <code>500rb</code>, atau <code>1,5jt</code>:");
      return;
    }
    kst.nominal = Math.round(nom);
    if (parts.length > 1 && (!kst.keterangan || kst.mode === "create")) {
      kst.keterangan = parts.slice(1).join(" ").slice(0, 150);
    }
    kst.awaitingText = null;
    await renderKasbonPreview(chatId, null, kst, false);
    return;
  }
  if (kst?.awaitingText === "ket") {
    kst.keterangan = text.trim().slice(0, 150);
    kst.awaitingText = null;
    await renderKasbonPreview(chatId, null, kst, false);
    return;
  }
  if (kst?.awaitingText === "cicil_nominal") {
    const nom = parseRupiahText(text);
    if (!nom || nom <= 0) {
      await sendMsg(chatId, "⚠️ Nominal cicilan tidak valid. Contoh: <code>250000</code> atau <code>250rb</code>:");
      return;
    }
    kst.cicilNominal = Math.min(Number(kst.origSisaItem || nom), Math.round(nom));
    kst.awaitingText = null;
    await renderKasbonCicilPreview(chatId, null, kst, false);
    return;
  }

  // Input teks jam custom HH:MM untuk Rekap Tutup Hari Otomatis
  if (settingsAwaitingTime.has(chatId)) {
    const m = text.match(/^(\d{1,2})[:.](\d{2})$/);
    const hh = m ? Number(m[1]) : -1;
    const mm = m ? Number(m[2]) : -1;
    if (!m || hh < 0 || hh > 23 || mm < 0 || mm > 59) {
      await sendMsg(chatId, "⚠️ Format jam tidak valid. Ketik format 24 jam <code>HH:MM</code> (contoh: <code>20:30</code> atau <code>21:15</code>):");
      return;
    }
    const formatted = `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}`;
    writeBotSettings({ tutupHariTime: formatted, tutupHariEnabled: true });
    settingsAwaitingTime.delete(chatId);
    await sendMsg(chatId, `✅ Jadwal Rekap Tutup Hari Otomatis diubah menjadi <b>${formatted} WIB</b>!`);
    await sendRekapTimeSettings(chatId, null);
    return;
  }

  // Input teks untuk Edit Size / No PO pada Draft SPK Potong (dari Foto Ceklist)
  const dst = spkDraftSessions.get(chatId);
  if (dst?.awaitingText === "editsize") {
    const parsedSizes = parseSizeBreakdownText(text);
    if (parsedSizes.length === 0) {
      await sendMsg(chatId, "⚠️ Format size tidak dikenali. Contoh ketik: <code>S 80, M 120, L 100, XL 60</code> atau <code>28 40, 29 60, 30 80</code>");
      return;
    }
    dst.sizeBreakdown = parsedSizes;
    dst.sizeWarnings = {};
    dst.awaitingText = null;
    await renderSpkDraftPreview(chatId, null, dst, "preview");
    return;
  }
  if (dst?.awaitingText === "editroll") {
    const currentMeters = (Array.isArray(dst.rollsUsed) ? dst.rollsUsed : []).map((r) => Number(r.meter || 0));
    const editRes = applyRollEdits(currentMeters, text);
    let nextMeters = null;
    let infoLine = "";
    if (editRes.ok) {
      nextMeters = editRes.next;
      infoLine = editRes.changes.slice(0, 10).join("\n");
    } else {
      const freshRolls = parseSmartRolls(text);
      if (freshRolls.length > 0) {
        nextMeters = freshRolls;
        infoLine = `🧵 Mengatur ulang daftar roll menjadi <b>${freshRolls.length} Roll</b>`;
      }
    }
    if (!nextMeters) {
      await sendMsg(
        chatId,
        `⚠️ Format roll tidak dikenali. Contoh:\n` +
          `• Edit 1 roll: <code>#2 110,5</code>\n` +
          `• Hapus roll: <code>hapus 3</code> atau <code>hapus 3-5</code>\n` +
          `• Ganti semua daftar roll: <code>105, 112,5, 98</code>`
      );
      return;
    }
    dst.rollsUsed = matchAvailableRollsForKain(dst.kain_obj, nextMeters);
    dst.meter_kain = Math.round(dst.rollsUsed.reduce((s, r) => s + Number(r.meter || 0), 0) * 100) / 100;
    // Sinkronkan juga roll_m di tabel Ikat (Section 5) agar ikut terbarui & anomali langsung hilang!
    if (Array.isArray(dst.ikatRows) && dst.ikatRows.length > 0) {
      if (nextMeters.length === dst.ikatRows.length) {
        dst.ikatRows = dst.ikatRows.map((r, i) => ({ ...r, roll_m: nextMeters[i] }));
      } else {
        dst.ikatRows = dst.ikatRows.slice(0, nextMeters.length).map((r, i) => ({ ...r, roll_m: nextMeters[i] }));
      }
    }
    dst.awaitingText = null;
    await sendMsg(chatId, `✅ <b>Daftar Roll &amp; Tabel Ikat Diperbarui:</b>\n${infoLine}`);
    await renderSpkDraftPreview(chatId, null, dst, "preview");
    return;
  }
  if (dst?.awaitingText === "edittgl") {
    // Format: "2026-12-23" (ubah tgl potong) atau "2026-12-23 2027-01-25" (tgl potong + target selesai) atau "target 2027-01-25"
    const tMatches = [...text.matchAll(/(\d{4}-\d{2}-\d{2})/g)].map((m) => m[1]);
    if (tMatches.length === 0) {
      await sendMsg(chatId, "⚠️ Gunakan format <code>YYYY-MM-DD</code>. Contoh:\n• Target saja: <code>target 2027-01-25</code>\n• Tgl Potong &amp; Target: <code>2026-12-23 2027-01-25</code>");
      return;
    }
    if (/^target/i.test(text.trim())) {
      dst.target_selesai = tMatches[0];
    } else if (tMatches.length >= 2) {
      dst.tanggal = tMatches[0];
      dst.target_selesai = tMatches[1];
    } else {
      dst.tanggal = tMatches[0];
    }
    dst.awaitingText = null;
    await renderSpkDraftPreview(chatId, null, dst, "preview");
    return;
  }
  if (dst?.awaitingText === "bahan_qty") {
    const qty = Number(text.replace(/[^0-9]/g, ""));
    if (!(qty > 0) || !dst.pendingBahan) {
      await sendMsg(chatId, "⚠️ Ketik angka jumlah bahan pendukung yang valid (contoh: <code>612</code>).");
      return;
    }
    const pb = dst.pendingBahan;
    if (!Array.isArray(dst.item_pendukung_used)) dst.item_pendukung_used = [];
    dst.item_pendukung_used.push({
      item_id: pb.id,
      nama_item: pb.nama,
      kategori: pb.kategori || "Aksesoris",
      qty,
      satuan: pb.satuan || "Pcs",
      sumber: dst.pendingBahanSrc || "beli_order",
      harga_beli: Number(pb.harga_beli || 0),
    });
    dst.pendingBahan = null;
    dst.awaitingText = null;
    await renderSpkDraftPreview(chatId, null, dst, "preview");
    return;
  }
  if (dst?.awaitingText === "editpo") {
    const num = Number(text.replace(/[^0-9]/g, ""));
    dst.custom_po_number = num > 0 ? num : null;
    dst.awaitingText = null;
    await renderSpkDraftPreview(chatId, null, dst, "preview");
    return;
  }

  // Input teks untuk Bagi Warna Washing
  const wst = washSessions.get(chatId);
  if (wst?.awaitingText === "colors") {
    const parsedColors = parseColorBreakdownText(text, wst.transfer.model || "");
    const sumPcs = parsedColors.reduce((s, x) => s + x.jumlah, 0);
    if (parsedColors.length === 0) {
      await sendMsg(chatId, "⚠️ Format tidak dikenali. Contoh: <code>Snow Black 100, Dark Indigo 150, Light Blue 80</code>");
      return;
    }
    if (Number(wst.transfer.jumlah_kirim || 0) > 0 && sumPcs > Number(wst.transfer.jumlah_kirim)) {
      await sendMsg(chatId, `⚠️ Total warna (<b>${fmtNum(sumPcs)} pcs</b>) melebihi jumlah kiriman (<b>${fmtNum(wst.transfer.jumlah_kirim)} pcs</b>). Ketik ulang:`);
      return;
    }
    wst.breakdown = parsedColors;
    wst.awaitingText = null;
    const lines = parsedColors.map((c, i) => {
      const sbStr = c.size_breakdown
        ? ` (${Object.entries(c.size_breakdown).map(([sz, q]) => `${sz}:${q}`).join(" · ")})`
        : "";
      return `${i + 1}. <b>${escHtml(c.warna)}</b>: <b>${fmtNum(c.jumlah)} pcs</b>${escHtml(sbStr)}`;
    });
    await sendMsg(
      chatId,
      `🎨 <b>PREVIEW PEMBAGIAN WARNA WASHING</b>\n━━━━━━━━━━━━━━━━━━━━━━\n` +
        `• PO: <code>${escHtml(wst.transfer.noPo)}</code> · <b>${escHtml(wst.transfer.vendor_nama)}</b>\n` +
        `• Model: ${escHtml(wst.transfer.model || "-")}\n` +
        `• Total Dibagi: <b>${fmtNum(sumPcs)} / ${fmtNum(wst.transfer.jumlah_kirim)} pcs</b>\n━━━━━━━━━━━━━━━━━━━━━━\n` +
        lines.join("\n") +
        `\n\nSetuju simpan &amp; buka kunci <b>Mulai Mengerjakan</b> di Portal Washing?`,
      {
        inline_keyboard: [
          [{ text: "✅ YA, SIMPAN PEMBAGIAN WARNA", callback_data: "wash:commit" }],
          [{ text: "❌ Batal", callback_data: "wash:cancel" }],
        ],
      }
    );
    return;
  }

  // Input teks untuk Pengeluaran Operasional
  const ost = opexSessions.get(chatId);
  if (ost?.awaitingText === "nominal_ket") {
    const parts = text.split(/\s+/);
    const amt = parseRupiahText(parts[0]);
    if (amt <= 0) {
      await sendMsg(chatId, "⚠️ Awali dengan nominal yang valid. Contoh: <code>250rb Ongkir supir ke CMT Supri</code> atau <code>1,5jt Listrik workshop</code>");
      return;
    }
    ost.nominal = amt;
    ost.keterangan = parts.slice(1).join(" ").trim() || ost.kategori;
    ost.awaitingText = null;
    await renderOpexPreview(chatId, null, ost, false);
    return;
  }

  // Input teks untuk Terima Piutang Grosir
  const rst = rcvSessions.get(chatId);
  if (rst?.awaitingText === "nominal") {
    const amt = parseRupiahText(text);
    const maxSisa = Number(rst.faktur.sisa || 0);
    if (amt <= 0 || amt > maxSisa) {
      await sendMsg(chatId, `⚠️ Nominal harus antara Rp 1 s/d <b>${fmtRp(maxSisa)}</b>. Ketik ulang:`);
      return;
    }
    rst.bayar_amount = amt;
    rst.awaitingText = null;
    await sendMsg(
      chatId,
      `💵 <b>KONFIRMASI TERIMA PEMBAYARAN PIUTANG</b>\n━━━━━━━━━━━━━━━━━━━━━━\n` +
        `• Faktur    : <code>${escHtml(rst.faktur.no_faktur)}</code>\n` +
        `• Pelanggan : <b>${escHtml(rst.faktur.pelanggan_nama)}</b>\n` +
        `• Diterima  : <b>${fmtRp(amt)}</b> (${escHtml(rst.metode)})\n` +
        `• Sisa Baru : <b>${fmtRp(Math.max(0, maxSisa - amt))}</b>`,
      {
        inline_keyboard: [
          [{ text: "✅ YA, CATAT PENERIMAAN", callback_data: "rcv:commit" }],
          [{ text: "❌ Batal", callback_data: "rcv:cancel" }],
        ],
      }
    );
    return;
  }

  // Input teks untuk Jumlah Label Zebra
  const lst = labelSessions.get(chatId);
  if (lst?.awaitingText === "qty") {
    const q = Math.min(200, Math.max(1, Number(text.replace(/[^0-9]/g, "")) || 0));
    if (!q) {
      await sendMsg(chatId, "⚠️ Ketik jumlah label 1–200 (contoh: <code>20</code>).");
      return;
    }
    lst.qty = q;
    lst.awaitingText = null;
    await sendMsg(
      chatId,
      `🏷️ <b>KONFIRMASI CETAK LABEL ZEBRA</b>\n━━━━━━━━━━━━━━━━━━━━━━\n` +
        `• Produk : <b>${escHtml(lst.barang.nama_barang || lst.barang.nama)}</b>\n` +
        `• Size   : <b>${escHtml(lst.size)}</b>\n` +
        `• Jumlah : <b>${q} Stiker (40×30mm)</b>`,
      {
        inline_keyboard: [
          [{ text: `✅ YES, CETAK ${q} LABEL ZEBRA`, callback_data: "lbl:commit" }, { text: "❌ NO, BATAL", callback_data: "lbl:cancel" }],
        ],
      }
    );
    return;
  }

  const pst = paySessions.get(chatId);
  if (pst?.awaitingText === "nominal") {
    const amt = parseRupiahText(text);
    const maxAmt = pst.mode === "po" && pst.selectedPo ? Number(pst.selectedPo.sisa || 0) : Number(pst.totalSisa || 0);
    if (amt <= 0) {
      await sendMsg(chatId, "⚠️ Nominal tidak valid. Contoh ketik: <code>50jt</code>, <code>125,5jt</code>, atau <code>50000000</code>.");
      return;
    }
    if (amt > maxAmt) {
      await sendMsg(
        chatId,
        `⚠️ Nominal <b>${fmtRp(amt)}</b> melebihi sisa tagihan (maksimal <b>${fmtRp(maxAmt)}</b>). Ketik ulang nominal yang sesuai:`
      );
      return;
    }
    pst.bayar_amount = amt;
    pst.awaitingText = null;
    await renderPayPreview(chatId, null, pst, false);
    return;
  }

  const bst = beliSessions.get(chatId);
  if (bst?.awaitingText === "rolls") {
    const parsedRolls = parseSmartRolls(text);
    if (parsedRolls.length === 0) {
      await sendMsg(chatId, "⚠️ Tidak ada angka roll valid. Contoh ketik: <code>120, 130,8, 110,2, 95,5</code> (atau kirim Voice Note).");
      return;
    }
    bst.rolls.push(...parsedRolls);
    bst.awaitingText = null;
    await renderBeliPreview(chatId, null, bst, "preview");
    return;
  }
  if (bst?.awaitingText === "editroll") {
    const res = applyRollEdits(bst.rolls, text);
    if (!res.ok) {
      await sendMsg(
        chatId,
        `⚠️ Format edit tidak dikenali. Contoh:\n` +
          `• Edit 1 roll: <code>#3 105,5</code> atau <code>3=105,5</code>\n` +
          `• Edit banyak: <code>#3 105, #12 112,5</code>\n` +
          `• Hapus 1 roll: <code>hapus 46</code>\n` +
          `• Hapus rentang: <code>hapus 46-60</code>`
      );
      return;
    }
    bst.rolls = res.next;
    // Bersihkan peringatan pada roll yang sudah diedit / terhapus
    if (bst.rollWarnings && typeof bst.rollWarnings === "object") {
      if (res.deletedCount > 0) {
        bst.rollWarnings = {};
      } else {
        for (const ch of res.changes) {
          const m = ch.match(/#(\d+)/);
          if (m) delete bst.rollWarnings[Number(m[1]) - 1];
        }
      }
    }
    bst.awaitingText = null;
    await sendMsg(chatId, `✅ <b>Daftar Roll Diperbarui:</b>\n${res.changes.slice(0, 15).join("\n")}`);
    await renderBeliPreview(chatId, null, bst, "preview");
    return;
  }
  if (bst?.awaitingText === "harga") {
    const h = Number(text.replace(/[^0-9]/g, ""));
    if (h > 0) {
      bst.harga_meter = h;
      if (Array.isArray(bst.multiItems) && bst.multiItems.length > 0) {
        bst.multiItems = bst.multiItems.map((it) => ({ ...it, harga_satuan: h }));
      }
      bst.awaitingText = null;
      await renderBeliPreview(chatId, null, bst, "preview");
      return;
    }
    await sendMsg(chatId, "⚠️ Ketik angka harga satuan yang valid (contoh: <code>16750</code> atau <code>33000</code>).");
    return;
  }
  if (bst?.awaitingText === "tgl") {
    const m = text.match(/(\d{4}-\d{2}-\d{2})/);
    if (!m) {
      await sendMsg(chatId, "⚠️ Format tanggal harus <code>YYYY-MM-DD</code> (contoh: <code>2026-12-30</code>):");
      return;
    }
    bst.tanggal = m[1];
    bst.awaitingText = null;
    await renderBeliPreview(chatId, null, bst, "preview");
    return;
  }
  if (bst?.awaitingText === "editkain") {
    const parts = text.split(/[\/|,]/).map((s) => s.trim()).filter(Boolean);
    bst.nama_kain = (parts[0] || text).toUpperCase();
    if (parts[1]) bst.warna = parts[1].toUpperCase();
    bst.awaitingText = null;
    await renderBeliPreview(chatId, null, bst, "preview");
    return;
  }
  if (bst?.awaitingText === "newkain") {
    bst.nama_kain = text.toUpperCase();
    bst.warna = "-";
    bst.awaitingText = "rolls";
    await sendMsg(
      chatId,
      `🧵 Kain baru: <b>${escHtml(bst.nama_kain)}</b>\n\n<b>3/3 · Ketik atau kirim Voice Note daftar panjang roll</b> (contoh: <code>120, 130,8, 110,2</code>):`
    );
    return;
  }

  const st = sessions.get(chatId);
  if (st?.awaitingText === "seq") {
    const num = Number(text.replace(/[^0-9]/g, ""));
    if (num > 0) {
      st.startSeq = num;
      st.awaitingText = null;
      await renderSummary(chatId, null, st);
      return;
    }
    await sendMsg(chatId, "⚠️ Ketik angka nomor PO yang valid (contoh: <code>541</code>).");
    return;
  }
  if (st?.awaitingText === "qty") {
    const num = Number(text.replace(/[^0-9]/g, ""));
    if (num >= 1 && num <= 20) {
      st.qty = num;
      st.awaitingText = null;
      await renderSummary(chatId, null, st);
      return;
    }
    await sendMsg(chatId, "⚠️ Ketik jumlah lembar antara 1 sampai 20 (contoh: <code>2</code>).");
    return;
  }

  if (text === "/start" || text === "/menu" || text === "/help") {
    await sendMainMenu(chatId);
    return;
  }
  const ownerOnlyDeny = async () => {
    await sendMsg(chatId, "🔒 Fitur keuangan & administrasi ini khusus <b>Owner</b>. Anda login sebagai <b>Admin Gudang</b>.");
  };

  if (text === "/beli") return startBeliWizard(chatId, null);
  if (text === "/buatspk") return startSpkFromCeklist(chatId, null);
  if (text === "/bayar") return isOwner(chatId) ? startPayHutang(chatId, null) : ownerOnlyDeny();
  if (text === "/terima") return isOwner(chatId) ? startTerimaPiutang(chatId, null) : ownerOnlyDeny();
  if (text === "/keluar") return isOwner(chatId) ? startOpexWizard(chatId, null) : ownerOnlyDeny();
  if (text === "/acc") return isOwner(chatId) ? sendAccPendingList(chatId, null) : ownerOnlyDeny();
  if (text === "/minta") return isOwner(chatId) ? sendVendorRequestList(chatId, null) : ownerOnlyDeny();
  if (text === "/export") return isOwner(chatId) ? sendExportMenu(chatId, null) : ownerOnlyDeny();
  if (text === "/washing") return sendWashingList(chatId, null);
  if (text === "/label") return startLabelZebra(chatId, null);
  if (text === "/deadline") return sendDeadlineReminder(chatId, null, false);
  if (text === "/tutuphari") return sendRekapTutupHari(chatId, null, false);
  if (text === "/aturrekap") return sendRekapTimeSettings(chatId, null);
  if (text === "/updatebot") {
    if (!isOwner(chatId)) return ownerOnlyDeny();
    await sendMsg(
      chatId,
      `🔄 <b>KONFIRMASI UPDATE BOT DARI GITHUB</b>\nBot akan mengunduh versi terbaru <code>telegram-print-bot.mjs</code> lalu restart otomatis (±3 detik). Lanjutkan?`,
      { inline_keyboard: [[{ text: "✅ YA, UPDATE & RESTART SEKARANG", callback_data: "upd:confirm" }], [{ text: "❌ Batal", callback_data: "cancel" }]] }
    );
    return;
  }
  if (text === "/ringkasan") return sendRingkasan(chatId);
  if (text === "/kain") return sendStokKain(chatId, null, 0);
  if (text === "/bahan") return sendBahanPendukung(chatId, null, 0);
  if (text === "/barang") return sendStokBarangJadi(chatId, null, 0);
  if (text === "/tukang") return sendTukangPotong(chatId, null, 0);
  if (text === "/cmt") return sendBebanCmt(chatId, null, 0);
  if (text === "/potong") return sendDaftarPotong(chatId, null, "all", 0);
  if (text === "/po") return sendDaftarPo(chatId, null, "aktif", 0);
  if (text === "/alur") return sendAlurProduksi(chatId, null, 0);
  if (text === "/pembelian") return sendPembelianKain(chatId, null, 0);
  if (text === "/online") return sendPenjualanOnline(chatId, null, 0);
  if (text === "/hutang") return isOwner(chatId) ? sendRekapHutang(chatId, null, 0) : ownerOnlyDeny();
  if (text === "/gaji") return isOwner(chatId) ? sendRekapGaji(chatId, null, "tukang") : ownerOnlyDeny();
  if (text === "/kasbon") return isOwner(chatId) ? startKasbonMenu(chatId, null) : ownerOnlyDeny();
  if (text === "/piutang") return isOwner(chatId) ? sendPiutang(chatId, null, 0) : ownerOnlyDeny();
  if (text === "/retur") return sendReturOnline(chatId, null, 0);
  if (text === "/riwayat") return sendRiwayatCetak(chatId);

  if (text === "/status") {
    const [bridge, wa] = await Promise.all([getBridgeStatus(), getWaBridgeStatus()]);
    const printLine = bridge
      ? `🟢 <b>Print Bridge Aktif</b>\n• Epson LQ-310 : <b>${escHtml(bridge.detectedLq310 || "Belum terdeteksi")}</b>\n• Zebra Label  : <b>${escHtml(bridge.detectedZebra || "Belum terdeteksi")}</b>`
      : `🔴 <b>Print Bridge Offline</b> (<code>${escHtml(cfg.bridgeUrl)}</code>)`;
    const waLine = wa?.connected
      ? `🟢 <b>WhatsApp Baileys</b> : Terhubung (<b>${escHtml(wa.user || wa.phone || "Aktif")}</b>)`
      : wa
        ? `🟡 <b>WhatsApp Baileys</b> : Hidup, belum scan QR`
        : `🔴 <b>WhatsApp Baileys</b> : Offline (<code>${escHtml(cfg.waBridgeUrl)}</code>)`;
    await sendMsg(
      chatId,
      `${printLine}\n${waLine}\n• Chat ID Anda : <code>${chatId}</code>`,
      {
        inline_keyboard: [
          [
            { text: "🧪 Tes Cetak", callback_data: "cmd:tes" },
            { text: "🧹 Bersihkan Antrean", callback_data: "cmd:reset" },
          ],
          [
            { text: "📲 Atur WA Deadline", callback_data: "dl:settings" },
            { text: "📋 Menu Utama", callback_data: "cmd:menu" },
          ],
        ],
      }
    );
    return;
  }

  if (text === "/tes") {
    await sendMsg(
      chatId,
      `🧪 <b>PREVIEW TES CETAK PRINTER (EPSON LQ-310)</b>\n` +
        `━━━━━━━━━━━━━━━━━━━━━━\n` +
        `• Bridge : <code>${escHtml(cfg.bridgeUrl)}</code>\n` +
        `• Aksi   : Cetak 1 baris tes konektivitas ke Epson LQ-310\n` +
        `━━━━━━━━━━━━━━━━━━━━━━\n` +
        `Lanjutkan tes cetak sekarang?`,
      { inline_keyboard: [[{ text: "✅ YES, TES CETAK", callback_data: "tes:yes" }, { text: "❌ NO, BATAL", callback_data: "cancel" }]] }
    );
    return;
  }

  if (text === "/reset") {
    try {
      const res = await fetch(`${cfg.bridgeUrl}/reset-queue`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      const d = await res.json().catch(() => ({}));
      await sendMsg(chatId, res.ok && d.ok ? `🧹 ${escHtml(d.message || "Antrean printer dibersihkan!")}` : `❌ ${escHtml(d.error || "Gagal reset antrean")}`);
    } catch (e) {
      await sendMsg(chatId, `❌ Gagal menghubungi Print Bridge: <code>${escHtml(e.message)}</code>`);
    }
    return;
  }

  if (text.startsWith("/cetak")) {
    const arg = Number(text.replace(/[^0-9]/g, "")) || 1;
    await startWizard(chatId, arg);
    return;
  }

  if (/^\d{1,2}$/.test(text)) {
    const n = Number(text);
    if (n >= 1 && n <= 20) {
      await startWizard(chatId, n);
      return;
    }
  }

  await sendMsg(chatId, `Ketik angka jumlah ceklist (misal <code>1</code> atau <code>2</code>), atau ketik <code>/menu</code> untuk melihat semua fitur.`);
}

async function handleCallback(cb) {
  const chatId = cb.message?.chat?.id;
  const messageId = cb.message?.message_id;
  const data = String(cb.data || "");
  await answerCb(cb.id);

  if (!chatId || !isAuthorized(chatId)) return;

  if (data === "noop") return;

  if (data === "cancel") {
    sessions.delete(chatId);
    await editMsg(chatId, messageId, "❌ Dibatalkan. Ketik angka (misal <code>2</code>) atau <code>/menu</code>.");
    return;
  }

  if (data === "pay:receipt") {
    const rec = lastReceiptByChat.get(chatId);
    if (rec) await sendMsg(chatId, `<pre>${escHtml(rec)}</pre>`);
    else await sendMsg(chatId, "⚠️ Belum ada kuitansi pembayaran terakhir di sesi ini.");
    return;
  }

  // ── Callbacks ACC Laporan ──
  if (data.startsWith("acc:ask:")) {
    const [, , act, lid] = data.split(":");
    await editMsg(
      chatId,
      messageId,
      `⚠️ <b>KONFIRMASI ${act === "terima" ? "ACC" : "TOLAK"} LAPORAN #${escHtml(lid)}</b>\nYakin ingin ${act === "terima" ? "menerima (ACC)" : "menolak"} laporan progres ini? Status akan langsung berubah di aplikasi &amp; Portal Vendor.`,
      {
        inline_keyboard: [
          [{ text: act === "terima" ? "✅ YA, ACC SEKARANG" : "❌ YA, TOLAK SEKARANG", callback_data: `acc:do:${act}:${lid}` }],
          [{ text: "⬅️ Kembali", callback_data: "cmd:acc" }],
        ],
      }
    );
    return;
  }
  if (data.startsWith("acc:do:")) {
    const [, , act, lid] = data.split(":");
    return executeAccLaporan(chatId, messageId, act, lid);
  }

  // ── Callbacks Bagi Warna Washing ──
  if (data === "wash:cancel") {
    washSessions.delete(chatId);
    await editMsg(chatId, messageId, "❌ Pembagian warna Washing dibatalkan.");
    return;
  }
  if (data.startsWith("washpick:")) {
    const tfId = data.slice(9);
    const [tfRes, katRes] = await Promise.all([
      apiFetch(`/api/produksi-transfer?ke=washing&_fresh=1&_t=${Date.now()}`),
      apiFetch("/api/kategori").catch(() => []),
    ]);
    const tf = (Array.isArray(tfRes) ? tfRes : []).find((x) => String(x.id) === tfId);
    if (!tf) return editMsg(chatId, messageId, "⚠️ Data kiriman Washing tidak ditemukan.");
    const kat = (Array.isArray(katRes) ? katRes : []).find((k) => String(k.nama || "").toLowerCase() === String(tf.model || "").toLowerCase());
    const opts = Array.isArray(kat?.warna_options) && kat.warna_options.length ? kat.warna_options : ["Snow Black", "Dark Indigo", "Light Blue", "Medium Blue"];
    const tfSizes = Array.isArray(tf.sizeBreakdown) && tf.sizeBreakdown.length > 0
      ? tf.sizeBreakdown
      : Array.isArray(tf.po_size_breakdown)
        ? tf.po_size_breakdown
        : [];
    const sizeQuotaStr = tfSizes.length > 0 ? tfSizes.map((s) => `${s.size}:${s.jumlah}`).join(" · ") : "-";
    washSessions.set(chatId, { transfer: tf, breakdown: [], awaitingText: "colors" });
    await editMsg(
      chatId,
      messageId,
      `🎨 <b>BAGI WARNA WASHING: <code>${escHtml(tf.noPo)}</code></b>\n` +
        `• Vendor: <b>${escHtml(tf.vendor_nama)}</b> · Model: <b>${escHtml(tf.model || "-")}</b>\n` +
        `• Jumlah Kiriman: <b>${fmtNum(tf.jumlah_kirim)} pcs</b>\n` +
        `• Kuota per Size: <code>${escHtml(sizeQuotaStr)}</code>\n` +
        `• Warna Kategori: <i>${escHtml(opts.join(", "))}</i>\n\n` +
        `Ketik pembagian warna (bisa <b>per-size spesifik</b> atau <b>total per warna</b>):\n` +
        `• Per-Size: <code>${escHtml(opts[0])}: S 40 M 60 L 50, ${escHtml(opts[1] || "Dark Indigo")}: S 60 M 90 L 100</code>\n` +
        `• Total: <code>${escHtml(opts[0])} 100, ${escHtml(opts[1] || "Dark Indigo")} 150</code>`,
      { inline_keyboard: [[{ text: "❌ Batal", callback_data: "wash:cancel" }]] }
    );
    return;
  }
  if (data === "wash:commit") {
    const wst = washSessions.get(chatId);
    if (!wst) return;
    await editMsg(chatId, messageId, "⏳ Menyimpan pembagian warna ke server...");
    try {
      await apiFetch("/api/produksi-transfer", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: wst.transfer.id,
          action: "set_washing_warna",
          washing_warna_breakdown: wst.breakdown,
          washing_warna_catatan: "Diatur via Bot Telegram",
        }),
      });
      washSessions.delete(chatId);
      await editMsg(
        chatId,
        messageId,
        `✅ <b>Pembagian warna Washing <code>${escHtml(wst.transfer.noPo)}</code> berhasil disimpan!</b>\nTombol <b>Mulai Mengerjakan</b> di Portal Washing sekarang sudah terbuka otomatis.`,
        { inline_keyboard: [[{ text: "🎨 Cek Antrean Washing", callback_data: "cmd:washing" }, { text: "📋 Menu Utama", callback_data: "cmd:menu" }]] }
      );
    } catch (e) {
      await editMsg(chatId, messageId, `❌ Gagal simpan warna Washing: <code>${escHtml(e.message)}</code>`);
    }
    return;
  }

  // ── Callbacks Pengeluaran Operasional ──
  if (data === "opex:start") return startOpexWizard(chatId, messageId);
  if (data === "opex:cancel") {
    opexSessions.delete(chatId);
    return editMsg(chatId, messageId, "❌ Pencatatan pengeluaran dibatalkan.");
  }
  if (data.startsWith("opexcat:")) {
    const ost = opexSessions.get(chatId);
    if (!ost) return;
    ost.kategori = KATEGORI_OPEX[Number(data.slice(8))] || KATEGORI_OPEX[7];
    ost.awaitingText = "nominal_ket";
    return editMsg(
      chatId,
      messageId,
      `🧾 Kategori: <b>${escHtml(ost.kategori)}</b>\n\n<b>2/2 · Ketik Nominal + Keterangan</b>:\nContoh: <code>250rb Ongkir supir ke CMT Supri</code> atau <code>1,5jt Listrik bulan ini</code>`,
      { inline_keyboard: [[{ text: "❌ Batal", callback_data: "opex:cancel" }]] }
    );
  }
  if (data === "opex:togglemetode") {
    const ost = opexSessions.get(chatId);
    if (!ost) return;
    const ms = ["Transfer Bank", "Tunai / Kas", "QRIS"];
    ost.metode = ms[(ms.indexOf(ost.metode) + 1) % ms.length];
    return renderOpexPreview(chatId, messageId, ost, false);
  }
  if (data === "opex:preview") {
    const ost = opexSessions.get(chatId);
    if (ost) return renderOpexPreview(chatId, messageId, ost, false);
    return;
  }
  if (data === "opex:askconfirm") {
    const ost = opexSessions.get(chatId);
    if (ost) return renderOpexPreview(chatId, messageId, ost, true);
    return;
  }
  if (data === "opex:commit") {
    const ost = opexSessions.get(chatId);
    if (!ost) return;
    await editMsg(chatId, messageId, "⏳ Menyimpan pengeluaran ke Laporan Keuangan...");
    try {
      await apiFetch("/api/pengeluaran", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          tanggal: ost.tanggal,
          kategori: ost.kategori,
          nominal: ost.nominal,
          keterangan: ost.keterangan,
          metode: ost.metode,
        }),
      });
      opexSessions.delete(chatId);
      await editMsg(
        chatId,
        messageId,
        `✅ <b>Pengeluaran ${fmtRp(ost.nominal)} (${escHtml(ost.keterangan)}) berhasil dicatat ke Laporan Keuangan!</b>`,
        { inline_keyboard: [[{ text: "🧾 Catat Lagi", callback_data: "opex:start" }, { text: "📋 Menu Utama", callback_data: "cmd:menu" }]] }
      );
    } catch (e) {
      await editMsg(chatId, messageId, `❌ Gagal catat pengeluaran: <code>${escHtml(e.message)}</code>`);
    }
    return;
  }

  // ── Callbacks Terima Piutang Grosir ──
  if (data === "rcv:start") return startTerimaPiutang(chatId, messageId);
  if (data === "rcv:cancel") {
    rcvSessions.delete(chatId);
    return editMsg(chatId, messageId, "❌ Pencatatan piutang dibatalkan.");
  }
  if (data.startsWith("rcvpick:")) {
    const fid = data.slice(8);
    const res = await apiFetch(`/api/piutang?_fresh=1&_t=${Date.now()}`);
    const fak = (Array.isArray(res?.grosir) ? res.grosir : []).find((x) => String(x.id) === fid);
    if (!fak) return editMsg(chatId, messageId, "⚠️ Faktur piutang tidak ditemukan.");
    rcvSessions.set(chatId, { faktur: fak, bayar_amount: 0, metode: "Transfer Bank", awaitingText: "nominal" });
    return editMsg(
      chatId,
      messageId,
      `💵 <b>TERIMA PEMBAYARAN: <code>${escHtml(fak.no_faktur)}</code></b>\n• Pelanggan: <b>${escHtml(fak.pelanggan_nama)}</b>\n• Sisa Piutang: <b>${fmtRp(fak.sisa)}</b>\n\nKetik nominal diterima (misal <code>5jt</code>) atau klik Lunas Penuh:`,
      {
        inline_keyboard: [
          [{ text: `💯 Lunas Penuh (${fmtRp(fak.sisa)})`, callback_data: `rcvamt:${fak.sisa}` }],
          [{ text: "❌ Batal", callback_data: "rcv:cancel" }],
        ],
      }
    );
  }
  if (data.startsWith("rcvamt:")) {
    const rst = rcvSessions.get(chatId);
    if (!rst) return;
    rst.bayar_amount = Number(data.slice(7)) || 0;
    rst.awaitingText = null;
    return editMsg(
      chatId,
      messageId,
      `💵 <b>KONFIRMASI TERIMA PEMBAYARAN PIUTANG</b>\n━━━━━━━━━━━━━━━━━━━━━━\n• Faktur: <code>${escHtml(rst.faktur.no_faktur)}</code> (${escHtml(rst.faktur.pelanggan_nama)})\n• Diterima: <b>${fmtRp(rst.bayar_amount)}</b> (${escHtml(rst.metode)})\n• Sisa Baru: <b>${fmtRp(Math.max(0, Number(rst.faktur.sisa) - rst.bayar_amount))}</b>`,
      {
        inline_keyboard: [
          [{ text: "✅ YA, CATAT PENERIMAAN", callback_data: "rcv:commit" }],
          [{ text: "❌ Batal", callback_data: "rcv:cancel" }],
        ],
      }
    );
  }
  if (data === "rcv:commit") {
    const rst = rcvSessions.get(chatId);
    if (!rst) return;
    await editMsg(chatId, messageId, "⏳ Mencatat penerimaan piutang...");
    try {
      const r = await apiFetch("/api/piutang", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: rst.faktur.id, bayar_amount: rst.bayar_amount, metode: rst.metode, catatan: "Diterima via Bot Telegram" }),
      });
      apiCache.delete("/api/piutang");
      rcvSessions.delete(chatId);
      await editMsg(
        chatId,
        messageId,
        `✅ <b>Pembayaran piutang ${fmtRp(rst.bayar_amount)} dari ${escHtml(rst.faktur.pelanggan_nama)} berhasil dicatat!</b>\nSisa faktur: <b>${fmtRp(r?.sisa ?? 0)}</b>`,
        { inline_keyboard: [[{ text: "💳 Cek Buku Piutang", callback_data: "piupg:0" }, { text: "📋 Menu Utama", callback_data: "cmd:menu" }]] }
      );
    } catch (e) {
      await editMsg(chatId, messageId, `❌ Gagal catat piutang: <code>${escHtml(e.message)}</code>`);
    }
    return;
  }

  // ── Callbacks Cetak Label Zebra ──
  if (data === "lbl:start") return startLabelZebra(chatId, messageId);
  if (data === "lbl:cancel") {
    labelSessions.delete(chatId);
    return editMsg(chatId, messageId, "❌ Cetak label Zebra dibatalkan.");
  }
  if (data.startsWith("lblbrg:")) {
    const lst = labelSessions.get(chatId);
    if (!lst) return;
    const b = lst.list.find((x) => String(x.id) === data.slice(7));
    if (!b) return;
    lst.barang = b;
    const sizes = (Array.isArray(b.sizes) && b.sizes.length ? b.sizes.map((s) => s.size) : ["M", "L", "XL", "XXL", "3XL"]).slice(0, 10);
    const kbRows = [];
    for (let i = 0; i < sizes.length; i += 3) {
      kbRows.push(sizes.slice(i, i + 3).map((sz) => ({ text: `📏 ${sz}`, callback_data: `lblsz:${sz}` })));
    }
    kbRows.push([{ text: "❌ Batal", callback_data: "lbl:cancel" }]);
    return editMsg(chatId, messageId, `🏷️ Produk: <b>${escHtml(b.nama_barang || b.nama)}</b>\n\n<b>2/3 · Pilih Ukuran (Size):</b>`, { inline_keyboard: kbRows });
  }
  if (data.startsWith("lblsz:")) {
    const lst = labelSessions.get(chatId);
    if (!lst) return;
    lst.size = data.slice(6);
    lst.awaitingText = "qty";
    return editMsg(
      chatId,
      messageId,
      `🏷️ <b>${escHtml(lst.barang.nama_barang || lst.barang.nama)}</b> · Size <b>${escHtml(lst.size)}</b>\n\n<b>3/3 · Ketik jumlah stiker (1–200) atau pilih cepat:</b>`,
      {
        inline_keyboard: [
          [
            { text: "10 Stiker", callback_data: "lblqty:10" },
            { text: "20 Stiker", callback_data: "lblqty:20" },
            { text: "50 Stiker", callback_data: "lblqty:50" },
          ],
          [{ text: "❌ Batal", callback_data: "lbl:cancel" }],
        ],
      }
    );
  }
  if (data.startsWith("lblqty:")) {
    const lst = labelSessions.get(chatId);
    if (!lst) return;
    lst.qty = Number(data.slice(7)) || 10;
    lst.awaitingText = null;
    return editMsg(
      chatId,
      messageId,
      `🏷️ <b>KONFIRMASI CETAK LABEL ZEBRA</b>\n━━━━━━━━━━━━━━━━━━━━━━\n• Produk : <b>${escHtml(lst.barang.nama_barang || lst.barang.nama)}</b>\n• Size   : <b>${escHtml(lst.size)}</b>\n• Jumlah : <b>${lst.qty} Stiker (40×30mm)</b>`,
      {
        inline_keyboard: [
          [{ text: `✅ YES, CETAK ${lst.qty} LABEL ZEBRA`, callback_data: "lbl:commit" }, { text: "❌ NO, BATAL", callback_data: "lbl:cancel" }],
        ],
      }
    );
  }
  if (data === "lbl:commit") {
    const lst = labelSessions.get(chatId);
    if (!lst) return;
    await editMsg(chatId, messageId, `⏳ Mengirim ${lst.qty} label ZPL ke Printer Zebra...`);
    try {
      const bridge = await getBridgeStatus();
      if (!bridge?.detectedZebra) throw new Error("Printer Zebra belum terdeteksi di PC Windows");
      const kode = `${lst.barang.kode || `BRG${lst.barang.id}`}-${lst.size}`.toUpperCase();
      const labels = Array.from({ length: lst.qty }, () => ({
        kode,
        nama_barang: lst.barang.nama_barang || lst.barang.nama || "PRODUK",
        size: lst.size,
        sku: kode,
        harga_jual: Number(lst.barang.harga_jual || 0),
      }));
      const gen = await apiFetch("/api/print-zebra", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ labels, format: "40x30", returnRawBase64: true }),
      });
      if (!gen?.ok || !gen?.rawBase64) throw new Error(gen?.error || "Gagal generate ZPL");
      const pRes = await fetch(`${cfg.bridgeUrl}/print`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ targetType: "zebra", printerName: bridge.detectedZebra, rawBase64: gen.rawBase64, docLabel: `${lst.qty} label ${kode}` }),
      });
      const pData = await pRes.json().catch(() => ({}));
      if (!pRes.ok || !pData?.ok) throw new Error(pData?.error || "Gagal cetak ke Zebra");
      labelSessions.delete(chatId);
      await editMsg(chatId, messageId, `✅ <b>Berhasil mencetak ${lst.qty} label <code>${escHtml(kode)}</code> ke ${escHtml(bridge.detectedZebra)}!</b>`, {
        inline_keyboard: [[{ text: "🏷️ Cetak Label Lagi", callback_data: "lbl:start" }, { text: "📋 Menu Utama", callback_data: "cmd:menu" }]],
      });
    } catch (e) {
      await editMsg(chatId, messageId, `❌ Gagal cetak Zebra: <code>${escHtml(e.message)}</code>`);
    }
    return;
  }

  if (data === "pay:start") {
    return startPayHutang(chatId, messageId);
  }
  if (data === "pay:cancel") {
    paySessions.delete(chatId);
    await editMsg(chatId, messageId, "❌ Pembayaran hutang dibatalkan. Tidak ada data yang diubah.");
    return;
  }
  if (data.startsWith("paysup:")) {
    return openSupplierHutangDetail(chatId, messageId, data.slice(7));
  }
  if (data === "pay:modesup") {
    const pst = paySessions.get(chatId);
    if (!pst) return;
    pst.mode = "supplier";
    pst.selectedPo = null;
    return promptNominalBayar(chatId, messageId, pst);
  }
  if (data === "pay:modepo") {
    const pst = paySessions.get(chatId);
    if (!pst) return;
    pst.mode = "po";
    const rows = pst.unpaidPos.slice(0, 12).map((h) => [
      {
        text: `📄 ${h.po_uid || `PO-${h.po_id || h.id}`} (${h.tanggal || "-"}) · Sisa ${fmtRp(h.sisa)}`,
        callback_data: `paypo:${h.id}`,
      },
    ]);
    rows.push([{ text: "⬅️ Kembali", callback_data: `paysup:${pst.supplier_id}` }, { text: "❌ Batal", callback_data: "pay:cancel" }]);
    await editMsg(
      chatId,
      messageId,
      `📄 <b>PILIH 1 INVOICE PO (${escHtml(pst.supplier_nama)})</b>\nKlik invoice PO yang ingin dibayar:`,
      { inline_keyboard: rows }
    );
    return;
  }
  if (data.startsWith("paypo:")) {
    const pst = paySessions.get(chatId);
    if (!pst) return;
    const h = pst.unpaidPos.find((x) => String(x.id) === data.slice(6));
    if (!h) return;
    pst.mode = "po";
    pst.selectedPo = h;
    return promptNominalBayar(chatId, messageId, pst);
  }
  if (data.startsWith("payamt:")) {
    const pst = paySessions.get(chatId);
    if (!pst) return;
    const amt = Number(data.slice(7)) || 0;
    if (amt <= 0) return;
    pst.bayar_amount = amt;
    pst.awaitingText = null;
    return renderPayPreview(chatId, messageId, pst, false);
  }
  if (data === "pay:editamt") {
    const pst = paySessions.get(chatId);
    if (!pst) return;
    return promptNominalBayar(chatId, messageId, pst);
  }
  if (data === "pay:togglemetode") {
    const pst = paySessions.get(chatId);
    if (!pst) return;
    const list = ["Transfer Bank", "Tunai", "Giro / Cek"];
    const nextIdx = (list.indexOf(pst.metode) + 1) % list.length;
    pst.metode = list[nextIdx];
    return renderPayPreview(chatId, messageId, pst, false);
  }
  if (data === "pay:toggleprio") {
    const pst = paySessions.get(chatId);
    if (!pst) return;
    pst.priority = pst.priority === "fifo" ? "smallest" : "fifo";
    return renderPayPreview(chatId, messageId, pst, false);
  }
  if (data === "pay:preview") {
    const pst = paySessions.get(chatId);
    if (!pst) return;
    return renderPayPreview(chatId, messageId, pst, false);
  }
  if (data === "pay:askconfirm") {
    const pst = paySessions.get(chatId);
    if (!pst) return;
    return renderPayPreview(chatId, messageId, pst, true);
  }
  if (data === "pay:commit") {
    const pst = paySessions.get(chatId);
    if (!pst) return;
    return commitPayHutang(chatId, messageId, pst);
  }

  if (data === "beli:start") {
    return startBeliWizard(chatId, messageId);
  }
  if (data === "beli:cancel") {
    beliSessions.delete(chatId);
    await editMsg(
      chatId,
      messageId,
      "❌ Input pembelian kain dibatalkan. Tidak ada data yang disimpan ke aplikasi.",
      { inline_keyboard: [[{ text: "📋 Menu Utama", callback_data: "cmd:menu" }]] }
    );
    return;
  }
  if (data.startsWith("bsup:")) {
    const bst = beliSessions.get(chatId);
    if (!bst) {
      await editMsg(chatId, messageId, "⚠️ Sesi input pembelian kain sudah kedaluwarsa (bot baru restart). Klik tombol di bawah untuk mulai ulang:", {
        inline_keyboard: [[{ text: "📥 Input Roll Kain Masuk", callback_data: "beli:start" }, { text: "📋 Menu Utama", callback_data: "cmd:menu" }]],
      });
      return;
    }
    const sup = bst.suppliers.find((s) => String(s.id) === data.slice(5));
    if (!sup) return;
    bst.supplier_id = sup.id;
    bst.supplier_nama = sup.nama_supplier;
    bst.step = "kain";
    const kainSlice = bst.kains.slice(0, 14);
    const rows = kainSlice.map((k, idx) => [
      { text: `${idx + 1}. ${k.nama_kain}`, callback_data: `bkain:${k.id}` },
    ]);
    rows.push([{ text: "➕ Ketik Nama Kain Baru", callback_data: "bkain:new" }]);
    rows.push([{ text: "❌ Batal", callback_data: "beli:cancel" }]);
    const detailLines = kainSlice
      .map((k, idx) => `${idx + 1}. <b>${escHtml(k.nama_kain)}</b> (${escHtml(k.warna || "-")}) · ${fmtRp(k.harga_beli || 0)}/m`)
      .join("\n");
    await editMsg(
      chatId,
      messageId,
      `📥 <b>Input Pembelian Kain</b> · Supplier: <b>${escHtml(sup.nama_supplier)}</b>\n\n<b>2/3 · Pilih Jenis Kain (otomatis isi warna &amp; harga terakhir):</b>\n━━━━━━━━━━━━━━━━━━━━━━\n${detailLines}`,
      { inline_keyboard: rows }
    );
    return;
  }
  if (data.startsWith("bkain:")) {
    const bst = beliSessions.get(chatId);
    if (!bst) {
      await editMsg(chatId, messageId, "⚠️ Sesi input pembelian kain sudah kedaluwarsa (bot baru restart). Klik tombol di bawah untuk mulai ulang:", {
        inline_keyboard: [[{ text: "📥 Input Roll Kain Masuk", callback_data: "beli:start" }, { text: "📋 Menu Utama", callback_data: "cmd:menu" }]],
      });
      return;
    }
    const key = data.slice(6);
    if (key === "new") {
      bst.awaitingText = "newkain";
      await editMsg(chatId, messageId, `✏️ Ketik <b>Nama Kain Baru</b> yang masuk (misal: <code>MK 1299 SST</code>):`);
      return;
    }
    const k = bst.kains.find((x) => String(x.id) === key);
    if (!k) return;
    bst.nama_kain = k.nama_kain;
    bst.warna = k.warna || "-";
    bst.harga_meter = Number(k.harga_beli || 0);
    bst.awaitingText = "rolls";
    await editMsg(
      chatId,
      messageId,
      `📥 <b>Input Roll Masuk</b>\n• Supplier: <b>${escHtml(bst.supplier_nama)}</b>\n• Kain: <b>${escHtml(bst.nama_kain)}</b> (${escHtml(bst.warna)}) · ${fmtRp(bst.harga_meter)}/m\n\n<b>3/3 · Ketik atau kirim Voice Note (VN) daftar panjang roll:</b>\nContoh: <code>120, 130,8, 110,2, 95,5</code>`,
      { inline_keyboard: [[{ text: "❌ Batal", callback_data: "beli:cancel" }]] }
    );
    return;
  }
  if (data === "beli:addroll") {
    const bst = beliSessions.get(chatId);
    if (!bst) return;
    bst.awaitingText = "rolls";
    await sendMsg(chatId, `➕ Ketik atau kirim <b>Voice Note (VN)</b> tambahan roll berikutnya (contoh: <code>118,5, 122, 115,4</code>):`);
    return;
  }
  if (data === "beli:editroll") {
    const bst = beliSessions.get(chatId);
    if (!bst || bst.rolls.length === 0) return;
    bst.awaitingText = "editroll";
    await sendMsg(
      chatId,
      `✏️ <b>EDIT / HAPUS ROLL TERTENTU</b> (Total saat ini: ${bst.rolls.length} Roll)\n` +
        `━━━━━━━━━━━━━━━━━━━━━━\n` +
        `Ketik perubahan yang Anda inginkan, setelah itu <b>Preview akan tampil ulang otomatis</b>:\n\n` +
        `• <b>Edit 1 roll</b>: <code>#3 105,5</code> atau <code>3=105,5</code>\n` +
        `• <b>Edit beberapa roll</b>: <code>#3 105, #12 112,5</code>\n` +
        `• <b>Hapus 1 roll</b>: <code>hapus 46</code>\n` +
        `• <b>Hapus banyak / rentang</b>: <code>hapus 46-60</code>`,
      { inline_keyboard: [[{ text: "⬅️ Kembali ke Preview", callback_data: "beli:preview" }]] }
    );
    return;
  }
  if (data === "beli:poproll") {
    const bst = beliSessions.get(chatId);
    if (!bst) return;
    bst.rolls.pop();
    await renderBeliPreview(chatId, messageId, bst, "preview");
    return;
  }
  if (data === "beli:editharga") {
    const bst = beliSessions.get(chatId);
    if (!bst) return;
    bst.awaitingText = "harga";
    await sendMsg(chatId, `💵 Ketik <b>Harga per Meter (Rp)</b> baru (saat ini ${fmtRp(bst.harga_meter)}):`);
    return;
  }
  // ── Callbacks Draft SPK Potong (dari Foto Ceklist Potong / Antrean Cetak) ──
  if (data === "spkdraft:start") {
    beliSessions.delete(chatId);
    return startSpkFromCeklist(chatId, messageId);
  }
  if (data.startsWith("spkdq:")) {
    const poNum = Number(data.slice(6));
    const [master, qRes] = await Promise.all([
      fetchMasterData(),
      apiFetch(`/api/nota-potong-queue?_fresh=1&_t=${Date.now()}`).catch(() => ({})),
    ]);
    const qArr = Array.isArray(qRes?.queue) ? qRes.queue : Array.isArray(qRes?.items) ? qRes.items : [];
    const qHit = qArr.find((q) => Number(q.poNum) === poNum);
    const tukang =
      (qHit?.tukangId ? master.tukangList.find((t) => Number(t.id) === Number(qHit.tukangId)) : null) ||
      (qHit?.tukangNama
        ? master.tukangList.find((t) => String(qHit.tukangNama).toLowerCase().includes(String(t.nama || "").toLowerCase()))
        : null) || master.tukangList[0];
    const kain = qHit?.kainNama
      ? master.allKain.find((k) => String(k.nama_kain || "").toLowerCase() === String(qHit.kainNama).toLowerCase())
      : null;
    const modelNama = qHit?.modelNama || "";
    const specs = getKategoriTechSpecs(master.kategoriList, modelNama);
    const dst = {
      tanggal: getJakartaDateStr(),
      custom_po_number: poNum,
      fromQueue: Boolean(qHit),
      tukang_potong_id: tukang?.id || null,
      tukang_nama: tukang ? `${tukang.nama}${tukang.kode ? ` [${tukang.kode}]` : ""}` : qHit?.tukangNama || "",
      kain_obj: kain || null,
      nama_barang: kain?.nama_kain || qHit?.kainNama || "",
      model: modelNama,
      cmt_nama: qHit?.cmtNama || "",
      meter_kain: 0,
      rollsUsed: [],
      sizeBreakdown: [],
      sizeWarnings: {},
      ...specs,
      awaitingText: null,
      master,
    };
    spkDraftSessions.set(chatId, dst);
    await renderSpkDraftPreview(chatId, messageId, dst, "preview");
    return;
  }
  if (data === "spkdraft:cancel") {
    spkDraftSessions.delete(chatId);
    await editMsg(chatId, messageId, "❌ Pembuatan Draft SPK Potong dibatalkan. Tidak ada data yang disimpan.", {
      inline_keyboard: [[{ text: "📋 Menu Utama", callback_data: "cmd:menu" }]],
    });
    return;
  }
  if (data === "spkdraft:preview") {
    const dst = spkDraftSessions.get(chatId);
    if (!dst) return;
    dst.awaitingText = null;
    await renderSpkDraftPreview(chatId, messageId, dst, "preview");
    return;
  }
  if (data === "spkdraft:choose") {
    const dst = spkDraftSessions.get(chatId);
    if (!dst) return;
    await renderSpkDraftPreview(chatId, messageId, dst, "choose");
    return;
  }
  if (data === "spkdraft:askdraft" || data === "spkdraft:asksave") {
    const dst = spkDraftSessions.get(chatId);
    if (!dst) return;
    await renderSpkDraftPreview(chatId, messageId, dst, "confirm_draft");
    return;
  }
  if (data === "spkdraft:askfinal") {
    const dst = spkDraftSessions.get(chatId);
    if (!dst) return;
    await renderSpkDraftPreview(chatId, messageId, dst, "confirm_final");
    return;
  }
  if (data === "spkdraft:commit" || data === "spkdraft:commit:draft") {
    const dst = spkDraftSessions.get(chatId);
    if (!dst) return;
    return commitSpkDraftToServer(chatId, messageId, dst, "Draft");
  }
  if (data === "spkdraft:commit:final") {
    const dst = spkDraftSessions.get(chatId);
    if (!dst) return;
    return commitSpkDraftToServer(chatId, messageId, dst, "Selesai");
  }
  if (data === "spkdraft:editroll") {
    const dst = spkDraftSessions.get(chatId);
    if (!dst) return;
    dst.awaitingText = "editroll";
    await sendMsg(
      chatId,
      `🧵 <b>EDIT / HAPUS ROLL SPK POTONG</b>\n━━━━━━━━━━━━━━━━━━━━━━\n` +
        `• <b>Edit roll tertentu</b>: <code>#2 110,5</code> atau <code>2=110,5</code>\n` +
        `• <b>Hapus roll</b>: <code>hapus 3</code> atau <code>hapus 3-5</code>\n` +
        `• <b>Isi / ganti semua roll</b>: <code>105, 112,5, 98</code>\n\n` +
        `Setelah dikirim, Preview SPK otomatis tampil ulang!`,
      { inline_keyboard: [[{ text: "⬅️ Kembali ke Preview", callback_data: "spkdraft:preview" }]] }
    );
    return;
  }
  if (data === "spkdraft:editsize") {
    const dst = spkDraftSessions.get(chatId);
    if (!dst) return;
    dst.awaitingText = "editsize";
    await sendMsg(
      chatId,
      `✏️ <b>EDIT RINCIAN SIZE SPK POTONG</b>\nKetik daftar size &amp; jumlah pcs (contoh: <code>S 80, M 120, L 100, XL 60</code> atau <code>28 40, 29 60</code>):`,
      { inline_keyboard: [[{ text: "⬅️ Kembali ke Preview", callback_data: "spkdraft:preview" }]] }
    );
    return;
  }
  if (data === "spkdraft:editpo") {
    const dst = spkDraftSessions.get(chatId);
    if (!dst) return;
    dst.awaitingText = "editpo";
    await sendMsg(
      chatId,
      `🔢 Ketik nomor PO Potong yang diinginkan (contoh: <code>544</code> untuk <code>PO-POT-0544</code>, atau ketik <code>0</code> untuk nomor otomatis):`,
      { inline_keyboard: [[{ text: "⬅️ Kembali ke Preview", callback_data: "spkdraft:preview" }]] }
    );
    return;
  }
  if (data === "spkdraft:edittgl") {
    const dst = spkDraftSessions.get(chatId);
    if (!dst) return;
    await editMsg(
      chatId,
      messageId,
      `📅 <b>ATUR TANGGAL POTONG &amp; TARGET SELESAI JAHIT</b>\n` +
        `• Tgl Potong saat ini : <code>${escHtml(dst.tanggal)}</code>\n` +
        `• Target Jahit saat ini: <code>${escHtml(dst.target_selesai || "(Auto +30 hr)")}</code>\n\n` +
        `Pilih durasi target cepat dari Tanggal Potong, atau ketik tanggal custom:`,
      {
        inline_keyboard: [
          [
            { text: "⏱️ +14 Hari", callback_data: "spkdtgt:14" },
            { text: "⏱️ +21 Hari", callback_data: "spkdtgt:21" },
            { text: "⏱️ +30 Hari", callback_data: "spkdtgt:30" },
          ],
          [{ text: "✏️ Ketik Tanggal Custom (YYYY-MM-DD)", callback_data: "spkdtgl:custom" }],
          [{ text: "⬅️ Kembali ke Preview", callback_data: "spkdraft:preview" }],
        ],
      }
    );
    return;
  }
  if (data.startsWith("spkdtgt:")) {
    const dst = spkDraftSessions.get(chatId);
    if (!dst) return;
    const days = Number(data.slice(8)) || 30;
    const base = new Date(`${dst.tanggal || getJakartaDateStr()}T00:00:00`);
    if (!Number.isNaN(base.getTime())) {
      base.setDate(base.getDate() + days);
      dst.target_selesai = base.toISOString().slice(0, 10);
    }
    await renderSpkDraftPreview(chatId, messageId, dst, "preview");
    return;
  }
  if (data === "spkdtgl:custom") {
    const dst = spkDraftSessions.get(chatId);
    if (!dst) return;
    dst.awaitingText = "edittgl";
    await sendMsg(
      chatId,
      `📅 Ketik tanggal dalam format <code>YYYY-MM-DD</code>:\n• Ubah Target saja: <code>target 2027-01-25</code>\n• Ubah Tgl Potong saja: <code>2026-12-23</code>\n• Ubah keduanya: <code>2026-12-23 2027-01-25</code>`,
      { inline_keyboard: [[{ text: "⬅️ Kembali", callback_data: "spkdraft:preview" }]] }
    );
    return;
  }
  if (data === "spkdraft:picksupir") {
    const dst = spkDraftSessions.get(chatId);
    if (!dst) return;
    const supirs = await apiFetch("/api/supir").catch(() => []);
    dst.supirList = Array.isArray(supirs) ? supirs.filter((s) => s.aktif !== false) : [];
    const rows = dst.supirList.slice(0, 10).map((s) => [
      { text: `🚚 ${s.nama}${s.kendaraan ? ` (${s.kendaraan})` : ""}`, callback_data: `spkdsup:${s.id}` },
    ]);
    rows.push([{ text: "⏭️ Kosongkan Supir", callback_data: "spkdsup:none" }]);
    rows.push([{ text: "⬅️ Kembali", callback_data: "spkdraft:preview" }]);
    await editMsg(chatId, messageId, "🚚 Pilih <b>Supir Pengantar (Karyawan Internal)</b>:", { inline_keyboard: rows });
    return;
  }
  if (data.startsWith("spkdsup:")) {
    const dst = spkDraftSessions.get(chatId);
    if (!dst) return;
    const key = data.slice(8);
    if (key === "none") {
      dst.supir_id = null;
      dst.supir_nama = "";
    } else {
      const s = (dst.supirList || []).find((x) => String(x.id) === key);
      if (s) {
        dst.supir_id = s.id;
        dst.supir_nama = s.nama;
      }
    }
    await renderSpkDraftPreview(chatId, messageId, dst, "preview");
    return;
  }
  if (data === "spkdraft:picktk") {
    const dst = spkDraftSessions.get(chatId);
    if (!dst) return;
    const rows = (dst.master?.tukangList || []).slice(0, 12).map((t) => [
      { text: `✂️ ${t.nama}${t.kode ? ` [${t.kode}]` : ""}`, callback_data: `spkdtk:${t.id}` },
    ]);
    rows.push([{ text: "⬅️ Kembali", callback_data: "spkdraft:preview" }]);
    await editMsg(chatId, messageId, "✂️ Pilih <b>Tukang Potong</b>:", { inline_keyboard: rows });
    return;
  }
  if (data.startsWith("spkdtk:")) {
    const dst = spkDraftSessions.get(chatId);
    if (!dst) return;
    const t = (dst.master?.tukangList || []).find((x) => String(x.id) === data.slice(7));
    if (t) {
      dst.tukang_potong_id = t.id;
      dst.tukang_nama = `${t.nama}${t.kode ? ` [${t.kode}]` : ""}`;
    }
    await renderSpkDraftPreview(chatId, messageId, dst, "preview");
    return;
  }
  if (data === "spkdraft:pickkain") {
    const dst = spkDraftSessions.get(chatId);
    if (!dst) return;
    const list = (dst.master?.allKain || []).slice(0, 14);
    const rows = list.map((k, idx) => [
      { text: `${idx + 1}. ${k.nama_kain}`, callback_data: `spkdkain:${k.id}` },
    ]);
    rows.push([{ text: "⬅️ Kembali", callback_data: "spkdraft:preview" }]);
    await editMsg(
      chatId,
      messageId,
      `🧵 <b>Pilih Nama Kain:</b>\n━━━━━━━━━━━━━━━━━━━━━━\n${formatKainListDetail(list)}`,
      { inline_keyboard: rows }
    );
    return;
  }
  if (data.startsWith("spkdkain:")) {
    const dst = spkDraftSessions.get(chatId);
    if (!dst) return;
    const k = (dst.master?.allKain || []).find((x) => String(x.id) === data.slice(9));
    if (k) {
      dst.kain_obj = k;
      dst.nama_barang = k.nama_kain;
      const curMeters = (Array.isArray(dst.rollsUsed) ? dst.rollsUsed : []).map((r) => Number(r.meter || 0));
      dst.rollsUsed = matchAvailableRollsForKain(k, curMeters);
    }
    await renderSpkDraftPreview(chatId, messageId, dst, "preview");
    return;
  }
  if (data === "spkdraft:pickmodel") {
    const dst = spkDraftSessions.get(chatId);
    if (!dst) return;
    const rows = (dst.master?.kategoriList || []).slice(0, 14).map((c) => [
      { text: `📐 ${c.nama}`, callback_data: `spkdmod:${c.id}` },
    ]);
    rows.push([{ text: "⬅️ Kembali", callback_data: "spkdraft:preview" }]);
    await editMsg(chatId, messageId, "📐 Pilih <b>Model Pola</b> (otomatis isi spek benang/resleting/jahitan):", { inline_keyboard: rows });
    return;
  }
  if (data === "spkdraft:bahan") {
    const dst = spkDraftSessions.get(chatId);
    if (!dst) return;
    const bahanList = await apiFetch("/api/item-pendukung").catch(() => []);
    dst.bahanCatalog = Array.isArray(bahanList) ? bahanList : [];
    const cur = Array.isArray(dst.item_pendukung_used) ? dst.item_pendukung_used : [];
    const rows = [];
    cur.forEach((b, idx) => {
      rows.push([{ text: `🗑️ Hapus: ${b.nama_item} (${fmtNum(b.qty)} ${b.satuan || "Pcs"})`, callback_data: `spkdb_del:${idx}` }]);
    });
    dst.bahanCatalog.slice(0, 14).forEach((ip) => {
      rows.push([{ text: `➕ ${ip.nama} (${ip.satuan || "Pcs"} · Stok ${fmtNum(ip.stok || 0)})`, callback_data: `spkdb_pick:${ip.id}` }]);
    });
    rows.push([{ text: "⬅️ Kembali ke Preview SPK", callback_data: "spkdraft:preview" }]);
    await editMsg(
      chatId,
      messageId,
      `🧷 <b>BAHAN PENDUKUNG (SURAT JALAN GUDANG)</b>\n` +
        `Pilih item bahan pendukung untuk ditambahkan (tersedia tombol perkalian <b>×1, ×2, ×3, ×4, ×6</b> otomatis dari Total Pcs!):`,
      { inline_keyboard: rows }
    );
    return;
  }
  if (data.startsWith("spkdb_del:")) {
    const dst = spkDraftSessions.get(chatId);
    if (!dst) return;
    const idx = Number(data.slice(10));
    if (Array.isArray(dst.item_pendukung_used) && idx >= 0 && idx < dst.item_pendukung_used.length) {
      dst.item_pendukung_used.splice(idx, 1);
    }
    await renderSpkDraftPreview(chatId, messageId, dst, "preview");
    return;
  }
  if (data.startsWith("spkdb_pick:") || data.startsWith("spkdb_src:")) {
    const dst = spkDraftSessions.get(chatId);
    if (!dst) return;
    if (data.startsWith("spkdb_pick:")) {
      const id = data.slice(11);
      const found = (dst.bahanCatalog || []).find((x) => String(x.id) === id);
      if (!found) return;
      dst.pendingBahan = found;
      dst.pendingBahanSrc = dst.pendingBahanSrc || "beli_order";
    } else {
      dst.pendingBahanSrc = data.slice(10);
    }
    const pb = dst.pendingBahan;
    if (!pb) return;
    const totPcs = (dst.sizeBreakdown || []).reduce((s, x) => s + Number(x.jumlah || 0), 0);
    const src = dst.pendingBahanSrc || "beli_order";
    const srcLabel = src === "gudang" ? "📦 Stok Gudang" : src === "cmt" ? "🏭 Dari CMT" : "🛒 Beli Sesuai Order";
    const multRow1 = totPcs > 0
      ? [
          { text: `×1 (${fmtNum(totPcs)})`, callback_data: "spkdb_mult:1" },
          { text: `×2 (${fmtNum(totPcs * 2)})`, callback_data: "spkdb_mult:2" },
          { text: `×3 (${fmtNum(totPcs * 3)})`, callback_data: "spkdb_mult:3" },
        ]
      : [];
    const multRow2 = totPcs > 0
      ? [
          { text: `×4 (${fmtNum(totPcs * 4)})`, callback_data: "spkdb_mult:4" },
          { text: `×6 (${fmtNum(totPcs * 6)})`, callback_data: "spkdb_mult:6" },
          { text: "✏️ Ketik Manual", callback_data: "spkdb_manual" },
        ]
      : [{ text: "✏️ Ketik Jumlah Manual", callback_data: "spkdb_manual" }];

    await editMsg(
      chatId,
      messageId,
      `🧷 <b>ATUR JUMLAH &amp; SUMBER BAHAN PENDUKUNG</b>\n` +
        `━━━━━━━━━━━━━━━━━━━━━━\n` +
        `• Item   : <b>${escHtml(pb.nama)}</b> (${escHtml(pb.satuan || "Pcs")})\n` +
        `• Harga  : ${fmtRp(pb.harga_beli || 0)} · Stok Gudang: <b>${fmtNum(pb.stok || 0)}</b>\n` +
        `• Target : <b>${fmtNum(totPcs)} pcs</b>\n` +
        `• Sumber : <b>${srcLabel}</b>\n` +
        `━━━━━━━━━━━━━━━━━━━━━━\n` +
        `Pilih <b>Sumber</b> lalu klik <b>Perkalian (×1 s/d ×6)</b>:`,
      {
        inline_keyboard: [
          [
            { text: `${src === "beli_order" ? "• " : ""}🛒 Beli Order`, callback_data: "spkdb_src:beli_order" },
            { text: `${src === "cmt" ? "• " : ""}🏭 Dari CMT`, callback_data: "spkdb_src:cmt" },
            { text: `${src === "gudang" ? "• " : ""}📦 Gudang`, callback_data: "spkdb_src:gudang" },
          ],
          ...(multRow1.length ? [multRow1] : []),
          multRow2,
          [{ text: "⬅️ Kembali", callback_data: "spkdraft:bahan" }],
        ],
      }
    );
    return;
  }
  if (data.startsWith("spkdb_mult:")) {
    const dst = spkDraftSessions.get(chatId);
    if (!dst || !dst.pendingBahan) return;
    const mult = Number(data.slice(11)) || 1;
    const totPcs = (dst.sizeBreakdown || []).reduce((s, x) => s + Number(x.jumlah || 0), 0);
    const qty = Math.max(1, totPcs * mult);
    const pb = dst.pendingBahan;
    if (!Array.isArray(dst.item_pendukung_used)) dst.item_pendukung_used = [];
    dst.item_pendukung_used.push({
      item_id: pb.id,
      nama_item: pb.nama,
      kategori: pb.kategori || "Aksesoris",
      qty,
      satuan: pb.satuan || "Pcs",
      sumber: dst.pendingBahanSrc || "beli_order",
      harga_beli: Number(pb.harga_beli || 0),
    });
    dst.pendingBahan = null;
    await renderSpkDraftPreview(chatId, messageId, dst, "preview");
    return;
  }
  if (data === "spkdb_manual") {
    const dst = spkDraftSessions.get(chatId);
    if (!dst || !dst.pendingBahan) return;
    dst.awaitingText = "bahan_qty";
    await sendMsg(chatId, `✏️ Ketik jumlah <b>${escHtml(dst.pendingBahan.nama)}</b> (${escHtml(dst.pendingBahan.satuan || "Pcs")}):`);
    return;
  }
  if (data.startsWith("spkdmod:")) {
    const dst = spkDraftSessions.get(chatId);
    if (!dst) return;
    const c = (dst.master?.kategoriList || []).find((x) => String(x.id) === data.slice(8));
    if (c) {
      dst.model = c.nama;
      const specs = getKategoriTechSpecs(dst.master?.kategoriList, c.nama);
      dst.jenis_jahitan = specs.jenis_jahitan;
      dst.tipe_benang = specs.tipe_benang;
      dst.tipe_resleting = specs.tipe_resleting;
      dst.catatan_jahitan = specs.catatan_jahitan;
      dst.target_warna = specs.target_warna;
    }
    await renderSpkDraftPreview(chatId, messageId, dst, "preview");
    return;
  }

  if (data.startsWith("potdetail:")) {
    return sendPotongDetail(chatId, messageId, data.slice(10));
  }
  if (data === "photo:rescan") {
    const last = lastPhotoByChat.get(chatId);
    if (!last?.msg) {
      await sendMsg(chatId, "⚠️ Foto terakhir tidak ditemukan di memori. Silakan kirim ulang fotonya.");
      return;
    }
    // Kembalikan state roll sebelum foto tadi agar tidak menggandakan daftar roll saat scan ulang!
    if (last.hadActiveBeli) {
      const curBeli = beliSessions.get(chatId);
      if (curBeli) {
        curBeli.rolls = [...(last.prevRollsSnapshot || [])];
        curBeli.rollWarnings = { ...(last.prevWarningsSnapshot || {}) };
      }
    } else {
      beliSessions.delete(chatId);
      spkDraftSessions.delete(chatId);
      bahanPhotoSessions.delete(chatId);
    }
    await handlePhotoMessage(last.msg, { isRescan: true });
    return;
  }
  if (data === "rekap:settime") return sendRekapTimeSettings(chatId, messageId);
  if (data === "rekap:toggle") {
    if (!isOwner(chatId)) return;
    const cur = readBotSettings();
    writeBotSettings({ tutupHariEnabled: !cur.tutupHariEnabled });
    return sendRekapTimeSettings(chatId, messageId);
  }
  if (data === "rekap:custom") {
    if (!isOwner(chatId)) return;
    settingsAwaitingTime.add(chatId);
    await sendMsg(chatId, "✏️ Ketik jam Rekap Tutup Hari Otomatis (format 24 jam WIB, contoh: <code>19:30</code> atau <code>21:15</code>):");
    return;
  }
  if (data.startsWith("rekap:time:")) {
    if (!isOwner(chatId)) return;
    const tStr = data.slice(11);
    writeBotSettings({ tutupHariTime: tStr, tutupHariEnabled: true });
    return sendRekapTimeSettings(chatId, messageId);
  }
  if (data === "cmd:tutuphari") return sendRekapTutupHari(chatId, messageId, false);
  // ── Callbacks Pengingat Deadline & WA Baileys ──
  if (data === "dl:settings") return sendDeadlineSettings(chatId, messageId);
  if (data === "dl:watoggle") {
    if (!isOwner(chatId)) return;
    const cur = readBotSettings();
    writeBotSettings({ waAutoEnabled: !cur.waAutoEnabled });
    return sendDeadlineSettings(chatId, messageId);
  }
  if (data === "dl:waevtoggle") {
    if (!isOwner(chatId)) return;
    const cur = readBotSettings();
    writeBotSettings({ waAutoNotifyEvents: !cur.waAutoNotifyEvents });
    return sendDeadlineSettings(chatId, messageId);
  }
  if (data === "dl:wastalledtoggle") {
    if (!isOwner(chatId)) return;
    const cur = readBotSettings();
    writeBotSettings({ waAutoStalledEnabled: !cur.waAutoStalledEnabled });
    return sendDeadlineSettings(chatId, messageId);
  }
  if (data === "dl:stalled:ask") return renderStalledWaPreview(chatId, messageId);
  if (data === "dl:stalled:send") {
    if (!isOwner(chatId)) return;
    return executeStalledWaBlast(chatId, messageId);
  }

  // ── Callbacks Ubah Target Deadline PO ──
  if (data === "podl:cancel") {
    poDeadlineSessions.delete(chatId);
    return editMsg(chatId, messageId, "❌ Perubahan target deadline PO dibatalkan.", {
      inline_keyboard: [[{ text: "⏰ Kembali ke Deadline", callback_data: "cmd:deadline" }, { text: "📋 Menu Utama", callback_data: "cmd:menu" }]],
    });
  }
  if (data.startsWith("podl:edit:")) {
    return startEditPoDeadline(chatId, messageId, Number(data.slice(10)));
  }
  if (data.startsWith("podl:pick:")) {
    const pdl = poDeadlineSessions.get(chatId);
    if (!pdl) return;
    pdl.newTarget = data.slice(10);
    pdl.awaitingText = null;
    return renderPoDeadlinePreview(chatId, messageId, pdl);
  }
  if (data === "podl:commit:wa") return commitPoDeadline(chatId, messageId, true);
  if (data === "podl:commit:nowa") return commitPoDeadline(chatId, messageId, false);

  // ── Callbacks Kirim WA Event (Slip Gaji / PO Baru) ──
  if (data.startsWith("wasend:ask:")) return renderWaSinglePreview(chatId, messageId, data.slice(11));
  if (data.startsWith("wasend:do:")) return executeWaSingleSend(chatId, messageId, data.slice(10));

  // ── Callbacks ACC / Tolak Minta Kerjaan CMT (/minta) ──
  if (data === "req:list") return sendVendorRequestList(chatId, messageId);
  if (data.startsWith("req:ask:")) {
    const [, , act, rid] = data.split(":");
    return askVendorRequestAction(chatId, messageId, act, rid);
  }
  if (data.startsWith("req:do:")) {
    const [, , act, rid] = data.split(":");
    return commitVendorRequestAction(chatId, messageId, act, rid);
  }
  if (data.startsWith("req:tolak:")) {
    const [, , rid, kind] = data.split(":");
    if (kind === "custom") {
      reqTolakSessions.set(chatId, rid);
      await sendMsg(chatId, `✍️ Ketik alasan penolakan untuk permohonan <b>#${escHtml(rid)}</b>:`);
      return;
    }
    const reason =
      kind === "progres"
        ? "Progres PO aktif belum mencapai target minimal. Selesaikan PO berjalan terlebih dahulu."
        : "Stok kain untuk batch ini sedang dialihkan / sudah habis.";
    return commitVendorRequestAction(chatId, messageId, "tolak", rid, reason);
  }

  // ── Callbacks Export Laporan Excel (.csv) ──
  if (data === "exp:menu") return sendExportMenu(chatId, messageId);
  if (data === "exp:gaji" || data === "exp:kasbon" || data === "exp:kain" || data === "exp:hutang") {
    return executeCsvExport(chatId, messageId, data.slice(4));
  }
  if (data === "dl:days:custom") {
    if (!isOwner(chatId)) return;
    settingsAwaitingDeadline.set(chatId, "days");
    await sendMsg(chatId, "✏️ Ketik berapa hari sebelum deadline pengingat dikirim (1–30, contoh: <code>4</code> untuk H-4):");
    return;
  }
  if (data.startsWith("dl:days:")) {
    if (!isOwner(chatId)) return;
    const n = Number(data.slice(8));
    if (Number.isFinite(n) && n >= 1 && n <= 30) {
      writeBotSettings({ deadlineDaysBefore: Math.round(n) });
    }
    return sendDeadlineSettings(chatId, messageId);
  }
  if (data === "dl:watime:custom") {
    if (!isOwner(chatId)) return;
    settingsAwaitingDeadline.set(chatId, "watime");
    await sendMsg(chatId, "✏️ Ketik jam kirim WA pengingat otomatis (format 24 jam WIB, contoh: <code>08:30</code>):");
    return;
  }
  if (data.startsWith("dl:watime:")) {
    if (!isOwner(chatId)) return;
    const jam = data.slice(10);
    if (/^\d{2}:\d{2}$/.test(jam)) {
      writeBotSettings({ waAutoTime: jam, waAutoEnabled: true });
    }
    return sendDeadlineSettings(chatId, messageId);
  }
  if (data === "dl:wa:ask") return renderWaDeadlinePreview(chatId, messageId);
  if (data === "dl:wa:qr") {
    if (!isOwner(chatId)) return;
    const waStatus = await getWaBridgeStatus();
    if (!waStatus) {
      return sendMsg(chatId, "🔴 WA Bridge belum aktif di PC Server. Jalankan <code>node wa-baileys-bridge.mjs</code> terlebih dahulu.");
    }
    if (waStatus.connected) {
      return sendMsg(chatId, `🟢 WhatsApp Baileys sudah terhubung (${escHtml(waStatus.user || waStatus.phone || "Aktif")})!`);
    }
    if (!waStatus.qr) {
      return sendMsg(chatId, "⏳ QR Code sedang dibuat, coba klik lagi 3 detik lagi.");
    }
    const qrUrl = `https://api.qrserver.com/v1/create-qr-code/?size=360x360&margin=16&data=${encodeURIComponent(waStatus.qr)}`;
    await tgCall("sendPhoto", {
      chat_id: chatId,
      photo: qrUrl,
      caption:
        "📲 <b>SCAN QR WHATSAPP INI</b>\n" +
        "Buka WhatsApp HP → <b>Perangkat Tertaut → Tautkan Perangkat</b> → scan QR ini.\n" +
        "<i>(Jika QR kedaluwarsa, klik tombol Tampilkan QR lagi)</i>",
      parse_mode: "HTML",
    });
    return;
  }
  if (data === "dl:wa:send") {
    if (!isOwner(chatId)) return;
    return executeWaDeadlineBlast(chatId, messageId, false);
  }

  // ── Callbacks Rekap Gaji (/gaji) ──
  if (data === "gaji:tukang") return sendRekapGaji(chatId, messageId, "tukang");
  if (data === "gaji:vendor") return sendRekapGaji(chatId, messageId, "vendor");
  if (data === "gaji:kasbon") return sendRekapGaji(chatId, messageId, "kasbon");
  if (data.startsWith("gaji:tk:")) return sendDetailGajiTukang(chatId, messageId, Number(data.slice(8)));
  if (data.startsWith("gaji:pay:")) {
    const [, , entityType, entityId, usePotong] = data.split(":");
    return renderGajiPayPreview(chatId, messageId, entityType, Number(entityId), usePotong === "1");
  }
  if (data === "gaji:commit") return commitGajiPay(chatId, messageId);

  // ── Callbacks Piutang / Kasbon Karyawan (/kasbon) ──
  if (data === "kasbon:menu") return startKasbonMenu(chatId, messageId);
  if (data === "kasbon:cancel") {
    kasbonSessions.delete(chatId);
    await editMsg(chatId, messageId, "❌ Pencatatan / edit kasbon dibatalkan.", {
      inline_keyboard: [[{ text: "💳 Daftar Kasbon", callback_data: "kasbon:menu" }, { text: "📋 Menu Utama", callback_data: "cmd:menu" }]],
    });
    return;
  }
  if (data === "kasbon:new" || data === "kasbon:start") {
    if (!isOwner(chatId)) return;
    const res = await apiFetch(`/api/piutang-karyawan?_fresh=1&_t=${Date.now()}`).catch(() => ({}));
    const kst = {
      mode: "create",
      editId: null,
      tanggal: getJakartaDateStr(),
      tipe_akun: "karyawan",
      akun_id: null,
      nama_akun: "",
      nominal: 0,
      keterangan: "",
      prevSisaAkun: 0,
      accounts: Array.isArray(res?.accounts) ? res.accounts : [],
      rekapAkun: Array.isArray(res?.rekapAkun) ? res.rekapAkun : [],
      awaitingText: null,
    };
    kasbonSessions.set(chatId, kst);
    return startKasbonPickAccount(chatId, messageId, kst, 0);
  }
  if (data === "kasbon:pickacc") {
    const kst = kasbonSessions.get(chatId);
    if (!kst) return;
    return startKasbonPickAccount(chatId, messageId, kst, 0);
  }
  if (data.startsWith("kasbon:accpg:")) {
    const kst = kasbonSessions.get(chatId);
    if (!kst) return;
    return startKasbonPickAccount(chatId, messageId, kst, Number(data.slice(13)) || 0);
  }
  if (data === "kasbon:acc:manual") {
    const kst = kasbonSessions.get(chatId);
    if (!kst) return;
    kst.awaitingText = "custom_akun";
    await sendMsg(chatId, "✍️ Ketik nama karyawan / penerima kasbon (contoh: <code>Budi Gudang</code>):");
    return;
  }
  if (data.startsWith("kasbon:acc:")) {
    const kst = kasbonSessions.get(chatId);
    if (!kst) return;
    const idx = Number(data.slice(11));
    const acc = (kst.accounts || [])[idx];
    if (!acc) return;
    kst.tipe_akun = acc.tipe_akun;
    kst.akun_id = acc.akun_id;
    kst.nama_akun = acc.nama_akun;
    const prevRec = (kst.rekapAkun || []).find(
      (r) =>
        (acc.akun_id != null && r.tipe_akun === acc.tipe_akun && Number(r.akun_id) === Number(acc.akun_id)) ||
        String(r.nama_akun || "").toLowerCase() === String(acc.nama_akun || "").toLowerCase()
    );
    kst.prevSisaAkun = Number(prevRec?.total_sisa || 0);
    if (kst.nominal > 0) {
      return renderKasbonPreview(chatId, messageId, kst, false);
    }
    kst.awaitingText = "nominal";
    await editMsg(
      chatId,
      messageId,
      `👤 Akun terpilih: <b>${escHtml(acc.nama_akun)}</b>\n` +
        `• Sisa kasbon sebelumnya: <b>${fmtRp(kst.prevSisaAkun)}</b>\n\n` +
        `Ketik nominal kasbon baru (bisa sekalian keterangan, contoh: <code>500rb keperluan keluarga</code> atau <code>1jt</code>):`,
      { inline_keyboard: [[{ text: "❌ Batal", callback_data: "kasbon:cancel" }]] }
    );
    return;
  }
  if (data === "kasbon:editnom") {
    const kst = kasbonSessions.get(chatId);
    if (!kst) return;
    kst.awaitingText = "nominal";
    await sendMsg(chatId, `✏️ Ketik nominal kasbon baru untuk <b>${escHtml(kst.nama_akun)}</b> (saat ini ${fmtRp(kst.nominal)}):`);
    return;
  }
  if (data === "kasbon:editket") {
    const kst = kasbonSessions.get(chatId);
    if (!kst) return;
    kst.awaitingText = "ket";
    await sendMsg(chatId, `📝 Ketik keterangan kasbon baru (saat ini: <i>${escHtml(kst.keterangan || "-")}</i>):`);
    return;
  }
  if (data === "kasbon:backprev") {
    const kst = kasbonSessions.get(chatId);
    if (!kst) return;
    kst.awaitingText = null;
    return renderKasbonPreview(chatId, messageId, kst, false);
  }
  if (data === "kasbon:confirm") {
    const kst = kasbonSessions.get(chatId);
    if (!kst) return;
    return renderKasbonPreview(chatId, messageId, kst, true);
  }
  if (data === "kasbon:commit") {
    const kst = kasbonSessions.get(chatId);
    if (!kst) return;
    return commitKasbon(chatId, messageId, kst);
  }
  if (data.startsWith("kasbon:edit:")) {
    if (!isOwner(chatId)) return;
    const id = Number(data.slice(12));
    const res = await apiFetch(`/api/piutang-karyawan?_fresh=1&_t=${Date.now()}`).catch(() => ({}));
    const it = (Array.isArray(res?.items) ? res.items : []).find((x) => Number(x.id) === id);
    if (!it) return editMsg(chatId, messageId, `⚠️ Kasbon #${id} tidak ditemukan.`);
    const rekap = Array.isArray(res?.rekapAkun) ? res.rekapAkun : [];
    const prevRec = rekap.find(
      (r) =>
        (it.akun_id != null && r.tipe_akun === it.tipe_akun && Number(r.akun_id) === Number(it.akun_id)) ||
        String(r.nama_akun || "").toLowerCase() === String(it.nama_akun || "").toLowerCase()
    );
    const kst = {
      mode: "edit",
      editId: it.id,
      tanggal: it.tanggal,
      tipe_akun: it.tipe_akun,
      akun_id: it.akun_id,
      nama_akun: it.nama_akun,
      nominal: Number(it.nominal || 0),
      jumlah_dibayar: Number(it.jumlah_dibayar || 0),
      origSisaItem: Number(it.sisa || 0),
      keterangan: it.keterangan || "",
      prevSisaAkun: Number(prevRec?.total_sisa || it.sisa || 0),
      accounts: Array.isArray(res?.accounts) ? res.accounts : [],
      rekapAkun: rekap,
      awaitingText: null,
    };
    kasbonSessions.set(chatId, kst);
    return renderKasbonPreview(chatId, messageId, kst, false);
  }
  if (data === "kasbon:cicil:metode") {
    const kst = kasbonSessions.get(chatId);
    if (!kst) return;
    const opts = ["Potong Gaji", "Tunai", "Transfer Bank"];
    const nextIdx = (opts.indexOf(kst.cicilMetode || "Potong Gaji") + 1) % opts.length;
    kst.cicilMetode = opts[nextIdx];
    return renderKasbonCicilPreview(chatId, messageId, kst, false);
  }
  if (data === "kasbon:cicil:editnom") {
    const kst = kasbonSessions.get(chatId);
    if (!kst) return;
    kst.awaitingText = "cicil_nominal";
    await sendMsg(chatId, `✏️ Ketik nominal cicilan / potong gaji (maks ${fmtRp(kst.origSisaItem)}):`);
    return;
  }
  if (data === "kasbon:cicil:back") {
    const kst = kasbonSessions.get(chatId);
    if (!kst) return;
    return renderKasbonCicilPreview(chatId, messageId, kst, false);
  }
  if (data === "kasbon:cicil:confirm") {
    const kst = kasbonSessions.get(chatId);
    if (!kst) return;
    return renderKasbonCicilPreview(chatId, messageId, kst, true);
  }
  if (data === "kasbon:cicil:commit") {
    const kst = kasbonSessions.get(chatId);
    if (!kst) return;
    return commitKasbonCicil(chatId, messageId, kst);
  }
  if (data.startsWith("kasbon:cicil:")) {
    if (!isOwner(chatId)) return;
    const id = Number(data.slice(13));
    const res = await apiFetch(`/api/piutang-karyawan?_fresh=1&_t=${Date.now()}`).catch(() => ({}));
    const it = (Array.isArray(res?.items) ? res.items : []).find((x) => Number(x.id) === id);
    if (!it) return editMsg(chatId, messageId, `⚠️ Kasbon #${id} tidak ditemukan.`);
    const kst = {
      mode: "cicil",
      editId: it.id,
      nama_akun: it.nama_akun,
      origSisaItem: Number(it.sisa || 0),
      cicilNominal: Number(it.sisa || 0),
      cicilMetode: "Potong Gaji",
      awaitingText: null,
    };
    kasbonSessions.set(chatId, kst);
    return renderKasbonCicilPreview(chatId, messageId, kst, false);
  }
  if (data === "upd:ask") {
    if (!isOwner(chatId)) return sendMsg(chatId, "🔒 Hanya Owner yang boleh update bot.");
    await editMsg(
      chatId,
      messageId,
      `🔄 <b>KONFIRMASI UPDATE BOT DARI GITHUB</b>\nBot akan mengunduh versi terbaru <code>telegram-print-bot.mjs</code> lalu restart otomatis (±3 detik). Lanjutkan?`,
      { inline_keyboard: [[{ text: "✅ YA, UPDATE & RESTART SEKARANG", callback_data: "upd:confirm" }], [{ text: "❌ Batal", callback_data: "cmd:menu" }]] }
    );
    return;
  }
  if (data === "upd:confirm") return executeSelfUpdate(chatId, messageId);
  if (data === "bahanphoto:cancel") {
    bahanPhotoSessions.delete(chatId);
    await editMsg(chatId, messageId, "❌ Scan nota bahan pendukung dibatalkan.", {
      inline_keyboard: [[{ text: "📋 Menu Utama", callback_data: "cmd:menu" }]],
    });
    return;
  }
  if (data === "bahanphoto:commit") {
    const st = bahanPhotoSessions.get(chatId);
    if (!st) return;
    if (!isOwner(chatId)) return editMsg(chatId, messageId, "🔒 Hanya Owner yang boleh menyimpan stok bahan pendukung.");
    return commitBahanPhoto(chatId, messageId, st);
  }
  if (data === "beli:toggleunit") {
    const bst = beliSessions.get(chatId);
    if (!bst) return;
    bst.convertYardToMeter = !bst.convertYardToMeter;
    await renderBeliPreview(chatId, messageId, bst, "preview");
    return;
  }
  if (data === "beli:togglepay") {
    const bst = beliSessions.get(chatId);
    if (!bst) return;
    const order = ["Tempo", "Transfer Bank", "Tunai"];
    const nextIdx = (order.indexOf(bst.metode_pembayaran) + 1) % order.length;
    bst.metode_pembayaran = order[nextIdx];
    await renderBeliPreview(chatId, messageId, bst, "preview");
    return;
  }
  if (data === "beli:createsup") {
    const bst = beliSessions.get(chatId);
    if (!bst || !bst.supplier_nama) return;
    if (!isOwner(chatId)) return sendMsg(chatId, "🔒 Hanya Owner yang dapat menambah supplier baru.");
    try {
      await apiFetch("/api/supplier", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ nama_supplier: bst.supplier_nama, jenis_material: "Kain" }),
      });
      apiCache.delete("/api/supplier");
      const freshSups = await apiFetch(`/api/supplier?_fresh=1&_t=${Date.now()}`);
      const list = Array.isArray(freshSups) ? freshSups : [];
      const created = list.find((s) => String(s.nama_supplier || "").toLowerCase() === String(bst.supplier_nama).toLowerCase());
      if (created) {
        bst.supplier_id = created.id;
        bst.supplier_nama = created.nama_supplier;
        bst.suppliers = list;
      }
      await renderBeliPreview(chatId, messageId, bst, "preview");
    } catch (e) {
      await sendMsg(chatId, `❌ Gagal menambah supplier baru: <code>${escHtml(e.message)}</code>`);
    }
    return;
  }
  if (data === "beli:picksup") {
    const bst = beliSessions.get(chatId);
    if (!bst) return;
    const sups = Array.isArray(bst.suppliers) ? bst.suppliers : [];
    const rows = [];
    for (let i = 0; i < sups.length; i += 2) {
      rows.push(
        sups.slice(i, i + 2).map((s) => ({
          text: `${Number(s.id) === Number(bst.supplier_id) ? "✅ " : ""}${s.nama_supplier.slice(0, 22)}`,
          callback_data: `beli:setsup:${s.id}`,
        }))
      );
    }
    rows.push([{ text: "⬅️ Kembali ke Preview", callback_data: "beli:preview" }]);
    await editMsg(chatId, messageId, "🏭 <b>PILIH SUPPLIER PEMBELIAN KAIN:</b>", { inline_keyboard: rows });
    return;
  }
  if (data.startsWith("beli:setsup:")) {
    const bst = beliSessions.get(chatId);
    if (!bst) return;
    const sid = Number(data.slice(12));
    const sup = (bst.suppliers || []).find((s) => Number(s.id) === sid);
    if (sup) {
      bst.supplier_id = sup.id;
      bst.supplier_nama = sup.nama_supplier;
    }
    await renderBeliPreview(chatId, messageId, bst, "preview");
    return;
  }
  if (data === "beli:pickkain") {
    const bst = beliSessions.get(chatId);
    if (!bst) return;
    const kains = Array.isArray(bst.kains) ? bst.kains.slice(0, 14) : [];
    const rows = [];
    for (let i = 0; i < kains.length; i += 2) {
      rows.push(
        kains.slice(i, i + 2).map((k) => ({
          text: `${k.nama_kain.slice(0, 16)}${k.warna && k.warna !== "-" ? ` (${k.warna.slice(0, 6)})` : ""}`,
          callback_data: `beli:setkain:${k.id}`,
        }))
      );
    }
    rows.push([{ text: "✍️ Ketik Nama Kain & Warna Manual", callback_data: "beli:typekain" }]);
    rows.push([{ text: "⬅️ Kembali ke Preview", callback_data: "beli:preview" }]);
    await editMsg(chatId, messageId, "🧵 <b>PILIH KAIN DARI KATALOG ATAU KETIK BARU:</b>", { inline_keyboard: rows });
    return;
  }
  if (data.startsWith("beli:setkain:")) {
    const bst = beliSessions.get(chatId);
    if (!bst) return;
    const kid = Number(data.slice(13));
    const k = (bst.kains || []).find((x) => Number(x.id) === kid);
    if (k) {
      bst.nama_kain = k.nama_kain;
      bst.warna = k.warna || "-";
      if (!bst.harga_meter && Number(k.harga_beli || 0) > 0) bst.harga_meter = Number(k.harga_beli);
    }
    await renderBeliPreview(chatId, messageId, bst, "preview");
    return;
  }
  if (data === "beli:typekain") {
    const bst = beliSessions.get(chatId);
    if (!bst) return;
    bst.awaitingText = "editkain";
    await sendMsg(chatId, "✍️ Ketik <b>Nama Kain</b> (atau <code>Nama Kain / Warna</code>, contoh: <code>RAYON TWILL / WINE</code>):");
    return;
  }
  if (data === "beli:edittgl") {
    const bst = beliSessions.get(chatId);
    if (!bst) return;
    bst.awaitingText = "tgl";
    await sendMsg(chatId, `📅 Ketik tanggal nota (format <code>YYYY-MM-DD</code>, saat ini <code>${escHtml(bst.tanggal)}</code>):`);
    return;
  }
  if (data === "beli:preview") {
    const bst = beliSessions.get(chatId);
    if (!bst) return;
    await renderBeliPreview(chatId, messageId, bst, "preview");
    return;
  }
  if (data === "beli:choose") {
    const bst = beliSessions.get(chatId);
    if (!bst) return;
    await renderBeliPreview(chatId, messageId, bst, "choose");
    return;
  }
  if (data === "beli:askdraft") {
    const bst = beliSessions.get(chatId);
    if (!bst) return;
    await renderBeliPreview(chatId, messageId, bst, "confirm_draft");
    return;
  }
  if (data === "beli:savedraft") {
    const bst = beliSessions.get(chatId);
    if (!bst) return;
    await saveBeliAsDraft(chatId, messageId, bst);
    return;
  }
  if (data === "beli:askfinal" || data === "beli:askconfirm") {
    const bst = beliSessions.get(chatId);
    if (!bst) return;
    await renderBeliPreview(chatId, messageId, bst, "confirm_final");
    return;
  }
  if (data === "beli:listdraft") {
    const drafts = readBeliDrafts();
    if (drafts.length === 0) {
      await editMsg(chatId, messageId, "📂 Belum ada draft pembelian kain yang tersimpan.", {
        inline_keyboard: [[{ text: "📥 Input Pembelian Baru", callback_data: "beli:start" }]],
      });
      return;
    }
    const lines = drafts.map((d, i) => {
      const m = Math.round((d.rolls || []).reduce((s, v) => s + Number(v || 0), 0) * 100) / 100;
      return `${i + 1}. <code>${d.draftId}</code> · <b>${escHtml(d.supplier_nama)}</b>\n   └ ${escHtml(d.nama_kain)} · <b>${(d.rolls || []).length} Roll</b> (${m.toLocaleString("id-ID")} m) · <i>${escHtml(d.savedAt)}</i>`;
    });
    const kbRows = drafts.slice(0, 8).map((d) => [
      { text: `📂 Lanjut: ${d.nama_kain} (${(d.rolls || []).length} Roll)`, callback_data: `beli:loaddraft:${d.draftId}` },
      { text: `🗑️`, callback_data: `beli:deldraft:${d.draftId}` },
    ]);
    kbRows.push([{ text: "📥 Input Baru", callback_data: "beli:start" }, { text: "📋 Menu Utama", callback_data: "cmd:menu" }]);
    await editMsg(
      chatId,
      messageId,
      `📂 <b>DAFTAR DRAFT PEMBELIAN KAIN (${drafts.length})</b>\n━━━━━━━━━━━━━━━━━━━━━━\n${lines.join("\n\n")}`,
      { inline_keyboard: kbRows }
    );
    return;
  }
  if (data.startsWith("beli:loaddraft:")) {
    const draftId = data.slice(13);
    const d = readBeliDrafts().find((x) => x.draftId === draftId);
    if (!d) {
      await editMsg(chatId, messageId, "⚠️ Draft tidak ditemukan atau sudah dihapus.");
      return;
    }
    const [supRes, kainRes] = await Promise.all([apiFetch("/api/supplier").catch(() => []), apiFetch("/api/kain").catch(() => [])]);
    const bst = {
      ...d,
      rolls: [...(d.rolls || [])],
      suppliers: Array.isArray(supRes) ? supRes : [],
      kains: Array.isArray(kainRes) ? kainRes : [],
      awaitingText: null,
    };
    beliSessions.set(chatId, bst);
    await renderBeliPreview(chatId, messageId, bst, "preview");
    return;
  }
  if (data.startsWith("beli:deldraft:")) {
    const draftId = data.slice(12);
    writeBeliDrafts(readBeliDrafts().filter((x) => x.draftId !== draftId));
    await handleCallback({ ...cb, data: "beli:listdraft" });
    return;
  }
  if (data === "beli:commit") {
    const bst = beliSessions.get(chatId);
    if (!bst) return;
    await commitBeliToServer(chatId, messageId, bst);
    return;
  }

  if (data.startsWith("kainpg:")) {
    return sendStokKain(chatId, messageId, Number(data.slice(7)) || 0);
  }
  if (data.startsWith("rolls:")) {
    const [, kainId, flt, pg] = data.split(":");
    return sendDetailRolls(chatId, messageId, kainId, flt || "all", Number(pg) || 0);
  }
  if (data.startsWith("bahanpg:")) {
    return sendBahanPendukung(chatId, messageId, Number(data.slice(8)) || 0);
  }
  if (data.startsWith("cmtpg:")) {
    return sendBebanCmt(chatId, messageId, Number(data.slice(6)) || 0);
  }
  if (data.startsWith("potpg:")) {
    const [, flt, pg] = data.split(":");
    return sendDaftarPotong(chatId, messageId, flt || "all", Number(pg) || 0);
  }
  if (data.startsWith("popg:")) {
    const [, flt, pg] = data.split(":");
    return sendDaftarPo(chatId, messageId, flt || "aktif", Number(pg) || 0);
  }
  if (data.startsWith("hutpg:")) {
    return sendRekapHutang(chatId, messageId, Number(data.slice(6)) || 0);
  }
  if (data.startsWith("brgpg:")) {
    return sendStokBarangJadi(chatId, messageId, Number(data.slice(6)) || 0);
  }
  if (data.startsWith("tkpg:")) {
    return sendTukangPotong(chatId, messageId, Number(data.slice(5)) || 0);
  }
  if (data.startsWith("alurpg:")) {
    return sendAlurProduksi(chatId, messageId, Number(data.slice(7)) || 0);
  }
  if (data.startsWith("belipg:")) {
    return sendPembelianKain(chatId, messageId, Number(data.slice(7)) || 0);
  }
  if (data.startsWith("onlpg:")) {
    return sendPenjualanOnline(chatId, messageId, Number(data.slice(6)) || 0);
  }
  if (data.startsWith("piupg:")) {
    return sendPiutang(chatId, messageId, Number(data.slice(6)) || 0);
  }
  if (data.startsWith("retpg:")) {
    return sendReturOnline(chatId, messageId, Number(data.slice(6)) || 0);
  }

  if (data === "hub:sistem" || data === "sys:monitor") {
    if (data === "sys:monitor") return sendMonitorSettings(chatId, messageId);
    return sendSubMenuHub(chatId, messageId, "sistem");
  }
  if (data === "sys:togglemon") {
    if (!isOwner(chatId)) return;
    const cur = readBotSettings();
    writeBotSettings({ monitorEnabled: !cur.monitorEnabled });
    return sendMonitorSettings(chatId, messageId);
  }
  if (data === "sys:sethb") {
    if (!isOwner(chatId)) return;
    settingsAwaitingHeartbeat.add(chatId);
    await sendMsg(
      chatId,
      `🔗 <b>PASANG CLOUD HEARTBEAT (HEALTHCHECKS.IO — GRATIS)</b>\n\n` +
        `1. Buka <code>https://healthchecks.io</code> (daftar gratis)\n` +
        `2. Buat 1 Check: <b>Period = 2 minutes</b>, <b>Grace = 2 minutes</b>\n` +
        `3. Di menu <b>Integrations → Telegram</b>, hubungkan ke Telegram Anda\n` +
        `4. Salin <b>Ping URL</b> (<code>https://hc-ping.com/...</code>) lalu paste ke chat ini sekarang!\n\n` +
        `<i>(Ketik <code>hapus</code> jika ingin menonaktifkan)</i>`
    );
    return;
  }
  if (data === "sys:testhb") {
    if (!isOwner(chatId)) return;
    const bset = readBotSettings();
    const hbUrl = bset.heartbeatUrl || cfg.heartbeatUrl;
    if (!hbUrl) return sendMsg(chatId, "⚠️ URL Heartbeat belum diatur. Klik <b>🔗 Set URL Heartbeat</b> terlebih dahulu.");
    try {
      const r = await fetch(hbUrl, { signal: AbortSignal.timeout(6000) });
      await sendMsg(chatId, r.ok ? `✅ <b>Ping Heartbeat Sukses (HTTP ${r.status})!</b> Server Cloud mencatat PC Server sedang ONLINE.` : `⚠️ Ping merespons HTTP ${r.status}.`);
    } catch (e) {
      await sendMsg(chatId, `❌ Gagal mengirim ping: <code>${escHtml(e.message)}</code>`);
    }
    return;
  }

  if (data.startsWith("hub:")) {
    return sendSubMenuHub(chatId, messageId, data.slice(4));
  }

  if (data === "cmd:menu") {
    return sendMainMenu(chatId, messageId);
  }

  if (data.startsWith("cmd:")) {
    const cmd = data.slice(4);
    await handleMessage({ chat: { id: chatId }, text: `/${cmd}` });
    return;
  }

  if (data.startsWith("qty:")) {
    const n = Number(data.slice(4)) || 1;
    await startWizard(chatId, n);
    return;
  }

  if (data.startsWith("quickkain:")) {
    const kainId = data.slice(10);
    await startWizard(chatId, 1, kainId);
    return;
  }

  if (data === "tes:yes") {
    await editMsg(chatId, messageId, "⏳ Mengirim 1 baris tes cetak ke Epson LQ-310...");
    try {
      const res = await fetch(`${cfg.bridgeUrl}/test-print`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      const d = await res.json().catch(() => ({}));
      await editMsg(chatId, messageId, res.ok && d.ok ? `✅ ${escHtml(d.message || "Tes cetak terkirim!")}` : `❌ ${escHtml(d.error || "Gagal tes cetak")}`);
    } catch (e) {
      await editMsg(chatId, messageId, `❌ Gagal menghubungi Print Bridge: <code>${escHtml(e.message)}</code>`);
    }
    return;
  }

  if (data.startsWith("printpot:")) {
    await previewExistingSpkPotong(chatId, messageId, data.slice(9));
    return;
  }

  if (data.startsWith("printpot_yes:")) {
    await printExistingSpkPotong(chatId, messageId, data.slice(13));
    return;
  }

  if (data.startsWith("printpo:")) {
    await previewExistingPoJahit(chatId, messageId, data.slice(8));
    return;
  }

  if (data.startsWith("printpo_yes:")) {
    await printExistingPoJahit(chatId, messageId, data.slice(12));
    return;
  }

  const st = sessions.get(chatId);
  if (!st) {
    await editMsg(chatId, messageId, "⚠️ Sesi sudah kedaluwarsa. Ketik angka (misal <code>2</code>) atau <code>/menu</code>.");
    return;
  }

  if (data.startsWith("tk:")) {
    const id = data.slice(3);
    if (id === "none") {
      st.tukangId = null;
      st.tukangKode = "";
      st.tukangNama = "";
    } else {
      const t = st.master.tukangList.find((x) => String(x.id) === id);
      st.tukangId = t ? t.id : null;
      st.tukangKode = t?.kode ? String(t.kode).trim().toUpperCase() : "";
      st.tukangNama = t ? `${t.nama}${t.kode ? ` [${t.kode}]` : ""}` : "";
    }
    if (st.kain) {
      st.step = "model";
      await editMsg(
        chatId,
        messageId,
        `🖨️ <b>Cetak ${st.qty} Ceklist</b> · Kain: <b>${escHtml(st.kain.nama_kain)}</b>\n\n<b>3/5 · Pilih Model Pola:</b>`,
        buildModelKeyboard(st.master)
      );
      return;
    }
    st.step = "kain";
    await editMsg(
      chatId,
      messageId,
      `🖨️ <b>Cetak ${st.qty} Ceklist</b> · Tukang: <b>${escHtml(st.tukangNama || "Tulis Tangan")}</b>\n\n<b>2/5 · Pilih Nama Kain Gudang:</b>\n━━━━━━━━━━━━━━━━━━━━━━\n${formatKainListDetail(st.master.kainList)}`,
      buildKainKeyboard(st.master)
    );
    return;
  }

  if (data.startsWith("kn:")) {
    const id = data.slice(3);
    st.kain = st.master.kainList.find((x) => String(x.id) === id) || null;
    if (!st.kain) return;
    st.step = "model";
    await editMsg(
      chatId,
      messageId,
      `🖨️ <b>Cetak ${st.qty} Ceklist</b> · Kain: <b>${escHtml(st.kain.nama_kain)}</b>\n\n<b>3/5 · Pilih Model Pola:</b>`,
      buildModelKeyboard(st.master)
    );
    return;
  }

  if (data.startsWith("md:")) {
    const id = data.slice(3);
    if (id === "none") {
      st.modelNama = "";
    } else {
      const c = st.master.kategoriList.find((x) => String(x.id) === id);
      st.modelNama = c ? c.nama : "";
    }
    st.step = "cmt";
    await editMsg(
      chatId,
      messageId,
      `🖨️ <b>Cetak ${st.qty} Ceklist</b> · Model: <b>${escHtml(st.modelNama || "Tulis Tangan")}</b>\n\n<b>4/5 · Pilih Mitra CMT (Opsional, urut tarif termurah + info beban):</b>`,
      buildCmtKeyboard(st.master, st.modelNama)
    );
    return;
  }

  if (data.startsWith("cm:")) {
    const id = data.slice(3);
    if (id === "none") {
      st.cmtNama = "";
    } else {
      const v = st.master.vendorList.find((x) => String(x.id) === id);
      st.cmtNama = v ? v.nama : "";
    }
    st.step = "size";
    await editMsg(
      chatId,
      messageId,
      `🖨️ <b>Cetak ${st.qty} Ceklist</b> · CMT: <b>${escHtml(st.cmtNama || "Kosong")}</b>\n\n<b>5/5 · Pilih Format Baris Ukuran:</b>`,
      buildSizeKeyboard()
    );
    return;
  }

  if (data.startsWith("sz:")) {
    const key = data.slice(3);
    st.sizePreset = SIZE_PRESETS.find((p) => p.key === key) || SIZE_PRESETS[0];
    st.step = "confirm";
    await renderSummary(chatId, messageId, st);
    return;
  }

  if (data === "toggle_paper") {
    st.paperSize = st.paperSize === "full" ? "half" : "full";
    await renderSummary(chatId, messageId, st);
    return;
  }

  if (data === "toggle_tear") {
    st.tearOffMm = st.tearOffMm > 0 ? 0 : 28;
    await renderSummary(chatId, messageId, st);
    return;
  }

  if (data === "preview_ceklist") {
    try {
      const prev = await apiFetch("/api/print-lq310", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          docType: "ceklist_kain",
          kainList: [st.kain],
          pengaturan: st.master.pengaturan,
          sizes: st.sizePreset.sizes,
          tukangNama: st.tukangNama,
          cmtNama: st.cmtNama,
          modelNama: st.modelNama,
          tanggalBeli: st.kain?.tanggal_beli || "",
          noPotong: formatPoNo(st.startSeq),
          options: { paperSize: st.paperSize, previewOnly: true },
        }),
      });
      if (prev?.ok && prev?.previewText) {
        const snippet = String(prev.previewText).slice(0, 3500);
        await sendMsg(chatId, `👁️ <b>PREVIEW NOTA (${formatPoNo(st.startSeq)}):</b>\n<pre>${escHtml(snippet)}</pre>`);
      } else {
        await sendMsg(chatId, `❌ Gagal memuat preview nota.`);
      }
    } catch (e) {
      await sendMsg(chatId, `❌ Gagal memuat preview: <code>${escHtml(e.message)}</code>`);
    }
    return;
  }

  if (data === "use_safe_seq") {
    if (st.safeNextSeq > 0) st.startSeq = st.safeNextSeq;
    await renderSummary(chatId, messageId, st);
    return;
  }

  if (data === "edit_seq") {
    st.awaitingText = "seq";
    await sendMsg(chatId, `✏️ Ketik nomor urut PO awal yang diinginkan (saat ini <code>${st.startSeq}</code>):`);
    return;
  }

  if (data === "edit_qty") {
    st.awaitingText = "qty";
    await sendMsg(chatId, `🔢 Ketik jumlah lembar ceklist (1–20, saat ini <code>${st.qty}</code>):`);
    return;
  }

  if (data === "do_print") {
    await executePrintCeklist(chatId, messageId, st);
  }
}

// ── Long Polling Loop ──
let offset = 0;

function formatDurationId(ms) {
  const sec = Math.max(1, Math.round(ms / 1000));
  if (sec < 60) return `${sec} detik`;
  const min = Math.round(sec / 60);
  if (min < 60) return `${min} menit`;
  const jam = Math.floor(min / 60);
  const sisaMin = min % 60;
  return sisaMin > 0 ? `${jam} jam ${sisaMin} menit` : `${jam} jam`;
}

function getOwnerChatIds() {
  const owners = cfg.allowedChatIds.filter((c) => isOwner(c));
  return owners.length > 0 ? owners : cfg.allowedChatIds.slice(0, 1);
}

async function sendMonitorSettings(chatId, messageId = null) {
  if (!isOwner(chatId)) return sendMsg(chatId, "🔒 Pengaturan Monitor Server khusus Owner.");
  const bset = readBotSettings();
  const hbUrl = bset.heartbeatUrl || cfg.heartbeatUrl;
  const [bridge, wa] = await Promise.all([getBridgeStatus(), getWaBridgeStatus()]);
  const body =
    `🛡️ <b>MONITOR PC SERVER, PRINTER &amp; CLOUD HEARTBEAT</b>\n` +
    `━━━━━━━━━━━━━━━━━━━━━━\n` +
    `• PC Server &amp; Bot    : 🟢 <b>ONLINE</b>\n` +
    `• PC Admin (Printer) : ${bridge ? "🟢 <b>ONLINE</b>" : "🔴 <b>OFFLINE</b>"}\n` +
    `• WhatsApp Baileys   : ${wa?.connected ? `🟢 <b>Terhubung (${escHtml(wa.user || wa.phone || "Aktif")})</b>` : wa ? "🟡 <b>Belum Scan QR</b>" : "🔴 <b>OFFLINE</b>"}\n` +
    `• Notifikasi Otomatis: <b>${bset.monitorEnabled ? "✅ AKTIF (ON)" : "⏸️ NONAKTIF (OFF)"}</b>\n` +
    `• Cloud Heartbeat    : ${hbUrl ? `🟢 <b>Aktif</b> (<code>${escHtml(hbUrl.slice(0, 38))}...</code>)` : "⚪ <i>Belum diatur (agar dapat notif saat mati listrik/putus internet)</i>"}\n\n` +
    `💡 <i>Notifikasi otomatis melaporkan saat PC Server nyala lagi setelah mati listrik, internet reconnect, atau PC Admin/WA terputus.</i>`;
  const kb = {
    inline_keyboard: [
      [{ text: hbUrl ? "🔗 Ganti URL Cloud Heartbeat" : "🔗 Set URL Cloud Heartbeat (Healthchecks.io)", callback_data: "sys:sethb" }],
      ...(hbUrl ? [[{ text: "🧪 Tes Ping Heartbeat Sekarang", callback_data: "sys:testhb" }]] : []),
      [{ text: bset.monitorEnabled ? "⏸️ Matikan Notifikasi Monitor" : "▶️ Aktifkan Notifikasi Monitor", callback_data: "sys:togglemon" }],
      [{ text: "⬅️ Kembali ke Sistem", callback_data: "hub:sistem" }, { text: "📋 Menu Utama", callback_data: "cmd:menu" }],
    ],
  };
  if (messageId) await editMsg(chatId, messageId, body, kb);
  else await sendMsg(chatId, body, kb);
}

function startServerHealthWatchdog() {
  const owners = getOwnerChatIds();
  const readLastAlive = () => {
    try {
      if (fs.existsSync(ALIVE_PATH)) return Number(JSON.parse(fs.readFileSync(ALIVE_PATH, "utf8"))?.ts || 0);
    } catch {}
    return 0;
  };
  const writeLastAlive = () => {
    try {
      fs.writeFileSync(ALIVE_PATH, JSON.stringify({ ts: Date.now() }), "utf8");
    } catch {}
  };

  const prevAliveTs = readLastAlive();
  const downtimeMs = prevAliveTs > 0 ? Date.now() - prevAliveTs : 0;
  writeLastAlive();
  setInterval(writeLastAlive, 30000);

  // 1. Notifikasi PC Server ONLINE kembali jika sempat mati/offline >= 90 detik (abaikan restart cepat 3 detik dari /updatebot!)
  if (owners.length > 0 && downtimeMs >= 90_000) {
    setTimeout(async () => {
      try {
        const bset = readBotSettings();
        if (!bset.monitorEnabled) return;
        const [bridge, wa] = await Promise.all([getBridgeStatus(), getWaBridgeStatus()]);
        const nowStr = new Date().toLocaleString("id-ID", { timeZone: "Asia/Jakarta", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });
        const msg =
          `🟢 <b>PC SERVER KONVEKSI ONLINE KEMBALI!</b>\n` +
          `━━━━━━━━━━━━━━━━━━━━━━\n` +
          `• Waktu Online   : <b>${nowStr} WIB</b>\n` +
          `• Durasi Offline : <b>±${formatDurationId(downtimeMs)}</b>\n` +
          `• Print Bridge   : ${bridge ? "🟢 Aktif" : "🔴 Offline"}\n` +
          `• WA Baileys     : ${wa?.connected ? `🟢 Terhubung (${escHtml(wa.user || wa.phone || "Aktif")})` : wa ? "🟡 Belum Scan QR" : "🔴 Offline"}`;
        for (const cid of owners) await sendMsg(cid, msg);
      } catch {}
    }, 5000);
  }

  // 2. Heartbeat Cloud Ping + Pemantau Transisi PC Admin (Printer) & WA Baileys tiap 60 detik
  let lastBridgeState = null; // true | false | null
  let bridgeFailStreak = 0;
  let lastWaState = null;
  let waFailStreak = 0;

  const tick = async () => {
    try {
      const bset = readBotSettings();
      const hbUrl = bset.heartbeatUrl || cfg.heartbeatUrl;
      if (hbUrl) {
        fetch(hbUrl, { signal: AbortSignal.timeout(5000) }).catch(() => {});
      }
      if (!bset.monitorEnabled || owners.length === 0) return;

      const [bridge, wa] = await Promise.all([getBridgeStatus(), getWaBridgeStatus()]);
      const bridgeUp = Boolean(bridge);
      const waUp = Boolean(wa?.connected);

      if (lastBridgeState === null) {
        lastBridgeState = bridgeUp;
      } else if (bridgeUp && !lastBridgeState) {
        bridgeFailStreak = 0;
        lastBridgeState = true;
        for (const cid of owners) {
          await sendMsg(cid, `🟢 <b>PC ADMIN / PRINT BRIDGE ONLINE KEMBALI!</b>\nPrinter LQ-310 &amp; Zebra siap digunakan.`);
        }
      } else if (!bridgeUp && lastBridgeState) {
        bridgeFailStreak += 1;
        if (bridgeFailStreak >= 2) {
          lastBridgeState = false;
          for (const cid of owners) {
            await sendMsg(cid, `⚠️ <b>PC ADMIN / PRINT BRIDGE OFFLINE!</b>\nPC Admin (<code>desktop-falm7mq</code>) kemungkinan dimatikan atau internetnya terputus. Bot Telegram tetap aktif 24/7 di PC Server.`);
          }
        }
      } else {
        bridgeFailStreak = 0;
      }

      if (lastWaState === null) {
        lastWaState = waUp;
      } else if (waUp && !lastWaState) {
        waFailStreak = 0;
        lastWaState = true;
        for (const cid of owners) {
          await sendMsg(cid, `🟢 <b>WHATSAPP BAILEYS TERHUBUNG KEMBALI!</b> (${escHtml(wa?.user || wa?.phone || "Aktif")})`);
        }
      } else if (!waUp && lastWaState) {
        waFailStreak += 1;
        if (waFailStreak >= 2) {
          lastWaState = false;
          for (const cid of owners) {
            await sendMsg(cid, `⚠️ <b>WHATSAPP BAILEYS TERPUTUS / OFFLINE!</b>\nCek status di <code>/menu</code> → <b>⚙️ Printer &amp; Sistem</b> → <b>📲 Atur WA Deadline</b>.`);
          }
        }
      } else {
        waFailStreak = 0;
      }
    } catch {}
  };

  setTimeout(tick, 10000);
  setInterval(tick, 60000);
}

async function poll() {
  await registerBotCommands().catch(() => {});
  console.log("==========================================================");
  console.log("🤖 KONVEKSI TELEGRAM ASSISTANT & PRINT BOT PRO AKTIF!");
  console.log(`   Server App   : ${cfg.appUrl}`);
  console.log(`   Print Bridge : ${cfg.bridgeUrl}`);
  console.log(`   Whitelist    : ${cfg.allowedChatIds.length ? cfg.allowedChatIds.join(", ") : "Semua (disarankan isi allowedChatIds)"}`);
  console.log("   Mode Cepat   : SWR Instant Cache + Background Auto-Sync");
  console.log("==========================================================");

  // Pre-warm login & cache master di background begitu bot hidup (dan refresh diam-diam tiap 45 detik)
  const warmCache = async () => {
    try {
      await fetchMasterData(true);
    } catch {}
  };
  warmCache();
  setInterval(warmCache, 45000);
  startRealtimeEventWatcher();
  startServerHealthWatchdog();

  // Pengingat Otomatis Deadline PO Jahit & Washing (setiap 08:00 WIB & 16:00 WIB jika ada yang lewat/H-3)
  let lastAutoAlertSlot = "";
  setInterval(async () => {
    try {
      if (cfg.allowedChatIds.length === 0) return;
      const nowWib = new Intl.DateTimeFormat("en-GB", {
        timeZone: "Asia/Jakarta",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        hour12: false,
      }).format(new Date());
      // Format: "DD/MM/YYYY, HH:MM"
      const m = nowWib.match(/(\d{2}\/\d{2}\/\d{4}),\s*(\d{2}):(\d{2})/);
      if (!m) return;
      const [, datePart, hourStr, minStr] = m;
      const isSlot = (hourStr === "08" || hourStr === "16") && Number(minStr) < 5;
      const slotKey = `${datePart}-${hourStr}`;
      if (isSlot && lastAutoAlertSlot !== slotKey) {
        lastAutoAlertSlot = slotKey;
        for (const cid of cfg.allowedChatIds) {
          await sendDeadlineReminder(cid, null, true);
        }
      }
      const bset = readBotSettings();
      // Pengingat WA Otomatis (Baileys) ke Vendor sesuai jam & H-N dinamis + Auto Follow-up PO Macet (0%)
      if ((bset.waAutoEnabled || bset.waAutoStalledEnabled) && bset.waAutoTime) {
        const [waH, waM] = bset.waAutoTime.split(":").map(Number);
        const curMinTotal = Number(hourStr) * 60 + Number(minStr);
        const waMinTotal = waH * 60 + waM;
        const isWaSlot = curMinTotal >= waMinTotal && curMinTotal < waMinTotal + 5;
        const waSlotKey = `${datePart}-wa-${bset.waAutoTime}`;
        if (isWaSlot && lastAutoAlertSlot !== waSlotKey) {
          lastAutoAlertSlot = waSlotKey;
          const ownerCid = cfg.allowedChatIds.find((c) => isOwner(c)) || cfg.allowedChatIds[0];
          if (bset.waAutoEnabled) {
            await executeWaDeadlineBlast(ownerCid, null, true);
          }
          if (bset.waAutoStalledEnabled) {
            await executeStalledWaBlast(ownerCid, null, true);
          }
        }
      }
      // Rekap Tutup Hari Otomatis sesuai jam dinamis dari telegram-bot-settings.json (khusus Owner)
      if (bset.tutupHariEnabled && bset.tutupHariTime) {
        const [targetH, targetM] = bset.tutupHariTime.split(":").map(Number);
        const curMinTotal = Number(hourStr) * 60 + Number(minStr);
        const targetMinTotal = targetH * 60 + targetM;
        const isNightSlot = curMinTotal >= targetMinTotal && curMinTotal < targetMinTotal + 5;
        const nightKey = `${datePart}-rekap-${bset.tutupHariTime}`;
        if (isNightSlot && lastAutoAlertSlot !== nightKey) {
          lastAutoAlertSlot = nightKey;
          for (const cid of cfg.allowedChatIds) {
            await sendRekapTutupHari(cid, null, true);
          }
        }
      }
    } catch {}
  }, 60000);

  let netDownSince = 0;
  let pollErrStreak = 0;
  while (true) {
    try {
      const res = await fetch(`${TG_API}/getUpdates?timeout=30&offset=${offset}`);
      const data = await res.json().catch(() => ({}));
      if (netDownSince > 0 && pollErrStreak >= 3) {
        const downMs = Date.now() - netDownSince;
        const bset = readBotSettings();
        if (bset.monitorEnabled) {
          for (const cid of getOwnerChatIds()) {
            sendMsg(cid, `🟢 <b>KONEKSI INTERNET PC SERVER PULIH KEMBALI!</b>\nInternet sempat terputus selama <b>±${formatDurationId(downMs)}</b>. Bot kini aktif kembali.`).catch(() => {});
          }
        }
      }
      netDownSince = 0;
      pollErrStreak = 0;
      if (data?.ok && Array.isArray(data.result)) {
        for (const upd of data.result) {
          offset = upd.update_id + 1;
          if (upd.message) {
            handleMessage(upd.message).catch((e) => console.error("handleMessage err:", e));
          } else if (upd.callback_query) {
            handleCallback(upd.callback_query).catch((e) => console.error("handleCallback err:", e));
          }
        }
      }
    } catch (err) {
      if (!netDownSince) netDownSince = Date.now();
      pollErrStreak += 1;
      console.error("Polling error:", err?.message || err);
      await new Promise((r) => setTimeout(r, 3000));
    }
  }
}

poll();
