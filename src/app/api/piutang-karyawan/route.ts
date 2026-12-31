export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { readData, writeData, nextId } from "@/lib/data-store";

export interface PiutangKaryawanItem {
  id: number;
  tanggal: string;
  tipe_akun: "tukang_potong" | "vendor" | "supir" | "karyawan";
  akun_id: number | null;
  nama_akun: string;
  nominal: number;
  jumlah_dibayar: number;
  sisa: number;
  status: "Belum Lunas" | "Sebagian" | "Lunas";
  keterangan: string;
  riwayat_pembayaran: {
    id: string;
    tanggal: string;
    nominal: number;
    metode: string;
    catatan: string;
  }[];
  createdAt: string;
  updatedAt: string;
}

function recalcItem(it: any): PiutangKaryawanItem {
  const nominal = Math.max(0, Math.round(Number(it.nominal || 0)));
  const riwayat = Array.isArray(it.riwayat_pembayaran) ? it.riwayat_pembayaran : [];
  const sumRiwayat = riwayat.reduce((s: number, r: any) => s + Math.max(0, Math.round(Number(r.nominal || 0))), 0);
  const dibayar = Math.min(nominal, Math.max(sumRiwayat, Math.round(Number(it.jumlah_dibayar || 0))));
  const sisa = Math.max(0, nominal - dibayar);
  const status: PiutangKaryawanItem["status"] =
    sisa <= 0 && nominal > 0 ? "Lunas" : dibayar > 0 ? "Sebagian" : "Belum Lunas";
  return {
    ...it,
    nominal,
    jumlah_dibayar: dibayar,
    sisa,
    status,
    riwayat_pembayaran: riwayat,
  };
}

export async function GET(req: NextRequest) {
  try {
    const data: any = readData();
    const rawList: any[] = Array.isArray(data.piutang_karyawan) ? data.piutang_karyawan : [];
    const { searchParams } = new URL(req.url);
    const statusFilter = searchParams.get("status"); // "aktif" | "lunas" | null

    let list = rawList.map(recalcItem).sort((a, b) => Number(b.id) - Number(a.id));
    if (statusFilter === "aktif") {
      list = list.filter((x) => x.sisa > 0);
    } else if (statusFilter === "lunas") {
      list = list.filter((x) => x.sisa <= 0);
    }

    // Rekap per akun (untuk melihat total kasbon tiap orang)
    const rekapMap = new Map<string, { tipe_akun: string; akun_id: number | null; nama_akun: string; total_kasbon: number; total_dibayar: number; total_sisa: number; jumlah_transaksi: number }>();
    for (const it of rawList.map(recalcItem)) {
      const key = `${it.tipe_akun}:${it.akun_id ?? it.nama_akun.toLowerCase()}`;
      const prev = rekapMap.get(key) || {
        tipe_akun: it.tipe_akun,
        akun_id: it.akun_id,
        nama_akun: it.nama_akun,
        total_kasbon: 0,
        total_dibayar: 0,
        total_sisa: 0,
        jumlah_transaksi: 0,
      };
      prev.total_kasbon += it.nominal;
      prev.total_dibayar += it.jumlah_dibayar;
      prev.total_sisa += it.sisa;
      prev.jumlah_transaksi += 1;
      rekapMap.set(key, prev);
    }

    const totalSisaAktif = list.reduce((s, x) => s + x.sisa, 0);
    const totalNominal = list.reduce((s, x) => s + x.nominal, 0);

    // Katalog pilihan akun dari seluruh master data (Tukang Potong, Vendor, Supir)
    const accounts = [
      ...(data.tukang_potong || []).map((t: any) => ({
        tipe_akun: "tukang_potong",
        akun_id: Number(t.id),
        nama_akun: t.nama,
        label: `✂️ ${t.nama}${t.kode ? ` [${t.kode}]` : ""} (Tukang Potong)`,
      })),
      ...(data.vendors || []).map((v: any) => ({
        tipe_akun: "vendor",
        akun_id: Number(v.id),
        nama_akun: v.nama,
        label: `🏭 ${v.nama} (${String(v.tipe || "CMT").toUpperCase()})`,
      })),
      ...(data.supir_internal || []).map((s: any) => ({
        tipe_akun: "supir",
        akun_id: Number(s.id),
        nama_akun: s.nama,
        label: `🚚 ${s.nama} (Supir)`,
      })),
    ];

    return NextResponse.json({
      items: list,
      rekapAkun: [...rekapMap.values()].sort((a, b) => b.total_sisa - a.total_sisa),
      totalSisaAktif,
      totalNominal,
      accounts,
    });
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || "Gagal memuat piutang karyawan" }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const data: any = readData();
    if (!Array.isArray(data.piutang_karyawan)) data.piutang_karyawan = [];

    const nama_akun = String(body?.nama_akun || "").trim();
    const nominal = Math.round(Number(String(body?.nominal || 0).replace(/[^0-9.-]/g, "")));
    if (!nama_akun || !(nominal > 0)) {
      return NextResponse.json({ error: "Nama akun dan nominal kasbon (> 0) wajib diisi." }, { status: 400 });
    }

    const validTipes = new Set(["tukang_potong", "vendor", "supir", "karyawan"]);
    const tipe_akun = validTipes.has(String(body?.tipe_akun)) ? body.tipe_akun : "karyawan";
    const nowIso = new Date().toISOString();
    const id = nextId(data, "piutang_karyawan" as any);

    const item: PiutangKaryawanItem = recalcItem({
      id,
      tanggal: String(body?.tanggal || nowIso.slice(0, 10)),
      tipe_akun,
      akun_id: body?.akun_id ? Number(body.akun_id) : null,
      nama_akun,
      nominal,
      jumlah_dibayar: 0,
      sisa: nominal,
      status: "Belum Lunas",
      keterangan: String(body?.keterangan || "Kasbon / Piutang Karyawan").trim(),
      riwayat_pembayaran: [],
      createdAt: nowIso,
      updatedAt: nowIso,
    });

    data.piutang_karyawan.push(item);
    writeData(data);
    return NextResponse.json({ success: true, item });
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || "Gagal mencatat piutang karyawan" }, { status: 500 });
  }
}

