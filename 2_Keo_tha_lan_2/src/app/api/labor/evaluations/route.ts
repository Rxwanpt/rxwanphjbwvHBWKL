import { NextResponse } from "next/server";
import { z } from "zod";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { ApiError, NON_SYSTEM_USER_WHERE, SYSTEM_ACTOR_CODE, handleApiError, requireAuth } from "@/lib/auth";
import { isManagerView } from "@/lib/rbac";
import { assertPeriodOpen, isPeriodLocked, writeAuditLog } from "@/lib/audit";
import { getCompanySetting } from "@/lib/settings";
import { getLaborRating } from "@/lib/formulas";
import { getClientIp, getCurrentPeriod } from "@/lib/utils";

export const dynamic = "force-dynamic";

const createSchema = z.object({
  bulk: z.boolean().optional(),
  userId: z.string().optional(),
  periodYear: z.number().int().min(2020).max(2100),
  periodMonth: z.number().int().min(1).max(12),
});

export async function GET(request: Request) {
  try {
    const { user } = await requireAuth();
    const { searchParams } = new URL(request.url);
    const cur = getCurrentPeriod();
    const year = Number(searchParams.get("year") ?? cur.year);
    const month = Number(searchParams.get("month") ?? cur.month);
    const viewAll = isManagerView(user.role);

    const [evaluations, locked] = await Promise.all([
      prisma.laborEvaluation.findMany({
        where: {
          periodYear: year,
          periodMonth: month,
          deletedAt: null,
          ...(!viewAll ? { userId: user.id } : {}),
        },
        include: {
          user: { select: { id: true, employeeCode: true, fullName: true, position: { select: { title: true } } } },
        },
        orderBy: [{ user: { fullName: "asc" } }],
      }),
      isPeriodLocked(prisma, year, month),
    ]);

    return NextResponse.json({ evaluations, locked, period: { year, month } });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(request: Request) {
  try {
    const { user: actor } = await requireAuth();
    const parsed = createSchema.parse(await request.json());
    const settings = await getCompanySetting();
    const cfg = settings.laborConfig;
    const baseRating = getLaborRating(cfg.base_score, cfg.rating_bands);

    if (parsed.bulk) {
      if (!isManagerView(actor.role)) {
        throw new ApiError("Bạn không có quyền tạo phiếu hàng loạt.", 403);
      }
      const res = await prisma.$transaction(async (tx) => {
        await assertPeriodOpen(tx, parsed.periodYear, parsed.periodMonth);
        const [users, existing] = await Promise.all([
          tx.user.findMany({ where: { ...NON_SYSTEM_USER_WHERE, deletedAt: null, status: "ACTIVE" }, select: { id: true, employeeCode: true } }),
          tx.laborEvaluation.findMany({
            where: { periodYear: parsed.periodYear, periodMonth: parsed.periodMonth },
            select: { userId: true, deletedAt: true },
          }),
        ]);
        const exMap = new Map(existing.map((e) => [e.userId, e]));
        let createdCount = 0;
        let skipped = 0;
        for (const u of users) {
          if (exMap.has(u.id)) {
            skipped++;
            continue;
          }
          await tx.laborEvaluation.create({
            data: {
              userId: u.id,
              periodYear: parsed.periodYear,
              periodMonth: parsed.periodMonth,
              status: "DRAFT",
              baseScore: cfg.base_score,
              allowRepeatSnapshot: cfg.allow_repeat_deductions,
              ratingBandsSnapshotJson: cfg.rating_bands as unknown as Prisma.InputJsonValue,
              selfTotalDeduction: 0,
              selfFinalScore: cfg.base_score,
              selfRatingCode: baseRating.code,
              selfRatingLabel: baseRating.label,
            },
          });
          createdCount++;
        }
        await writeAuditLog(tx, {
          actorId: actor.id,
          action: "BULK_CREATE_LABOR_EVAL",
          entityType: "LaborEvaluation",
          entityId: `${parsed.periodYear}-${parsed.periodMonth}`,
          after: { createdCount, skipped },
          ipAddress: getClientIp(request.headers),
        });
        return { createdCount, skipped };
      });
      return NextResponse.json(res, { status: 201 });
    }

    const targetUserId = parsed.userId || (actor.employeeCode !== SYSTEM_ACTOR_CODE ? actor.id : "");
    if (!targetUserId) {
      throw new ApiError("Vui lòng chọn nhân sự để tạo phiếu bình xét.", 400);
    }
    if (targetUserId !== actor.id && !isManagerView(actor.role)) {
      throw new ApiError("Bạn chỉ được tạo phiếu tự chấm của chính mình.", 403);
    }

    const evaluation = await prisma.$transaction(async (tx) => {
      const existing = await tx.laborEvaluation.findUnique({
        where: {
          userId_periodYear_periodMonth: {
            userId: targetUserId,
            periodYear: parsed.periodYear,
            periodMonth: parsed.periodMonth,
          },
        },
      });
      if (existing) {
        if (existing.deletedAt) {
          throw new ApiError("Phiếu bình xét tháng này đang nằm trong Thùng rác. Vui lòng nhờ Admin khôi phục.", 409);
        }
        return existing;
      }
      await assertPeriodOpen(tx, parsed.periodYear, parsed.periodMonth);
      const created = await tx.laborEvaluation.create({
        data: {
          userId: targetUserId,
          periodYear: parsed.periodYear,
          periodMonth: parsed.periodMonth,
          status: "DRAFT",
          baseScore: cfg.base_score,
          allowRepeatSnapshot: cfg.allow_repeat_deductions,
          ratingBandsSnapshotJson: cfg.rating_bands as unknown as Prisma.InputJsonValue,
          selfTotalDeduction: 0,
          selfFinalScore: cfg.base_score,
          selfRatingCode: baseRating.code,
          selfRatingLabel: baseRating.label,
        },
      });
      await writeAuditLog(tx, {
        actorId: actor.id,
        action: "CREATE",
        entityType: "LaborEvaluation",
        entityId: created.id,
        after: { userId: targetUserId, year: parsed.periodYear, month: parsed.periodMonth },
        ipAddress: getClientIp(request.headers),
      });
      return created;
    });

    return NextResponse.json({ evaluation }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
