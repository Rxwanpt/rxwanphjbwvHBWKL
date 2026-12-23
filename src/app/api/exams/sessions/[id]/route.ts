import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { ApiError, handleApiError, requireAuth } from "@/lib/auth";
import { canManageExams, canViewExamsManagement } from "@/lib/rbac";
import { writeAuditLog } from "@/lib/audit";
import { getClientIp } from "@/lib/utils";

export const dynamic = "force-dynamic";

const updateSchema = z.object({
  title: z.string().trim().min(3).max(200).optional(),
  durationMinutes: z.number().int().min(5).max(180).optional(),
  passScore: z.number().int().min(1).max(100).optional(),
  shuffleQuestions: z.boolean().optional(),
  shuffleOptions: z.boolean().optional(),
  showExplanationAfterSubmit: z.boolean().optional(),
  trackTabSwitches: z.boolean().optional(),
  accessPin: z.string().trim().max(16).optional().nullable(),
  maxAttempts: z.number().int().min(1).max(10).optional(),
  status: z.enum(["DRAFT", "OPEN", "CLOSED"]).optional(),
  startsAt: z.string().optional().nullable(),
  endsAt: z.string().optional().nullable(),
  note: z.string().max(1000).optional().nullable(),
  participantIds: z.array(z.string()).optional(),
});

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    await requireAuth({ check: canViewExamsManagement });
    const { id } = await context.params;

    const session = await prisma.examSession.findFirst({
      where: { id, deletedAt: null },
      include: {
        createdBy: { select: { fullName: true, employeeCode: true } },
        participants: {
          include: {
            user: { select: { id: true, employeeCode: true, fullName: true, currentLevel: true, status: true } },
          },
          orderBy: { user: { fullName: "asc" } },
        },
        attempts: {
          where: { deletedAt: null },
          include: {
            user: { select: { id: true, employeeCode: true, fullName: true, currentLevel: true } },
          },
          orderBy: [{ submittedAt: "desc" }, { startedAt: "desc" }],
        },
      },
    });
    if (!session) throw new ApiError("Không tìm thấy đợt thi.", 404);

    return NextResponse.json({ session });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { user } = await requireAuth({ check: canManageExams });
    const { id } = await context.params;
    const parsed = updateSchema.parse(await request.json());

    const existing = await prisma.examSession.findFirst({ where: { id, deletedAt: null } });
    if (!existing) throw new ApiError("Không tìm thấy đợt thi.", 404);

    const { participantIds, ...rest } = parsed;

    const updated = await prisma.$transaction(async (tx) => {
      const next = await tx.examSession.update({
        where: { id },
        data: {
          ...rest,
          ...(rest.accessPin !== undefined ? { accessPin: rest.accessPin ? rest.accessPin.trim() || null : null } : {}),
          ...(rest.startsAt !== undefined ? { startsAt: rest.startsAt ? new Date(rest.startsAt) : null } : {}),
          ...(rest.endsAt !== undefined ? { endsAt: rest.endsAt ? new Date(rest.endsAt) : null } : {}),
        },
      });
      if (participantIds !== undefined) {
        await tx.examSessionParticipant.deleteMany({ where: { sessionId: id } });
        const unique = Array.from(new Set(participantIds));
        if (unique.length > 0) {
          await tx.examSessionParticipant.createMany({
            data: unique.map((uid) => ({ sessionId: id, userId: uid })),
          });
        }
      }
      await writeAuditLog(tx, {
        actorId: user.id,
        action: "UPDATE",
        entityType: "ExamSession",
        entityId: id,
        before: { status: existing.status, title: existing.title },
        after: { status: next.status, title: next.title, participantCount: participantIds?.length },
        ipAddress: getClientIp(request.headers),
      });
      return next;
    });

    return NextResponse.json({ session: updated });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { user } = await requireAuth({ check: canManageExams });
    const { id } = await context.params;
    const body = await request.json().catch(() => ({}));
    const existing = await prisma.examSession.findFirst({ where: { id, deletedAt: null } });
    if (!existing) throw new ApiError("Không tìm thấy đợt thi.", 404);

    await prisma.$transaction(async (tx) => {
      await tx.examSession.update({ where: { id }, data: { deletedAt: new Date(), status: "CLOSED" } });
      await writeAuditLog(tx, {
        actorId: user.id,
        action: "SOFT_DELETE",
        entityType: "ExamSession",
        entityId: id,
        before: { title: existing.title, level: existing.level },
        reason: body?.reason ? String(body.reason) : null,
        ipAddress: getClientIp(request.headers),
      });
    });

    return NextResponse.json({ ok: true });
  } catch (err) {
    return handleApiError(err);
  }
}
