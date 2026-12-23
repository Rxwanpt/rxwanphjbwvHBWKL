import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { handleApiError, requireAuth } from "@/lib/auth";
import { isDirectorOrAdmin } from "@/lib/rbac";
import { getCompanySetting } from "@/lib/settings";
import { writeAuditLog } from "@/lib/audit";
import { getClientIp } from "@/lib/utils";
import { bonusConfigJsonSchema, kpiConfigJsonSchema, laborConfigJsonSchema } from "@/lib/config-types";

export const dynamic = "force-dynamic";

const updateSchema = z.object({
  name: z.string().trim().min(2).max(200).optional(),
  department: z.string().trim().min(2).max(200).optional(),
  address: z.string().trim().min(2).max(300).optional(),
  website: z.string().trim().max(120).optional(),
  phone: z.string().trim().max(40).optional(),
  kpiConfig: kpiConfigJsonSchema.optional(),
  laborConfig: laborConfigJsonSchema.optional(),
  bonusConfig: bonusConfigJsonSchema.optional(),
});

export async function GET() {
  try {
    await requireAuth();
    const settings = await getCompanySetting();
    return NextResponse.json(settings);
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PATCH(request: Request) {
  try {
    const { user } = await requireAuth({ check: isDirectorOrAdmin });
    const body = await request.json();
    const parsed = updateSchema.parse(body);

    const before = await getCompanySetting();
    await prisma.$transaction(async (tx) => {
      await tx.companySetting.update({
        where: { id: "default" },
        data: {
          ...(parsed.name !== undefined ? { name: parsed.name } : {}),
          ...(parsed.department !== undefined ? { department: parsed.department } : {}),
          ...(parsed.address !== undefined ? { address: parsed.address } : {}),
          ...(parsed.website !== undefined ? { website: parsed.website } : {}),
          ...(parsed.phone !== undefined ? { phone: parsed.phone } : {}),
          ...(parsed.kpiConfig !== undefined ? { kpiConfigJson: parsed.kpiConfig } : {}),
          ...(parsed.laborConfig !== undefined ? { laborConfigJson: parsed.laborConfig } : {}),
          ...(parsed.bonusConfig !== undefined ? { bonusConfigJson: parsed.bonusConfig } : {}),
        },
      });
      await writeAuditLog(tx, {
        actorId: user.id,
        action: "UPDATE",
        entityType: "CompanySetting",
        entityId: "default",
        before,
        after: parsed,
        ipAddress: getClientIp(request.headers),
      });
    });

    const after = await getCompanySetting();
    return NextResponse.json(after);
  } catch (err) {
    return handleApiError(err);
  }
}
