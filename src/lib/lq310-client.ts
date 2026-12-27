/**
 * Client helper cetak Epson LQ-310 (Auto-Fallback Server CUPS <-> Local Bridge 127.0.0.1:9191).
 *
 * - Saat aplikasi berjalan lokal di Mac (localhost:3001), memakai /api/print-lq310 langsung.
 * - Saat aplikasi berjalan di Docker / Cloud (misal https://vrsurft.vocpos.id), server tidak
 *   punya printer USB -> otomatis beralih ke LQ-310 Bridge di komputer pengguna (127.0.0.1:9191).
 */

export const LQ310_BRIDGE_URL = "http://127.0.0.1:9191";

export interface Lq310DiscoveryResult {
  mode: "server" | "bridge";
  printers: string[];
  detectedLq310: string | null;
  printerStatus: { state: string; pendingJobs: number; statusText: string } | null;
}

export async function discoverLq310Printers(targetPrinter?: string): Promise<Lq310DiscoveryResult> {
  const qs = targetPrinter ? `?printer=${encodeURIComponent(targetPrinter)}` : "";

  // 1. Cek printer di server dulu
  try {
    const res = await fetch(`/api/print-lq310${qs}`, { cache: "no-store" });
    if (res.ok) {
      const d = await res.json();
      const printers = Array.isArray(d.printers) ? d.printers : [];
      if (printers.length > 0 || d.detectedLq310) {
        return {
          mode: "server",
          printers,
          detectedLq310: d.detectedLq310 || null,
          printerStatus: d.printerStatus || null,
        };
      }
    }
  } catch {}

  // 2. Jika server tidak punya printer (Docker/Cloud), cek Bridge Lokal 127.0.0.1:9191
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 6000);
    const bRes = await fetch(`${LQ310_BRIDGE_URL}/status${qs}`, { cache: "no-store", signal: ctrl.signal });
    clearTimeout(timer);
    if (bRes.ok) {
      const bd = await bRes.json();
      return {
        mode: "bridge",
        printers: Array.isArray(bd.printers) ? bd.printers : [],
        detectedLq310: bd.detectedLq310 || null,
        printerStatus: bd.printerStatus || null,
      };
    }
  } catch {}

  return { mode: "server", printers: [], detectedLq310: null, printerStatus: null };
}

export async function lq310ResetQueue(mode: "server" | "bridge", printerName?: string) {
  if (mode === "bridge") {
    const res = await fetch(`${LQ310_BRIDGE_URL}/reset-queue`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ printerName }),
    });
    const data = await res.json();
    return { ok: res.ok && data.ok, data };
  }
  const res = await fetch("/api/print-lq310", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: "reset_queue", printerName }),
  });
  const data = await res.json();
  return { ok: res.ok && data.ok, data };
}

export async function lq310TestPrint(mode: "server" | "bridge", printerName?: string) {
  if (mode === "bridge") {
    const res = await fetch(`${LQ310_BRIDGE_URL}/test-print`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ printerName }),
    });
    const data = await res.json();
    return { ok: res.ok && data.ok, data };
  }
  const res = await fetch("/api/print-lq310", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: "test_print", printerName }),
  });
  const data = await res.json();
  return { ok: res.ok && data.ok, data };
}

export async function lq310PrintRaw(mode: "server" | "bridge", payload: any) {
  if (mode === "bridge" && !payload?.options?.previewOnly) {
    // 1. Minta server menyusun byte RAW ESC/P2 (base64)
    const genRes = await fetch("/api/print-lq310", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...payload,
        options: { ...(payload.options || {}), returnRawBase64: true },
      }),
    });
    const genData = await genRes.json();
    if (!genRes.ok || !genData.ok || !genData.rawBase64) {
      return { ok: false, data: genData };
    }

    // 2. Kirim byte RAW langsung ke Bridge Lokal 127.0.0.1:9191
    const printRes = await fetch(`${LQ310_BRIDGE_URL}/print`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        printerName: payload?.options?.printerName,
        rawBase64: genData.rawBase64,
        docLabel: genData.docLabel,
      }),
    });
    const printData = await printRes.json();
    return { ok: printRes.ok && printData.ok, data: printData };
  }

  const res = await fetch("/api/print-lq310", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  return { ok: res.ok && data.ok, data };
}

/**
 * Cetak label ZPL langsung ke printer Zebra (ZD230 / ZDesigner) —
 * otomatis mendeteksi Print Bridge lokal (127.0.0.1:9191) jika berjalan di Docker/Cloud,
 * atau jatuh kembali ke CUPS server lokal (/api/print-zebra).
 */
export async function zebraPrintRaw(payload: {
  labels: any[];
  format?: "40x30" | "30x40";
  options?: Record<string, any>;
  printerName?: string;
}) {
  // 1. Cek apakah Local Bridge (127.0.0.1:9191) aktif dan mendeteksi printer Zebra
  let bridgeZebra: string | null = null;
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 3000);
    const sRes = await fetch(`${LQ310_BRIDGE_URL}/status`, { cache: "no-store", signal: ctrl.signal });
    clearTimeout(timer);
    if (sRes.ok) {
      const sd = await sRes.json();
      if (sd?.detectedZebra) bridgeZebra = sd.detectedZebra;
    }
  } catch {}

  if (bridgeZebra) {
    const genRes = await fetch("/api/print-zebra", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ ...payload, returnRawBase64: true }),
    });
    const genData = await genRes.json();
    if (!genRes.ok || !genData.ok || !genData.rawBase64) {
      return { ok: false, data: genData };
    }

    const pRes = await fetch(`${LQ310_BRIDGE_URL}/print`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        targetType: "zebra",
        printerName: payload.printerName || bridgeZebra,
        rawBase64: genData.rawBase64,
        docLabel: `${payload.labels.length} label Zebra`,
      }),
    });
    const pData = await pRes.json();
    return { ok: pRes.ok && pData.ok, data: pData };
  }

  // 2. Fallback: cetak langsung lewat server lokal (MacBook lokal)
  const res = await fetch("/api/print-zebra", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  return { ok: res.ok && (data.ok || data.success), data };
}
