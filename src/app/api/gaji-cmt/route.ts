import { NextRequest, NextResponse } from "next/server";
import { readData, writeData, nextId } from "@/lib/data-store";
import { computeVendorSalarySummary } from "@/lib/vendor-salary";
import { emitEvent } from "@/lib/realtime-hub";

export const dynamic = "force-dynamic";

// GET: list all salary records, optionally filtered by cmtId, with optional real-time calculation
export async function GET(req: NextRequest) {
  try {
    const data = readData();
    const { searchParams } = new URL(req.url);
    const cmtId = searchParams.get("cmtId");
    const includeRealtime =
      searchParams.get("includeRealtime") === "true" || searchParams.get("summary") === "true";

    let list = data.gaji_cmt || [];
    if (cmtId) {
      list = list.filter((g: any) => String(g.cmtId) === String(cmtId));
    }

    // Attach vendor info and PO info
    const enriched = list
      .map((g: any) => {
        const vendor = (data.vendors || []).find((v: any) => String(v.id) === String(g.cmtId));
        const targetPoId = g.poId ?? g.po_id;
        const po = (data.po_produksi || []).find((p: any) => String(p.id) === String(targetPoId));
        const rawAmt = Number(g.totalGaji ?? g.total ?? 0);
        const isPotongKlaim = g.metode === "potong_klaim" || rawAmt < 0;
        const amt = Math.abs(rawAmt);
        const isLunas = (g.status || "Lunas") === "Lunas";
        const dibayar = isPotongKlaim ? amt : Number(g.dibayar ?? (isLunas ? amt : 0));
        return {
          ...g,
          poId: targetPoId || null,
          isPotongKlaim,
          total: amt,
          totalGaji: isPotongKlaim ? -amt : amt,
          dibayar,
          sisaTagihan: Math.max(0, amt - dibayar),
          vendor_nama: vendor ? vendor.nama : g.vendor_nama || `Vendor #${g.cmtId}`,
          vendor_kode: vendor ? vendor.kodeVendor : "-",
          vendor_tipe: vendor ? vendor.tipe : "cmt",
          noPo: po ? po.noPo : g.noPo || "-",
          model: po ? po.model : g.model || "-",
          status: g.status || "Lunas",
          metode: isPotongKlaim ? "Potong Tagihan Klaim" : g.metode || "Transfer Bank",
        };
      })
      .sort((a: any, b: any) => new Date(b.tanggal || 0).getTime() - new Date(a.tanggal || 0).getTime());

    if (includeRealtime) {
      const vendors = cmtId
        ? (data.vendors || []).filter((v: any) => String(v.id) === String(cmtId))
        : (data.vendors || []);

      const vendorSummaries = vendors.map((v: any) => computeVendorSalarySummary(data, v));

      return NextResponse.json({
        list: enriched,
        summaries: vendorSummaries,
        summary: cmtId ? vendorSummaries[0] || null : null,
      });
    }

    return NextResponse.json(enriched);
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 500 });
  }
}

