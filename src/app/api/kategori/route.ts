export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { readData, writeData, nextId } from "@/lib/data-store";

export async function GET() {
  const data = readData();
  const kategoriList = Array.isArray(data.kategori_produk) ? data.kategori_produk : [];
  const dataBarang = Array.isArray(data.data_barang) ? data.data_barang : [];
  const pemotongan = Array.isArray(data.pemotongan_kain) ? data.pemotongan_kain : [];
  const vendors = Array.isArray(data.vendors) ? data.vendors : [];

  const enriched = kategoriList.map((kat: any) => {
    // Count barang using this category
    const linkedBarang = dataBarang.filter((b: any) => {
      const matchId = String(b.kategori_id) === String(kat.id);
      const matchName = b.kategori_nama && b.kategori_nama.toUpperCase() === kat.nama.toUpperCase();
      return matchId || matchName;
    });

    const isMarketplace = kat.sumber === "marketplace" || kat.sumber === "shopee" || kat.sumber === "tiktok" || linkedBarang.some((b: any) => (b.marketplace_mappings || []).length > 0);

    // Kumpulkan variasi warna yang ada pada kategori ini (utamakan template_warna yang disimpan user)
    const templateWarna: string[] = Array.isArray(kat.template_warna)
      ? kat.template_warna.map((w: any) => String(w || "").trim()).filter(Boolean)
      : [];
    const warnaSet = new Set<string>(templateWarna);
    linkedBarang.forEach((b: any) => {
      if (b.warna) warnaSet.add(b.warna);
    });

    // Kumpulkan ukuran yang ada pada kategori ini
    const sizeSet = new Set<string>();
    linkedBarang.forEach((b: any) => {
      (b.sizes || []).forEach((s: any) => {
        if (s.size) sizeSet.add(s.size);
      });
      (b.marketplace_mappings || []).forEach((m: any) => {
        if (m.variation_name) sizeSet.add(m.variation_name);
      });
    });
    
    // Count pemotongan using this model/pola
    const linkedPotong = pemotongan.filter((p: any) => 
      (p.model || "").toUpperCase().trim() === (kat.nama || "").toUpperCase().trim() ||
      String(p.kategori_id) === String(kat.id)
    );
    const totalPcs = linkedPotong.reduce((sum: number, p: any) => sum + (Number(p.total_pcs) || 0), 0);

    // Find vendor tariffs for this category
    const vendorTarifs: any[] = [];
    vendors.forEach((v: any) => {
      if (v.tarifPotongan && typeof v.tarifPotongan === "object") {
        const key = Object.keys(v.tarifPotongan).find(k => k.toUpperCase().trim() === (kat.nama || "").toUpperCase().trim());
        if (key && v.tarifPotongan[key]) {
          vendorTarifs.push({
            vendor_id: v.id,
            vendor_nama: v.nama,
            tipe: v.tipe,
            tarif: Number(v.tarifPotongan[key])
          });
        }
      }
    });

    const avgTarif = vendorTarifs.length > 0 
      ? Math.round(vendorTarifs.reduce((s, vt) => s + vt.tarif, 0) / vendorTarifs.length)
      : 0;

    return {
      ...kat,
      sumber: isMarketplace ? "marketplace" : kat.sumber || "internal",
      is_marketplace: isMarketplace,
      total_barang: linkedBarang.length,
      linked_barang: linkedBarang.map((b: any) => ({
        id: b.id,
        nama: b.nama_barang,
        kode: b.kode,
        warna: b.warna,
        stok: b.stok,
        marketplace_mappings: b.marketplace_mappings || [],
      })),
      template_warna: templateWarna,
      warna_options: Array.from(warnaSet),
      size_options: Array.from(sizeSet),
      total_pemotongan: linkedPotong.length,
      total_pcs_potong: totalPcs,
      vendor_tarifs: vendorTarifs,
      avg_tarif_cmt: avgTarif
    };
  });

  return NextResponse.json(enriched.slice().reverse());
}

