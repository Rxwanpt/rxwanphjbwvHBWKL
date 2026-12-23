import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { ApiError, handleApiError, requireAuth } from "@/lib/auth";
import { canConfigureKpi } from "@/lib/rbac";
import { writeAuditLog } from "@/lib/audit";
import { getClientIp, round2 } from "@/lib/utils";

export const dynamic = "force-dynamic";

const createTemplateSchema = z.object({
  code: z.string().trim().min(2).max(32).regex(/^[A-Za-z0-9_-]+$/),
  positionName: z.string().trim().min(2).max(160),
});

export async function GET() {
  try {
    await requireAuth();
    const templates = await prisma.kpiTemplate.findMany({
      where: { isActive: true },
      orderBy: { code: "asc" },
      include: {
        indicators: {
          where: { isActive: true },
          orderBy: { order: "asc" },
        },
      },
    });

    const formatted = templates.map((t) => {
      const weightSumPct = round2(t.indicators.reduce((s, i) => s + i.weightPct, 0));
      return {
        ...t,
        weightSumPct,
        hasWeightWarning: Math.abs(weightSumPct - 100) > 0.01,
      };
    });

    return NextResponse.json({ templates: formatted });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(request: Request) {
  try {
    const { user } = await requireAuth({ check: canConfigureKpi });
    const parsed = createTemplateSchema.parse(await request.json());
    const code = parsed.code.toUpperCase();

    const exists = await prisma.kpiTemplate.findUnique({ where: { code } });
    if (exists) throw new ApiError(`Bộ KPI mã ${code} đã tồn tại.`, 409);

    const created = await prisma.$transaction(async (tx) => {
      const tpl = await tx.kpiTemplate.create({
        data: { code, positionName: parsed.positionName, isActive: true },
        include: { indicators: true },
      });
      await writeAuditLog(tx, {
        actorId: user.id,
        action: "CREATE",
        entityType: "KpiTemplate",
        entityId: tpl.id,
        after: { code, positionName: parsed.positionName },
        ipAddress: getClientIp(request.headers),
      });
      return tpl;
    });

    return NextResponse.json({ template: created }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
