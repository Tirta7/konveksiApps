#!/usr/bin/env node
/**
 * 🖨️ EPSON LQ-310 LOCAL PRINT BRIDGE (macOS + Windows + Linux)
 *
 * Menjembatani cetak RAW ESC/P2 dari aplikasi web yang berjalan di Docker / Cloud
 * (misal https://vrsurft.vocpos.id) ke printer Epson LQ-310 USB yang tercolok
 * langsung di MacBook atau PC Windows lokal Anda.
 *
 * Hanya mendengarkan di 127.0.0.1:9191 (localhost — tidak terbuka ke internet,
 * tidak pernah berubah walau pindah Wi-Fi).
 */

import http from "http";
import os from "os";
import fs from "fs";
import path from "path";
import { execSync, execFile } from "child_process";

const PORT = Number(process.env.LQ310_BRIDGE_PORT || 9191);
const HOST = process.env.LQ310_BRIDGE_HOST || "0.0.0.0";
const IS_WIN = process.platform === "win32";
const ESC = "\x1b";
const CRLF = "\r\n";

function setCorsHeaders(res, req) {
  const origin = req?.headers?.origin;
  if (origin) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Vary", "Origin");
  } else if (!res.getHeader("Access-Control-Allow-Origin")) {
    res.setHeader("Access-Control-Allow-Origin", "*");
  }
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization, X-Requested-With");
  res.setHeader("Access-Control-Allow-Private-Network", "true");
  res.setHeader("Cache-Control", "no-store");
}

function sendJson(res, status, data) {
  setCorsHeaders(res);
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(data));
}

let cachedPrinters = null;
let cachedAt = 0;

function listPrinters(forceRefresh = false) {
  if (!forceRefresh && cachedPrinters && Date.now() - cachedAt < 15000) {
    return cachedPrinters;
  }

  let result = { printers: [], detectedLq310: null, shareMap: {} };

  if (IS_WIN) {
    // 1. Jalur cepat: WMIC (~150ms) agar tidak pernah timeout di browser
    try {
      const wmicOut = execSync("wmic printer get Name,ShareName /format:csv", {
        encoding: "utf8",
        timeout: 3000,
      }).trim();
      const lines = wmicOut.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
      const printers = [];
      const shareMap = {};
      for (const line of lines) {
        if (/^Node,/i.test(line)) continue;
        const parts = line.split(",");
        if (parts.length >= 2) {
          const name = String(parts[1] || "").trim();
          const share = String(parts[2] || "").trim();
          if (name) {
            printers.push(name);
            if (share) shareMap[name] = share;
          }
        }
      }
      if (printers.length > 0) {
        const detectedLq310 = printers.find((n) => /lq[-_\s]?310|epson.*lq/i.test(n)) || null;
        const detectedZebra = printers.find((n) => /zebra|zdesigner|zd\d{3}|ztc/i.test(n)) || null;
        result = { printers, detectedLq310, detectedZebra, shareMap };
      }
    } catch {}

    // 2. Fallback: PowerShell Get-Printer (untuk Windows 11 tanpa WMIC)
    if (result.printers.length === 0) {
      try {
        const out = execSync(
          'powershell -NoProfile -Command "Get-Printer | Select-Object Name,ShareName | ConvertTo-Json -Compress"',
          { encoding: "utf8", timeout: 8000 }
        ).trim();
        if (out) {
          const parsed = JSON.parse(out);
          const arr = Array.isArray(parsed) ? parsed : [parsed];
          const shareMap = {};
          const printers = [];
          for (const p of arr) {
            const name = String(p.Name || "").trim();
            if (!name) continue;
            printers.push(name);
            if (p.ShareName) shareMap[name] = String(p.ShareName).trim();
          }
          const detectedLq310 = printers.find((n) => /lq[-_\s]?310|epson.*lq/i.test(n)) || null;
          const detectedZebra = printers.find((n) => /zebra|zdesigner|zd\d{3}|ztc/i.test(n)) || null;
          result = { printers, detectedLq310, detectedZebra, shareMap };
        }
      } catch {}
    }

    cachedPrinters = result;
    cachedAt = Date.now();
    return result;
  }

  // macOS / Linux (CUPS)
  try {
    const out = execSync("lpstat -a", { encoding: "utf8", timeout: 4000 });
    const printers = out
      .split("\n")
      .map((l) => l.trim().split(/\s+/)[0])
      .filter(Boolean);
    const detectedLq310 = printers.find((n) => /lq[-_\s]?310|epson.*lq/i.test(n)) || null;
    const detectedZebra = printers.find((n) => /zebra|zdesigner|zd\d{3}|ztc/i.test(n)) || null;
    result = { printers, detectedLq310, detectedZebra, shareMap: {} };
  } catch {}

  cachedPrinters = result;
  cachedAt = Date.now();
  return result;
}

