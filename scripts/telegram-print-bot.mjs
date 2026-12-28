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

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CONFIG_PATH = process.env.TELEGRAM_BOT_CONFIG || path.join(__dirname, "telegram-bot-config.json");
const SEQ_PATH = path.join(__dirname, "telegram-bot-seq.json");
const HISTORY_PATH = path.join(__dirname, "telegram-bot-history.json");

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
    allowedChatIds: Array.isArray(fileCfg.allowedChatIds)
      ? fileCfg.allowedChatIds.map((x) => String(x).trim()).filter(Boolean)
      : String(process.env.TELEGRAM_ALLOWED_CHAT_IDS || "")
          .split(",")
          .map((x) => x.trim())
          .filter(Boolean),
    paperSize: fileCfg.paperSize === "full" ? "full" : "half",
    tearOffMm: Math.max(0, Math.min(60, Number(fileCfg.tearOffMm) || 0)),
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

// ── Auth Session Cookie untuk API KonveksiApps ──
let sessionCookie = "";

async function loginToApp() {
  if (!cfg.username || !cfg.password) {
    throw new Error("Username & password login aplikasi belum diisi di telegram-bot-config.json");
  }
  const res = await fetch(`${cfg.appUrl}/api/auth/login`, {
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
}

async function apiFetch(pathname, init = {}, retried = false) {
  if (!sessionCookie && cfg.username && cfg.password) {
    await loginToApp();
  }
  const headers = {
    ...(init.headers || {}),
    ...(sessionCookie ? { Cookie: sessionCookie } : {}),
  };
  const res = await fetch(`${cfg.appUrl}${pathname}`, { ...init, headers });
  if (res.status === 401 && !retried && cfg.username && cfg.password) {
    sessionCookie = "";
    await loginToApp();
    return apiFetch(pathname, init, true);
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error || `API ${pathname} error (${res.status})`);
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

async function registerBotCommands() {
  await tgCall("setMyCommands", {
    commands: [
      { command: "menu", description: "Buka menu utama & tombol cepat" },
      { command: "cetak", description: "Cetak Ceklist Potong LQ-310" },
      { command: "ringkasan", description: "Ringkasan operasional harian" },
      { command: "kain", description: "Cek stok roll kain gudang" },
      { command: "cmt", description: "Cek beban kerja & tarif CMT" },
      { command: "potong", description: "SPK Potong terbaru & cetak ulang" },
      { command: "po", description: "PO / SPK Jahit aktif & cetak" },
      { command: "hutang", description: "Rekap sisa hutang supplier & CMT" },
      { command: "riwayat", description: "Riwayat cetak terakhir" },
      { command: "status", description: "Status printer LQ-310 & Zebra" },
      { command: "tes", description: "Tes cetak 1 baris ke LQ-310" },
      { command: "reset", description: "Bersihkan antrean printer nyangkut" },
      { command: "id", description: "Lihat Chat ID Telegram Anda" },
    ],
  });
}

// ── Ambil Data Master & Hitung Beban CMT ──
async function fetchMasterData() {
  const [kainRes, tukangRes, katRes, vendorRes, potRes, poRes, pengRes] = await Promise.all([
    apiFetch("/api/kain"),
    apiFetch("/api/tukang-potong"),
    apiFetch("/api/kategori"),
    apiFetch("/api/vendors"),
    apiFetch("/api/pemotongan"),
    apiFetch("/api/po").catch(() => []),
    apiFetch("/api/pengaturan").catch(() => ({})),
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

  // Hitung beban pcs aktif per vendor CMT
  const cmtLoadMap = new Map();
  for (const p of poList) {
    const st = String(p.status || "").toLowerCase();
    if (st === "selesai" || st === "batal" || st === "draft") continue;
    const vid = String(p.vendor_id || "");
    const totalPcs = Number(p.total_pcs || p.jumlah || 0);
    const selesai = Number(p.jumlah_selesai || p.disetujui || 0);
    const sisa = Math.max(0, totalPcs - selesai);
    if (vid && sisa > 0) {
      const cur = cmtLoadMap.get(vid) || { pcs: 0, poCount: 0 };
      cur.pcs += sisa;
      cur.poCount += 1;
      cmtLoadMap.set(vid, cur);
    }
  }

  const maxDbId = potList.reduce((mx, p) => Math.max(mx, Number(p.id) || 0), 0);
  const nextSeq = Math.max(maxDbId, readLastSeq()) + 1;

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
    nextSeq,
  };
}

function filterSmartCmt(vendorList, modelNama, cmtLoadMap) {
  const cmtOnly = vendorList.filter((v) => {
    if (v.aktif === false) return false;
    const tipe = String(v.tipe || "CMT").toLowerCase();
    return tipe.includes("cmt") || tipe.includes("jahit") || !tipe;
  });
  const targetModel = String(modelNama || "").trim().toLowerCase();
  const withRate = cmtOnly
    .map((v) => {
      let rate = Number(v.tarif_per_pcs || 0);
      let matchedModel = !targetModel;
      if (targetModel && Array.isArray(v.tarif_model)) {
        const hit = v.tarif_model.find((tm) => String(tm.model || "").trim().toLowerCase() === targetModel);
        if (hit) {
          matchedModel = true;
          if (Number(hit.tarif) > 0) rate = Number(hit.tarif);
        }
      }
      if (targetModel && !matchedModel && v.tarif_per_model && typeof v.tarif_per_model === "object") {
        for (const [k, val] of Object.entries(v.tarif_per_model)) {
          if (String(k).trim().toLowerCase() === targetModel && Number(val) > 0) {
            matchedModel = true;
            rate = Number(val);
            break;
          }
        }
      }
      const load = cmtLoadMap?.get(String(v.id)) || { pcs: 0, poCount: 0 };
      return { ...v, _rate: rate, _matched: matchedModel, _loadPcs: load.pcs, _loadPo: load.poCount };
    })
    .filter((v) => v._matched);

  const list =
    withRate.length > 0
      ? withRate
      : cmtOnly.map((v) => {
          const load = cmtLoadMap?.get(String(v.id)) || { pcs: 0, poCount: 0 };
          return { ...v, _rate: Number(v.tarif_per_pcs || 0), _loadPcs: load.pcs, _loadPo: load.poCount };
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

function isAuthorized(chatId) {
  if (cfg.allowedChatIds.length === 0) return true;
  return cfg.allowedChatIds.includes(String(chatId));
}

function buildMainMenuKeyboard() {
  return {
    inline_keyboard: [
      [
        { text: "🖨️ 1 Ceklist", callback_data: "qty:1" },
        { text: "🖨️ 2 Ceklist", callback_data: "qty:2" },
        { text: "🖨️ 3 Ceklist", callback_data: "qty:3" },
      ],
      [
        { text: "📊 Ringkasan Harian", callback_data: "cmd:ringkasan" },
        { text: "🧵 Stok Kain", callback_data: "cmd:kain" },
      ],
      [
        { text: "🏭 Beban CMT", callback_data: "cmd:cmt" },
        { text: "✂️ SPK Potong", callback_data: "cmd:potong" },
      ],
      [
        { text: "📋 PO Jahit Aktif", callback_data: "cmd:po" },
        { text: "💰 Rekap Hutang", callback_data: "cmd:hutang" },
      ],
      [
        { text: "🕒 Riwayat Cetak", callback_data: "cmd:riwayat" },
        { text: "🖨️ Status Printer", callback_data: "cmd:status" },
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

function buildKainKeyboard(master) {
  const rows = master.kainList.slice(0, 14).map((k) => {
    const availRolls = (k.rolls || []).filter((r) => !r?.used && !r?.booked && Number(r?.meter || 0) > 0);
    const totalM = availRolls.reduce((s, r) => s + Number(r.meter || 0), 0) || Number(k.stok_meter || 0);
    return [
      {
        text: `🧵 ${k.nama_kain} (${availRolls.length} Roll · ${Math.round(totalM).toLocaleString("id-ID")}m)`,
        callback_data: `kn:${k.id}`,
      },
    ];
  });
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
  const bridge = await getBridgeStatus();
  const printerName = bridge?.detectedLq310 || "Belum terdeteksi";
  const startNo = formatPoNo(st.startSeq);
  const endNo = st.qty > 1 ? formatPoNo(st.startSeq + st.qty - 1) : startNo;
  const poRange = st.qty > 1 ? `${startNo} s/d ${endNo}` : startNo;
  const availRolls = (st.kain?.rolls || []).filter((r) => !r?.used && !r?.booked && Number(r?.meter || 0) > 0);
  const bookedRolls = (st.kain?.rolls || []).filter((r) => !r?.used && r?.booked === true);
  const totalM = availRolls.reduce((s, r) => s + Number(r.meter || 0), 0) || Number(st.kain?.stok_meter || 0);
  const paperLabel = st.paperSize === "full" ? '9.5" × 11" (Full)' : '9.5" × 5.5" (Bagi 2)';
  const tearLabel = st.tearOffMm > 0 ? `Auto-Sobek +${st.tearOffMm}mm` : "Auto-Sobek Off";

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
    `━━━━━━━━━━━━━━━━━━━━━━\n` +
    `Klik <b>🖨️ CETAK SEKARANG</b> untuk langsung mencetak otomatis.`;

  const kb = {
    inline_keyboard: [
      [{ text: `🖨️ CETAK SEKARANG (${st.qty} Lembar)`, callback_data: "do_print" }],
      [
        { text: "👁️ Preview Nota", callback_data: "preview_ceklist" },
        { text: "✏️ Ubah No PO", callback_data: "edit_seq" },
        { text: "🔢 Jumlah", callback_data: "edit_qty" },
      ],
      [
        { text: `📄 Kertas: ${st.paperSize === "full" ? "Full" : "Bagi 2"}`, callback_data: "toggle_paper" },
        { text: `✂️ Sobek: ${st.tearOffMm > 0 ? `+${st.tearOffMm}mm` : "Off"}`, callback_data: "toggle_tear" },
      ],
      [{ text: "❌ Batal", callback_data: "cancel" }],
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
      const noPotong = formatPoNo(seqNum);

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

      printedNos.push(noPotong);
      saveLastSeq(seqNum);
      if (i < st.qty - 1) await new Promise((r) => setTimeout(r, 1200));
    }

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

    const activePo = master.poList.filter((p) => !["selesai", "batal", "draft"].includes(String(p.status || "").toLowerCase()));
    const totalActivePcs = activePo.reduce((s, p) => s + Math.max(0, Number(p.total_pcs || p.jumlah || 0) - Number(p.jumlah_selesai || p.disetujui || 0)), 0);

    const todayStr = new Date().toISOString().slice(0, 10);
    const overduePo = activePo.filter((p) => p.target_selesai && p.target_selesai < todayStr).length;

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

async function sendStokKain(chatId) {
  const m = await sendMsg(chatId, "⏳ Memuat katalog stok kain...");
  const msgId = m?.result?.message_id;
  try {
    const master = await fetchMasterData();
    const lines = master.allKain.slice(0, 12).map((k, idx) => {
      const rolls = k.rolls || [];
      const avail = rolls.filter((r) => !r?.used && !r?.booked && Number(r?.meter || 0) > 0).length;
      const booked = rolls.filter((r) => !r?.used && r?.booked === true).length;
      const used = rolls.filter((r) => r?.used === true).length;
      const meter = Number(k.stok_meter || 0).toLocaleString("id-ID", { maximumFractionDigits: 1 });
      const harga = Number(k.harga_beli || 0) > 0 ? ` · ${fmtRp(k.harga_beli)}/m` : "";
      return (
        `${idx + 1}. <b>${escHtml(k.nama_kain)}</b> (${escHtml(k.warna || "-")})\n` +
        `   └ 🟢 <b>${meter} m</b> (${avail} Roll)` +
        (booked > 0 ? ` · 🟣 ${booked} Booked` : "") +
        (used > 0 ? ` · ⚪ ${used} Terpakai` : "") +
        `${harga}`
      );
    });

    const text =
      `🧵 <b>STOK KAIN GUDANG (${master.allKain.length} Jenis)</b>\n` +
      `━━━━━━━━━━━━━━━━━━━━━━\n` +
      (lines.length ? lines.join("\n\n") : "<i>Belum ada data kain.</i>") +
      `\n\nKlik kain di bawah untuk langsung cetak ceklist potong:`;

    const kbRows = master.kainList.slice(0, 6).map((k) => [
      { text: `🖨️ Cetak Ceklist: ${k.nama_kain}`, callback_data: `quickkain:${k.id}` },
    ]);
    kbRows.push([{ text: "📋 Menu Utama", callback_data: "cmd:menu" }]);

    if (msgId) await editMsg(chatId, msgId, text, { inline_keyboard: kbRows });
    else await sendMsg(chatId, text, { inline_keyboard: kbRows });
  } catch (e) {
    const err = `❌ Gagal memuat stok kain: <code>${escHtml(e.message)}</code>`;
    if (msgId) await editMsg(chatId, msgId, err);
    else await sendMsg(chatId, err);
  }
}

async function sendBebanCmt(chatId) {
  const m = await sendMsg(chatId, "⏳ Menghitung beban kerja CMT aktif...");
  const msgId = m?.result?.message_id;
  try {
    const master = await fetchMasterData();
    const cmts = filterSmartCmt(master.vendorList, "", master.cmtLoadMap).sort((a, b) => b._loadPcs - a._loadPcs);
    const lines = cmts.slice(0, 15).map((v, idx) => {
      const badge = v._loadPcs === 0 ? "🟢 Longgar" : v._loadPcs < 300 ? "🟡 Sedang" : "🔴 Padat";
      return (
        `${idx + 1}. <b>${escHtml(v.nama)}</b> ${badge}\n` +
        `   └ Beban: <b>${fmtNum(v._loadPcs)} pcs</b> (${v._loadPo} PO aktif)` +
        (v._rate > 0 ? ` · Tarif: ${fmtRp(v._rate)}/pcs` : "")
      );
    });
    const text =
      `🏭 <b>BEBAN KERJA & TARIF MITRA CMT (${cmts.length})</b>\n` +
      `━━━━━━━━━━━━━━━━━━━━━━\n` +
      (lines.length ? lines.join("\n\n") : "<i>Belum ada vendor CMT aktif.</i>");

    const kb = { inline_keyboard: [[{ text: "🖨️ Cetak Ceklist", callback_data: "qty:1" }, { text: "📋 Menu Utama", callback_data: "cmd:menu" }]] };
    if (msgId) await editMsg(chatId, msgId, text, kb);
    else await sendMsg(chatId, text, kb);
  } catch (e) {
    const err = `❌ Gagal memuat beban CMT: <code>${escHtml(e.message)}</code>`;
    if (msgId) await editMsg(chatId, msgId, err);
    else await sendMsg(chatId, err);
  }
}

async function sendDaftarPotong(chatId) {
  const m = await sendMsg(chatId, "⏳ Memuat SPK Potong terbaru...");
  const msgId = m?.result?.message_id;
  try {
    const master = await fetchMasterData();
    const sorted = [...master.potList].sort((a, b) => Number(b.id || 0) - Number(a.id || 0)).slice(0, 8);
    const lines = sorted.map((p) => {
      const no = formatPoNo(p.id);
      const totalPcs = (p.sizeBreakdown || []).reduce((s, x) => s + (Number(x.jumlah) || 0), 0);
      const icon = p.status === "Draft" ? "🟡 Draft" : "🟢 Terbit";
      return (
        `• <code>${no}</code> ${icon} (${escHtml(p.tanggal || "-")})\n` +
        `  ${escHtml(p.model || "-")} · ${escHtml(p.nama_barang || "-")} · <b>${fmtNum(totalPcs)} pcs</b> (${escHtml(p.tukang_potong_nama || "-")})`
      );
    });

    const text =
      `✂️ <b>SPK POTONG TERBARU (${sorted.length})</b>\n` +
      `━━━━━━━━━━━━━━━━━━━━━━\n` +
      (lines.length ? lines.join("\n\n") : "<i>Belum ada data pemotongan.</i>") +
      `\n\nKlik tombol di bawah untuk <b>cetak ulang SPK Potong</b> ke Epson LQ-310:`;

    const kbRows = [];
    for (let i = 0; i < sorted.length; i += 2) {
      kbRows.push(
        sorted.slice(i, i + 2).map((p) => ({
          text: `🖨️ ${formatPoNo(p.id)}`,
          callback_data: `printpot:${p.id}`,
        }))
      );
    }
    kbRows.push([{ text: "📋 Menu Utama", callback_data: "cmd:menu" }]);

    if (msgId) await editMsg(chatId, msgId, text, { inline_keyboard: kbRows });
    else await sendMsg(chatId, text, { inline_keyboard: kbRows });
  } catch (e) {
    const err = `❌ Gagal memuat SPK Potong: <code>${escHtml(e.message)}</code>`;
    if (msgId) await editMsg(chatId, msgId, err);
    else await sendMsg(chatId, err);
  }
}

async function printExistingSpkPotong(chatId, messageId, potId) {
  await editMsg(chatId, messageId, `⏳ Mencetak ulang <code>${formatPoNo(potId)}</code> ke Epson LQ-310...`);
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
  }
}

async function sendDaftarPo(chatId) {
  const m = await sendMsg(chatId, "⏳ Memuat PO / SPK Jahit aktif...");
  const msgId = m?.result?.message_id;
  try {
    const master = await fetchMasterData();
    const active = master.poList
      .filter((p) => !["selesai", "batal"].includes(String(p.status || "").toLowerCase()))
      .sort((a, b) => Number(b.id || 0) - Number(a.id || 0))
      .slice(0, 8);

    const lines = active.map((p) => {
      const no = p.noPo || `PO-${p.id}`;
      const tot = Number(p.total_pcs || p.jumlah || 0);
      const done = Number(p.jumlah_selesai || p.disetujui || 0);
      return (
        `• <code>${escHtml(no)}</code> · <b>${escHtml(p.vendor_nama || "-")}</b>\n` +
        `  ${escHtml(p.model || p.nama_barang || "-")} · <b>${fmtNum(done)}/${fmtNum(tot)} pcs</b>` +
        (p.target_selesai ? ` · Target: ${escHtml(p.target_selesai)}` : "")
      );
    });

    const text =
      `📋 <b>PO / SPK JAHIT AKTIF (${active.length})</b>\n` +
      `━━━━━━━━━━━━━━━━━━━━━━\n` +
      (lines.length ? lines.join("\n\n") : "<i>Tidak ada PO Jahit aktif.</i>") +
      `\n\nKlik tombol untuk cetak SPK Jahit ke Epson LQ-310:`;

    const kbRows = [];
    for (let i = 0; i < active.length; i += 2) {
      kbRows.push(
        active.slice(i, i + 2).map((p) => ({
          text: `🖨️ ${p.noPo || `PO-${p.id}`}`,
          callback_data: `printpo:${p.id}`,
        }))
      );
    }
    kbRows.push([{ text: "📋 Menu Utama", callback_data: "cmd:menu" }]);

    if (msgId) await editMsg(chatId, msgId, text, { inline_keyboard: kbRows });
    else await sendMsg(chatId, text, { inline_keyboard: kbRows });
  } catch (e) {
    const err = `❌ Gagal memuat PO Jahit: <code>${escHtml(e.message)}</code>`;
    if (msgId) await editMsg(chatId, msgId, err);
    else await sendMsg(chatId, err);
  }
}

async function printExistingPoJahit(chatId, messageId, poId) {
  await editMsg(chatId, messageId, `⏳ Mencetak SPK Jahit ke Epson LQ-310...`);
  try {
    const [master, bridge] = await Promise.all([fetchMasterData(), getBridgeStatus()]);
    if (!bridge?.detectedLq310) throw new Error("Printer Epson LQ-310 belum terdeteksi di Print Bridge");
    const po = master.poList.find((p) => String(p.id) === String(poId));
    if (!po) throw new Error("Data PO Jahit tidak ditemukan");
    const vendor = master.vendorList.find((v) => String(v.id) === String(po.vendor_id)) || { nama: po.vendor_nama || "-" };
    const pemotongan = po.pemotongan_id ? master.potList.find((pt) => String(pt.id) === String(po.pemotongan_id)) : null;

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
  }
}

async function sendRekapHutang(chatId) {
  const m = await sendMsg(chatId, "⏳ Menghitung rekap Buku Hutang...");
  const msgId = m?.result?.message_id;
  try {
    const hutangRes = await apiFetch("/api/hutang");
    const list = Array.isArray(hutangRes) ? hutangRes : Array.isArray(hutangRes?.hutang) ? hutangRes.hutang : [];
    const belumLunas = list.filter((h) => {
      const sisa = Number(h.sisa_hutang ?? (Number(h.total_tagihan || h.nominal || 0) - Number(h.sudah_dibayar || 0)));
      return sisa > 0 && String(h.status || "").toLowerCase() !== "lunas";
    });

    const perSupplier = new Map();
    let grandTotal = 0;
    for (const h of belumLunas) {
      const sisa = Math.max(0, Number(h.sisa_hutang ?? (Number(h.total_tagihan || h.nominal || 0) - Number(h.sudah_dibayar || 0))));
      const nama = h.supplier_nama || h.vendor_nama || h.nama_pihak || "Lainnya";
      grandTotal += sisa;
      perSupplier.set(nama, (perSupplier.get(nama) || 0) + sisa);
    }

    const topLines = [...perSupplier.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 10)
      .map(([nama, val], i) => `${i + 1}. <b>${escHtml(nama)}</b>: ${fmtRp(val)}`);

    const text =
      `💰 <b>REKAP BUKU HUTANG BELUM LUNAS</b>\n` +
      `━━━━━━━━━━━━━━━━━━━━━━\n` +
      `Total Sisa Tagihan: <b>${fmtRp(grandTotal)}</b> (${belumLunas.length} nota)\n\n` +
      (topLines.length ? topLines.join("\n") : "🟢 <i>Semua tagihan sudah lunas!</i>");

    const kb = { inline_keyboard: [[{ text: "📊 Ringkasan Harian", callback_data: "cmd:ringkasan" }, { text: "📋 Menu Utama", callback_data: "cmd:menu" }]] };
    if (msgId) await editMsg(chatId, msgId, text, kb);
    else await sendMsg(chatId, text, kb);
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

async function sendMainMenu(chatId) {
  await sendMsg(
    chatId,
    `🤖 <b>ASISTEN KONVEKSI & CETAK LQ-310</b>\n\n` +
      `• Ketik langsung angka (misal <code>1</code>, <code>2</code>, <code>3</code>) untuk cetak Ceklist Potong\n` +
      `• Atau pilih menu cepat di bawah ini:`,
    buildMainMenuKeyboard()
  );
}

// ── Message & Callback Handlers ──
async function handleMessage(msg) {
  const chatId = msg.chat?.id;
  if (!chatId) return;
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
  if (text === "/ringkasan") return sendRingkasan(chatId);
  if (text === "/kain") return sendStokKain(chatId);
  if (text === "/cmt") return sendBebanCmt(chatId);
  if (text === "/potong") return sendDaftarPotong(chatId);
  if (text === "/po") return sendDaftarPo(chatId);
  if (text === "/hutang") return sendRekapHutang(chatId);
  if (text === "/riwayat") return sendRiwayatCetak(chatId);

  if (text === "/status") {
    const bridge = await getBridgeStatus();
    if (!bridge) {
      await sendMsg(chatId, `🔴 Print Bridge di <code>${escHtml(cfg.bridgeUrl)}</code> tidak merespons.`);
    } else {
      await sendMsg(
        chatId,
        `🟢 <b>Print Bridge Aktif</b>\n` +
          `• Epson LQ-310 : <b>${escHtml(bridge.detectedLq310 || "Belum terdeteksi")}</b>\n` +
          `• Zebra Label  : <b>${escHtml(bridge.detectedZebra || "Belum terdeteksi")}</b>\n` +
          `• Chat ID Anda : <code>${chatId}</code>`,
        {
          inline_keyboard: [
            [
              { text: "🧪 Tes Cetak", callback_data: "cmd:tes" },
              { text: "🧹 Bersihkan Antrean", callback_data: "cmd:reset" },
            ],
            [{ text: "📋 Menu Utama", callback_data: "cmd:menu" }],
          ],
        }
      );
    }
    return;
  }

  if (text === "/tes") {
    try {
      const res = await fetch(`${cfg.bridgeUrl}/test-print`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      const d = await res.json().catch(() => ({}));
      await sendMsg(chatId, res.ok && d.ok ? `✅ ${escHtml(d.message || "Tes cetak terkirim!")}` : `❌ ${escHtml(d.error || "Gagal tes cetak")}`);
    } catch (e) {
      await sendMsg(chatId, `❌ Gagal menghubungi Print Bridge: <code>${escHtml(e.message)}</code>`);
    }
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

  if (data === "cancel") {
    sessions.delete(chatId);
    await editMsg(chatId, messageId, "❌ Dibatalkan. Ketik angka (misal <code>2</code>) atau <code>/menu</code>.");
    return;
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

  if (data.startsWith("printpot:")) {
    await printExistingSpkPotong(chatId, messageId, data.slice(9));
    return;
  }

  if (data.startsWith("printpo:")) {
    await printExistingPoJahit(chatId, messageId, data.slice(8));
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
      st.tukangNama = "";
    } else {
      const t = st.master.tukangList.find((x) => String(x.id) === id);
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
      `🖨️ <b>Cetak ${st.qty} Ceklist</b> · Tukang: <b>${escHtml(st.tukangNama || "Tulis Tangan")}</b>\n\n<b>2/5 · Pilih Nama Kain Gudang:</b>`,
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

async function poll() {
  await registerBotCommands().catch(() => {});
  console.log("==========================================================");
  console.log("🤖 KONVEKSI TELEGRAM ASSISTANT & PRINT BOT PRO AKTIF!");
  console.log(`   Server App   : ${cfg.appUrl}`);
  console.log(`   Print Bridge : ${cfg.bridgeUrl}`);
  console.log(`   Whitelist    : ${cfg.allowedChatIds.length ? cfg.allowedChatIds.join(", ") : "Semua (disarankan isi allowedChatIds)"}`);
  console.log("==========================================================");

  while (true) {
    try {
      const res = await fetch(`${TG_API}/getUpdates?timeout=30&offset=${offset}`);
      const data = await res.json().catch(() => ({}));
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
      console.error("Polling error:", err?.message || err);
      await new Promise((r) => setTimeout(r, 3000));
    }
  }
}

poll();
