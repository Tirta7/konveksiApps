export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { readData, writeData } from "@/lib/data-store";

export interface PrintedNotaEntry {
  poNum: number;
  code: string;
  tukangId: number | null;
  tukangNama: string;
  modelNama: string;
  kainNama: string;
  printedAt: string;
}

export async function GET() {
  try {
    const data = readData() as any;
    const rawQueue: PrintedNotaEntry[] = Array.isArray(data.nota_potong_queue) ? data.nota_potong_queue : [];
    const usedIds = new Set((data.pemotongan_kain || []).map((p: any) => Number(p.id)));
    const maxPemotonganId = (data.pemotongan_kain || []).reduce(
      (mx: number, p: any) => Math.max(mx, Number(p.id) || 0),
      0
    );

    const pendingQueue = rawQueue
      .filter((x) => Number(x?.poNum) > 0 && !usedIds.has(Number(x.poNum)))
      .sort((a, b) => Number(a.poNum) - Number(b.poNum));

    // Bersihkan antrean yang sudah terinput jika ada selisih
    if (pendingQueue.length !== rawQueue.length) {
      data.nota_potong_queue = pendingQueue;
      writeData(data);
    }

    const lastPrintedNum = Math.max(
      Number(data._last_printed_po_num || 0),
      maxPemotonganId,
      pendingQueue.reduce((mx, x) => Math.max(mx, Number(x.poNum) || 0), 0)
    );

    return NextResponse.json({
      ok: true,
      queue: pendingQueue,
      lastPrintedNum,
      maxPemotonganId,
    });
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || "Gagal memuat antrean nota cetak" }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const action = String(body?.action || "record");
    const data = readData() as any;
    if (!Array.isArray(data.nota_potong_queue)) data.nota_potong_queue = [];

    if (action === "record") {
      const poNum = Math.floor(Number(body?.poNum || 0));
      if (poNum <= 0) {
        return NextResponse.json({ error: "Nomor PO tidak valid" }, { status: 400 });
      }
      const entry: PrintedNotaEntry = {
        poNum,
        code: String(body?.code || `PO-POT-${String(poNum).padStart(4, "0")}`),
        tukangId: body?.tukangId ? Number(body.tukangId) : null,
        tukangNama: String(body?.tukangNama || ""),
        modelNama: String(body?.modelNama || ""),
        kainNama: String(body?.kainNama || ""),
        printedAt: new Date().toISOString(),
      };

      data.nota_potong_queue = [
        ...data.nota_potong_queue.filter((x: any) => Number(x?.poNum) !== poNum),
        entry,
      ]
        .sort((a: any, b: any) => Number(a.poNum) - Number(b.poNum))
        .slice(-50);

      data._last_printed_po_num = Math.max(Number(data._last_printed_po_num || 0), poNum);
      writeData(data);

      return NextResponse.json({
        ok: true,
        queue: data.nota_potong_queue,
        lastPrintedNum: data._last_printed_po_num,
      });
    }

    if (action === "remove") {
      const poNum = Math.floor(Number(body?.poNum || 0));
      data.nota_potong_queue = data.nota_potong_queue.filter((x: any) => Number(x?.poNum) !== poNum);
      writeData(data);
      return NextResponse.json({ ok: true, queue: data.nota_potong_queue });
    }

    if (action === "reset") {
      const maxPemotonganId = (data.pemotongan_kain || []).reduce(
        (mx: number, p: any) => Math.max(mx, Number(p.id) || 0),
        0
      );
      data._last_printed_po_num = maxPemotonganId;
      writeData(data);
      return NextResponse.json({ ok: true, lastPrintedNum: maxPemotonganId });
    }

    return NextResponse.json({ error: "Aksi tidak dikenal" }, { status: 400 });
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || "Gagal menyimpan antrean nota cetak" }, { status: 500 });
  }
}
