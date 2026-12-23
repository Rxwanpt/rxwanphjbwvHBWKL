import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { ApiError, handleApiError, requireAuth } from "@/lib/auth";
import { canEvaluateSkills } from "@/lib/rbac";
import { writeAuditLog } from "@/lib/audit";
import { getClientIp } from "@/lib/utils";

export const dynamic = "force-dynamic";

const batchSchema = z.object({
  userId: z.string().min(1),
  updates: z
    .array(
      z.object({
        skillId: z.string().min(1),
        status: z.enum(["NOT_MET", "IN_PROGRESS", "ACHIEVED"]),
        note: z.string().max(500).optional().nullable(),
      })
    )
    .min(1)
    .max(100),
});

export async function GET(request: Request) {
  try {
    const { user } = await requireAuth();
    const { searchParams } = new URL(request.url);
    const targetUserId = searchParams.get("userId") || user.id;

    if (targetUserId !== user.id && !canEvaluateSkills(user.role) && user.role !== "HR_ACCOUNTING") {
      throw new ApiError("Bạn chỉ được xem tiến độ kỹ năng của chính mình.", 403);
    }

    const progress = await prisma.userSkillProgress.findMany({
      where: { userId: targetUserId },
      include: {
        assessedBy: { select: { fullName: true, employeeCode: true } },
      },
    });

    return NextResponse.json({ progress });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PATCH(request: Request) {
  try {
    const { user: actor } = await requireAuth({ check: canEvaluateSkills });
    const parsed = batchSchema.parse(await request.json());

    const target = await prisma.user.findFirst({ where: { id: parsed.userId, deletedAt: null } });
    if (!target) throw new ApiError("Không tìm thấy nhân sự.", 404);

    const now = new Date();
    await prisma.$transaction(async (tx) => {
      for (const u of parsed.updates) {
        await tx.userSkillProgress.upsert({
          where: { userId_skillId: { userId: parsed.userId, skillId: u.skillId } },
          update: {
            status: u.status,
            note: u.note !== undefined ? u.note || null : undefined,
            assessedById: actor.id,
            assessedAt: now,
          },
          create: {
            userId: parsed.userId,
            skillId: u.skillId,
            status: u.status,
            note: u.note || null,
            assessedById: actor.id,
            assessedAt: now,
          },
        });
      }
      await writeAuditLog(tx, {
        actorId: actor.id,
        action: "UPDATE_SKILLS",
        entityType: "User",
        entityId: parsed.userId,
        after: { updatedCount: parsed.updates.length, updates: parsed.updates },
        ipAddress: getClientIp(request.headers),
      });
    });

    return NextResponse.json({ ok: true, savedAt: now.toISOString() });
  } catch (err) {
    return handleApiError(err);
  }
}