export async function POST(req: NextRequest) {
  const {
    nama,
    deskripsi,
    template_warna,
    default_jenis_jahitan,
    default_tipe_benang,
    default_tipe_resleting,
    default_catatan_jahitan,
  } = await req.json();
  const data = readData();
  if (!nama || !nama.trim()) {
    return NextResponse.json({ error: "Nama kategori wajib diisi" }, { status: 400 });
  }

  const id = nextId(data, "kategori_produk");
  const randomStr = Math.random().toString(36).substring(2, 8).toUpperCase();
  const cleanTemplateWarna = Array.isArray(template_warna)
    ? template_warna.map((w: any) => String(w || "").trim()).filter(Boolean)
    : [];
  const newKategori = { 
    id, 
    uid: `KTG-${randomStr}`, 
    nama: nama.trim().toUpperCase(), 
    deskripsi: (deskripsi || "").trim(),
    template_warna: cleanTemplateWarna,
    default_jenis_jahitan: String(default_jenis_jahitan || "").trim(),
    default_tipe_benang: String(default_tipe_benang || "").trim(),
    default_tipe_resleting: String(default_tipe_resleting || "").trim(),
    default_catatan_jahitan: String(default_catatan_jahitan || "").trim(),
    createdAt: new Date().toISOString() 
  };
  
  if (!Array.isArray(data.kategori_produk)) {
    data.kategori_produk = [];
  }
  data.kategori_produk.push(newKategori);
  writeData(data);
  return NextResponse.json(newKategori);
}

export async function PUT(req: NextRequest) {
  const {
    id,
    nama,
    deskripsi,
    template_warna,
    default_jenis_jahitan,
    default_tipe_benang,
    default_tipe_resleting,
    default_catatan_jahitan,
  } = await req.json();
  const data = readData();
  if (!id) return NextResponse.json({ error: "ID dibutuhkan" }, { status: 400 });
  
  const idx = data.kategori_produk.findIndex((k: any) => k.id === Number(id));
  if (idx === -1) return NextResponse.json({ error: "Kategori tidak ditemukan" }, { status: 404 });
  
  const oldNama = data.kategori_produk[idx].nama;
  const updatedNama = nama ? nama.trim().toUpperCase() : oldNama;
  const updatedTemplateWarna =
    template_warna !== undefined
      ? (Array.isArray(template_warna)
          ? template_warna.map((w: any) => String(w || "").trim()).filter(Boolean)
          : String(template_warna || "")
              .split(",")
              .map((w) => w.trim())
              .filter(Boolean))
      : data.kategori_produk[idx].template_warna || [];
  
  data.kategori_produk[idx] = { 
    ...data.kategori_produk[idx], 
    nama: updatedNama, 
    deskripsi: deskripsi !== undefined ? deskripsi.trim() : data.kategori_produk[idx].deskripsi,
    template_warna: updatedTemplateWarna,
    default_jenis_jahitan: default_jenis_jahitan !== undefined ? String(default_jenis_jahitan).trim() : (data.kategori_produk[idx].default_jenis_jahitan || ""),
    default_tipe_benang: default_tipe_benang !== undefined ? String(default_tipe_benang).trim() : (data.kategori_produk[idx].default_tipe_benang || ""),
    default_tipe_resleting: default_tipe_resleting !== undefined ? String(default_tipe_resleting).trim() : (data.kategori_produk[idx].default_tipe_resleting || ""),
    default_catatan_jahitan: default_catatan_jahitan !== undefined ? String(default_catatan_jahitan).trim() : (data.kategori_produk[idx].default_catatan_jahitan || ""),
  };

  // If name changed, optionally update vendor tarifPotongan keys
  if (oldNama && updatedNama && oldNama !== updatedNama && Array.isArray(data.vendors)) {
    data.vendors.forEach((v: any) => {
      if (v.tarifPotongan && v.tarifPotongan[oldNama]) {
        v.tarifPotongan[updatedNama] = v.tarifPotongan[oldNama];
        delete v.tarifPotongan[oldNama];
      }
    });
  }

  writeData(data);
  return NextResponse.json(data.kategori_produk[idx]);
}

export async function DELETE(req: NextRequest) {
  const data = readData();
  let id: number | null = null;

  // Try URL search param first
  const searchId = req.nextUrl.searchParams.get("id");
  if (searchId) {
    id = Number(searchId);
  } else {
    try {
      const body = await req.json();
      if (body?.id) id = Number(body.id);
    } catch {
      // Body not provided or empty
    }
  }

  if (!id) {
    return NextResponse.json({ error: "ID kategori wajib disertakan" }, { status: 400 });
  }

  const target = data.kategori_produk.find((k: any) => k.id === id);
  if (!target) {
    return NextResponse.json({ error: "Kategori tidak ditemukan" }, { status: 404 });
  }

  // Check if used in data_barang
  const isUsedInBarang = (data.data_barang || []).some((b: any) => String(b.kategori_id) === String(id));
  if (isUsedInBarang) {
    return NextResponse.json({ error: "Tidak dapat menghapus: Kategori ini sedang digunakan oleh data barang jadi." }, { status: 400 });
  }

  data.kategori_produk = data.kategori_produk.filter((k: any) => k.id !== id);
  writeData(data);
  return NextResponse.json({ success: true, message: "Kategori berhasil dihapus" });
}