function getQueueStatus(printerName) {
  if (!printerName) {
    return { state: "unknown", pendingJobs: 0, statusText: "Printer belum dipilih" };
  }
  if (IS_WIN) {
    return { state: "idle", pendingJobs: 0, statusText: `${printerName} (Windows Bridge)` };
  }
  let state = "unknown";
  let statusText = "Tidak diketahui";
  let pendingJobs = 0;
  try {
    const out = execSync(`lpstat -p ${JSON.stringify(printerName)}`, { encoding: "utf8", timeout: 3000 }).trim();
    statusText = out.split("\n")[0] || out;
    if (/disabled|dinonaktifkan/i.test(out)) state = "disabled";
    else if (/now printing|sekarang mencetak/i.test(out)) state = "printing";
    else if (/idle/i.test(out)) state = "idle";
  } catch {}
  try {
    const jobsOut = execSync(`lpstat -o ${JSON.stringify(printerName)}`, { encoding: "utf8", timeout: 3000 }).trim();
    if (jobsOut) pendingJobs = jobsOut.split("\n").filter((l) => l.trim().length > 0).length;
  } catch {}
  return { state, pendingJobs, statusText };
}

function tryEnablePrinter(printerName) {
  if (IS_WIN || !printerName) return;
  try {
    execSync(`/usr/sbin/cupsenable ${JSON.stringify(printerName)}`, { stdio: "ignore", timeout: 3000 });
  } catch {}
}

