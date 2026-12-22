import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { ApiError, handleApiError, requireAuth } from "@/lib/auth";
import { canManageExams, canViewExamsManagement } from "@/lib/rbac";
import { writeAuditLog } from "@/lib/audit";
import { getClientIp } from "@/lib/utils";

export const dynamic = "force-dynamic";

const questionSchema = z.object({
  code: z.string().trim().min(2).max(40).regex(/^[A-Za-z0-9_-]+$/),
  level: z.number().int().min(1).max(5),
  categoryCode: z.string().trim().min(1),
  sectionTitle: z.string().trim().max(240).optional().nullable(),
  question: z.string().trim().min(5, "Nội dung câu hỏi quá ngắn"),
  optionA: z.string().trim().min(1, "Thiếu đáp án A"),
  optionB: z.string().trim().min(1, "Thiếu đáp án B"),
  optionC: z.string().trim().min(1, "Thiếu đáp án C"),
  optionD: z.string().trim().min(1, "Thiếu đáp án D"),
  correctAnswer: z.enum(["A", "B", "C", "D"]),
  explanation: z.string().trim().optional().nullable(),
  overlapGroup: z.string().trim().max(80).optional().nullable(),
});

export async function GET(request: Request) {
  try {
    await requireAuth({ check: canViewExamsManagement });
    const { searchParams } = new URL(request.url);
    const level = searchParams.get("level");
    const categoryCode = searchParams.get("categoryCode");
    const overlapOnly = searchParams.get("overlapOnly") === "1";
    const overlapGroup = searchParams.get("overlapGroup");
    const q = searchParams.get("q")?.trim() ?? "";

    const rawQuestions = await prisma.examQuestion.findMany({
      where: {
        deletedAt: null,
        ...(level && level !== "ALL" ? { level: Number(level) } : {}),
        ...(categoryCode && categoryCode !== "ALL" ? { categoryCode } : {}),
        ...(overlapGroup && overlapGroup !== "ALL"
          ? { overlapGroup }
          : overlapOnly
          ? { overlapGroup: { not: null } }
          : {}),
      },
      include: {
        category: { select: { code: true, name: true } },
      },
      orderBy: [{ level: "asc" }, { sourceNumber: "asc" }, { code: "asc" }],
    });

    const needle = q.toLocaleLowerCase("vi");
    const questions = needle
      ? rawQuestions.filter((item) =>
          `${item.code} ${item.question} ${item.overlapGroup ?? ""}`.toLocaleLowerCase("vi").includes(needle)
        )
      : rawQuestions;

    return NextResponse.json({ questions });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(request: Request) {
  try {
    const { user } = await requireAuth({ check: canManageExams });
    const parsed = questionSchema.parse(await request.json());
    const code = parsed.code.toUpperCase();

    const exists = await prisma.examQuestion.findUnique({ where: { code } });
    if (exists) {
      throw new ApiError(
        exists.deletedAt ? `Mã câu hỏi ${code} đang nằm trong Thùng rác.` : `Mã câu hỏi ${code} đã tồn tại.`,
        409
      );
    }

    const created = await prisma.$transaction(async (tx) => {
      const q = await tx.examQuestion.create({
        data: {
          code,
          level: parsed.level,
          categoryCode: parsed.categoryCode,
          sectionTitle: parsed.sectionTitle || null,
          question: parsed.question,
          optionA: parsed.optionA,
          optionB: parsed.optionB,
          optionC: parsed.optionC,
          optionD: parsed.optionD,
          correctAnswer: parsed.correctAnswer,
          explanation: parsed.explanation || null,
          overlapGroup: parsed.overlapGroup || null,
        },
        include: { category: true },
      });
      await writeAuditLog(tx, {
        actorId: user.id,
        action: "CREATE",
        entityType: "ExamQuestion",
        entityId: q.id,
        after: { code, level: parsed.level, categoryCode: parsed.categoryCode },
        ipAddress: getClientIp(request.headers),
      });
      return q;
    });

    return NextResponse.json({ question: created }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
