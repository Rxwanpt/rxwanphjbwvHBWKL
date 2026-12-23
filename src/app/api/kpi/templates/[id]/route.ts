import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { ApiError, handleApiError, requireAuth } from "@/lib/auth";
import { canConfigureKpi } from "@/lib/rbac";
import { writeAuditLog } from "@/lib/audit";
import { getClientIp, round2 } from "@/lib/utils";

const indicatorSchema = z.object({
  id: z.string().optional(),
  code: z.string().trim().min(2).max(40),
  order: z.number().int().min(1),
  group: z.string().trim().min(1).max(80),
  name: z.string().trim().min(1).max(200),
  unit: z.string().trim().min(1).max(40),
  weightPct: z.number().min(0).max(100),
  direction: z.enum(["HIGHER_IS_BETTER", "LOWER_IS_BETTER"]),
  unitNote: z.string().max(400).optional().nullable(),
});

const patchSchema = z.object({
  positionName: z.string().trim().min(2).max(160).optional(),
  indicators: z.array(indicatorSchema).min(0).max(50),
});

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { user } = await requireAuth({ check: canConfigureKpi });
    const { id } = await context.params;
    const parsed = patchSchema.parse(await request.json());

    const existing = await prisma.kpiTemplate.findUnique({
      where: { id },
      include: { indicators: { where: { isActive: true } } },
    });
    if (!existing) throw new ApiError("Không tìm thấy bộ KPI.", 404);

    const updated = await prisma.$transaction(async (tx) => {
      if (parsed.positionName) {
        await tx.kpiTemplate.update({ where: { id }, data: { positionName: parsed.positionName } });
      }
      const keepCodes = new Set(parsed.indicators.map((i) => i.code.toUpperCase()));
      // Soft-deactivate removed indicators (never hard delete)
      await tx.kpiIndicator.updateMany({
        where: { templateId: id, code: { notIn: Array.from(keepCodes) } },
        data: { isActive: false },
      });

      for (const ind of parsed.indicators) {
        const code = ind.code.toUpperCase();
        await tx.kpiIndicator.upsert({
          where: { code },
          update: {
            templateId: id,
            order: ind.order,
            group: ind.group,
            name: ind.name,
            unit: ind.unit,
            weightPct: ind.weightPct,
            direction: ind.direction,
            unitNote: ind.unitNote || null,
            isActive: true,
          },
          create: {
            templateId: id,
            code,
            order: ind.order,
            group: ind.group,
            name: ind.name,
            unit: ind.unit,
            weightPct: ind.weightPct,
            direction: ind.direction,
            unitNote: ind.unitNote || null,
            isActive: true,
          },
        });
      }

      const next = await tx.kpiTemplate.findUnique({
        where: { id },
        include: { indicators: { where: { isActive: true }, orderBy: { order: "asc" } } },
      });

      const weightSumPct = round2((next?.indicators ?? []).reduce((s, i) => s + i.weightPct, 0));
      await writeAuditLog(tx, {
        actorId: user.id,
        action: "UPDATE",
        entityType: "KpiTemplate",
        entityId: id,
        before: { code: existing.code, indicatorCount: existing.indicators.length },
        after: { code: existing.code, indicatorCount: next?.indicators.length ?? 0, weightSumPct },
        ipAddress: getClientIp(request.headers),
      });

      return { ...next!, weightSumPct, hasWeightWarning: Math.abs(weightSumPct - 100) > 0.01 };
    });

    return NextResponse.json({ template: updated });
  } catch (err) {
    return handleApiError(err);
  }
}
