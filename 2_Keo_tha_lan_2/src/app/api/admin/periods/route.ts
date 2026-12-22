import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { handleApiError, requireAuth } from "@/lib/auth";
import { canLockPeriod, canViewGovernance } from "@/lib/rbac";
import { writeAuditLog } from "@/lib/audit";
import { getClientIp } from "@/lib/utils";

export const dynamic = "force-dynamic";

const schema = z.object({
  year: z.number().int().min(2020).max(2100),
  month: z.number().int().min(1).max(12),
  action: z.enum(["LOCK", "UNLOCK"]),
  reason: z.string().trim().max(1000).optional(),
});

export async function GET() {
  try {
    await requireAuth({ check: canViewGovernance });
    const periods = await prisma.evaluationPeriod.findMany({
      orderBy: [{ year: "desc" }, { month: "desc" }],
      include: {
        lockedBy: { select: { fullName: true, employeeCode: true } },
        unlockedBy: { select: { fullName: true, employeeCode: true } },
      },
    });
    return NextResponse.json({ periods });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(request: Request) {
  try {
    const { user } = await requireAuth({ check: canLockPeriod });
    const parsed = schema.parse(await request.json());

    const now = new Date();
    const label = `${parsed.year}-${String(parsed.month).padStart(2, "0")}`;

    const period = await prisma.$transaction(async (tx) => {
      const existing = await tx.evaluationPeriod.findUnique({
        where: { year_month: { year: parsed.year, month: parsed.month } },
      });

      const next = await tx.evaluationPeriod.upsert({
        where: { year_month: { year: parsed.year, month: parsed.month } },
        update:
          parsed.action === "LOCK"
            ? { status: "LOCKED", lockedAt: now, lockedById: user.id }
            : { status: "OPEN", unlockedAt: now, unlockedById: user.id, unlockReason: parsed.reason || null },
        create: {
          year: parsed.year,
          month: parsed.month,
          status: parsed.action === "LOCK" ? "LOCKED" : "OPEN",
          ...(parsed.action === "LOCK"
            ? { lockedAt: now, lockedById: user.id }
            : { unlockedAt: now, unlockedById: user.id, unlockReason: parsed.reason || null }),
        },
      });

      await writeAuditLog(tx, {
        actorId: user.id,
        action: parsed.action === "LOCK" ? "LOCK_PERIOD" : "UNLOCK_PERIOD",
        entityType: "EvaluationPeriod",
        entityId: label,
        before: { status: existing?.status ?? "OPEN" },
        after: { status: next.status },
        reason: parsed.reason || (parsed.action === "LOCK" ? "Chốt sổ cuối tháng" : null),
        ipAddress: getClientIp(request.headers),
      });
      return next;
    });

    return NextResponse.json({ period });
  } catch (err) {
    return handleApiError(err);
  }
}
