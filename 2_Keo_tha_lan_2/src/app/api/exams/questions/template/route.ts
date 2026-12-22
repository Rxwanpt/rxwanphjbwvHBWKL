import { NextResponse } from "next/server";
import ExcelJS from "exceljs";
import { prisma } from "@/lib/prisma";
import { handleApiError, requireAuth } from "@/lib/auth";
import { canManageExams } from "@/lib/rbac";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    await requireAuth({ check: canManageExams });
    const categories = await prisma.examCategory.findMany({ orderBy: { sortOrder: "asc" } });

    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet("CauHoiTracNghiem");
    ws.columns = [
      { header: "Mã câu hỏi (*)", key: "code", width: 16 },
      { header: "Bậc (1-5) (*)", key: "level", width: 14 },
      { header: "Mã nhóm hệ thống (*)", key: "categoryCode", width: 24 },
      { header: "Nội dung câu hỏi (*)", key: "question", width: 46 },
      { header: "Đáp án A (*)", key: "optionA", width: 28 },
      { header: "Đáp án B (*)", key: "optionB", width: 28 },
      { header: "Đáp án C (*)", key: "optionC", width: 28 },
      { header: "Đáp án D (*)", key: "optionD", width: 28 },
      { header: "Đáp án đúng (A/B/C/D) (*)", key: "correctAnswer", width: 22 },
      { header: "Giải thích", key: "explanation", width: 38 },
      { header: "Nhóm trùng (overlap_group)", key: "overlapGroup", width: 24 },
      { header: "Tiêu đề phần (section_title)", key: "sectionTitle", width: 28 },
    ];
    const hdr = ws.getRow(1);
    hdr.font = { bold: true, color: { argb: "FFFFFFFF" } };
    hdr.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF0F2240" } };
    hdr.height = 28;

    ws.addRow({
      code: "KTV-B5-01",
      level: 5,
      categoryCode: "DIEN_CHAN_DOAN",
      question: "Ví dụ: Khi chẩn đoán hệ thống pin cao áp xe Hybrid/EV, bước đầu tiên bắt buộc là gì?",
      optionA: "Ngắt cọc âm 12V và tháo cầu chì an toàn service plug bằng găng cách điện",
      optionB: "Đo điện áp trực tiếp bằng đồng hồ vạn năng thường",
      optionC: "Rửa khoang máy để làm mát",
      optionD: "Khởi động động cơ ở chế độ tải cao",
      correctAnswer: "A",
      explanation: "Luôn cô lập nguồn cao áp bằng PPE cách điện đạt chuẩn trước khi kiểm tra.",
      overlapGroup: "",
      sectionTitle: "",
    });
    ws.getRow(2).font = { italic: true, color: { argb: "FF64748B" } };

    const ref = wb.addWorksheet("MaNhomHeThong");
    ref.columns = [
      { header: "Mã nhóm", key: "code", width: 24 },
      { header: "Tên nhóm hệ thống", key: "name", width: 42 },
    ];
    ref.getRow(1).font = { bold: true };
    for (const c of categories) ref.addRow({ code: c.code, name: c.name });

    const buffer = await wb.xlsx.writeBuffer();
    return new NextResponse(buffer, {
      status: 200,
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": 'attachment; filename="mau-import-cau-hoi-trac-nghiem.xlsx"',
      },
    });
  } catch (err) {
    return handleApiError(err);
  }
}
