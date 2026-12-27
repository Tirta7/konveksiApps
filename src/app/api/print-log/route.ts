export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { readData, writeData } from "@/lib/data-store";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const docType = body?.docType === "po_potongan" ? "po_potongan" : "po_jahit";
    const id = Number(body?.id);
    const method = body?.method === "browser" ? "Browser" : "LQ-310";

    if (!id) {
      return NextResponse.json({ error: "ID dokumen tidak valid" }, { status: 400 });
    }

    const data = readData();
    const nowIso = new Date().toISOString();

    if (docType === "po_jahit") {
      const list = Array.isArray(data.po_produksi) ? data.po_produksi : [];
      const item = list.find((p: any) => Number(p.id) === id);
      if (!item) return NextResponse.json({ error: "PO tidak ditemukan" }, { status: 404 });
      item.print_count = (Number(item.print_count) || 0) + 1;
      item.last_printed_at = nowIso;
      item.last_print_method = method;
      writeData(data);
      return NextResponse.json({
        ok: true,
        print_count: item.print_count,
        last_printed_at: item.last_printed_at,
        last_print_method: item.last_print_method,
      });
    } else {
      const list = Array.isArray(data.pemotongan_kain) ? data.pemotongan_kain : [];
      const item = list.find((p: any) => Number(p.id) === id);
      if (!item) return NextResponse.json({ error: "Pemotongan tidak ditemukan" }, { status: 404 });
      item.print_count = (Number(item.print_count) || 0) + 1;
      item.last_printed_at = nowIso;
      item.last_print_method = method;
      writeData(data);
      return NextResponse.json({
        ok: true,
        print_count: item.print_count,
        last_printed_at: item.last_printed_at,
        last_print_method: item.last_print_method,
      });
    }
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || "Gagal mencatat riwayat cetak" }, { status: 500 });
  }
}
