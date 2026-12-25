export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { readData, writeData, nextId } from "@/lib/data-store";
import { emitEvent } from "@/lib/realtime-hub";
import { vendorOwnershipError } from "@/lib/auth";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { action, po_id, vendor_id, ke_tahap, jumlah, sizeBreakdown, alasan, catatan, foto_bukti } = body || {};

    if (action === "batalkan") {
      if (!po_id) {
        return NextResponse.json({ error: "po_id wajib diisi" }, { status: 400 });
      }
      const data = readData();
      if (!data.retur_produksi) data.retur_produksi = [];
      const po = (data.po_produksi || []).find((p: any) => Number(p.id) === Number(po_id));
      if (!po) {
        return NextResponse.json({ error: "Data PO tidak ditemukan" }, { status: 404 });
      }
      const authErr = vendorOwnershipError(req, po.vendorId);
      if (authErr) {
        return NextResponse.json({ error: authErr }, { status: 403 });
      }
      const beforeLen = data.retur_produksi.length;
      let cancelledPcs = 0;
      data.retur_produksi = data.retur_produksi.filter((r: any) => {
        const match =
          Number(r.po_id) === Number(po.id) &&
          Number(r.vendor_id) === Number(po.vendorId) &&
          r.sumber === "vendor_portal" &&
          r.status === "menunggu-spk-retur";
        if (match) cancelledPcs += Number(r.jumlah || 0);
        return !match;
      });
      if (data.retur_produksi.length === beforeLen) {
        return NextResponse.json(
          { error: "Tidak ada laporan reject yang bisa dibatalkan (mungkin sudah diproses Admin)." },
          { status: 404 }
        );
      }
      writeData(data);
      emitEvent("retur_produksi_deleted", { po_id: po.id, source: "vendor_portal" });
      emitEvent("konveksi-sync", { source: "retur_produksi_deleted" });
      return NextResponse.json({
        success: true,
        message: `Laporan reject ${cancelledPcs} pcs (${po.noPo || ""}) berhasil dibatalkan.`,
      });
    }

    if (!po_id || !vendor_id) {
      return NextResponse.json({ error: "PO dan Vendor wajib diisi" }, { status: 400 });
    }

    const data = readData();
    if (!data.retur_produksi) data.retur_produksi = [];

    const po = (data.po_produksi || []).find((p: any) => Number(p.id) === Number(po_id));
    if (!po) {
      return NextResponse.json({ error: "Data PO tidak ditemukan" }, { status: 404 });
    }

    // Otorisasi: vendor hanya boleh melapor reject untuk PO miliknya sendiri (Owner/Admin preview juga diizinkan)
    const ownerVendorId = po.vendorId ?? vendor_id;
    const authErr = vendorOwnershipError(req, ownerVendorId);
    if (authErr) {
      return NextResponse.json({ error: authErr }, { status: 403 });
    }

    const cleanBreakdown = Array.isArray(sizeBreakdown)
      ? sizeBreakdown
          .map((s: any) => ({ size: String(s.size || ""), jumlah: Math.max(0, Math.floor(Number(s.jumlah || 0))) }))
          .filter((s: any) => s.size && s.jumlah > 0)
      : [];

    const totalRusak =
      cleanBreakdown.length > 0
        ? cleanBreakdown.reduce((acc: number, s: any) => acc + s.jumlah, 0)
        : Math.max(0, Math.floor(Number(jumlah || 0)));

    if (totalRusak <= 0) {
      return NextResponse.json({ error: "Masukkan minimal 1 pcs barang rusak/reject" }, { status: 400 });
    }

    // Validasi anti salah ketik & anti laporan ganda per ukuran:
    // Maksimal reject per size = targetPO - (sudah di-ACC + menunggu ACC + sudah dilaporkan reject)
    const poReports = (data.cmt_progres || []).filter(
      (r: any) => Number(r.po_id) === Number(po.id) && !r.transfer_id && r.status !== "Ditolak" && r.status !== "Rejected"
    );
    const usedBySize: Record<string, number> = {};
    for (const r of poReports) {
      for (const it of r.items || []) {
        const sz = String(it.size || "");
        if (sz) usedBySize[sz] = (usedBySize[sz] || 0) + Number(it.jumlah || 0);
      }
    }
    const openRejects = (data.retur_produksi || []).filter(
      (r: any) =>
        Number(r.po_id) === Number(po.id) &&
        Number(r.vendor_id) === Number(ownerVendorId) &&
        r.sumber === "vendor_portal" &&
        r.status !== "selesai" &&
        r.status !== "ditolak"
    );
    for (const r of openRejects) {
      for (const s of r.sizeBreakdown || []) {
        const sz = String(s.size || "");
        if (sz) usedBySize[sz] = (usedBySize[sz] || 0) + Number(s.jumlah || 0);
      }
    }

    const targetBySize: Record<string, number> = {};
    for (const sb of po.sizeBreakdown || []) {
      const sz = String(sb.size || "");
      if (sz) targetBySize[sz] = (targetBySize[sz] || 0) + Number(sb.jumlah || sb.sisa || 0);
    }

    for (const item of cleanBreakdown) {
      const target = targetBySize[item.size] ?? 0;
      const maxSisa = Math.max(0, target - (usedBySize[item.size] || 0));
      if (item.jumlah > maxSisa) {
        return NextResponse.json(
          {
            error: `Ukuran ${item.size} melebihi sisa yang belum dilaporkan (maksimal ${maxSisa} pcs, Anda mengisi ${item.jumlah} pcs).`,
          },
          { status: 400 }
        );
      }
    }

    const safeFoto =
      typeof foto_bukti === "string" && foto_bukti.startsWith("data:image/") && foto_bukti.length <= 500_000
        ? foto_bukti
        : null;

    const vendor = (data.vendors || []).find((v: any) => Number(v.id) === Number(ownerVendorId));
    const targetTahap = ke_tahap || (vendor?.tipe === "washing" ? "washing" : "cmt");
    const returId = nextId(data, "retur_produksi" as any);
    const noNota = `LAP-REJ-${Date.now().toString().slice(-6)}`;

    const newRetur = {
      id: returId,
      no_nota: noNota,
      po_id: Number(po.id),
      noPo: po.noPo || `PO #${po.id}`,
      model: po.model || "Produk",
      vendor_id: Number(ownerVendorId),
      vendor_nama: vendor?.nama || "CMT",
      ke_tahap: targetTahap,
      jumlah: totalRusak,
      sizeBreakdown: cleanBreakdown,
      alasan: String(alasan || "Barang Cacat / Rusak"),
      catatan: String(catatan || ""),
      foto_bukti: safeFoto,
      sumber: "vendor_portal",
      dilaporkan_oleh: vendor?.nama || "CMT",
      status: "menunggu-spk-retur",
      ke_berapa_kali: 1,
      tanggal: new Date().toISOString(),
      created_at: new Date().toISOString(),
    };

    data.retur_produksi.push(newRetur);
    writeData(data);

    emitEvent("retur_produksi_created", { retur: newRetur, source: "vendor_portal" });
    emitEvent("konveksi-sync", { source: "retur_produksi" });

    return NextResponse.json({
      success: true,
      message: `Laporan reject ${totalRusak} pcs (${po.noPo || ""}) berhasil dikirim ke Admin!`,
      retur: newRetur,
    });
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || "Gagal mengirim laporan reject" }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const poId = searchParams.get("po_id");
    if (!poId) {
      return NextResponse.json({ error: "po_id wajib diisi" }, { status: 400 });
    }

    const data = readData();
    if (!data.retur_produksi) data.retur_produksi = [];

    const po = (data.po_produksi || []).find((p: any) => Number(p.id) === Number(poId));
    if (!po) {
      return NextResponse.json({ error: "Data PO tidak ditemukan" }, { status: 404 });
    }

    const authErr = vendorOwnershipError(req, po.vendorId);
    if (authErr) {
      return NextResponse.json({ error: authErr }, { status: 403 });
    }

    // Hanya boleh membatalkan laporan reject dari portal yang masih berstatus menunggu-spk-retur (belum diproses Admin)
    const beforeLen = data.retur_produksi.length;
    let cancelledPcs = 0;
    data.retur_produksi = data.retur_produksi.filter((r: any) => {
      const match =
        Number(r.po_id) === Number(po.id) &&
        Number(r.vendor_id) === Number(po.vendorId) &&
        r.sumber === "vendor_portal" &&
        r.status === "menunggu-spk-retur";
      if (match) cancelledPcs += Number(r.jumlah || 0);
      return !match;
    });

    if (data.retur_produksi.length === beforeLen) {
      return NextResponse.json(
        { error: "Tidak ada laporan reject yang bisa dibatalkan (mungkin sudah diproses Admin)." },
        { status: 404 }
      );
    }

    writeData(data);
    emitEvent("retur_produksi_deleted", { po_id: po.id, source: "vendor_portal" });
    emitEvent("konveksi-sync", { source: "retur_produksi_deleted" });

    return NextResponse.json({
      success: true,
      message: `Laporan reject ${cancelledPcs} pcs (${po.noPo || ""}) berhasil dibatalkan.`,
    });
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || "Gagal membatalkan laporan reject" }, { status: 500 });
  }
}
