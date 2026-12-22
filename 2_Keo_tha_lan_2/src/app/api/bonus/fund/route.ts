import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { handleApiError, requireAuth } from "@/lib/auth";
import { canAccessBonus } from "@/lib/rbac";
import { writeAuditLog } from "@/lib/audit";
import { getClientIp, getCurrentPeriod, toNumber } from "@/lib/utils";

export const dynamic = "force-dynamic";

const createSchema = z.object({
  periodYear: z.number().int().min(2020).max(2100),
  periodMonth: z.number().int().min(1).max(12).nullable().optional(),
  entryType: z.enum(["MANUAL_IN", "EXPENSE_OUT"]),
  amount: z.number().positive("Số tiền phải lớn hơn 0."),
  description: z.string().trim().min(3, "Vui lòng nhập nội dung chi/thu.").max(500),
});

export async function GET(request: Request) {
  try {
    await requireAuth({ check: canAccessBonus });
    const { searchParams } = new URL(request.url);
    const yearParam = searchParams.get("year");
    const year = yearParam ? Number(yearParam) : getCurrentPeriod().year;

    const entries = await prisma.yearEndFundLedger.findMany({
      where: { deletedAt: null, ...(yearParam !== "ALL" ? { periodYear: year } : {}) },
      include: { createdBy: { select: { fullName: true, employeeCode: true } } },
      orderBy: [{ periodYear: "asc" }, { periodMonth: "asc" }, { createdAt: "asc" }],
    });

    let balance = 0;
    let totalIn = 0;
    let totalOut = 0;
    const rows = entries.map((e) => {
      const amt = toNumber(e.amount);
      balance += amt;
      if (amt >= 0) totalIn += amt;
      else totalOut += Math.abs(amt);
      return { ...e, amount: amt, runningBalance: balance };
    });

    return NextResponse.json({
      year: yearParam === "ALL" ? "ALL" : year,
      totalIn,
      totalOut,
      balance,
      entries: rows.reverse(),
    });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(request: Request) {
  try {
    const { user } = await requireAuth({ check: canAccessBonus });
    const parsed = createSchema.parse(await request.json());
    const signedAmount = parsed.entryType === "EXPENSE_OUT" ? -Math.abs(parsed.amount) : Math.abs(parsed.amount);

    const created = await prisma.$transaction(async (tx) => {
      const row = await tx.yearEndFundLedger.create({
        data: {
          periodYear: parsed.periodYear,
          periodMonth: parsed.periodMonth ?? null,
          entryType: parsed.entryType,
          amount: signedAmount,
          description: parsed.description,
          createdById: user.id,
        },
      });
      await writeAuditLog(tx, {
        actorId: user.id,
        action: "CREATE",
        entityType: "YearEndFundLedger",
        entityId: row.id,
        after: { entryType: parsed.entryType, amount: signedAmount, description: parsed.description },
        ipAddress: getClientIp(request.headers),
      });
      return row;
    });

    return NextResponse.json({ entry: created }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
