import crypto from "crypto";
import fs from "fs/promises";
import path from "path";
import { Prisma } from "@prisma/client";
import { prisma } from "./prisma";
import { writeAuditLog } from "./audit";

export const BACKUP_SCHEMA_VERSION = "1.0.0";
export const AUTO_SNAPSHOT_RETENTION_DAYS = 7;
export const AUTO_SNAPSHOT_MAX_COUNT = 60;

// Parent-first topological order for safe insertion; reversed for clearing inside restore transaction.
export const BACKUP_TABLES = [
  { name: "companySetting", pk: "id" },
  { name: "position", pk: "code" },
  { name: "user", pk: "id" },
  { name: "dataWarning", pk: "id" },
  { name: "evaluationPeriod", pk: "id" },
  { name: "examCategory", pk: "code" },
  { name: "examTemplate", pk: "level" },
  { name: "examQuestion", pk: "id" },
  { name: "examSession", pk: "id" },
  { name: "examSessionParticipant", pk: "id" },
  { name: "examAttempt", pk: "id" },
  { name: "examAttemptAnswer", pk: "id" },
  { name: "competencyLevel", pk: "level" },
  { name: "competencyMatrixRow", pk: "order" },
  { name: "practicalRubricCriterion", pk: "order" },
  { name: "skillItem", pk: "id" },
  { name: "userSkillProgress", pk: "id" },
  { name: "practicalAssessmentRound", pk: "id" },
  { name: "practicalEvaluation", pk: "id" },
  { name: "promotionHistory", pk: "id" },
  { name: "kpiTemplate", pk: "id" },
  { name: "kpiIndicator", pk: "id" },
  { name: "kpiSheet", pk: "id" },
  { name: "kpiSheetItem", pk: "id" },
  { name: "laborRegulationItem", pk: "code" },
  { name: "laborEvaluation", pk: "id" },
  { name: "evidenceFile", pk: "id" },
  { name: "laborEvaluationEntry", pk: "id" },
  { name: "bonusAllocationRule", pk: "id" },
  { name: "bonusSheet", pk: "id" },
  { name: "bonusAllocationLine", pk: "id" },
  { name: "yearEndFundLedger", pk: "id" },
  { name: "jobDescription", pk: "id" },
  { name: "jobDescriptionVersion", pk: "id" },
  { name: "jobDescriptionAck", pk: "id" },
] as const;

export type BackupTableName = (typeof BACKUP_TABLES)[number]["name"];

const NULLABLE_JSON_FIELDS = new Set([
  "customQuestionsJson",
  "categoryBreakdownJson",
  "theorySnapshotJson",
  "checklistSnapshotJson",
  "groupScoresJson",
  "suggestedLevelsJson",
  "optionsJson",
  "processStepsJson",
  "beforeJson",
  "afterJson",
]);

export interface BackupPayload {
  schemaVersion: string;
  exportedAt: string;
  app: string;
  recordCounts: Record<string, number>;
  checksumSha256: string;
  data: Record<string, Array<Record<string, unknown>>>;
}

export function computeBackupChecksum(schemaVersion: string, data: Record<string, unknown>): string {
  const canonical = JSON.stringify({ schemaVersion, data });
  return crypto.createHash("sha256").update(canonical).digest("hex");
}

function serializeRow(table: BackupTableName, row: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row)) {
    if (table === "evidenceFile" && k === "data" && (v instanceof Uint8Array || Buffer.isBuffer(v))) {
      out[k] = Buffer.from(v).toString("base64");
    } else if (v instanceof Date) {
      out[k] = v.toISOString();
    } else if (v instanceof Prisma.Decimal) {
      out[k] = v.toString();
    } else {
      out[k] = v;
    }
  }
  return out;
}

function deserializeRow(table: BackupTableName, row: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row)) {
    if (v === undefined) continue;
    if (table === "evidenceFile" && k === "data" && typeof v === "string") {
      out[k] = new Uint8Array(Buffer.from(v, "base64"));
    } else if (v === null && NULLABLE_JSON_FIELDS.has(k)) {
      out[k] = Prisma.DbNull;
    } else {
      out[k] = v;
    }
  }
  return out;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function getDelegate(client: any, table: BackupTableName) {
  return client[table];
}