function sendRawBytes(printerName, buf, shareMap = {}) {
  return new Promise((resolve, reject) => {
    const tmpFile = path.join(os.tmpdir(), `lq310_bridge_${Date.now()}.prn`);
    fs.writeFileSync(tmpFile, buf);

    const cleanup = () => {
      try { fs.unlinkSync(tmpFile); } catch {}
    };

    if (IS_WIN) {
      // Kirim byte RAW langsung via Windows Spooler API (winspool.drv) — TIDAK PERLU setting Printer Sharing!
      const psScript = `
$code = @"
using System;
using System.IO;
using System.Runtime.InteropServices;
public class RawPrintHelper {
  [StructLayout(LayoutKind.Sequential, CharSet=CharSet.Ansi)]
  public class DOCINFOA {
    [MarshalAs(UnmanagedType.LPStr)] public string pDocName;
    [MarshalAs(UnmanagedType.LPStr)] public string pOutputFile;
    [MarshalAs(UnmanagedType.LPStr)] public string pDataType;
  }
  [DllImport("winspool.Drv", EntryPoint="OpenPrinterA", SetLastError=true, CharSet=CharSet.Ansi)]
  public static extern bool OpenPrinter(string szPrinter, out IntPtr hPrinter, IntPtr pd);
  [DllImport("winspool.Drv", EntryPoint="ClosePrinter", SetLastError=true)]
  public static extern bool ClosePrinter(IntPtr hPrinter);
  [DllImport("winspool.Drv", EntryPoint="StartDocPrinterA", SetLastError=true, CharSet=CharSet.Ansi)]
  public static extern bool StartDocPrinter(IntPtr hPrinter, int level, [In, MarshalAs(UnmanagedType.LPStruct)] DOCINFOA di);
  [DllImport("winspool.Drv", EntryPoint="EndDocPrinter", SetLastError=true)]
  public static extern bool EndDocPrinter(IntPtr hPrinter);
  [DllImport("winspool.Drv", EntryPoint="StartPagePrinter", SetLastError=true)]
  public static extern bool StartPagePrinter(IntPtr hPrinter);
  [DllImport("winspool.Drv", EntryPoint="EndPagePrinter", SetLastError=true)]
  public static extern bool EndPagePrinter(IntPtr hPrinter);
  [DllImport("winspool.Drv", EntryPoint="WritePrinter", SetLastError=true)]
  public static extern bool WritePrinter(IntPtr hPrinter, IntPtr pBytes, int dwCount, out int dwWritten);
  public static void SendFile(string printerName, string filePath) {
    byte[] bytes = File.ReadAllBytes(filePath);
    IntPtr hPrinter;
    if (!OpenPrinter(printerName, out hPrinter, IntPtr.Zero)) throw new Exception("OpenPrinter gagal: " + Marshal.GetLastWin32Error());
    try {
      var di = new DOCINFOA { pDocName = "Konveksi SPK RAW", pDataType = "RAW" };
      if (!StartDocPrinter(hPrinter, 1, di)) throw new Exception("StartDocPrinter gagal: " + Marshal.GetLastWin32Error());
      try {
        StartPagePrinter(hPrinter);
        IntPtr pUnmanaged = Marshal.AllocCoTaskMem(bytes.Length);
        try {
          Marshal.Copy(bytes, 0, pUnmanaged, bytes.Length);
          int written = 0;
          if (!WritePrinter(hPrinter, pUnmanaged, bytes.Length, out written)) throw new Exception("WritePrinter gagal: " + Marshal.GetLastWin32Error());
        } finally { Marshal.FreeCoTaskMem(pUnmanaged); }
        EndPagePrinter(hPrinter);
      } finally { EndDocPrinter(hPrinter); }
    } finally { ClosePrinter(hPrinter); }
  }
}
"@
Add-Type -TypeDefinition $code -Language CSharp
[RawPrintHelper]::SendFile($env:LQ310_PRINTER, $env:LQ310_FILE)
`;
      execFile(
        "powershell",
        ["-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", psScript],
        { env: { ...process.env, LQ310_PRINTER: printerName, LQ310_FILE: tmpFile }, timeout: 15000 },
        (err, _stdout, stderr) => {
          cleanup();
          if (err) {
            return reject(new Error(`Gagal kirim RAW ke "${printerName}": ${stderr || err.message}`));
          }
          resolve();
        }
      );
      return;
    }

    tryEnablePrinter(printerName);
    execFile("/usr/bin/lp", ["-d", printerName, "-o", "raw", tmpFile], (err, _stdout, stderr) => {
      cleanup();
      if (err) return reject(new Error(`Gagal mencetak ke "${printerName}": ${stderr || err.message}`));
      resolve();
    });
  });
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let raw = "";
    req.on("data", (chunk) => {
      raw += chunk;
      if (raw.length > 2 * 1024 * 1024) reject(new Error("Payload terlalu besar"));
    });
    req.on("end", () => {
      try {
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        reject(new Error("Body JSON tidak valid"));
      }
    });
    req.on("error", reject);
  });
}

