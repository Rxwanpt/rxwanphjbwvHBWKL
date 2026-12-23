import { NextResponse } from "next/server";
import ExcelJS from "exceljs";
import { prisma } from "@/lib/prisma";
import { ApiError, handleApiError, requireAuth } from "@/lib/auth";
import { canManageExams } from "@/lib/rbac";
import { writeAuditLog } from "@/lib/audit";
import { getClientIp } from "@/lib/utils";

function str(val: unknown): string {
  if (val === null || val === undefined) return "";
  if (typeof val === "object" && "text" in (val as Record<string, unknown>)) {
    return String((val as Record<string, unknown>).text ?? "").trim();
  }
  return String(val).trim();
}

interface RawQuestion {
  rowLabel: string;
  code: string;
  level: number;
  categoryCode: string;
  question: string;
  optionA: string;
  optionB: string;
  optionC: string;
  optionD: string;
  correctAnswer: string;
  explanation: string | null;
  overlapGroup: string | null;
  sectionTitle: string | null;
}

export async function POST(request: Request) {
  try {
    const { user } = await requireAuth({ check: canManageExams });
    const formData = await request.formData();
    const file = formData.get("file");
    if (!(file instanceof File)) throw new ApiError("Vui lòng chọn file .xlsx hoặc .json.", 400);
    if (file.size > 5 * 1024 * 1024) throw new ApiError("File quá lớn (tối đa 5 MB).", 400);

    const filename = file.name.toLowerCase();
    const candidates: RawQuestion[] = [];
    const buf = await file.arrayBuffer();

    if (filename.endsWith(".json")) {
      const text = new TextDecoder("utf-8").decode(buf);
      let parsed: unknown;
      try {
        parsed = JSON.parse(text);
      } catch {
        throw new ApiError("File JSON không đúng cú pháp.", 400);
      }
      const list = Array.isArray(parsed)
        ? parsed
        : parsed && typeof parsed === "object" && Array.isArray((parsed as Record<string, unknown>).exam_questions)
        ? ((parsed as Record<string, unknown>).exam_questions as unknown[])
        : null;
      if (!list) throw new ApiError("JSON phải là mảng câu hỏi hoặc object có khóa exam_questions.", 400);

      list.forEach((item, idx) => {
        if (!item || typeof item !== "object") return;
        const o = item as Record<string, unknown>;
        const opts = (o.options && typeof o.options === "object" ? o.options : {}) as Record<string, unknown>;
        candidates.push({
          rowLabel: `#${idx + 1}`,
          code: str(o.code).toUpperCase(),
          level: Number(o.level),
          categoryCode: str(o.category_code ?? o.categoryCode).toUpperCase(),
          question: str(o.question),
          optionA: str(o.optionA ?? opts.A),
          optionB: str(o.optionB ?? opts.B),
          optionC: str(o.optionC ?? opts.C),
          optionD: str(o.optionD ?? opts.D),
          correctAnswer: str(o.correct_answer ?? o.correctAnswer).toUpperCase(),
          explanation: str(o.explanation) || null,
          overlapGroup: str(o.overlap_group ?? o.overlapGroup) || null,
          sectionTitle: str(o.section_title ?? o.sectionTitle) || null,
        });
      });
    } else if (filename.endsWith(".xlsx")) {
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(buf);
      const ws = wb.worksheets[0];
      if (!ws) throw new ApiError("File Excel không có sheet.", 400);
      ws.eachRow((row, rowNumber) => {
        if (rowNumber === 1) return;
        const vals = Array.from({ length: 12 }, (_, i) => str(row.getCell(i + 1).value));
        if (!vals.some(Boolean)) return;
        candidates.push({
          rowLabel: `Dòng ${rowNumber}`,
          code: (vals[0] ?? "").toUpperCase(),
          level: Number(vals[1]),
          categoryCode: (vals[2] ?? "").toUpperCase(),
          question: vals[3] ?? "",
          optionA: vals[4] ?? "",
          optionB: vals[5] ?? "",
          optionC: vals[6] ?? "",
          optionD: vals[7] ?? "",
          correctAnswer: (vals[8] ?? "").toUpperCase(),
          explanation: vals[9] || null,
          overlapGroup: vals[10] || null,
          sectionTitle: vals[11] || null,
        });
      });
    } else {
      throw new ApiError("Chỉ hỗ trợ file .xlsx hoặc .json.", 400);
    }

    const categories = await prisma.examCategory.findMany({ select: { code: true } });
    const validCats = new Set(categories.map((c) => c.code));
    const existingCodes = new Set(
      (await prisma.examQuestion.findMany({ select: { code: true } })).map((q) => q.code.toUpperCase())
    );

    const errors: Array<{ row: string; code: string; reason: string }> = [];
    const valid: RawQuestion[] = [];
    const seen = new Set<string>();

    for (const c of candidates) {
      if (!c.code || !/^[A-Z0-9_-]{2,40}$/.test(c.code)) {
        errors.push({ row: c.rowLabel, code: c.code || "—", reason: "Mã câu hỏi không hợp lệ." });
        continue;
      }
      if (existingCodes.has(c.code) || seen.has(c.code)) {
        errors.push({ row: c.rowLabel, code: c.code, reason: "Mã câu hỏi bị trùng (đã có trong DB hoặc file)." });
        continue;
      }
      if (!Number.isInteger(c.level) || c.level < 1 || c.level > 5) {
        errors.push({ row: c.rowLabel, code: c.code, reason: "Bậc phải là số nguyên 1–5." });
        continue;
      }
      if (!validCats.has(c.categoryCode)) {
        errors.push({ row: c.rowLabel, code: c.code, reason: `Mã nhóm "${c.categoryCode}" không hợp lệ.` });
        continue;
      }
      if (!c.question || !c.optionA || !c.optionB || !c.optionC || !c.optionD) {
        errors.push({ row: c.rowLabel, code: c.code, reason: "Thiếu nội dung câu hỏi hoặc 1 trong 4 đáp án A/B/C/D." });
        continue;
      }
      if (!["A", "B", "C", "D"].includes(c.correctAnswer)) {
        errors.push({ row: c.rowLabel, code: c.code, reason: "Đáp án đúng phải là A, B, C hoặc D." });
        continue;
      }
      seen.add(c.code);
      valid.push(c);
    }

    if (valid.length > 0) {
      await prisma.$transaction(async (tx) => {
        for (const c of valid) {
          await tx.examQuestion.create({
            data: {
              code: c.code,
              level: c.level,
              categoryCode: c.categoryCode,
              question: c.question,
              optionA: c.optionA,
              optionB: c.optionB,
              optionC: c.optionC,
              optionD: c.optionD,
              correctAnswer: c.correctAnswer,
              explanation: c.explanation,
              overlapGroup: c.overlapGroup,
              sectionTitle: c.sectionTitle,
            },
          });
        }
        await writeAuditLog(tx, {
          actorId: user.id,
          action: "IMPORT",
          entityType: "ExamQuestion",
          entityId: `batch-${valid.length}`,
          after: { filename: file.name, importedCount: valid.length, errorCount: errors.length },
          ipAddress: getClientIp(request.headers),
        });
      });
    }

    return NextResponse.json({
      importedCount: valid.length,
      errorCount: errors.length,
      errors,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