export async function createFullBackup(): Promise<BackupPayload> {
  const data: Record<string, Array<Record<string, unknown>>> = {};
  const recordCounts: Record<string, number> = {};

  for (const t of BACKUP_TABLES) {
    const rows = (await getDelegate(prisma, t.name).findMany()) as Array<Record<string, unknown>>;
    const serialized = rows.map((r) => serializeRow(t.name, r));
    data[t.name] = serialized;
    recordCounts[t.name] = serialized.length;
  }

  const checksumSha256 = computeBackupChecksum(BACKUP_SCHEMA_VERSION, data);
  return {
    schemaVersion: BACKUP_SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    app: "dongnam-service-workshop",
    recordCounts,
    checksumSha256,
    data,
  };
}

export function verifyBackupPayload(raw: unknown): { ok: true; payload: BackupPayload } | { ok: false; error: string } {
  if (!raw || typeof raw !== "object") {
    return { ok: false, error: "File backup không đúng định dạng JSON object." };
  }
  const obj = raw as Record<string, unknown>;
  if (obj.schemaVersion !== BACKUP_SCHEMA_VERSION) {
    return {
      ok: false,
      error: `Phiên bản schema không tương thích (nhận "${String(obj.schemaVersion)}", yêu cầu "${BACKUP_SCHEMA_VERSION}").`,
    };
  }
  if (!obj.data || typeof obj.data !== "object" || Array.isArray(obj.data)) {
    return { ok: false, error: "Thiếu khối dữ liệu (data) trong file backup." };
  }
  if (typeof obj.checksumSha256 !== "string" || obj.checksumSha256.length !== 64) {
    return { ok: false, error: "Thiếu hoặc sai định dạng checksum SHA-256." };
  }
  const data = obj.data as Record<string, unknown>;
  for (const t of BACKUP_TABLES) {
    if (!Array.isArray(data[t.name])) {
      return { ok: false, error: `File backup thiếu bảng bắt buộc "${t.name}".` };
    }
  }
  const expected = computeBackupChecksum(BACKUP_SCHEMA_VERSION, data);
  if (expected !== obj.checksumSha256) {
    return {
      ok: false,
      error: "Checksum SHA-256 KHÔNG KHỚP! File backup có thể đã bị chỉnh sửa hoặc hư hỏng.",
    };
  }

  return { ok: true, payload: obj as unknown as BackupPayload };
}

export interface DryRunTableDiff {
  table: BackupTableName;
  currentCount: number;
  backupCount: number;
  added: number;
  removed: number;
  retained: number;
}

export async function dryRunBackupRestore(payload: BackupPayload): Promise<{
  diffs: DryRunTableDiff[];
  totals: { current: number; backup: number; added: number; removed: number };
}> {
  const diffs: DryRunTableDiff[] = [];
  let current = 0;
  let backup = 0;
  let added = 0;
  let removed = 0;

  for (const t of BACKUP_TABLES) {
    const curRows = (await getDelegate(prisma, t.name).findMany({ select: { [t.pk]: true } })) as Array<Record<string, unknown>>;
    const bakRows = payload.data[t.name] ?? [];
    const curKeys = new Set(curRows.map((r) => String(r[t.pk])));
    const bakKeys = new Set(bakRows.map((r) => String(r[t.pk])));

    let a = 0;
    let ret = 0;
    for (const k of bakKeys) {
      if (curKeys.has(k)) ret++;
      else a++;
    }
    let rem = 0;
    for (const k of curKeys) {
      if (!bakKeys.has(k)) rem++;
    }

    diffs.push({ table: t.name, currentCount: curRows.length, backupCount: bakRows.length, added: a, removed: rem, retained: ret });
    current += curRows.length;
    backup += bakRows.length;
    added += a;
    removed += rem;
  }

  return { diffs, totals: { current, backup, added, removed } };
}

