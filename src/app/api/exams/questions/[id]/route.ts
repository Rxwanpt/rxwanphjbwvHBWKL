import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { ApiError, handleApiError, requireAuth } from "@/lib/auth";
import { canManageExams } from "@/lib/rbac";
import { writeAuditLog } from "@/lib/audit";
import { getClientIp } from "@/lib/utils";

const updateSchema = z.object({
  level: z.number().int().min(1).max(5).optional(),
  categoryCode: z.string().trim().min(1).optional(),
  sectionTitle: z.string().trim().max(240).optional().nullable(),
  question: z.string().trim().min(5).optional(),
  optionA: z.string().trim().min(1).optional(),
  optionB: z.string().trim().min(1).optional(),
  optionC: z.string().trim().min(1).optional(),
  optionD: z.string().trim().min(1).optional(),
  correctAnswer: z.enum(["A", "B", "C", "D"]).optional(),
  explanation: z.string().trim().optional().nullable(),
  overlapGroup: z.string().trim().max(80).optional().nullable(),
});

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { user } = await requireAuth({ check: canManageExams });
    const { id } = await context.params;
    const parsed = updateSchema.parse(await request.json());

    const existing = await prisma.examQuestion.findFirst({ where: { id, deletedAt: null } });
    if (!existing) throw new ApiError("Không tìm thấy câu hỏi.", 404);

    const updated = await prisma.$transaction(async (tx) => {
      const q = await tx.examQuestion.update({
        where: { id },
        data: {
          ...parsed,
          ...(parsed.sectionTitle !== undefined ? { sectionTitle: parsed.sectionTitle || null } : {}),
          ...(parsed.explanation !== undefined ? { explanation: parsed.explanation || null } : {}),
          ...(parsed.overlapGroup !== undefined ? { overlapGroup: parsed.overlapGroup || null } : {}),
        },
        include: { category: true },
      });
      await writeAuditLog(tx, {
        actorId: user.id,
        action: "UPDATE",
        entityType: "ExamQuestion",
        entityId: id,
        before: existing,
        after: q,
        ipAddress: getClientIp(request.headers),
      });
      return q;
    });

    return NextResponse.json({ question: updated });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { user } = await requireAuth({ check: canManageExams });
    const { id } = await context.params;
    const body = await request.json().catch(() => ({}));
    const reason = body?.reason ? String(body.reason).trim() : null;

    const existing = await prisma.examQuestion.findFirst({ where: { id, deletedAt: null } });
    if (!existing) throw new ApiError("Không tìm thấy câu hỏi.", 404);

    await prisma.$transaction(async (tx) => {
      await tx.examQuestion.update({ where: { id }, data: { deletedAt: new Date() } });
      await writeAuditLog(tx, {
        actorId: user.id,
        action: "SOFT_DELETE",
        entityType: "ExamQuestion",
        entityId: id,
        before: { code: existing.code, level: existing.level, question: existing.question.slice(0, 120) },
        reason,
        ipAddress: getClientIp(request.headers),
      });
    });

    return NextResponse.json({ ok: true });
  } catch (err) {
    return handleApiError(err);
  }
}
