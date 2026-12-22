import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { handleApiError, requireAuth } from "@/lib/auth";
import { canViewGovernance } from "@/lib/rbac";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    await requireAuth({ check: canViewGovernance });
    const warnings = await prisma.dataWarning.findMany({
      include: {
        resolvedBy: { select: { fullName: true, employeeCode: true } },
      },
      orderBy: [{ resolvedAt: "asc" }, { severity: "desc" }, { code: "asc" }],
    });
    return NextResponse.json({ warnings });
  } catch (err) {
    return handleApiError(err);
  }
}
