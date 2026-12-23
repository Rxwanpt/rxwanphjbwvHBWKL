import { NextResponse } from "next/server";
import ExcelJS from "exceljs";
import { prisma } from "@/lib/prisma";
import { ApiError, handleApiError, requireAuth } from "@/lib/auth";
import { canAccessBonus } from "@/lib/rbac";
import { getCompanySetting } from "@/lib/settings";
import { getCurrentPeriod, round2, toNumber } from "@/lib/utils";

export const dynamic = "force-dynamic";

const THIN_BORDER: Partial<ExcelJS.Borders> = {
  top: { style: "thin", color: { argb: "FFCBD5E1" } },
  left: { style: "thin", color: { argb: "FFCBD5E1" } },
  bottom: { style: "thin", color: { argb: "FFCBD5E1" } },
  right: { style: "thin", color: { argb: "FFCBD5E1" } },
};

export async function GET(request: Request) {
  try {
    await requireAuth({ check: canAccessBonus });
    const { searchParams } = new URL(request.url);
    const cur = getCurrentPeriod();
    const year = Number(searchParams.get("year") ?? cur.year);
    const month = Number(searchParams.get("month") ?? cur.month);

    const [{ company }, sheet] = await Promise.all([
      getCompanySetting(),
      prisma.bonusSheet.findUnique({
        where: { periodYear_periodMonth: { periodYear: year, periodMonth: month } },
        include: {
          lines: { where: { deletedAt: null }, orderBy: [{ revenueType: "asc" }, { sortOrder: "asc" }] },
        },
      }),
    ]);

    if (!sheet || sheet.deletedAt) {
      throw new ApiError(`Chưa có bảng thưởng tháng ${String(month).padStart(2, "0")}/${year}.`, 404);
    }

    const wb = new ExcelJS.Workbook();
    wb.creator = company.name;
    wb.calcProperties.fullCalcOnLoad = true;
    const ws = wb.addWorksheet("BangThuongThang", { views: [{ state: "frozen", ySplit: 10 }] });

    ws.mergeCells("A1:K1");
    ws.getCell("A1").value = `${company.name} — ${company.department}`;
    ws.getCell("A1").font = { bold: true, size: 13 };
    ws.mergeCells("A2:K2");
    ws.getCell("A2").value = `BẢNG TÍNH THƯỞNG VƯỢT DOANH SỐ THÁNG ${String(month).padStart(2, "0")}/${year}`;
    ws.getCell("A2").font = { bold: true, size: 12, color: { argb: "FF0F172A" } };

    const firstDataRow = 11;
    const lastDataRow = 10 + sheet.lines.length;
    const totalRow = lastDataRow + 1;

    const summaryRows: Array<[string, ExcelJS.CellValue, string, ExcelJS.CellValue]> = [
      ["Doanh số chỉ tiêu", toNumber(sheet.targetRevenue), "Quỹ DS chính", toNumber(sheet.primaryPool)],
      ["Doanh số thực tế tổng", toNumber(sheet.actualTotalRevenue), "Quỹ DS phụ (xe tai nạn)", toNumber(sheet.secondaryPool)],
      [
        "Doanh số phụ (xe tai nạn)",
        toNumber(sheet.secondaryRevenue),
        "Tổng quỹ thưởng",
        { formula: "F4+F5", result: toNumber(sheet.totalPool) },
      ],
      [
        "Vượt chỉ tiêu tổng",
        { formula: "MAX(0,B5-B4)", result: toNumber(sheet.excessRevenue) },
        "Thực chi nhân sự",
        sheet.lines.length > 0 ? { formula: `K${totalRow}`, result: toNumber(sheet.totalDistributed) } : 0,
      ],
      ["Tỷ lệ trích quỹ (%)", round2(sheet.poolRate * 100), "Dư KPI → Quỹ cuối năm", toNumber(sheet.kpiSurplusToFund)],
    ];
    summaryRows.forEach((vals, i) => {
      const r = ws.getRow(4 + i);
      r.values = [vals[0], vals[1], "", "", vals[2], vals[3]];
      r.getCell(1).font = { bold: true };
      r.getCell(2).numFmt = i === 4 ? "0.0" : "#,##0";
      r.getCell(5).font = { bold: true };
      r.getCell(6).numFmt = "#,##0";
    });

    ws.getRow(10).values = [
      "STT",
      "Loại DS",
      "Vai trò / Hạng mục",
      "Nhân sự",
      "Tỷ lệ (%)",
      "Thưởng tối đa",
      "KPI (%)",
      "Hệ số",
      "Sau giảm trừ",
      "Điều chỉnh tay",
      "Thực nhận",
    ];
    const hdr = ws.getRow(10);
    hdr.font = { bold: true, color: { argb: "FFFFFFFF" } };
    hdr.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF22206E" } };
    hdr.alignment = { horizontal: "center", vertical: "middle", wrapText: true };
    hdr.height = 24;

    sheet.lines.forEach((l, i) => {
      const rowNum = firstDataRow + i;
      const r = ws.addRow([
        i + 1,
        l.revenueType === "PRIMARY" ? "DS chính" : "DS phụ",
        l.label,
        l.employeeNameSnapshot ?? "",
        round2(l.rate * 100),
        toNumber(l.maxBonus),
        l.kpiScoreSnapshot ?? "",
        l.kpiFactor,
        { formula: `ROUND(F${rowNum}*H${rowNum},0)`, result: toNumber(l.afterKpiBonus) },
        toNumber(l.manualAdjustment),
        { formula: `I${rowNum}+J${rowNum}`, result: toNumber(l.finalBonus) },
      ]);
      r.getCell(1).alignment = { horizontal: "center", vertical: "middle" };
      r.getCell(5).numFmt = "0.0";
      r.getCell(7).numFmt = "0.0";
      r.getCell(8).numFmt = "0.00";
      [6, 9, 10, 11].forEach((ci) => {
        r.getCell(ci).numFmt = "#,##0";
      });
      r.eachCell((c) => {
        c.border = THIN_BORDER;
      });
    });

    if (sheet.lines.length > 0) {
      const tot = ws.getRow(totalRow);
      const sumMax = sheet.lines.reduce((s, l) => s + toNumber(l.maxBonus), 0);
      const sumAfter = sheet.lines.reduce((s, l) => s + toNumber(l.afterKpiBonus), 0);
      const sumAdj = sheet.lines.reduce((s, l) => s + toNumber(l.manualAdjustment), 0);
      const sumFinal = sheet.lines.reduce((s, l) => s + toNumber(l.finalBonus), 0);
      tot.values = [
        "",
        "",
        "TỔNG CỘNG",
        "",
        "",
        { formula: `SUM(F${firstDataRow}:F${lastDataRow})`, result: sumMax },
        "",
        "",
        { formula: `SUM(I${firstDataRow}:I${lastDataRow})`, result: sumAfter },
        { formula: `SUM(J${firstDataRow}:J${lastDataRow})`, result: sumAdj },
        { formula: `SUM(K${firstDataRow}:K${lastDataRow})`, result: sumFinal },
      ];
      tot.font = { bold: true };
      tot.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF1F5F9" } };
      [6, 9, 10, 11].forEach((ci) => {
        tot.getCell(ci).numFmt = "#,##0";
      });
      tot.eachCell((c) => {
        c.border = THIN_BORDER;
      });
    }

    const sigRow = totalRow + 3;
    ws.getCell(`C${sigRow}`).value = "Kế toán – Quỹ";
    ws.getCell(`F${sigRow}`).value = "Phòng TCHC";
    ws.getCell(`H${sigRow}`).value = "Giám đốc Dịch vụ";
    ws.getCell(`J${sigRow}`).value = "P. Tổng Giám đốc";
    ["C", "F", "H", "J"].forEach((col) => {
      ws.getCell(`${col}${sigRow}`).font = { bold: true };
      ws.getCell(`${col}${sigRow}`).alignment = { horizontal: "center" };
    });

    ws.columns = [
      { width: 6 },
      { width: 12 },
      { width: 32 },
      { width: 24 },
      { width: 11 },
      { width: 16 },
      { width: 10 },
      { width: 10 },
      { width: 16 },
      { width: 15 },
      { width: 16 },
    ];

    const buffer = await wb.xlsx.writeBuffer();
    return new NextResponse(buffer, {
      status: 200,
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="thuong-doanh-so-thang-${String(month).padStart(2, "0")}-${year}.xlsx"`,
      },
    });
  } catch (err) {
    return handleApiError(err);
  }
}