// POST: Record new salary payment / payout
export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const data = readData();
    if (!data.gaji_cmt) data.gaji_cmt = [];

    const { cmtId, poId, jumlahPcs, totalGaji, dibayar, metode, catatan, status, tanggal, entityType, tukangPotongId, potongKasbon } = body;

    if ((!cmtId && !tukangPotongId) || !totalGaji) {
      return NextResponse.json({ error: "cmtId/tukangPotongId dan totalGaji wajib diisi" }, { status: 400 });
    }

    const isTukangPotong = entityType === "tukang_potong" || String(cmtId || "").startsWith("TP-") || Boolean(tukangPotongId);
    const resolvedTukangId = isTukangPotong
      ? Number(tukangPotongId || String(cmtId || "").replace(/^TP-/i, ""))
      : null;
    const tukangObj = isTukangPotong
      ? (data.tukang_potong || []).find((t: any) => Number(t.id) === Number(resolvedTukangId))
      : null;

    const parsedCmtId = isTukangPotong
      ? `TP-${resolvedTukangId}`
      : !isNaN(Number(cmtId))
        ? Number(cmtId)
        : cmtId;
    const vendor = !isTukangPotong
      ? (data.vendors || []).find((v: any) => String(v.id) === String(parsedCmtId))
      : null;
    let parsedPoId = poId ? (!isNaN(Number(poId)) ? Number(poId) : poId) : null;
    let resolvedNoPo = body.noPo || "";
    let resolvedModel = body.model || "";
    let resolvedPcs = Number(jumlahPcs || 0);

    // Jika poId tidak dipilih manual, cek apakah ada PO yang belum lunas milik vendor ini
    if (!isTukangPotong && !parsedPoId && vendor) {
      const summary = computeVendorSalarySummary(data, vendor);
      const unpaidJobs = summary.rincianGajiPerPo.filter((j) => j.sisaHak > 0);
      if (unpaidJobs.length === 1) {
        parsedPoId = unpaidJobs[0].poId;
        resolvedNoPo = unpaidJobs[0].noPo;
        resolvedModel = unpaidJobs[0].model;
        if (!resolvedPcs) resolvedPcs = unpaidJobs[0].pcsSelesai;
      } else if (unpaidJobs.length > 1) {
        resolvedNoPo = unpaidJobs.map((j) => j.noPo).join(", ");
        resolvedModel = Array.from(new Set(unpaidJobs.map((j) => j.model))).join(", ");
        if (!resolvedPcs) resolvedPcs = unpaidJobs.reduce((s, j) => s + j.pcsSelesai, 0);
      }
    } else if (!isTukangPotong && parsedPoId) {
      const po = (data.po_produksi || []).find((p: any) => String(p.id) === String(parsedPoId));
      if (po) {
        resolvedNoPo = po.noPo || resolvedNoPo;
        resolvedModel = po.model || resolvedModel;
      }
    } else if (isTukangPotong && parsedPoId) {
      const pot = (data.pemotongan_kain || []).find((p: any) => String(p.id) === String(parsedPoId));
      if (pot) {
        resolvedNoPo = resolvedNoPo || `PO-POT-${String(pot.id).padStart(4, "0")}`;
        resolvedModel = resolvedModel || pot.model || "-";
      }
    }

    const id = nextId(data, "gaji_cmt" as any);
    const now = tanggal ? new Date(tanggal).toISOString() : new Date().toISOString();
    const isLunas = (status || "Lunas") === "Lunas";
    const grossAmt = Number(totalGaji);
    const paidAmt = dibayar !== undefined ? Number(dibayar) : isLunas ? grossAmt : 0;
    const targetName = isTukangPotong
      ? tukangObj?.nama || `Tukang Potong #${resolvedTukangId}`
      : vendor?.nama || `Vendor #${parsedCmtId}`;

    // Jika ada potongan piutang / kasbon, alokasikan FIFO otomatis ke data.piutang_karyawan
    let actualPotongKasbon = 0;
    const requestedPotong = Math.max(0, Math.round(Number(potongKasbon || 0)));
    if (requestedPotong > 0 && Array.isArray((data as any).piutang_karyawan)) {
      let rem = Math.min(requestedPotong, paidAmt);
      const targetTipe = isTukangPotong ? "tukang_potong" : "vendor";
      const targetAkunId = isTukangPotong ? resolvedTukangId : Number(parsedCmtId);
      const matchingKasbon = ((data as any).piutang_karyawan as any[])
        .filter((k: any) => {
          const sisa = Math.max(0, Number(k.nominal || 0) - Number(k.jumlah_dibayar || 0));
          if (sisa <= 0) return false;
          if (k.tipe_akun === targetTipe && k.akun_id != null && Number(k.akun_id) === Number(targetAkunId)) return true;
          return String(k.nama_akun || "").trim().toLowerCase() === String(targetName || "").trim().toLowerCase();
        })
        .sort((a: any, b: any) => Number(a.id) - Number(b.id));

      for (const k of matchingKasbon) {
        if (rem <= 0) break;
        const sisa = Math.max(0, Number(k.nominal || 0) - Number(k.jumlah_dibayar || 0));
        const cut = Math.min(rem, sisa);
        if (cut <= 0) continue;
        if (!Array.isArray(k.riwayat_pembayaran)) k.riwayat_pembayaran = [];
        k.riwayat_pembayaran.push({
          id: `pg-${id}-${Date.now()}`,
          tanggal: now.slice(0, 10),
          nominal: cut,
          metode: "Potong Gaji",
          catatan: `Potong langsung dari pembayaran gaji #${id}${resolvedNoPo ? ` (${resolvedNoPo})` : ""}`,
          gajiRefId: id,
        });
        k.jumlah_dibayar = Math.min(Number(k.nominal || 0), Number(k.jumlah_dibayar || 0) + cut);
        k.sisa = Math.max(0, Number(k.nominal || 0) - k.jumlah_dibayar);
        k.status = k.sisa <= 0 ? "Lunas" : "Sebagian";
        k.updatedAt = new Date().toISOString();
        actualPotongKasbon += cut;
        rem -= cut;
      }
    }

    const netTransfer = Math.max(0, paidAmt - actualPotongKasbon);
    const baseCatatan = catatan || `Pembayaran upah ${isTukangPotong ? "potong" : vendor?.tipe === "washing" ? "washing" : "jahit"} ${targetName}${resolvedNoPo ? ` (${resolvedNoPo})` : ""}`;
    const finalCatatan = actualPotongKasbon > 0
      ? `${baseCatatan} [Potong Kasbon: Rp ${actualPotongKasbon.toLocaleString("id-ID")} · Transfer Bersih: Rp ${netTransfer.toLocaleString("id-ID")}]`
      : baseCatatan;

    const newRecord = {
      id,
      entityType: isTukangPotong ? "tukang_potong" : "vendor",
      tukangPotongId: isTukangPotong ? resolvedTukangId : null,
      cmtId: parsedCmtId,
      poId: parsedPoId,
      noPo: resolvedNoPo || "-",
      model: resolvedModel || "-",
      vendor_nama: targetName,
      jumlahPcs: resolvedPcs,
      totalGaji: grossAmt,
      dibayar: paidAmt,
      potongKasbon: actualPotongKasbon,
      netTransfer,
      metode: metode || "Transfer Bank",
      catatan: finalCatatan,
      status: status || "Lunas",
      tanggal: now,
    };

    data.gaji_cmt.push(newRecord);
    writeData(data);

    emitEvent("salaryPaid", {
      id,
      entityType: newRecord.entityType,
      vendor_id: isTukangPotong ? null : Number(parsedCmtId),
      tukang_potong_id: resolvedTukangId,
      vendor_nama: targetName,
      kontak: isTukangPotong ? (tukangObj?.kontak || "") : (vendor?.kontak || ""),
      po_id: parsedPoId,
      no_po: resolvedNoPo,
      total: grossAmt,
      dibayar: paidAmt,
      potongKasbon: actualPotongKasbon,
      netTransfer,
      metode: newRecord.metode,
      status: newRecord.status,
    });

    return NextResponse.json(newRecord);
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 500 });
  }
}

