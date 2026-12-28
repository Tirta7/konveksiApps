"use client";

import React, { useEffect, useState } from "react";
import { getPrintBridgeUrl, isCustomRemoteBridge, LQ310_BRIDGE_URL, normalizeBridgeUrl, setPrintBridgeUrl } from "@/lib/lq310-client";

export default function RemoteBridgeConfigButton({
  onSaved,
}: {
  onSaved?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [urlInput, setUrlInput] = useState("");
  const [isRemote, setIsRemote] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; text: string } | null>(null);

  const syncState = () => {
    const cur = getPrintBridgeUrl();
    setIsRemote(isCustomRemoteBridge());
    setUrlInput(cur === LQ310_BRIDGE_URL ? "" : cur);
  };

  useEffect(() => {
    syncState();
  }, []);

  const handleTest = async () => {
    const target = normalizeBridgeUrl(urlInput) || getPrintBridgeUrl();
    setTesting(true);
    setTestResult(null);
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 7000);
      const res = await fetch(`${target}/status`, { cache: "no-store", signal: ctrl.signal });
      clearTimeout(timer);
      const data = await res.json().catch(() => ({}));
      if (res.ok && data?.ok) {
        const list = Array.isArray(data.printers) ? data.printers : [];
        setTestResult({
          ok: true,
          text: `Terhubung! Terdeteksi: ${data.detectedLq310 || list[0] || "Bridge aktif"} (${list.length} printer).`,
        });
      } else {
        setTestResult({ ok: false, text: `Bridge merespons status ${res.status}.` });
      }
    } catch (err: any) {
      setTestResult({
        ok: false,
        text: `Browser memblokir/gagal terhubung (${err?.message || "Failed to fetch"}). Di Chrome Android: klik ikon kiri alamat web → Izin / Permissions → izinkan "Jaringan Lokal / Local Network".`,
      });
    } finally {
      setTesting(false);
    }
  };

  const handleSave = () => {
    setPrintBridgeUrl(urlInput);
    syncState();
    setOpen(false);
    if (onSaved) onSaved();
  };

  const handleReset = () => {
    setPrintBridgeUrl("");
    syncState();
    setOpen(false);
    if (onSaved) onSaved();
  };

  return (
    <>
      <button
        type="button"
        onClick={() => {
          syncState();
          setOpen(true);
        }}
        title={
          isRemote
            ? `Terhubung ke Print Bridge Remote: ${getPrintBridgeUrl()}`
            : "Hubungkan ke Printer USB di PC Windows/Docker lain (via Tailscale HTTPS)"
        }
        style={{
          display: "inline-flex",
          alignItems: "center",
          gap: 4,
          padding: "4px 8px",
          borderRadius: 6,
          border: `1px solid ${isRemote ? "#86EFAC" : "#CBD5E1"}`,
          background: isRemote ? "#DCFCE7" : "#F8FAFC",
          color: isRemote ? "#166534" : "#334155",
          cursor: "pointer",
          fontSize: 10.5,
          fontWeight: 700,
          whiteSpace: "nowrap",
        }}
      >
        🌐 {isRemote ? "Remote PC ✓" : "Remote PC"}
      </button>

      {open && (
        <div
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(15, 23, 42, 0.55)",
            backdropFilter: "blur(3px)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            zIndex: 10050,
            padding: 16,
          }}
          onClick={() => setOpen(false)}
        >
          <div
            style={{
              background: "#FFFFFF",
              borderRadius: 16,
              width: "100%",
              maxWidth: 480,
              boxShadow: "0 20px 50px rgba(0,0,0,0.28)",
              overflow: "hidden",
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div
              style={{
                padding: "14px 18px",
                background: "linear-gradient(135deg, #0F172A, #1E3A8A)",
                color: "#FFFFFF",
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
              }}
            >
              <div>
                <div style={{ fontSize: 14.5, fontWeight: 900 }}>
                  🌐 Hubungkan ke Printer di PC Lain (Remote Bridge)
                </div>
                <div style={{ fontSize: 11, color: "rgba(255,255,255,0.8)", marginTop: 2 }}>
                  Cetak ke LQ-310 &amp; Zebra di PC Windows tanpa colok USB ke MacBook/HP.
                </div>
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                style={{
                  background: "rgba(255,255,255,0.15)",
                  border: "none",
                  color: "#FFF",
                  width: 28,
                  height: 28,
                  borderRadius: "50%",
                  cursor: "pointer",
                  fontWeight: 800,
                }}
              >
                ✕
              </button>
            </div>

            <div style={{ padding: "16px 18px", display: "flex", flexDirection: "column", gap: 12 }}>
              <div
                style={{
                  background: "#F8FAFC",
                  border: "1px solid #E2E8F0",
                  borderRadius: 10,
                  padding: "10px 12px",
                  fontSize: 11.5,
                  color: "#334155",
                  lineHeight: 1.55,
                }}
              >
                <strong>Cara 1x setup di PC Windows (yang tercolok USB printer):</strong>
                <ol style={{ margin: "6px 0 0", paddingLeft: 18 }}>
                  <li>
                    Pastikan <code style={{ background: "#E2E8F0", padding: "1px 4px", borderRadius: 4 }}>lq310-bridge.mjs</code> aktif di port <strong>9191</strong>.
                  </li>
                  <li>
                    Jalankan di CMD Windows:{" "}
                    <code style={{ background: "#DBEAFE", color: "#1E40AF", padding: "1px 5px", borderRadius: 4, fontWeight: 700 }}>
                      tailscale serve --bg 9191
                    </code>
                  </li>
                  <li>
                    Copy link <strong>https://...ts.net</strong> yang muncul, lalu tempel di bawah ini.
                  </li>
                </ol>
              </div>

              <div>
                <label style={{ display: "block", fontSize: 11.5, fontWeight: 800, color: "#1E293B", marginBottom: 5 }}>
                  Alamat Remote Print Bridge (HTTPS Tailscale / URL Bridge)
                </label>
                <input
                  type="url"
                  value={urlInput}
                  onChange={(e) => setUrlInput(e.target.value)}
                  placeholder="Contoh: https://desktop-falm7mq.tail12345.ts.net"
                  style={{
                    width: "100%",
                    padding: "9px 12px",
                    borderRadius: 8,
                    border: "1.5px solid #93C5FD",
                    fontSize: 12.5,
                    fontFamily: "monospace",
                    outline: "none",
                  }}
                />
                <div style={{ fontSize: 10.5, color: "#64748B", marginTop: 4, display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                  <span>Aktif saat ini: <code>{getPrintBridgeUrl()}</code></span>
                  <button
                    type="button"
                    onClick={handleTest}
                    disabled={testing}
                    style={{ padding: "3px 9px", borderRadius: 6, border: "1px solid #93C5FD", background: "#EFF6FF", color: "#1D4ED8", fontSize: 11, fontWeight: 700, cursor: "pointer" }}
                  >
                    {testing ? "Mengecek..." : "🧪 Tes Koneksi"}
                  </button>
                </div>
                {testResult && (
                  <div
                    style={{
                      marginTop: 8,
                      padding: "8px 10px",
                      borderRadius: 8,
                      fontSize: 11.5,
                      lineHeight: 1.45,
                      background: testResult.ok ? "#ECFDF5" : "#FEF2F2",
                      border: `1px solid ${testResult.ok ? "#A7F3D0" : "#FECACA"}`,
                      color: testResult.ok ? "#065F46" : "#991B1B",
                      fontWeight: 600,
                    }}
                  >
                    {testResult.ok ? "✅ " : "❌ "}
                    {testResult.text}
                  </div>
                )}
              </div>

              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, marginTop: 4 }}>
                <button
                  type="button"
                  onClick={handleReset}
                  style={{
                    padding: "8px 12px",
                    borderRadius: 8,
                    border: "1px solid #FCA5A5",
                    background: "#FEF2F2",
                    color: "#B91C1C",
                    fontSize: 11.5,
                    fontWeight: 700,
                    cursor: "pointer",
                  }}
                >
                  Reset ke Lokal (127.0.0.1)
                </button>
                <div style={{ display: "flex", gap: 8 }}>
                  <button
                    type="button"
                    onClick={() => setOpen(false)}
                    style={{
                      padding: "8px 14px",
                      borderRadius: 8,
                      border: "1px solid #CBD5E1",
                      background: "#FFF",
                      color: "#475569",
                      fontSize: 12,
                      fontWeight: 700,
                      cursor: "pointer",
                    }}
                  >
                    Batal
                  </button>
                  <button
                    type="button"
                    onClick={handleSave}
                    style={{
                      padding: "8px 16px",
                      borderRadius: 8,
                      border: "none",
                      background: "#2563EB",
                      color: "#FFF",
                      fontSize: 12,
                      fontWeight: 800,
                      cursor: "pointer",
                    }}
                  >
                    Simpan &amp; Cek Ulang
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
