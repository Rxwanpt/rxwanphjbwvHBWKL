import { NextResponse } from "next/server";
import ExcelJS from "exceljs";
import { prisma } from "@/lib/prisma";
import { handleApiError, requireAuth } from "@/lib/auth";
import { canViewAllKpi } from "@/lib/rbac";
import { getCompanySetting } from "@/lib/settings";
import { getCurrentPeriod } from "@/lib/utils";
import type { KpiConfigJson } from "@/lib/config-types";

export const dynamic = "force-dynamic";

function safeSheetName(raw: string, used: Set<string>): string {
  const cleaned = raw.replace(/[\\/*?:[\]']/g, "_").slice(0, 28) || "Sheet";
  let name = cleaned;
  let i = 2;
  while (used.has(name)) {
    name = `${cleaned.slice(0, 26)}_${i++}`;
  }
  used.add(name);
  return name;
}

const THIN_BORDER: Partial<ExcelJS.Borders> = {
  top: { style: "thin", color: { argb: "FFCBD5E1" } },
  left: { style: "thin", color: { argb: "FFCBD5E1" } },
  bottom: { style: "thin", color: { argb: "FFCBD5E1" } },
  right: { style: "thin", color: { argb: "FFCBD5E1" } },
};

function buildAchievementFormula(
  rowNum: number,
  direction: "HIGHER_IS_BETTER" | "LOWER_IS_BETTER",
  cfg: KpiConfigJson
): string {
  const t = `G${rowNum}`;
  const a = `H${rowNum}`;
  const cap = cfg.max_score_cap_pct ?? 120;
  if (direction === "HIGHER_IS_BETTER") {
    return `IF(OR(${t}="",${a}=""),"",IF(${t}=0,IF(${a}>0,${cap},100),ROUND(${a}/${t}*100,2)))`;
  }
  const zeroActualVal = cfg.lower_is_better_zero_actual_mode === "CAP" ? cap : 100;
  const zeroRule = cfg.zero_target_lower_is_better_rule;
  const zeroTargetPos =
    zeroRule?.mode === "ZERO_ON_ANY"
      ? "0"
      : `MAX(${zeroRule?.min_pct ?? 0},ROUND(100-${a}*${zeroRule?.penalty_pct_per_unit ?? 50},2))`;
  return `IF(OR(${t}="",${a}=""),"",IF(${t}=0,IF(${a}=0,100,${zeroTargetPos}),IF(${a}=0,${zeroActualVal},ROUND(${t}/${a}*100,2))))`;
}

export async function GET(request: Request) {
  try {
    await requireAuth({ check: canViewAllKpi });
    const { searchParams } = new URL(request.url);
    const cur = getCurrentPeriod();
    const year = Number(searchParams.get("year") ?? cur.year);
    const month = Number(searchParams.get("month") ?? cur.month);

    const [{ company, kpiConfig: defaultCfg }, sheets] = await Promise.all([
      getCompanySetting(),
      prisma.kpiSheet.findMany({
        where: { periodYear: year, periodMonth: month, deletedAt: null },
        include: {
          user: { select: { employeeCode: true, fullName: true, position: { select: { title: true } } } },
          items: { orderBy: { order: "asc" } },
        },
        orderBy: [{ templateCode: "asc" }, { user: { fullName: "asc" } }],
      }),
    ]);

    const wb = new ExcelJS.Workbook();
    wb.creator = company.name;
    wb.created = new Date();
    wb.calcProperties.fullCalcOnLoad = true;
    const usedNames = new Set<string>(["TONG_QUAN"]);

    // Sheet 1: Tổng quan
    const ov = wb.addWorksheet("TONG_QUAN", { views: [{ state: "frozen", ySplit: 4 }] });
    ov.mergeCells("A1:H1");
    ov.getCell("A1").value = `${company.name} — ${company.department}`;
    ov.getCell("A1").font = { bold: true, size: 13 };
    ov.mergeCells("A2:H2");
    ov.getCell("A2").value = `BÁO CÁO TỔNG HỢP KPI THÁNG ${String(month).padStart(2, "0")}/${year}`;
    ov.getCell("A2").font = { bold: true, size: 12, color: { argb: "FF0F172A" } };

    ov.getRow(4).values = [
      "STT",
      "Họ và tên",
      "Chức danh",
      "Bộ KPI",
      "Tổng trọng số (%)",
      "Điểm KPI tổng (%)",
      "Xếp loại",
      "Trạng thái",
    ];
    ov.columns = [
      { width: 6 },
      { width: 24 },
      { width: 22 },
      { width: 18 },
      { width: 16 },
      { width: 18 },
      { width: 16 },
      { width: 14 },
    ];
    const hdr = ov.getRow(4);
    hdr.font = { bold: true, color: { argb: "FFFFFFFF" } };
    hdr.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF22206E" } };
    hdr.alignment = { horizontal: "center", vertical: "middle", wrapText: true };
    hdr.height = 26;

    // Pre-assign detail sheet names & total row coordinates
    const detailRefs: Array<{ wsName: string; totalRow: number }> = sheets.map((s, idx) => ({
      wsName: safeSheetName(`${idx + 1}_${s.user.fullName}`, usedNames),
      totalRow: 5 + s.items.length,
    }));

    sheets.forEach((s, idx) => {
      const ref = detailRefs[idx]!;
      const r = ov.addRow([
        idx + 1,
        s.user.fullName,
        s.user.position?.title ?? "",
        s.templateName,
        { formula: `'${ref.wsName}'!E${ref.totalRow}`, result: s.weightSumPct },
        {
          formula: `IF('${ref.wsName}'!J${ref.totalRow}="","Chưa nhập",'${ref.wsName}'!J${ref.totalRow})`,
          result: s.totalScore ?? "Chưa nhập",
        },
        {
          formula: `IF(F${5 + idx}="Chưa nhập","Chưa nhập",IF(F${5 + idx}>=100,"Vượt",IF(F${5 + idx}>=95,"Đạt",IF(F${5 + idx}>=80,"Cần cải thiện","Không đạt"))))`,
          result: s.ratingLabel ?? "Chưa nhập",
        },
        s.status === "APPROVED" ? "Đã duyệt" : s.status === "SUBMITTED" ? "Chờ duyệt" : "Nháp",
      ]);
      r.getCell(5).numFmt = "0.0";
      r.getCell(6).numFmt = "0.0";
      r.eachCell((cell) => {
        cell.border = THIN_BORDER;
      });
    });

    // Detail sheets with real recalculating Excel formulas
    sheets.forEach((s, idx) => {
      const { wsName, totalRow } = detailRefs[idx]!;
      const cfg = (s.configSnapshotJson as unknown as KpiConfigJson | null) ?? defaultCfg;
      const cap = cfg.max_score_cap_pct ?? 120;
      const ws = wb.addWorksheet(wsName, { views: [{ state: "frozen", ySplit: 4 }] });

      ws.mergeCells("A1:K1");
      ws.getCell("A1").value = `PHIẾU KPI — ${s.user.fullName} — T${String(month).padStart(2, "0")}/${year}`;
      ws.getCell("A1").font = { bold: true, size: 12, color: { argb: "FF0F172A" } };
      ws.mergeCells("A2:K2");
      ws.getCell("A2").value = `Bộ KPI: ${s.templateName} | Trần điểm chỉ tiêu: ${cap}% | Xếp loại: ${s.ratingLabel ?? "Chưa nhập"}`;
      ws.getCell("A2").font = { size: 10, color: { argb: "FF475569" } };

      ws.getRow(4).values = [
        "STT",
        "Nhóm",
        "Chỉ tiêu KPI",
        "ĐVT",
        "Trọng số (%)",
        "Hướng",
        "Kế hoạch",
        "Thực tế",
        "% Đạt",
        "Điểm KPI (%)",
        "Nguyên nhân / Hành động",
      ];
      ws.columns = [
        { width: 6 },
        { width: 16 },
        { width: 34 },
        { width: 11 },
        { width: 13 },
        { width: 18 },
        { width: 15 },
        { width: 15 },
        { width: 12 },
        { width: 14 },
        { width: 32 },
      ];
      const dh = ws.getRow(4);
      dh.font = { bold: true, color: { argb: "FFFFFFFF" } };
      dh.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF22206E" } };
      dh.alignment = { horizontal: "center", vertical: "middle", wrapText: true };
      dh.height = 24;

      s.items.forEach((it, itemIdx) => {
        const rowNum = 5 + itemIdx;
        const note = [it.rootCauseNote ? `NN: ${it.rootCauseNote}` : "", it.actionNote ? `HĐ: ${it.actionNote}` : ""]
          .filter(Boolean)
          .join(" | ");
        const achFormula = buildAchievementFormula(rowNum, it.direction, cfg);
        const capFormula = `IF(I${rowNum}="","",MIN(I${rowNum},${cap}))`;

        const r = ws.addRow([
          it.order,
          it.group,
          it.name,
          it.unit,
          it.weightPct,
          it.direction === "HIGHER_IS_BETTER" ? "Càng cao càng tốt" : "Càng thấp càng tốt",
          it.targetValue ?? "",
          it.actualValue ?? "",
          { formula: achFormula, result: it.achievementPct ?? "" },
          { formula: capFormula, result: it.cappedScorePct ?? "" },
          note,
        ]);
        const isMoney = it.unit.toLowerCase().includes("đồng");
        r.getCell(5).numFmt = "0.0";
        r.getCell(7).numFmt = isMoney ? "#,##0" : "0.##";
        r.getCell(8).numFmt = isMoney ? "#,##0" : "0.##";
        r.getCell(9).numFmt = "0.0";
        r.getCell(10).numFmt = "0.0";
        r.eachCell((cell) => {
          cell.border = THIN_BORDER;
          cell.alignment = { wrapText: true, vertical: "middle" };
        });
      });

      const lastDataRow = 4 + s.items.length;
      const tot = ws.getRow(totalRow);
      tot.values = [
        "",
        "",
        "TỔNG CỘNG / ĐIỂM KPI TỔNG",
        "",
        s.items.length > 0 ? { formula: `SUM(E5:E${lastDataRow})`, result: s.weightSumPct } : 0,
        "",
        "",
        "",
        "",
        s.items.length > 0
          ? {
              formula: `IF(SUMIF(J5:J${lastDataRow},">=0",E5:E${lastDataRow})=0,"",ROUND(SUMPRODUCT(E5:E${lastDataRow},J5:J${lastDataRow})/SUMIF(J5:J${lastDataRow},">=0",E5:E${lastDataRow}),2))`,
              result: s.totalScore ?? "",
            }
          : "",
        "",
      ];
      tot.font = { bold: true };
      tot.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF1F5F9" } };
      tot.getCell(5).numFmt = "0.0";
      tot.getCell(10).numFmt = "0.0";
      tot.eachCell((cell) => {
        cell.border = THIN_BORDER;
      });
    });

    const buffer = await wb.xlsx.writeBuffer();
    return new NextResponse(buffer, {
      status: 200,
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="kpi-thang-${String(month).padStart(2, "0")}-${year}.xlsx"`,
      },
    });
  } catch (err) {
    return handleApiError(err);
  }
}
