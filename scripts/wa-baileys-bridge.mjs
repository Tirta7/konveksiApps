#!/usr/bin/env node
/**
 * 📲 KONVEKSI WHATSAPP BAILEYS BRIDGE (GRATIS 100% — BERJALAN DI PC SERVER)
 *
 * Cara Install (sekali saja di C:\konveksi-bot):
 *   npm install @whiskeysockets/baileys qrcode-terminal pino
 *   node wa-baileys-bridge.mjs
 *   (Scan QR WhatsApp 1x dari HP Admin, setelah itu sesi tersimpan permanen di folder wa-auth!)
 *
 * Endpoint Lokal (dipanggil otomatis oleh telegram-print-bot.mjs):
 *   GET  http://127.0.0.1:9192/status
 *   POST http://127.0.0.1:9192/send   { "phone": "085810223433", "text": "Halo..." }
 */

import http from "http";
import path from "path";
import { fileURLToPath } from "url";
import makeWASocket, { useMultiFileAuthState, DisconnectReason, fetchLatestBaileysVersion } from "@whiskeysockets/baileys";
import qrcode from "qrcode-terminal";
import pino from "pino";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.WA_BRIDGE_PORT || 9192);
const AUTH_DIR = path.join(__dirname, "wa-auth");

let sock = null;
let isConnected = false;
let connectedPhone = "";
let lastQr = "";

function normalizeWaJid(rawPhone) {
  let digits = String(rawPhone || "").replace(/[^0-9]/g, "");
  if (!digits) return "";
  if (digits.startsWith("0")) digits = "62" + digits.slice(1);
  else if (digits.startsWith("8")) digits = "62" + digits;
  return `${digits}@s.whatsapp.net`;
}

async function startBaileys() {
  const { state, saveCreds } = await useMultiFileAuthState(AUTH_DIR);
  const { version } = await fetchLatestBaileysVersion().catch(() => ({ version: [2, 3000, 1015901307] }));

  sock = makeWASocket({
    version,
    auth: state,
    logger: pino({ level: "silent" }),
    printQRInTerminal: false,
    browser: ["KonveksiApps ERP", "Chrome", "120.0"],
  });

  sock.ev.on("creds.update", saveCreds);

  sock.ev.on("connection.update", (update) => {
    const { connection, lastDisconnect, qr } = update;
    if (qr) {
      lastQr = qr;
      console.log("\n==========================================================");
      console.log("📲 SCAN QR WHATSAPP INI (WhatsApp HP -> Perangkat Tertaut):");
      console.log("==========================================================");
      qrcode.generate(qr, { small: true });
    }
    if (connection === "open") {
      isConnected = true;
      lastQr = "";
      connectedPhone = String(sock?.user?.id || "").split(":")[0] || "Connected";
      console.log(`✅ WhatsApp Baileys TERHUBUNG! Nomor: +${connectedPhone}`);
    }
    if (connection === "close") {
      isConnected = false;
      const code = lastDisconnect?.error?.output?.statusCode;
      const shouldReconnect = code !== DisconnectReason.loggedOut;
      console.log(`⚠️ WhatsApp terputus (code ${code}). ${shouldReconnect ? "Menyambung ulang dalam 5 detik..." : "Session logout — hapus folder wa-auth & scan QR ulang."}`);
      if (shouldReconnect) setTimeout(startBaileys, 5000);
    }
  });
}

const server = http.createServer(async (req, res) => {
  res.setHeader("Content-Type", "application/json");
  if (req.method === "GET" && req.url === "/status") {
    res.end(JSON.stringify({ ok: true, connected: isConnected, phone: connectedPhone, needsQr: Boolean(lastQr && !isConnected) }));
    return;
  }
  if (req.method === "POST" && req.url === "/send") {
    let raw = "";
    req.on("data", (chunk) => (raw += chunk));
    req.on("end", async () => {
      try {
        const body = JSON.parse(raw || "{}");
        if (!isConnected || !sock) {
          res.statusCode = 503;
          res.end(JSON.stringify({ ok: false, error: "WhatsApp Baileys belum terhubung. Scan QR di PC Server dulu." }));
          return;
        }
        const jid = normalizeWaJid(body.phone);
        const text = String(body.text || "").trim();
        if (!jid || !text) {
          res.statusCode = 400;
          res.end(JSON.stringify({ ok: false, error: "Nomor WA dan isi pesan wajib diisi." }));
          return;
        }
        await sock.sendMessage(jid, { text });
        res.end(JSON.stringify({ ok: true, jid }));
      } catch (e) {
        res.statusCode = 500;
        res.end(JSON.stringify({ ok: false, error: e?.message || "Gagal kirim pesan WA" }));
      }
    });
    return;
  }
  res.statusCode = 404;
  res.end(JSON.stringify({ ok: false, error: "Not found" }));
});

server.listen(PORT, "127.0.0.1", () => {
  console.log(`🚀 Konveksi WhatsApp Baileys Bridge aktif di http://127.0.0.1:${PORT}`);
  startBaileys().catch((e) => console.error("Baileys init error:", e));
});
