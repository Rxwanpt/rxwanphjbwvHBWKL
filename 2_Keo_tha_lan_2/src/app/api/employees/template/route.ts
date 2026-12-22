import { NextResponse } from "next/server";
import ExcelJS from "exceljs";
import { prisma } from "@/lib/prisma";
import { handleApiError, requireAuth } from "@/lib/auth";
import { canManageEmployees } from "@/lib/rbac";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    await requireAuth({ check: canManageEmployees });
    const positions = await prisma.position.findMany({ orderBy: { sortOrder: "asc" } });

    const wb = new ExcelJS.Workbook();
    wb.creator = "Ô tô Đông Nam — Xưởng Dịch vụ";
    wb.created = new Date();

    const ws = wb.addWorksheet("DanhSachNhanSu");
    ws.columns = [
      { header: "STT", key: "stt", width: 8 },
      { header: "Họ và tên (*)", key: "fullName", width: 26 },
      { header: "Số điện thoại", key: "phone", width: 16 },
      { header: "Email (tùy chọn)", key: "email", width: 26 },
      { header: "Mã chức danh", key: "positionCode", width: 16 },
      { header: "Bậc tay nghề (1-5)", key: "currentLevel", width: 18 },
      { header: "Ngày vào làm (YYYY-MM-DD)", key: "joinedAt", width: 24 },
      { header: "Ngày nâng bậc (YYYY-MM-DD)", key: "lastPromotedAt", width: 24 },
      { header: "Ghi chú", key: "note", width: 28 },
    ];

    const headerRow = ws.getRow(1);
    headerRow.font = { bold: true, color: { argb: "FFFFFFFF" } };
    headerRow.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF22206E" } };
    headerRow.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
    headerRow.height = 28;

    ws.addRow({
      stt: 1,
      fullName: "Nguyễn Văn Mẫu (xóa dòng này trước khi import)",
      phone: "0912345678",
      email: "",
      positionCode: "KTV",
      currentLevel: 3,
      joinedAt: "2023-05-01",
      lastPromotedAt: "2025-06-01",
      note: "Dòng ví dụ",
    });
    ws.getRow(2).font = { italic: true, color: { argb: "FF64748B" } };

    // Reference sheet for position codes
    const refWs = wb.addWorksheet("MaChucDanhThamKhao");
    refWs.columns = [
      { header: "Mã chức danh", key: "code", width: 16 },
      { header: "Tên chức danh", key: "title", width: 28 },
      { header: "Khối", key: "block", width: 16 },
      { header: "Vai trò mặc định", key: "role", width: 18 },
    ];
    refWs.getRow(1).font = { bold: true };
    for (const p of positions) {
      refWs.addRow({ code: p.code, title: p.title, block: p.block, role: p.defaultRbacRole });
    }

    const buffer = await wb.xlsx.writeBuffer();
    return new NextResponse(buffer, {
      status: 200,
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": 'attachment; filename="mau-import-nhan-su-dongnam.xlsx"',
      },
    });
  } catch (err) {
    return handleApiError(err);
  }
}
