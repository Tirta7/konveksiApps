export const dynamic = "force-dynamic";
import fs from "fs";
import path from "path";
import { NextRequest, NextResponse } from "next/server";
import { DATA_DIR, readData, writeData } from "@/lib/data-store";

type BackupScope = "daily" | "hourly" | "manual";

function getDirs() {
  const backupDir = path.join(DATA_DIR, "backups");
  const hourlyDir = path.join(backupDir, "hourly");
  const manualDir = path.join(backupDir, "manual");
  return {
    mainFile: path.join(DATA_DIR, "konveksi-data.json"),
    backupDir,
    hourlyDir,
    manualDir,
  };
}

function safeResolveBackup(scope: string, filename: string): string | null {
  const base = path.basename(String(filename || ""));
  if (!base || !base.endsWith(".json") || base.includes("..") || base.includes("/") || base.includes("\\")) {
    return null;
  }
  const { backupDir, hourlyDir, manualDir } = getDirs();
  if (scope === "daily") return path.join(backupDir, base);
  if (scope === "hourly") return path.join(hourlyDir, base);
  if (scope === "manual") return path.join(manualDir, base);
  return null;
}

function listFilesIn(dir: string, scope: BackupScope) {
  try {
    if (!fs.existsSync(dir)) return [];
    return fs
      .readdirSync(dir)
      .filter((f) => f.endsWith(".json"))
      .map((name) => {
        const full = path.join(dir, name);
        const st = fs.statSync(full);
        return {
          name,
          scope,
          size: st.size,
          modifiedAt: st.mtime.toISOString(),
        };
      })
      .sort((a, b) => new Date(b.modifiedAt).getTime() - new Date(a.modifiedAt).getTime());
  } catch {
    return [];
  }
}