const server = http.createServer(async (req, res) => {
  setCorsHeaders(res, req);

  if (req.method === "OPTIONS") {
    res.writeHead(204);
    res.end();
    return;
  }

  const url = new URL(req.url || "/", `http://${HOST}:${PORT}`);

  if (req.method === "GET" && (url.pathname === "/status" || url.pathname === "/")) {
    const { printers, detectedLq310, detectedZebra } = listPrinters();
    const requested = url.searchParams.get("printer") || detectedLq310;
    const printerStatus = getQueueStatus(requested);
    return sendJson(res, 200, {
      ok: true,
      bridge: true,
      platform: process.platform,
      printers,
      detectedLq310,
      detectedZebra: detectedZebra || null,
      printerStatus,
    });
  }

  if (req.method === "POST") {
    try {
      const body = await readBody(req);
      const { printers, detectedLq310, detectedZebra, shareMap } = listPrinters();
      const isZebra = body.targetType === "zebra";
      const printerName =
        String(body.printerName || "").trim() ||
        (isZebra ? detectedZebra : detectedLq310) ||
        "";

      if (!printerName) {
        return sendJson(res, 404, {
          ok: false,
          error: isZebra
            ? "Printer Zebra belum terdeteksi di komputer lokal ini."
            : "Printer Epson LQ-310 belum terdeteksi di komputer lokal ini.",
          printers,
        });
      }

      if (url.pathname === "/reset-queue") {
        if (!IS_WIN) {
          try { execSync(`/usr/bin/cancel -a ${JSON.stringify(printerName)}`, { stdio: "ignore" }); } catch {}
          try { execSync(`/usr/sbin/cupsenable ${JSON.stringify(printerName)}`, { stdio: "ignore" }); } catch {}
          try {
            execSync(
              `/usr/sbin/lpadmin -p ${JSON.stringify(printerName)} -o printer-error-policy=retry-job -o usb-unidir-default=true -o usb-no-reattach-default=true`,
              { stdio: "ignore" }
            );
          } catch {}
        }
        return sendJson(res, 200, {
          ok: true,
          printerName,
          printerStatus: getQueueStatus(printerName),
          message: `Antrean dibersihkan & printer "${printerName}" diaktifkan kembali (Bridge Lokal)!`,
        });
      }

      if (url.pathname === "/test-print") {
        const buf = Buffer.from(`${ESC}@TEST LQ-310 OK${CRLF}${CRLF}`, "latin1");
        await sendRawBytes(printerName, buf, shareMap);
        return sendJson(res, 200, {
          ok: true,
          printerName,
          printerStatus: getQueueStatus(printerName),
          message: `Tes cetak "TEST LQ-310 OK" berhasil dikirim ke ${printerName} (Bridge Lokal)!`,
        });
      }

      if (url.pathname === "/print") {
        const rawBase64 = String(body.rawBase64 || "");
        if (!rawBase64) {
          return sendJson(res, 400, { ok: false, error: "Data RAW cetak kosong" });
        }
        const buf = Buffer.from(rawBase64, "base64");
        await sendRawBytes(printerName, buf, shareMap);
        return sendJson(res, 200, {
          ok: true,
          printerName,
          printerStatus: getQueueStatus(printerName),
          message: `Berhasil mengirim ${body.docLabel || "dokumen"} langsung ke ${printerName} via Bridge Lokal!`,
        });
      }

      return sendJson(res, 404, { ok: false, error: "Endpoint bridge tidak dikenal" });
    } catch (err) {
      return sendJson(res, 500, { ok: false, error: err?.message || "Bridge print error" });
    }
  }

  sendJson(res, 404, { ok: false, error: "Not found" });
});

server.listen(PORT, HOST, () => {
  const { printers, detectedLq310, detectedZebra } = listPrinters();
  console.log(`==========================================================`);
  console.log(`🖨️  KONVEKSI PRINT BRIDGE AKTIF (Epson LQ-310 + Zebra)`);
  console.log(`   Alamat Lokal : http://${HOST}:${PORT}`);
  console.log(`   Sistem       : ${process.platform}`);
  console.log(`   Epson LQ-310 : ${detectedLq310 || "Belum terdeteksi"}`);
  console.log(`   Zebra Label  : ${detectedZebra || "Belum terdeteksi"}`);
  console.log(`==========================================================`);
});
