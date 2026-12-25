"use client";

import { useEffect, useRef, useState } from "react";
import { Database, Download, Upload, RefreshCw, ShieldCheck, AlertTriangle, RotateCcw, Clock, HardDrive } from "lucide-react";
import { toast } from "sonner";

type BackupFile = {
  name: string;
  scope: "daily" | "hourly" | "manual";
  size: number;
  modifiedAt: string;
};

function fmtSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function fmtTime(iso: string | null) {
  if (!iso) return "-";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString("id-ID", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export default function BackupRestoreCard() {
  const [info, setInfo] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<"hourly" | "daily" | "manual">("hourly");
  const [busy, setBusy] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  async function load() {
    setLoading(true);
    try {
      const res = await fetch("/api/backup", { cache: "no-store" });
      if (res.ok) {
        setInfo(await res.json());
      }
    } catch {
      toast.error("Gagal memuat status backup");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
  }, []);

  async function handleBackupNow() {
    setBusy(true);
    try {
      const res = await fetch("/api/backup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "backup_now" }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Gagal membuat backup");
      toast.success(json.message || "Backup berhasil dibuat!");
      setTab("manual");
      await load();
    } catch (e: any) {
      toast.error(e.message || "Gagal membuat backup");
    } finally {
      setBusy(false);
    }
  }

  async function handleRestoreSnapshot(file: BackupFile) {
    if (
      !window.confirm(
        `Pulihkan seluruh database dari "${file.name}" (${fmtTime(file.modifiedAt)})?\n\nTenang: sistem otomatis menyimpan cadangan kondisi sekarang (pre-restore) sebelum menimpa data.`
      )
    ) {
      return;
    }
    setBusy(true);
    try {
      const res = await fetch("/api/backup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "restore", scope: file.scope, filename: file.name }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Gagal memulihkan backup");
      toast.success(json.message || "Database berhasil dipulihkan!");
      await load();
    } catch (e: any) {
      toast.error(e.message || "Gagal memulihkan backup");
    } finally {
      setBusy(false);
    }
  }

  async function handleUploadRestore(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!window.confirm(`Pulihkan database dari file "${file.name}"?\n\nCadangan kondisi saat ini akan disimpan otomatis sebelum restore.`)) {
      e.target.value = "";
      return;
    }
    setBusy(true);
    try {
      const rawJson = await file.text();
      const res = await fetch("/api/backup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "restore", rawJson, filename: file.name }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Gagal memulihkan dari file");
      toast.success(json.message || "Database berhasil dipulihkan dari file!");
      await load();
    } catch (err: any) {
      toast.error(err.message || "File backup tidak valid");
    } finally {
      setBusy(false);
      e.target.value = "";
    }
  }

  const list: BackupFile[] = info?.backups?.[tab] || [];
  const writable = info?.storage?.writable;

  return (
    <div style={{ background: "white", borderRadius: 16, border: "1px solid #E2E8F0", padding: 24, boxShadow: "0 1px 3px rgba(0,0,0,0.04)" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap", gap: 12, marginBottom: 16 }}>
        <div>
          <h3 style={{ margin: 0, fontSize: 17, fontWeight: 800, color: "#0F172A", display: "flex", alignItems: "center", gap: 8 }}>
            <Database size={18} color="#2563EB" /> Backup &amp; Restore Database Otomatis
          </h3>
          <p style={{ margin: "4px 0 0", fontSize: 12.5, color: "#64748B" }}>
            Snapshot otomatis berjalan tiap jam (simpan 48 jam) &amp; harian (simpan 30 hari) langsung di volume data permanen.
          </p>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          <button
            type="button"
            onClick={handleBackupNow}
            disabled={busy}
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 6,
              padding: "8px 13px",
              borderRadius: 9,
              border: "none",
              background: "#2563EB",
              color: "white",
              fontSize: 12,
              fontWeight: 700,
              cursor: "pointer",
              opacity: busy ? 0.65 : 1,
            }}
          >
            <HardDrive size={14} /> Backup Sekarang
          </button>
          <a
            href="/api/backup?download=live&scope=live"
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 6,
              padding: "8px 13px",
              borderRadius: 9,
              border: "1px solid #CBD5E1",
              background: "#F8FAFC",
              color: "#0F172A",
              fontSize: 12,
              fontWeight: 700,
              textDecoration: "none",
            }}
          >
            <Download size={14} /> Download Data (.json)
          </a>
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={busy}
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 6,
              padding: "8px 13px",
              borderRadius: 9,
              border: "1px solid #FDBA74",
              background: "#FFF7ED",
              color: "#9A3412",
              fontSize: 12,
              fontWeight: 700,
              cursor: "pointer",
            }}
          >
            <Upload size={14} /> Upload &amp; Restore
          </button>
          <input ref={fileInputRef} type="file" accept=".json,application/json" onChange={handleUploadRestore} style={{ display: "none" }} />
          <button
            type="button"
            onClick={load}
            disabled={loading}
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 4,
              padding: "8px 10px",
              borderRadius: 9,
              border: "1px solid #E2E8F0",
              background: "white",
              color: "#475569",
              fontSize: 12,
              fontWeight: 600,
              cursor: "pointer",
            }}
          >
            <RefreshCw size={13} />
          </button>
        </div>
      </div>

      {/* Status Kesehatan Volume Penyimpanan */}
      {info?.storage && (
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            flexWrap: "wrap",
            gap: 10,
            padding: "11px 14px",
            borderRadius: 10,
            marginBottom: 16,
            background: writable ? "#F0FDF4" : "#FEF2F2",
            border: `1px solid ${writable ? "#BBF7D0" : "#FECACA"}`,
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            {writable ? <ShieldCheck size={18} color="#16A34A" /> : <AlertTriangle size={18} color="#DC2626" />}
            <div>
              <div style={{ fontSize: 12.5, fontWeight: 800, color: writable ? "#166534" : "#991B1B" }}>
                {writable
                  ? `Penyimpanan Permanen Aktif (${info.storage.dataDir})`
                  : `PERINGATAN: Folder ${info.storage.dataDir} TIDAK BISA DITULIS! Data berisiko hilang saat restart.`}
              </div>
              <div style={{ fontSize: 11.5, color: "#475569", marginTop: 2 }}>
                File Utama: <strong>{fmtSize(info.storage.mainFile?.size || 0)}</strong> · Terakhir disimpan:{" "}
                <strong>{fmtTime(info.storage.mainFile?.modifiedAt)}</strong> · Isi:{" "}
                {info.summary?.kain || 0} Kain, {info.summary?.po || 0} PO, {info.summary?.vendor || 0} Vendor,{" "}
                {info.summary?.tokoOnline || 0} Toko Online
              </div>
            </div>
          </div>
          <div style={{ fontSize: 11, color: "#475569", fontWeight: 600 }}>
            Tip Update Docker: pakai <code>docker compose up -d --build</code> (jangan <code>down -v</code>)
          </div>
        </div>
      )}

      {/* Tabs Snapshot */}
      <div style={{ display: "flex", gap: 6, marginBottom: 12, flexWrap: "wrap" }}>
        {[
          { key: "hourly" as const, label: `Per Jam (${info?.backups?.hourly?.length || 0})` },
          { key: "daily" as const, label: `Harian (${info?.backups?.daily?.length || 0})` },
          { key: "manual" as const, label: `Manual / Pre-Restore (${info?.backups?.manual?.length || 0})` },
        ].map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => setTab(t.key)}
            style={{
              padding: "6px 12px",
              borderRadius: 8,
              border: tab === t.key ? "1px solid #2563EB" : "1px solid #E2E8F0",
              background: tab === t.key ? "#EFF6FF" : "#F8FAFC",
              color: tab === t.key ? "#1D4ED8" : "#475569",
              fontSize: 12,
              fontWeight: 700,
              cursor: "pointer",
            }}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* Daftar Snapshot */}
      {loading ? (
        <div style={{ padding: 20, textAlign: "center", color: "#64748B", fontSize: 12.5 }}>Memuat daftar backup...</div>
      ) : list.length === 0 ? (
        <div style={{ padding: 20, textAlign: "center", color: "#94A3B8", fontSize: 12.5, background: "#F8FAFC", borderRadius: 10 }}>
          Belum ada file backup di kategori ini. Klik <strong>Backup Sekarang</strong> untuk membuat cadangan instan.
        </div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 6, maxHeight: 260, overflowY: "auto" }}>
          {list.slice(0, 15).map((f) => (
            <div
              key={`${f.scope}-${f.name}`}
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                gap: 10,
                padding: "9px 12px",
                borderRadius: 9,
                border: "1px solid #E2E8F0",
                background: "#F8FAFC",
                flexWrap: "wrap",
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <Clock size={14} color="#64748B" />
                <div>
                  <div style={{ fontSize: 12.5, fontWeight: 700, color: "#0F172A", fontFamily: "monospace" }}>{f.name}</div>
                  <div style={{ fontSize: 11, color: "#64748B" }}>
                    {fmtTime(f.modifiedAt)} · {fmtSize(f.size)}
                  </div>
                </div>
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                <a
                  href={`/api/backup?download=${encodeURIComponent(f.name)}&scope=${f.scope}`}
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 4,
                    padding: "5px 9px",
                    borderRadius: 7,
                    border: "1px solid #CBD5E1",
                    background: "white",
                    color: "#334155",
                    fontSize: 11.5,
                    fontWeight: 700,
                    textDecoration: "none",
                  }}
                >
                  <Download size={12} /> Unduh
                </a>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleRestoreSnapshot(f)}
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 4,
                    padding: "5px 9px",
                    borderRadius: 7,
                    border: "1px solid #FDBA74",
                    background: "#FFF7ED",
                    color: "#9A3412",
                    fontSize: 11.5,
                    fontWeight: 700,
                    cursor: "pointer",
                  }}
                >
                  <RotateCcw size={12} /> Restore
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