function formatStamp(d = new Date()) {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const download = searchParams.get("download");
    const scope = searchParams.get("scope") || "daily";
    const { mainFile, backupDir, hourlyDir, manualDir } = getDirs();

    // Mode Download File Backup (.json)
    if (download) {
      let targetPath: string | null = null;
      let downloadName = "konveksi-data-backup.json";

      if (scope === "live") {
        targetPath = mainFile;
        downloadName = `konveksi-data-live-${formatStamp()}.json`;
      } else {
        targetPath = safeResolveBackup(scope, download);
        downloadName = path.basename(download);
      }

      if (!targetPath || !fs.existsSync(targetPath)) {
        return NextResponse.json({ error: "File backup tidak ditemukan" }, { status: 404 });
      }

      const content = fs.readFileSync(targetPath, "utf-8");
      return new NextResponse(content, {
        status: 200,
        headers: {
          "Content-Type": "application/json; charset=utf-8",
          "Content-Disposition": `attachment; filename="${downloadName}"`,
          "Cache-Control": "no-store",
        },
      });
    }

    // Cek kesehatan penyimpanan DATA_DIR
    let writable = false;
    try {
      fs.mkdirSync(DATA_DIR, { recursive: true });
      fs.accessSync(DATA_DIR, fs.constants.W_OK);
      writable = true;
    } catch {
      writable = false;
    }

    let mainFileInfo: { exists: boolean; size: number; modifiedAt: string | null } = {
      exists: false,
      size: 0,
      modifiedAt: null,
    };
    if (fs.existsSync(mainFile)) {
      const st = fs.statSync(mainFile);
      mainFileInfo = { exists: true, size: st.size, modifiedAt: st.mtime.toISOString() };
    }

    const daily = listFilesIn(backupDir, "daily");
    const hourly = listFilesIn(hourlyDir, "hourly");
    const manual = listFilesIn(manualDir, "manual");

    const liveData = readData();
    const summary = {
      kain: (liveData.data_kain || []).length,
      pemotongan: (liveData.pemotongan_kain || []).length,
      po: (liveData.po_produksi || []).length,
      vendor: (liveData.vendors || []).length,
      tokoOnline: (liveData.marketplace_shops || []).length,
    };

    return NextResponse.json({
      ok: true,
      storage: {
        dataDir: DATA_DIR,
        writable,
        mainFile: mainFileInfo,
        isDockerVolume: DATA_DIR === "/data",
      },
      summary,
      backups: {
        daily,
        hourly,
        manual,
      },
    });
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || "Gagal memuat data backup" }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const action = String(body?.action || "");
    const { mainFile, backupDir, manualDir } = getDirs();

    if (action === "backup_now") {
      fs.mkdirSync(manualDir, { recursive: true });
      const current = readData();
      const jsonStr = JSON.stringify(current);
      const stamp = formatStamp();
      const filename = `konveksi-data-manual-${stamp}.json`;
      fs.writeFileSync(path.join(manualDir, filename), jsonStr, "utf-8");

      // Juga perbarui backup harian hari ini
      const today = stamp.slice(0, 10);
      fs.writeFileSync(path.join(backupDir, `konveksi-data-${today}.json`), jsonStr, "utf-8");

      // Batasi maksimal 25 backup manual terbaru
      const manualFiles = fs.readdirSync(manualDir).filter((f) => f.endsWith(".json")).sort();
      for (const f of manualFiles.slice(0, Math.max(0, manualFiles.length - 25))) {
        try { fs.unlinkSync(path.join(manualDir, f)); } catch {}
      }

      return NextResponse.json({
        ok: true,
        filename,
        message: `Backup manual "${filename}" berhasil disimpan ke volume data!`,
      });
    }

    if (action === "restore") {
      let parsed: any = null;
      let sourceLabel = "";

      if (body?.rawJson) {
        try {
          parsed = typeof body.rawJson === "string" ? JSON.parse(body.rawJson) : body.rawJson;
          sourceLabel = body?.filename || "File Upload";
        } catch {
          return NextResponse.json({ error: "Format file JSON tidak valid / rusak." }, { status: 400 });
        }
      } else if (body?.scope && body?.filename) {
        const target = safeResolveBackup(String(body.scope), String(body.filename));
        if (!target || !fs.existsSync(target)) {
          return NextResponse.json({ error: "File backup sumber tidak ditemukan." }, { status: 404 });
        }
        try {
          parsed = JSON.parse(fs.readFileSync(target, "utf-8"));
          sourceLabel = path.basename(target);
        } catch {
          return NextResponse.json({ error: "File backup rusak / tidak bisa dibaca." }, { status: 400 });
        }
      } else {
        return NextResponse.json({ error: "Pilih file backup atau unggah file JSON terlebih dahulu." }, { status: 400 });
      }

      // Validasi struktur dasar agar tidak menimpa database dengan file JSON sembarangan
      if (
        !parsed ||
        typeof parsed !== "object" ||
        Array.isArray(parsed) ||
        (!Array.isArray(parsed.vendors) && !Array.isArray(parsed.data_kain) && !Array.isArray(parsed.po_produksi))
      ) {
        return NextResponse.json(
          { error: "File ini bukan backup database Konveksi Apps yang valid." },
          { status: 400 }
        );
      }

      // Simpan safety snapshot kondisi sekarang sebelum ditimpa (pre-restore)
      fs.mkdirSync(manualDir, { recursive: true });
      if (fs.existsSync(mainFile)) {
        const preName = `pre-restore-${formatStamp()}.json`;
        try {
          fs.copyFileSync(mainFile, path.join(manualDir, preName));
        } catch {}
      }

      // Tulis ke RAM + disk secara atomik + broadcast ke semua browser
      writeData(parsed);

      return NextResponse.json({
        ok: true,
        message: `Database berhasil dipulihkan dari "${sourceLabel}"! (Cadangan sebelum restore otomatis disimpan.)`,
      });
    }

    return NextResponse.json({ error: "Aksi backup tidak dikenal" }, { status: 400 });
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || "Gagal memproses aksi backup" }, { status: 500 });
  }
}
