import type { RbacRole } from "@prisma/client";

export const ALL_ROLES: RbacRole[] = [
  "ADMIN",
  "DIRECTOR",
  "HR_ACCOUNTING",
  "FOREMAN",
  "STAFF",
  "TECHNICIAN",
];

export const ASSIGNABLE_ROLES: RbacRole[] = [
  "DIRECTOR",
  "HR_ACCOUNTING",
  "FOREMAN",
  "STAFF",
  "TECHNICIAN",
];

export const ROLE_LABELS: Record<RbacRole, string> = {
  ADMIN: "Quản trị hệ thống",
  DIRECTOR: "Ban Giám đốc",
  HR_ACCOUNTING: "TCHC / Kế toán",
  FOREMAN: "Quản đốc / P.P Dịch vụ",
  STAFF: "Nhân viên dịch vụ",
  TECHNICIAN: "Kỹ thuật viên",
};

export const ROLE_BADGE_CLASSES: Record<RbacRole, string> = {
  ADMIN: "bg-[#22206E] text-white border-[#22206E]",
  DIRECTOR: "bg-indigo-50/90 text-[#22206E] border-indigo-200/80",
  HR_ACCOUNTING: "bg-teal-50/90 text-teal-800 border-teal-200/80",
  FOREMAN: "bg-slate-100 text-slate-800 border-slate-300/80",
  STAFF: "bg-zinc-50 text-zinc-700 border-zinc-200",
  TECHNICIAN: "bg-slate-50 text-slate-700 border-slate-200",
};

export const BLOCK_LABELS: Record<string, string> = {
  QUAN_LY: "Khối Quản lý",
  KY_THUAT: "Khối Kỹ thuật",
  VAN_PHONG: "Khối Văn phòng",
  QUY_CUOI_NAM: "Quỹ cuối năm",
};

export function isAdmin(role: RbacRole): boolean {
  return role === "ADMIN" || role === "DIRECTOR";
}

export function isDirectorOrAdmin(role: RbacRole): boolean {
  return role === "ADMIN" || role === "DIRECTOR";
}

export function isManagerView(role: RbacRole): boolean {
  return role === "ADMIN" || role === "DIRECTOR" || role === "HR_ACCOUNTING" || role === "FOREMAN";
}

export function canManageEmployees(role: RbacRole): boolean {
  return role === "ADMIN" || role === "DIRECTOR" || role === "HR_ACCOUNTING";
}

export type EmployeeEditScope = "FULL" | "SELF_ONLY" | "NONE";

export function getEmployeeEditScope(
  actor: { id: string; role: RbacRole },
  target: { id: string; role: RbacRole }
): EmployeeEditScope {
  if (isDirectorOrAdmin(actor.role)) {
    return "FULL";
  }
  if (actor.role === "HR_ACCOUNTING" && !isDirectorOrAdmin(target.role)) {
    return "FULL";
  }
  if (actor.id === target.id) {
    return "SELF_ONLY";
  }
  return "NONE";
}

export function canViewAllEmployees(role: RbacRole): boolean {
  return role === "ADMIN" || role === "DIRECTOR" || role === "HR_ACCOUNTING" || role === "FOREMAN";
}

export function canManageExams(role: RbacRole): boolean {
  return role === "ADMIN" || role === "DIRECTOR" || role === "FOREMAN";
}

export function canViewExamsManagement(role: RbacRole): boolean {
  return role === "ADMIN" || role === "DIRECTOR" || role === "FOREMAN";
}

export function canAccessExams(role: RbacRole): boolean {
  return role === "ADMIN" || role === "DIRECTOR" || role === "FOREMAN" || role === "TECHNICIAN";
}

export function canEvaluateSkills(role: RbacRole): boolean {
  return role === "ADMIN" || role === "DIRECTOR" || role === "FOREMAN";
}

export function canApprovePromotion(role: RbacRole): boolean {
  return role === "ADMIN" || role === "DIRECTOR";
}

export function canConfigureKpi(role: RbacRole): boolean {
  return role === "ADMIN" || role === "DIRECTOR";
}

export function canManageKpiSheets(role: RbacRole): boolean {
  return role === "ADMIN" || role === "DIRECTOR" || role === "FOREMAN";
}

export function canViewAllKpi(role: RbacRole): boolean {
  return role === "ADMIN" || role === "DIRECTOR" || role === "HR_ACCOUNTING" || role === "FOREMAN";
}

export function canReviewLaborManager(role: RbacRole): boolean {
  return role === "ADMIN" || role === "DIRECTOR" || role === "FOREMAN";
}

export function canApproveLaborHr(role: RbacRole): boolean {
  return role === "ADMIN" || role === "DIRECTOR" || role === "HR_ACCOUNTING";
}

export function canPublishLabor(role: RbacRole): boolean {
  return role === "ADMIN" || role === "DIRECTOR" || role === "HR_ACCOUNTING";
}

export function canAccessBonus(role: RbacRole): boolean {
  return role === "ADMIN" || role === "DIRECTOR" || role === "HR_ACCOUNTING";
}

export function canEditBonusConfig(role: RbacRole): boolean {
  return role === "ADMIN" || role === "DIRECTOR";
}

export function canLockPeriod(role: RbacRole): boolean {
  return role === "ADMIN" || role === "DIRECTOR";
}

export function canEditJd(role: RbacRole): boolean {
  return role === "ADMIN" || role === "DIRECTOR";
}

export function canViewGovernance(role: RbacRole): boolean {
  return role === "ADMIN" || role === "DIRECTOR";
}

export function canRestoreBackup(role: RbacRole): boolean {
  return role === "ADMIN" || role === "DIRECTOR";
}

export interface NavItem {
  href: string;
  label: string;
  shortLabel?: string;
  icon: string;
  group: "main" | "workshop" | "performance" | "system";
  visible: (role: RbacRole) => boolean;
  mobilePrimary?: boolean;
}

export const NAV_ITEMS: NavItem[] = [
  {
    href: "/dashboard",
    label: "Tổng quan",
    icon: "LayoutDashboard",
    group: "main",
    visible: () => true,
    mobilePrimary: true,
  },
  {
    href: "/employees",
    label: "Nhân sự 360°",
    shortLabel: "Nhân sự",
    icon: "Users",
    group: "main",
    visible: canViewAllEmployees,
  },
  {
    href: "/exams",
    label: "Thi trắc nghiệm",
    shortLabel: "Thi",
    icon: "ClipboardCheck",
    group: "workshop",
    visible: canAccessExams,
    mobilePrimary: true,
  },
  {
    href: "/skills",
    label: "Đánh giá tay nghề",
    shortLabel: "Tay nghề",
    icon: "Award",
    group: "workshop",
    visible: () => true,
  },
  {
    href: "/kpi",
    label: "KPI hàng tháng",
    shortLabel: "KPI",
    icon: "TrendingUp",
    group: "performance",
    visible: () => true,
    mobilePrimary: true,
  },
  {
    href: "/labor",
    label: "Bình xét lao động",
    shortLabel: "Bình xét",
    icon: "Scale",
    group: "performance",
    visible: () => true,
    mobilePrimary: true,
  },
  {
    href: "/bonus",
    label: "Thưởng doanh số",
    shortLabel: "Thưởng",
    icon: "Coins",
    group: "performance",
    visible: canAccessBonus,
  },
  {
    href: "/settings",
    label: "Cài đặt",
    shortLabel: "Cài đặt",
    icon: "Settings",
    group: "system",
    visible: canViewGovernance,
  },
];
