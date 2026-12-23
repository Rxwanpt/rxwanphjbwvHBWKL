import { NextResponse } from "next/server";
import ExcelJS from "exceljs";
import { prisma } from "@/lib/prisma";
import { NON_SYSTEM_USER_WHERE, handleApiError, requireAuth } from "@/lib/auth";
import { isManagerView } from "@/lib/rbac";
import { getCompanySetting } from "@/lib/settings";
import { getCurrentPeriod, round2 } from "@/lib/utils";

export const dynamic = "force-dynamic";

const THIN_BORDER: Partial<ExcelJS.Borders> = {
  top: { style: "thin", color: { argb: "FFCBD5E1" } },
  left: { style: "thin", color: { argb: "FFCBD5E1" } },
  bottom: { style: "thin", color: { argb: "FFCBD5E1" } },
  right: { style: "thin", color: { argb: "FFCBD5E1" } },
};

export async function GET(request: Request) {
  try {
    await requireAuth({ check: isManagerView });
    const { searchParams } = new URL(request.url);
    const year = Number(searchParams.get("year") ?? getCurrentPeriod().year);

    const [{ company, laborConfig }, users, evals] = await Promise.all([
      getCompanySetting(),
      prisma.user.findMany({
        where: { ...NON_SYSTEM_USER_WHERE, deletedAt: null, status: "ACTIVE" },
        select: { id: true, fullName: true, position: { select: { title: true } } },
        orderBy: { fullName: "asc" },
      }),
      prisma.laborEvaluation.findMany({
        where: { periodYear: year, deletedAt: null },
        select: { userId: true, periodMonth: true, managerFinalScore: true, managerRatingCode: true, selfFinalScore: true, selfRatingCode: true },
      }),
    ]);

    const bandMin = (code: string, fallback: number) =>
      laborConfig.rating_bands.find((b) => b.code === code)?.min_score ?? fallback;
    const minTot = bandMin("TOT", 90);
    const minKha = bandMin("KHA", 80);
    const minTb = bandMin("TRUNG_BINH", 70);

    const evMap = new Map<string, (typeof evals)[number]>();
    for (const e of evals) evMap.set(`${e.userId}:${e.periodMonth}`, e);

    const wb = new ExcelJS.Workbook();
    wb.creator = company.name;
    wb.calcProperties.fullCalcOnLoad = true;
    const ws = wb.addWorksheet(`XepLoai_${year}`, { views: [{ state: "frozen", xSplit: 3, ySplit: 3 }] });
    ws.mergeCells("A1:T1");
    ws.getCell("A1").value = `TỔNG HỢP BÌNH XÉT XẾP LOẠI LAO ĐỘNG NĂM ${year} — ${company.name}`;
    ws.getCell("A1").font = { bold: true, size: 13, color: { argb: "FF0F172A" } };

    ws.getRow(3).values = [
      "STT",
      "Họ và tên",
      "Chức danh",
      ...Array.from({ length: 12 }, (_, i) => `T${i + 1}`),
      "Tốt",
      "Khá",
      "TB",
      "Yếu",
      "TB năm",
    ];
    const hdr = ws.getRow(3);
    hdr.font = { bold: true, color: { argb: "FFFFFFFF" } };
    hdr.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF22206E" } };
    hdr.alignment = { horizontal: "center", vertical: "middle" };
    hdr.height = 24;

    users.forEach((u, idx) => {
      const rowNum = 4 + idx;
      const counts = { TOT: 0, KHA: 0, TRUNG_BINH: 0, YEU: 0 };
      const scores: number[] = [];
      const monthVals: Array<number | string> = [];
      for (let m = 1; m <= 12; m++) {
        const e = evMap.get(`${u.id}:${m}`);
        if (!e) {
          monthVals.push("");
          continue;
        }
        const sc = e.managerFinalScore ?? e.selfFinalScore;
        const cd = e.managerRatingCode ?? e.selfRatingCode ?? "YEU";
        monthVals.push(sc);
        scores.push(sc);
        if (cd in counts) counts[cd as keyof typeof counts]++;
      }
      const avg = scores.length > 0 ? round2(scores.reduce((a, b) => a + b, 0) / scores.length) : "";
      const rng = `D${rowNum}:O${rowNum}`;
      const r = ws.addRow([
        idx + 1,
        u.fullName,
        u.position?.title ?? "",
        ...monthVals,
        { formula: `COUNTIF(${rng},">=${minTot}")`, result: counts.TOT },
        { formula: `COUNTIFS(${rng},">=${minKha}",${rng},"<${minTot}")`, result: counts.KHA },
        { formula: `COUNTIFS(${rng},">=${minTb}",${rng},"<${minKha}")`, result: counts.TRUNG_BINH },
        { formula: `COUNTIFS(${rng},"<${minTb}",${rng},">=0")`, result: counts.YEU },
        { formula: `IF(COUNT(${rng})>0,ROUND(AVERAGE(${rng}),1),"")`, result: avg },
      ]);
      r.getCell(20).numFmt = "0.0";
      r.getCell(20).font = { bold: true };
      r.eachCell((c, colIdx) => {
        c.border = THIN_BORDER;
        if (colIdx === 1 || colIdx >= 4) c.alignment = { horizontal: "center", vertical: "middle" };
      });
    });

    ws.getColumn(1).width = 6;
    ws.getColumn(2).width = 24;
    ws.getColumn(3).width = 20;
    for (let c = 4; c <= 19; c++) ws.getColumn(c).width = 7;
    ws.getColumn(20).width = 10;

    const buffer = await wb.xlsx.writeBuffer();
    return new NextResponse(buffer, {
      status: 200,
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="xep-loai-lao-dong-nam-${year}.xlsx"`,
      },
    });
  } catch (err) {
    return handleApiError(err);
  }
}