export async function executeBackupRestore(params: {
  payload: BackupPayload;
  actorId: string;
  sourceFilename?: string;
  ipAddress?: string | null;
}): Promise<{ preRestoreSnapshotId: string; restoredCounts: Record<string, number> }> {
  const { payload, actorId, sourceFilename, ipAddress } = params;

  // 1. Always capture a durable PRE_RESTORE_AUTO snapshot BEFORE starting the restore transaction
  const preBackup = await createFullBackup();
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const snapshot = await prisma.backupSnapshot.create({
    data: {
      filename: `pre-restore-auto-${stamp}.json`,
      schemaVersion: preBackup.schemaVersion,
      checksumSha256: preBackup.checksumSha256,
      recordCountsJson: preBackup.recordCounts,
      type: "PRE_RESTORE_AUTO",
      payloadJson: preBackup as unknown as Prisma.InputJsonValue,
      note: `Tự động sao lưu trước khi khôi phục từ ${sourceFilename ?? "file tải lên"}`,
      createdById: actorId,
    },
  });

  const restoredCounts: Record<string, number> = {};
  const backupUserIds = new Set((payload.data.user ?? []).map((u) => String(u.id)));

  // 2. Single atomic transaction — any error rolls back the entire restore cleanly!
  await prisma.$transaction(
    async (tx) => {
      // Detach AuditLog.actorId for users being replaced (preserve audit history!)
      await tx.auditLog.updateMany({
        where: { actorId: { not: null } },
        data: { actorId: null },
      });
      // Clear ephemeral sessions to avoid FK conflict with user deletion
      await tx.session.deleteMany();

      // Clear managed tables in reverse child-first order
      for (const t of [...BACKUP_TABLES].reverse()) {
        await getDelegate(tx, t.name).deleteMany();
      }

      // Restore managed tables in parent-first order
      for (const t of BACKUP_TABLES) {
        const rows = payload.data[t.name] ?? [];
        if (rows.length > 0) {
          const prepared = rows.map((r) => deserializeRow(t.name, r));
          await getDelegate(tx, t.name).createMany({ data: prepared });
        }
        restoredCounts[t.name] = rows.length;
      }

      await writeAuditLog(tx, {
        actorId: backupUserIds.has(actorId) ? actorId : null,
        action: "BACKUP_RESTORE",
        entityType: "System",
        entityId: snapshot.id,
        after: {
          sourceFilename: sourceFilename ?? "upload",
          checksumSha256: payload.checksumSha256,
          preRestoreSnapshotId: snapshot.id,
          restoredCounts,
        },
        reason: `Khôi phục toàn bộ dữ liệu từ bản sao lưu (SHA-256: ${payload.checksumSha256.slice(0, 12)}...)`,
        ipAddress: ipAddress ?? null,
      });
    },
    { timeout: 60000 }
  );

  // Ensure hidden system actor exists after restore and refresh disk mirror
  const { ensureSystemActor } = await import("./auth");
  await ensureSystemActor();
  await writeLocalDiskBackup(payload);

  return { preRestoreSnapshotId: snapshot.id, restoredCounts };
}

export async function writeLocalDiskBackup(payload: BackupPayload): Promise<boolean> {
  try {
    const baseDir = path.join(process.cwd(), "backups");
    const dailyDir = path.join(baseDir, "daily");
    await fs.mkdir(dailyDir, { recursive: true });

    const serialized = JSON.stringify(payload, null, 2);
    const latestTmp = path.join(baseDir, `.latest-${Date.now()}.tmp`);
    const latestPath = path.join(baseDir, "latest-auto-backup.json");
    await fs.writeFile(latestTmp, serialized, "utf-8");
    await fs.rename(latestTmp, latestPath);

    const dayStamp = new Date().toISOString().slice(0, 10);
    const dailyTmp = path.join(dailyDir, `.daily-${dayStamp}-${Date.now()}.tmp`);
    const dailyPath = path.join(dailyDir, `dongnam-backup-${dayStamp}.json`);
    await fs.writeFile(dailyTmp, serialized, "utf-8");
    await fs.rename(dailyTmp, dailyPath);

    // Prune daily files older than retention window
    const cutoffMs = Date.now() - AUTO_SNAPSHOT_RETENTION_DAYS * 24 * 60 * 60 * 1000;
    const files = await fs.readdir(dailyDir);
    for (const f of files) {
      if (!f.endsWith(".json")) continue;
      const full = path.join(dailyDir, f);
      const st = await fs.stat(full).catch(() => null);
      if (st && st.mtimeMs < cutoffMs) {
        await fs.unlink(full).catch(() => {});
      }
    }
    return true;
  } catch {
    // Gracefully skip on read-only serverless environments (e.g. Vercel)
    return false;
  }
}

