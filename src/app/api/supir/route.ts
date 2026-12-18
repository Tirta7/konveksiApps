export const dynamic = "force-dynamic";
import { NextResponse } from "next/server";
import { readData, writeData, nextId } from "@/lib/data-store";

export async function GET() {
  const data: any = readData();
  const list = Array.isArray(data.supir_internal) ? data.supir_internal : [];
  return NextResponse.json(list);
}

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const nama = String(body?.nama || "").trim();
    if (!nama) {
      return NextResponse.json({ error: "Nama supir wajib diisi" }, { status: 400 });
    }
    const data: any = readData();
    if (!Array.isArray(data.supir_internal)) data.supir_internal = [];

    const id = nextId(data, "supir_internal" as any);
    const item = {
      id,
      kode: `SPR-${String(id).padStart(3, "0")}`,
      nama,
      kontak: String(body?.kontak || "").trim(),
      kendaraan: String(body?.kendaraan || "").trim(),
      catatan: String(body?.catatan || "").trim(),
      aktif: body?.aktif !== false,
      createdAt: new Date().toISOString(),
    };
    data.supir_internal.push(item);
    writeData(data);
    return NextResponse.json({ success: true, data: item });
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || "Gagal menambah supir" }, { status: 500 });
  }
}
