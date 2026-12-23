import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { ApiError, handleApiError, requireAuth } from "@/lib/auth";
import { canAccessBonus, canEditBonusConfig } from "@/lib/rbac";
import { writeAuditLog } from "@/lib/audit";
import { getClientIp, round2 } from "@/lib/utils";

export const dynamic = "force-dynamic";

const ruleSchema = z.object({
  code: z.string().trim().min(2).max(40).regex(/^[A-Za-z0-9_-]+$/),
  block: z.string().trim().min(1).max(40),
  label: z.string().trim().min(1).max(200),
  ratePct: z.number().min(0).max(100),
  splitMode: z.enum(["BY_ROLE", "BY_TECH_LEVEL_AND_HEADCOUNT", "FUND"]),
  positionCode: z.string().trim().nullable().optional(),
  sortOrder: z.number().int().min(1),
});

const putSchema = z.object({
  revenueType: z.enum(["PRIMARY", "SECONDARY"]),
  rules: z.array(ruleSchema).min(1).max(40),
});

export async function GET() {
  try {
    await requireAuth({ check: canAccessBonus });
    const rules = await prisma.bonusAllocationRule.findMany({
      where: { isActive: true },
      orderBy: [{ revenueType: "asc" }, { sortOrder: "asc" }],
    });
    return NextResponse.json({
      primary: rules.filter((r) => r.revenueType === "PRIMARY"),
      secondary: rules.filter((r) => r.revenueType === "SECONDARY"),
    });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PUT(request: Request) {
  try {
    const { user } = await requireAuth({ check: canEditBonusConfig });
    const parsed = putSchema.parse(await request.json());

    const sumPct = round2(parsed.rules.reduce((s, r) => s + r.ratePct, 0));
    if (Math.abs(sumPct - 100) > 0.01) {
      throw new ApiError(`Tổng tỷ lệ phân bổ phải bằng đúng 100% (hiện tại: ${sumPct}%).`, 400);
    }

    const codes = new Set<string>();
    for (const r of parsed.rules) {
      const c = r.code.toUpperCase();
      if (codes.has(c)) throw new ApiError(`Mã vai trò "${c}" bị trùng lặp.`, 400);
      codes.add(c);
    }

    await prisma.$transaction(async (tx) => {
      await tx.bonusAllocationRule.updateMany({
        where: { revenueType: parsed.revenueType, code: { notIn: Array.from(codes) } },
        data: { isActive: false },
      });

      for (const r of parsed.rules) {
        const code = r.code.toUpperCase();
        await tx.bonusAllocationRule.upsert({
          where: { revenueType_code: { revenueType: parsed.revenueType, code } },
          update: {
            block: r.block,
            label: r.label,
            rate: round2(r.ratePct * 100) / 10000,
            splitMode: r.splitMode,
            positionCode: r.positionCode || null,
            sortOrder: r.sortOrder,
            isActive: true,
          },
          create: {
            revenueType: parsed.revenueType,
            code,
            block: r.block,
            label: r.label,
            rate: round2(r.ratePct * 100) / 10000,
            splitMode: r.splitMode,
            positionCode: r.positionCode || null,
            sortOrder: r.sortOrder,
            isActive: true,
          },
        });
      }

      await writeAuditLog(tx, {
        actorId: user.id,
        action: "UPDATE",
        entityType: "BonusAllocationRule",
        entityId: parsed.revenueType,
        after: { revenueType: parsed.revenueType, count: parsed.rules.length, sumPct },
        ipAddress: getClientIp(request.headers),
      });
    });

    const rules = await prisma.bonusAllocationRule.findMany({
      where: { revenueType: parsed.revenueType, isActive: true },
      orderBy: { sortOrder: "asc" },
    });
    return NextResponse.json({ rules });
  } catch (err) {
    return handleApiError(err);
  }
}
