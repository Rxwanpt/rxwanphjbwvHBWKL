import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { handleApiError, requireAuth } from "@/lib/auth";
import { canViewGovernance } from "@/lib/rbac";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    await requireAuth({ check: canViewGovernance });
    const { searchParams } = new URL(request.url);
    const action = searchParams.get("action") ?? "";
    const entityType = searchParams.get("entityType") ?? "";
    const q = searchParams.get("q")?.trim() ?? "";
    const page = Math.max(1, Number(searchParams.get("page") ?? "1"));
    const pageSize = 40;

    const where = {
      ...(action && action !== "ALL" ? { action } : {}),
      ...(entityType && entityType !== "ALL" ? { entityType } : {}),
    };

    if (q) {
      const needle = q.toLocaleLowerCase("vi");
      const all = await prisma.auditLog.findMany({
        where,
        include: { actor: { select: { employeeCode: true, fullName: true } } },
        orderBy: { createdAt: "desc" },
        take: 1000,
      });
      const filtered = all.filter((l) => {
        const hay = `${l.entityId ?? ""} ${l.reason ?? ""} ${l.actor?.employeeCode ?? ""} ${l.actor?.fullName ?? ""}`.toLocaleLowerCase("vi");
        return hay.includes(needle);
      });
      const total = filtered.length;
      const logs = filtered.slice((page - 1) * pageSize, page * pageSize);
      return NextResponse.json({ logs, total, page, pageSize, totalPages: Math.ceil(total / pageSize) });
    }

    const [logs, total] = await Promise.all([
      prisma.auditLog.findMany({
        where,
        include: { actor: { select: { employeeCode: true, fullName: true } } },
        orderBy: { createdAt: "desc" },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      prisma.auditLog.count({ where }),
    ]);

    return NextResponse.json({ logs, total, page, pageSize, totalPages: Math.ceil(total / pageSize) });
  } catch (err) {
    return handleApiError(err);
  }
}
