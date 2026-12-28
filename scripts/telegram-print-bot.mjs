#!/usr/bin/env node
/**
 * 🤖 KONVEKSI TELEGRAM PRINT BOT — Cetak Ceklist Potong LQ-310 Otomatis
 *
 * Zero-dependency (Node.js 20+ built-in fetch).
 * Berjalan di PC Windows/Mac yang tercolok USB Epson LQ-310 bersama lq310-bridge.mjs.
 *
 * Fitur:
 * - Ketik angka (mis. "2") atau /cetak untuk cetak ceklist potong secara interaktif
 * - Pilihan dinamis real-time dari server: Tukang Potong, Nama Kain, Model Pola,
 *   CMT Opsional (smart filter + urut tarif termurah), Format Ukuran, & No Urut PO otomatis
 * - Konfirmasi detail lengkap -> klik [🖨️ CETAK SEKARANG] -> langsung cetak ke Epson LQ-310!
 */

import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CONFIG_PATH = process.env.TELEGRAM_BOT_CONFIG || path.join(__dirname, "telegram-bot-config.json");
const SEQ_PATH = path.join(__dirname, "telegram-bot-seq.json");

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

// ── Sequence Counter Lokal (sinkron +1 setiap selesai cetak) ──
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

function formatPoNo(num) {
  return `PO-POT-${String(Math.max(1, Number(num) || 1)).padStart(4, "0")}`;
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
  if (match) {
    sessionCookie = match[1];
  }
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

function escHtml(s) {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

// ── Ambil Data Master & Hitung No Urut PO ──
async function fetchMasterData() {
  const [kainRes, tukangRes, katRes, vendorRes, potRes, pengRes] = await Promise.all([
    apiFetch("/api/kain"),
    apiFetch("/api/tukang-potong"),
    apiFetch("/api/kategori"),
    apiFetch("/api/vendors"),
    apiFetch("/api/pemotongan"),
    apiFetch("/api/pengaturan").catch(() => ({})),
  ]);

  const kainList = (Array.isArray(kainRes) ? kainRes : []).filter((k) => {
    const availRolls = (k.rolls || []).filter((r) => !r?.used && !r?.booked && Number(r?.meter || 0) > 0);
    return availRolls.length > 0 || Number(k.stok_meter || 0) > 0;
  });
  const tukangList = Array.isArray(tukangRes) ? tukangRes : [];
  const kategoriList = Array.isArray(katRes) ? katRes : [];
  const vendorList = Array.isArray(vendorRes) ? vendorRes : [];
  const potList = Array.isArray(potRes) ? potRes : [];

  const maxDbId = potList.reduce((mx, p) => Math.max(mx, Number(p.id) || 0), 0);
  const nextSeq = Math.max(maxDbId, readLastSeq()) + 1;

  return {
    kainList,
    tukangList,
    kategoriList,
    vendorList,
    pengaturan: pengRes || {},
    nextSeq,
  };
}

function filterSmartCmt(vendorList, modelNama) {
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
      return { ...v, _rate: rate, _matched: matchedModel };
    })
    .filter((v) => v._matched);

  const list = withRate.length > 0 ? withRate : cmtOnly.map((v) => ({ ...v, _rate: Number(v.tarif_per_pcs || 0) }));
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
  const cmts = filterSmartCmt(master.vendorList, modelNama).slice(0, 12);
  const rows = cmts.map((v) => [
    {
      text: `🏭 ${v.nama}${v._rate > 0 ? ` · Rp ${v._rate.toLocaleString("id-ID")}/pcs` : ""}`,
      callback_data: `cm:${v.id}`,
    },
  ]);
  rows.push([{ text: "⏭️ Lewati / Kosong (Opsional)", callback_data: "cm:none" }]);
  rows.push([{ text: "❌ Batal", callback_data: "cancel" }]);
  return { inline_keyboard: rows };
}

