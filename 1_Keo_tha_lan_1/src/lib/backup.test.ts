import { describe, it, expect } from "vitest";
import { BACKUP_SCHEMA_VERSION, BACKUP_TABLES, computeBackupChecksum, verifyBackupPayload } from "./backup";

function makeValidBackup() {
  const data: Record<string, Array<Record<string, unknown>>> = {};
  const recordCounts: Record<string, number> = {};
  for (const t of BACKUP_TABLES) {
    data[t.name] = [];
    recordCounts[t.name] = 0;
  }
  data.user = [{ id: "u1", employeeCode: "NV-001", role: "DIRECTOR", status: "ACTIVE", deletedAt: null }];
  recordCounts.user = 1;
  return {
    schemaVersion: BACKUP_SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    app: "dongnam-service-workshop",
    recordCounts,
    checksumSha256: computeBackupChecksum(BACKUP_SCHEMA_VERSION, data),
    data,
  };
}

describe("Backup SHA-256 verification", () => {
  it("accepts a valid backup with matching checksum", () => {
    const res = verifyBackupPayload(makeValidBackup());
    expect(res.ok).toBe(true);
  });

  it("rejects tampered backup payload", () => {
    const b = makeValidBackup();
    b.data.user![0]!.employeeCode = "HACKED";
    const res = verifyBackupPayload(b);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error).toContain("SHA-256");
  });

  it("rejects backup with wrong schema version", () => {
    const b = { ...makeValidBackup(), schemaVersion: "2.0.0" };
    const res = verifyBackupPayload(b);
    expect(res.ok).toBe(false);
  });

  it("accepts backup with no admin account (direct-access mode)", () => {
    const b = makeValidBackup();
    b.data.user = [{ id: "u2", employeeCode: "NV-002", role: "TECHNICIAN", status: "ACTIVE", deletedAt: null }];
    b.checksumSha256 = computeBackupChecksum(BACKUP_SCHEMA_VERSION, b.data);
    const res = verifyBackupPayload(b);
    expect(res.ok).toBe(true);
  });
});
