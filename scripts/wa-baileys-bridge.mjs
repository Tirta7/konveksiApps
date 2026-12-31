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
import fs from "fs";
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
let lastError = "";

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
      lastError = "";
      connectedPhone = String(sock?.user?.id || "").split(":")[0] || "Connected";
      console.log(`✅ WhatsApp Baileys TERHUBUNG! Nomor: +${connectedPhone}`);
    }
    if (connection === "close") {
      isConnected = false;
      const code = lastDisconnect?.error?.output?.statusCode;
      lastError = `Terputus (code ${code || "?"})`;
      if (code === DisconnectReason.loggedOut || code === 401) {
        console.log("⚠️ Sesi WA logout / tidak lengkap — membersihkan wa-auth & membuat QR baru...");
        lastQr = "";
        try { fs.rmSync(AUTH_DIR, { recursive: true, force: true }); } catch {}
        setTimeout(startBaileys, 3000);
      } else {
        console.log(`⚠️ WhatsApp terputus (code ${code}). Menyambung ulang dalam 4 detik...`);
        setTimeout(startBaileys, 4000);
      }
    }
  });
}

const server = http.createServer(async (req, res) => {
  res.setHeader("Content-Type", "application/json");
  if (req.method === "GET" && req.url === "/status") {
    res.end(
      JSON.stringify({
        ok: true,
        connected: isConnected,
        phone: connectedPhone,
        user: connectedPhone ? `+${connectedPhone}` : "",
        needsQr: Boolean(lastQr && !isConnected),
        qr: isConnected ? "" : lastQr,
        lastError,
      })
    );
    return;
  }
  if (req.method === "GET" && req.url === "/qr") {
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    if (isConnected) {
      res.end(`<html><body style="font-family:sans-serif;text-align:center;padding:40px"><h2>✅ WhatsApp Sudah Terhubung (+${connectedPhone})</h2></body></html>`);
      return;
    }
    if (!lastQr) {
      res.end(`<html><head><meta http-equiv="refresh" content="3"></head><body style="font-family:sans-serif;text-align:center;padding:40px"><h3>⏳ Menunggu QR Code dari WhatsApp...</h3></body></html>`);
      return;
    }
    const qrImg = `https://api.qrserver.com/v1/create-qr-code/?size=300x300&margin=12&data=${encodeURIComponent(lastQr)}`;
    res.end(`<html><head><meta http-equiv="refresh" content="15"></head><body style="font-family:sans-serif;text-align:center;padding:24px"><h3>📲 Scan QR WhatsApp (Perangkat Tertaut)</h3><img src="${qrImg}" width="300" height="300" style="border:1px solid #ddd;border-radius:12px"/><p>Halaman auto-refresh setiap 15 detik.</p></body></html>`);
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
        const text = String(body.text || body.message || "").trim();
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
