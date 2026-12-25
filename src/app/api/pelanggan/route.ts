export const dynamic = "force-dynamic";
import { NextResponse } from "next/server";
import { readData, writeData, nextId } from "@/lib/data-store";
import { broadcast } from "@/lib/sse";

// Nama pelanggan dummy lama yang tidak boleh lagi otomatis di-seed
const LEGACY_DUMMY_PELANGGAN = new Set([
  "Toko Bintang Busana (Tanah Abang)",
  "Distro Indigo Denim Lab",
  "Kurnia Jeans Grosir Surabaya",
]);

export async function GET() {
  try {
    const data = readData();
    if (!Array.isArray(data.data_pelanggan)) data.data_pelanggan = [];

    // Bersihkan pelanggan dummy lama (jika sempat ter-seed di versi sebelumnya)
    const beforeLen = data.data_pelanggan.length;
    const removedIds = new Set<number>();
    data.data_pelanggan = data.data_pelanggan.filter((p: any) => {
      const isDummy = LEGACY_DUMMY_PELANGGAN.has(String(p?.nama || "").trim());
      if (isDummy && p?.id != null) removedIds.add(Number(p.id));
      return !isDummy;
    });
    if (data.data_pelanggan.length !== beforeLen) {
      if (Array.isArray(data.piutang_grosir)) {
        data.piutang_grosir = data.piutang_grosir.filter(
          (pg: any) =>
            !removedIds.has(Number(pg?.pelanggan_id)) &&
            !LEGACY_DUMMY_PELANGGAN.has(String(pg?.pelanggan_nama || "").trim())
        );
      }
      writeData(data);
    }

    return NextResponse.json(data.data_pelanggan);
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const data = readData();
    if (!data.data_pelanggan) data.data_pelanggan = [];

    const { id, nama, tipe, kontak, alamat, kota, ekspedisi, piutang, catatan } = body;

    if (!nama || !nama.trim()) {
      return NextResponse.json({ error: "Nama pelanggan / toko wajib diisi." }, { status: 400 });
    }

    if (id) {
      // Edit
      const index = data.data_pelanggan.findIndex((p: any) => p.id === id);
      if (index === -1) return NextResponse.json({ error: "Pelanggan tidak ditemukan." }, { status: 404 });

      data.data_pelanggan[index] = {
        ...data.data_pelanggan[index],
        nama: nama.trim(),
        tipe: tipe || "Grosir / Toko Pasar",
        kontak: (kontak || "").trim(),
        alamat: (alamat || "").trim(),
        kota: (kota || "").trim(),
        ekspedisi: (ekspedisi || "").trim(),
        piutang: Number(piutang || 0),
        catatan: (catatan || "").trim()
      };
    } else {
      // Create
      const newId = nextId(data, "data_pelanggan" as any);
      const uid = `CUST-${String(newId).padStart(3, "0")}`;

      data.data_pelanggan.unshift({
        id: newId,
        uid,
        nama: nama.trim(),
        tipe: tipe || "Grosir / Toko Pasar",
        kontak: (kontak || "").trim(),
        alamat: (alamat || "").trim(),
        kota: (kota || "").trim(),
        ekspedisi: (ekspedisi || "").trim(),
        total_order: 0,
        total_pembelian: 0,
        piutang: Number(piutang || 0),
        catatan: (catatan || "").trim(),
        createdAt: new Date().toISOString()
      });
    }

    writeData(data);
    try { broadcast("pelanggan:updated", data.data_pelanggan); } catch {}

    return NextResponse.json({ success: true });
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 500 });
  }
}

export async function DELETE(req: Request) {
  try {
    const data = readData();
    const { searchParams } = new URL(req.url);
    const id = Number(searchParams.get("id"));

    if (!id) return NextResponse.json({ error: "ID pelanggan dibutuhkan." }, { status: 400 });

    if (data.data_pelanggan) {
      data.data_pelanggan = data.data_pelanggan.filter((p: any) => p.id !== id);
      writeData(data);
      try { broadcast("pelanggan:updated", data.data_pelanggan); } catch {}
    }
    return NextResponse.json({ success: true });
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 500 });
  }
}
