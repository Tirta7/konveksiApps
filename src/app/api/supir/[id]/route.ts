export const dynamic = "force-dynamic";
import { NextResponse } from "next/server";
import { readData, writeData } from "@/lib/data-store";

export async function PUT(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id: rawId } = await params;
    const id = Number(rawId);
    const body = await req.json();
    const data: any = readData();
    if (!Array.isArray(data.supir_internal)) data.supir_internal = [];

    const idx = data.supir_internal.findIndex((s: any) => Number(s.id) === id);
    if (idx === -1) {
      return NextResponse.json({ error: "Data supir tidak ditemukan" }, { status: 404 });
    }

    const cur = data.supir_internal[idx];
    data.supir_internal[idx] = {
      ...cur,
      nama: body?.nama !== undefined ? String(body.nama).trim() : cur.nama,
      kontak: body?.kontak !== undefined ? String(body.kontak).trim() : cur.kontak,
      kendaraan: body?.kendaraan !== undefined ? String(body.kendaraan).trim() : cur.kendaraan,
      catatan: body?.catatan !== undefined ? String(body.catatan).trim() : cur.catatan,
      aktif: body?.aktif !== undefined ? Boolean(body.aktif) : cur.aktif,
      updatedAt: new Date().toISOString(),
    };
    writeData(data);
    return NextResponse.json({ success: true, data: data.supir_internal[idx] });
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || "Gagal mengubah data supir" }, { status: 500 });
  }
}

export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id: rawId } = await params;
    const id = Number(rawId);
    const data: any = readData();
    if (!Array.isArray(data.supir_internal)) data.supir_internal = [];

    const before = data.supir_internal.length;
    data.supir_internal = data.supir_internal.filter((s: any) => Number(s.id) !== id);
    if (data.supir_internal.length === before) {
      return NextResponse.json({ error: "Data supir tidak ditemukan" }, { status: 404 });
    }
    writeData(data);
    return NextResponse.json({ success: true });
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || "Gagal menghapus data supir" }, { status: 500 });
  }
}
