import type { Prisma, PrismaClient } from "@prisma/client";
import { Prisma as PrismaRuntime } from "@prisma/client";

type DbClient = PrismaClient | Prisma.TransactionClient;

const REDACTED_KEYS = new Set(["passwordHash", "tokenHash", "password", "currentPassword", "newPassword", "data"]);

export class PeriodLockedError extends Error {
  year: number;
  month: number;
  constructor(year: number, month: number) {
    super(
      `Kỳ đánh giá tháng ${String(month).padStart(2, "0")}/${year} đã được chốt khóa (LOCKED). Liên hệ Admin/Giám đốc để mở khóa tạm thời kèm lý do nếu cần chỉnh sửa.`
    );
    this.name = "PeriodLockedError";
    this.year = year;
    this.month = month;
  }
}

export function sanitizeForAudit(value: unknown): Prisma.InputJsonValue | typeof PrismaRuntime.JsonNull {
  if (value === null || value === undefined) return PrismaRuntime.JsonNull;
  const cleaned = JSON.parse(
    JSON.stringify(value, (key, val) => {
      if (REDACTED_KEYS.has(key)) return "[REDACTED]";
      if (typeof val === "bigint") return val.toString();
      if (val && typeof val === "object" && val.type === "Buffer" && Array.isArray(val.data)) {
        return `[Binary ${val.data.length} bytes]`;
      }
      return val;
    })
  );
  return cleaned === null ? PrismaRuntime.JsonNull : (cleaned as Prisma.InputJsonValue);
}

export interface AuditLogInput {
  actorId?: string | null;
  action: string;
  entityType: string;
  entityId: string;
  before?: unknown;
  after?: unknown;
  reason?: string | null;
  ipAddress?: string | null;
}

export async function writeAuditLog(db: DbClient, input: AuditLogInput) {
  return db.auditLog.create({
    data: {
      actorId: input.actorId ?? null,
      action: input.action,
      entityType: input.entityType,
      entityId: input.entityId,
      beforeJson: input.before !== undefined ? sanitizeForAudit(input.before) : undefined,
      afterJson: input.after !== undefined ? sanitizeForAudit(input.after) : undefined,
      reason: input.reason ?? null,
      ipAddress: input.ipAddress ?? null,
    },
  });
}

export async function assertPeriodOpen(db: DbClient, year: number, month: number): Promise<void> {
  const period = await db.evaluationPeriod.findUnique({
    where: { year_month: { year, month } },
    select: { status: true },
  });
  if (period?.status === "LOCKED") {
    throw new PeriodLockedError(year, month);
  }
}

export async function isPeriodLocked(db: DbClient, year: number, month: number): Promise<boolean> {
  const period = await db.evaluationPeriod.findUnique({
    where: { year_month: { year, month } },
    select: { status: true },
  });
  return period?.status === "LOCKED";
}