// PATCH: Update status, payment method, or notes
export async function PATCH(req: NextRequest) {
  try {
    const body = await req.json();
    const data = readData();
    if (!data.gaji_cmt) data.gaji_cmt = [];

    const { id, status, metode, catatan, totalGaji, dibayar } = body;

    if (!id) {
      return NextResponse.json({ error: "id wajib diisi" }, { status: 400 });
    }

    const idx = data.gaji_cmt.findIndex((g: any) => String(g.id) === String(id));
    if (idx === -1) {
      return NextResponse.json({ error: "Data gaji tidak ditemukan" }, { status: 404 });
    }

    if (status !== undefined) data.gaji_cmt[idx].status = status;
    if (metode !== undefined) data.gaji_cmt[idx].metode = metode;
    if (catatan !== undefined) data.gaji_cmt[idx].catatan = catatan;
    if (totalGaji !== undefined) data.gaji_cmt[idx].totalGaji = Number(totalGaji);
    if (dibayar !== undefined) data.gaji_cmt[idx].dibayar = Number(dibayar);
    else if (status === "Lunas" && data.gaji_cmt[idx].dibayar === undefined) {
      data.gaji_cmt[idx].dibayar = Number(data.gaji_cmt[idx].totalGaji || 0);
    }

    writeData(data);
    emitEvent("salaryUpdated", {
      id: data.gaji_cmt[idx].id,
      vendor_id: Number(data.gaji_cmt[idx].cmtId),
      status: data.gaji_cmt[idx].status,
    });
    return NextResponse.json(data.gaji_cmt[idx]);
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 500 });
  }
}

// DELETE: Cancel or delete payout record
export async function DELETE(req: NextRequest) {
  try {
    const data = readData();
    const { searchParams } = new URL(req.url);
    const id = searchParams.get("id");

    if (!id) {
      return NextResponse.json({ error: "id wajib diisi" }, { status: 400 });
    }

    if (!data.gaji_cmt) return NextResponse.json({ success: true });

    const existing = data.gaji_cmt.find((g: any) => String(g.id) === String(id));
    data.gaji_cmt = data.gaji_cmt.filter((g: any) => String(g.id) !== String(id));

    // Rollback potongan kasbon otomatis jika payout ini sebelumnya memotong piutang_karyawan
    if (existing && Array.isArray((data as any).piutang_karyawan)) {
      for (const k of (data as any).piutang_karyawan as any[]) {
        if (!Array.isArray(k.riwayat_pembayaran)) continue;
        const beforeLen = k.riwayat_pembayaran.length;
        k.riwayat_pembayaran = k.riwayat_pembayaran.filter((r: any) => String(r.gajiRefId || "") !== String(existing.id));
        if (k.riwayat_pembayaran.length !== beforeLen) {
          const sumPaid = k.riwayat_pembayaran.reduce((s: number, r: any) => s + Math.max(0, Number(r.nominal || 0)), 0);
          k.jumlah_dibayar = Math.min(Number(k.nominal || 0), sumPaid);
          k.sisa = Math.max(0, Number(k.nominal || 0) - k.jumlah_dibayar);
          k.status = k.sisa <= 0 && Number(k.nominal || 0) > 0 ? "Lunas" : k.jumlah_dibayar > 0 ? "Sebagian" : "Belum Lunas";
          k.updatedAt = new Date().toISOString();
        }
      }
    }

    writeData(data);

    if (existing) {
      emitEvent("salaryDeleted", {
        id: existing.id,
        vendor_id: Number(existing.cmtId),
      });
    }

    return NextResponse.json({ success: true });
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 500 });
  }
}