export async function PUT(req: NextRequest) {
  try {
    const body = await req.json();
    const data: any = readData();
    if (!Array.isArray(data.piutang_karyawan)) data.piutang_karyawan = [];

    const id = Number(body?.id || 0);
    const idx = data.piutang_karyawan.findIndex((x: any) => Number(x.id) === id);
    if (idx === -1) {
      return NextResponse.json({ error: "Data piutang karyawan tidak ditemukan." }, { status: 404 });
    }

    const cur = recalcItem(data.piutang_karyawan[idx]);
    const nowIso = new Date().toISOString();

    if (body?.action === "bayar") {
      const bayar = Math.round(Number(String(body?.bayar_amount || 0).replace(/[^0-9.-]/g, "")));
      if (!(bayar > 0)) {
        return NextResponse.json({ error: "Nominal pembayaran harus > 0." }, { status: 400 });
      }
      const actualBayar = Math.min(cur.sisa, bayar);
      const nextRiwayat = [
        ...cur.riwayat_pembayaran,
        {
          id: `PAY-${Date.now().toString(36).toUpperCase()}`,
          tanggal: String(body?.tanggal || nowIso.slice(0, 10)),
          nominal: actualBayar,
          metode: String(body?.metode || "Potong Gaji"),
          catatan: String(body?.catatan || "Pelunasan / Cicilan Kasbon"),
        },
      ];
      const updated = recalcItem({
        ...cur,
        jumlah_dibayar: cur.jumlah_dibayar + actualBayar,
        riwayat_pembayaran: nextRiwayat,
        updatedAt: nowIso,
      });
      data.piutang_karyawan[idx] = updated;
      writeData(data);
      return NextResponse.json({ success: true, item: updated });
    }

    // Mode Edit Data (Nominal / Nama Akun / Keterangan / Tanggal) -> Otomatis hitung ulang sisa & status!
    const nextNominal =
      body?.nominal !== undefined
        ? Math.max(0, Math.round(Number(String(body.nominal).replace(/[^0-9.-]/g, ""))))
        : cur.nominal;
    if (!(nextNominal > 0)) {
      return NextResponse.json({ error: "Nominal kasbon harus > 0." }, { status: 400 });
    }
    const updated = recalcItem({
      ...cur,
      tanggal: body?.tanggal ? String(body.tanggal) : cur.tanggal,
      tipe_akun: body?.tipe_akun ? String(body.tipe_akun) : cur.tipe_akun,
      akun_id: body?.akun_id !== undefined ? (body.akun_id ? Number(body.akun_id) : null) : cur.akun_id,
      nama_akun: body?.nama_akun ? String(body.nama_akun).trim() : cur.nama_akun,
      nominal: nextNominal,
      keterangan: body?.keterangan !== undefined ? String(body.keterangan).trim() : cur.keterangan,
      updatedAt: nowIso,
    });
    data.piutang_karyawan[idx] = updated;
    writeData(data);
    return NextResponse.json({ success: true, item: updated });
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || "Gagal memperbarui piutang karyawan" }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const data: any = readData();
    const { searchParams } = new URL(req.url);
    const id = Number(searchParams.get("id") || 0);
    if (!id) return NextResponse.json({ error: "ID wajib diisi" }, { status: 400 });
    if (!Array.isArray(data.piutang_karyawan)) data.piutang_karyawan = [];
    const before = data.piutang_karyawan.length;
    data.piutang_karyawan = data.piutang_karyawan.filter((x: any) => Number(x.id) !== id);
    if (data.piutang_karyawan.length === before) {
      return NextResponse.json({ error: "Data tidak ditemukan" }, { status: 404 });
    }
    writeData(data);
    return NextResponse.json({ success: true });
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || "Gagal menghapus piutang karyawan" }, { status: 500 });
  }
}
