import { describe, it, expect } from "vitest";
import {
  canAccessBonus,
  canApprovePromotion,
  canEvaluateSkills,
  canLockPeriod,
  canManageEmployees,
  canManageExams,
  canRestoreBackup,
  canViewGovernance,
  getEmployeeEditScope,
} from "./rbac";

describe("RBAC matrix", () => {
  it("restricts bonus access strictly to ADMIN, DIRECTOR, HR_ACCOUNTING", () => {
    expect(canAccessBonus("ADMIN")).toBe(true);
    expect(canAccessBonus("DIRECTOR")).toBe(true);
    expect(canAccessBonus("HR_ACCOUNTING")).toBe(true);
    expect(canAccessBonus("FOREMAN")).toBe(false);
    expect(canAccessBonus("STAFF")).toBe(false);
    expect(canAccessBonus("TECHNICIAN")).toBe(false);
  });

  it("prevents HR_ACCOUNTING from editing technical exam bank", () => {
    expect(canManageExams("ADMIN")).toBe(true);
    expect(canManageExams("DIRECTOR")).toBe(true);
    expect(canManageExams("FOREMAN")).toBe(true);
    expect(canManageExams("HR_ACCOUNTING")).toBe(false);
    expect(canManageExams("TECHNICIAN")).toBe(false);
  });

  it("grants full governance and backup restore to ADMIN and DIRECTOR only", () => {
    expect(canRestoreBackup("ADMIN")).toBe(true);
    expect(canRestoreBackup("DIRECTOR")).toBe(true);
    expect(canRestoreBackup("HR_ACCOUNTING")).toBe(false);
    expect(canRestoreBackup("FOREMAN")).toBe(false);
    expect(canLockPeriod("DIRECTOR")).toBe(true);
    expect(canLockPeriod("FOREMAN")).toBe(false);
    expect(canApprovePromotion("DIRECTOR")).toBe(true);
    expect(canApprovePromotion("FOREMAN")).toBe(false);
    expect(canViewGovernance("DIRECTOR")).toBe(true);
    expect(canViewGovernance("HR_ACCOUNTING")).toBe(false);
  });

  it("grants employee management to ADMIN/DIRECTOR/HR and skill evaluation to ADMIN/DIRECTOR/FOREMAN", () => {
    expect(canManageEmployees("ADMIN")).toBe(true);
    expect(canManageEmployees("DIRECTOR")).toBe(true);
    expect(canManageEmployees("HR_ACCOUNTING")).toBe(true);
    expect(canManageEmployees("FOREMAN")).toBe(false);
    expect(canEvaluateSkills("FOREMAN")).toBe(true);
    expect(canEvaluateSkills("HR_ACCOUNTING")).toBe(false);
    expect(canEvaluateSkills("TECHNICIAN")).toBe(false);
  });

  it("grants FULL edit to ADMIN/DIRECTOR (including self) and SELF_ONLY to non-manager users on own profile", () => {
    expect(getEmployeeEditScope({ id: "u1", role: "ADMIN" }, { id: "u1", role: "ADMIN" })).toBe("FULL");
    expect(getEmployeeEditScope({ id: "u3", role: "DIRECTOR" }, { id: "u3", role: "DIRECTOR" })).toBe("FULL");
    expect(getEmployeeEditScope({ id: "u3", role: "DIRECTOR" }, { id: "u1", role: "ADMIN" })).toBe("FULL");
    expect(getEmployeeEditScope({ id: "u2", role: "HR_ACCOUNTING" }, { id: "u2", role: "HR_ACCOUNTING" })).toBe("FULL");
    expect(getEmployeeEditScope({ id: "u2", role: "HR_ACCOUNTING" }, { id: "u1", role: "ADMIN" })).toBe("NONE");
    expect(getEmployeeEditScope({ id: "u4", role: "TECHNICIAN" }, { id: "u4", role: "TECHNICIAN" })).toBe("SELF_ONLY");
    expect(getEmployeeEditScope({ id: "u4", role: "TECHNICIAN" }, { id: "u5", role: "STAFF" })).toBe("NONE");
    expect(getEmployeeEditScope({ id: "u6", role: "FOREMAN" }, { id: "u4", role: "TECHNICIAN" })).toBe("NONE");
  });
});