function buildSizeKeyboard() {
  const rows = SIZE_PRESETS.map((p) => [
    { text: `📏 ${p.label}`, callback_data: `sz:${p.key}` },
  ]);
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
  const totalM = availRolls.reduce((s, r) => s + Number(r.meter || 0), 0) || Number(st.kain?.stok_meter || 0);

  const text =
    `📋 <b>KONFIRMASI CETAK CEKLIST POTONG (LQ-310)</b>\n` +
    `━━━━━━━━━━━━━━━━━━━━━━\n` +
    `• <b>Jumlah Cetak</b> : ${st.qty} Lembar\n` +
    `• <b>No Urut PO</b>   : <code>${poRange}</code>\n` +
    `• <b>Tukang Potong</b>: ${escHtml(st.tukangNama || "(Tulis Tangan)")}\n` +
    `• <b>Nama Kain</b>    : ${escHtml(st.kain?.nama_kain || "-")} (${availRolls.length} Roll · ${totalM.toLocaleString("id-ID", { maximumFractionDigits: 1 })} m)\n` +
    `• <b>Model Pola</b>   : ${escHtml(st.modelNama || "(Tulis Tangan)")}\n` +
    `• <b>Mitra CMT</b>    : ${escHtml(st.cmtNama || "(Opsional / Kosong)")}\n` +
    `• <b>Format Size</b>  : ${escHtml(st.sizePreset.label)}\n` +
    `• <b>Printer</b>      : ${bridge?.detectedLq310 ? "🟢" : "🔴"} ${escHtml(printerName)}\n` +
    `━━━━━━━━━━━━━━━━━━━━━━\n` +
    `Klik <b>🖨️ CETAK SEKARANG</b> untuk langsung mencetak otomatis.`;

  const kb = {
    inline_keyboard: [
      [{ text: `🖨️ CETAK SEKARANG (${st.qty} Lembar)`, callback_data: "do_print" }],
      [
        { text: "✏️ Ubah No PO", callback_data: "edit_seq" },
        { text: "🔢 Ubah Jumlah", callback_data: "edit_qty" },
      ],
      [{ text: "❌ Batal", callback_data: "cancel" }],
    ],
  };

  if (messageId) {
    await editMsg(chatId, messageId, text, kb);
  } else {
    await sendMsg(chatId, text, kb);
  }
}

async function startWizard(chatId, qty) {
  const loadingMsg = await sendMsg(chatId, `⏳ Mengambil data terbaru dari server...`);
  try {
    const master = await fetchMasterData();
    const st = {
      step: "tukang",
      qty: Math.max(1, Math.min(20, Number(qty) || 1)),
      startSeq: master.nextSeq,
      master,
      tukangNama: "",
      kain: null,
      modelNama: "",
      cmtNama: "",
      sizePreset: SIZE_PRESETS[0],
      awaitingText: null,
    };
    sessions.set(chatId, st);

    const msgId = loadingMsg?.result?.message_id;
    const text =
      `🖨️ <b>Cetak Ceklist Potong — ${st.qty} Lembar</b>\n` +
      `No PO berikutnya: <code>${formatPoNo(st.startSeq)}</code>\n\n` +
      `<b>1/5 · Pilih Tukang Potong:</b>`;
    if (msgId) {
      await editMsg(chatId, msgId, text, buildTukangKeyboard(master));
    } else {
      await sendMsg(chatId, text, buildTukangKeyboard(master));
    }
  } catch (err) {
    const msgId = loadingMsg?.result?.message_id;
    const errText = `❌ Gagal mengambil data dari server:\n<code>${escHtml(err.message)}</code>`;
    if (msgId) await editMsg(chatId, msgId, errText);
    else await sendMsg(chatId, errText);
  }
}