export async function pruneAutoSnapshots(): Promise<void> {
  const cutoff = new Date(Date.now() - AUTO_SNAPSHOT_RETENTION_DAYS * 24 * 60 * 60 * 1000);
  await prisma.backupSnapshot.deleteMany({
    where: {
      type: "AUTO_SNAPSHOT",
      createdAt: { lt: cutoff },
    },
  });

  const autoRows = await prisma.backupSnapshot.findMany({
    where: { type: "AUTO_SNAPSHOT" },
    orderBy: { createdAt: "desc" },
    select: { id: true },
    skip: AUTO_SNAPSHOT_MAX_COUNT,
  });
  if (autoRows.length > 0) {
    await prisma.backupSnapshot.deleteMany({
      where: { id: { in: autoRows.map((r) => r.id) } },
    });
  }
}

export async function saveBackupSnapshot(params: {
  type: "AUTO_SNAPSHOT" | "MANUAL_EXPORT";
  label?: string;
  actorId?: string | null;
  force?: boolean;
  ipAddress?: string | null;
}): Promise<{
  created: boolean;
  diskWritten: boolean;
  snapshot: {
    id: string;
    filename: string;
    type: string;
    checksumSha256: string;
    recordCountsJson: unknown;
    note: string | null;
    createdAt: Date;
  };
}> {
  const payload = await createFullBackup();

  if (params.type === "AUTO_SNAPSHOT" && !params.force) {
    const latest = await prisma.backupSnapshot.findFirst({
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        filename: true,
        type: true,
        checksumSha256: true,
        recordCountsJson: true,
        note: true,
        createdAt: true,
      },
    });
    if (latest && latest.checksumSha256 === payload.checksumSha256) {
      let diskWritten = false;
      try {
        await fs.access(path.join(process.cwd(), "backups", "latest-auto-backup.json"));
        diskWritten = true;
      } catch {
        diskWritten = await writeLocalDiskBackup(payload);
      }
      return { created: false, diskWritten, snapshot: latest };
    }
  }

  const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
  const prefix = params.type === "AUTO_SNAPSHOT" ? "auto-backup" : "manual-backup";
  const filename = `${prefix}-${stamp}.json`;
  const note =
    params.label?.trim() ||
    (params.type === "AUTO_SNAPSHOT" ? "Tự động sao lưu" : "Sao lưu thủ công");

  const snapshot = await prisma.backupSnapshot.create({
    data: {
      filename,
      schemaVersion: payload.schemaVersion,
      checksumSha256: payload.checksumSha256,
      recordCountsJson: payload.recordCounts,
      type: params.type,
      payloadJson: payload as unknown as Prisma.InputJsonValue,
      note,
      createdById: params.actorId ?? null,
    },
    select: {
      id: true,
      filename: true,
      type: true,
      checksumSha256: true,
      recordCountsJson: true,
      note: true,
      createdAt: true,
    },
  });

  const diskWritten = await writeLocalDiskBackup(payload);

  if (params.type === "AUTO_SNAPSHOT") {
    await pruneAutoSnapshots();
  } else if (params.actorId) {
    await writeAuditLog(prisma, {
      actorId: params.actorId,
      action: "BACKUP_SNAPSHOT",
      entityType: "System",
      entityId: snapshot.id,
      after: { filename, checksumSha256: payload.checksumSha256, note },
      ipAddress: params.ipAddress ?? null,
    });
  }

  return { created: true, diskWritten, snapshot };
}

export async function restoreFromSnapshotId(params: {
  snapshotId: string;
  actorId: string;
  ipAddress?: string | null;
}): Promise<{ preRestoreSnapshotId: string; restoredCounts: Record<string, number>; snapshotNote: string | null }> {
  const snap = await prisma.backupSnapshot.findUnique({
    where: { id: params.snapshotId },
  });
  if (!snap || !snap.payloadJson) {
    throw new Error("Bản sao lưu này không có dữ liệu nội dung để khôi phục.");
  }
  const verified = verifyBackupPayload(snap.payloadJson);
  if (!verified.ok) {
    throw new Error(verified.error);
  }
  const result = await executeBackupRestore({
    payload: verified.payload,
    actorId: params.actorId,
    sourceFilename: snap.filename,
    ipAddress: params.ipAddress,
  });
  return { ...result, snapshotNote: snap.note };
}