async function executePrint(chatId, messageId, st) {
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

      // 1. Minta server menyusun byte RAW ESC/P2 ceklist_kain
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
            paperSize: cfg.paperSize,
            tearOffMm: cfg.tearOffMm,
            returnRawBase64: true,
          },
        }),
      });

      if (!gen?.ok || !gen?.rawBase64) {
        throw new Error(gen?.error || `Gagal generate ESC/P untuk ${noPotong}`);
      }

      // 2. Kirim byte RAW langsung ke Print Bridge lokal PC Windows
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

      if (i < st.qty - 1) {
        await new Promise((r) => setTimeout(r, 1200));
      }
    }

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
        `Ketik angka (misal <code>1</code> atau <code>2</code>) kapan saja untuk cetak ceklist berikutnya.`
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

  if (text === "/start" || text === "/help") {
    await sendMsg(
      chatId,
      `🖨️ <b>Bot Cetak Ceklist Potong LQ-310</b>\n\n` +
        `Cara pakai super cepat:\n` +
        `• Langsung ketik angka jumlah ceklist (contoh: <code>1</code>, <code>2</code>, <code>3</code>)\n` +
        `• Atau klik tombol di bawah:\n\n` +
        `Perintah lain:\n` +
        `• <code>/status</code> — Cek status printer LQ-310\n` +
        `• <code>/tes</code> — Tes cetak 1 baris ke LQ-310\n` +
        `• <code>/id</code> — Lihat Chat ID Anda`,
      {
        inline_keyboard: [
          [
            { text: "🖨️ Cetak 1 Ceklist", callback_data: "qty:1" },
            { text: "🖨️ Cetak 2 Ceklist", callback_data: "qty:2" },
          ],
          [
            { text: "🖨️ Cetak 3 Ceklist", callback_data: "qty:3" },
            { text: "📊 Status Printer", callback_data: "cmd:status" },
          ],
        ],
      }
    );
    return;
  }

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
          `• Chat ID Anda : <code>${chatId}</code>`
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
      if (res.ok && d.ok) {
        await sendMsg(chatId, `✅ ${escHtml(d.message || "Tes cetak terkirim!")}`);
      } else {
        await sendMsg(chatId, `❌ ${escHtml(d.error || "Gagal tes cetak")}`);
      }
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

  // Jika user langsung ketik angka (misal "2") -> langsung mulai wizard 2 ceklist!
  if (/^\d{1,2}$/.test(text)) {
    const n = Number(text);
    if (n >= 1 && n <= 20) {
      await startWizard(chatId, n);
      return;
    }
  }

  await sendMsg(chatId, `Ketik angka jumlah ceklist (misal <code>1</code> atau <code>2</code>), atau ketik <code>/cetak</code>.`);
}

async function handleCallback(cb) {
  const chatId = cb.message?.chat?.id;
  const messageId = cb.message?.message_id;
  const data = String(cb.data || "");
  await answerCb(cb.id);

  if (!chatId || !isAuthorized(chatId)) return;

  if (data === "cancel") {
    sessions.delete(chatId);
    await editMsg(chatId, messageId, "❌ Cetak ceklist dibatalkan. Ketik angka (misal <code>2</code>) untuk mulai lagi.");
    return;
  }

  if (data === "cmd:status") {
    await handleMessage({ chat: { id: chatId }, text: "/status" });
    return;
  }

  if (data.startsWith("qty:")) {
    const n = Number(data.slice(4)) || 1;
    await startWizard(chatId, n);
    return;
  }

  const st = sessions.get(chatId);
  if (!st) {
    await editMsg(chatId, messageId, "⚠️ Sesi sudah kedaluwarsa. Ketik angka (misal <code>2</code>) untuk mulai baru.");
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
      `🖨️ <b>Cetak ${st.qty} Ceklist</b> · Model: <b>${escHtml(st.modelNama || "Tulis Tangan")}</b>\n\n<b>4/5 · Pilih Mitra CMT (Opsional, urut tarif termurah):</b>`,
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
    await executePrint(chatId, messageId, st);
  }
}

// ── Long Polling Loop ──
let offset = 0;

async function poll() {
  console.log("==========================================================");
  console.log("🤖 KONVEKSI TELEGRAM PRINT BOT AKTIF!");
  console.log(`   Server App   : ${cfg.appUrl}`);
  console.log(`   Print Bridge : ${cfg.bridgeUrl}`);
  console.log(`   Whitelist    : ${cfg.allowedChatIds.length ? cfg.allowedChatIds.join(", ") : "Semua (disarankan isi allowedChatIds setelah cek /id)"}`);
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
