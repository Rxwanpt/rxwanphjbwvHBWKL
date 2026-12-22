import crypto from "crypto";
import { NextResponse } from "next/server";
import ExcelJS from "exceljs";
import type { RbacRole } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import {
  ApiError,
  generateRandomPassword,
  handleApiError,
  hashPassword,
  requireAuth,
} from "@/lib/auth";
import { canManageEmployees, isDirectorOrAdmin } from "@/lib/rbac";
import { writeAuditLog } from "@/lib/audit";
import { getClientIp } from "@/lib/utils";

function cellToString(val: unknown): string {
  if (val === null || val === undefined) return "";
  if (val instanceof Date) return val.toISOString().slice(0, 10);
  if (typeof val === "object" && "text" in (val as Record<string, unknown>)) {
    return String((val as Record<string, unknown>).text ?? "").trim();
  }
  if (typeof val === "object" && "result" in (val as Record<string, unknown>)) {
    return String((val as Record<string, unknown>).result ?? "").trim();
  }
  return String(val).trim();
}

export async function POST(request: Request) {
  try {
    const { user: actor } = await requireAuth({ check: canManageEmployees });
    const formData = await request.formData();
    const file = formData.get("file");
    if (!(file instanceof File)) {
      throw new ApiError("Vui lòng chọn file Excel (.xlsx) hoặc CSV (.csv).", 400);
    }
    if (file.size > 5 * 1024 * 1024) {
      throw new ApiError("File quá lớn (tối đa 5 MB).", 400);
    }

    const arrayBuffer = await file.arrayBuffer();
    const wb = new ExcelJS.Workbook();
    const filename = file.name.toLowerCase();
    const rows: string[][] = [];

    if (filename.endsWith(".csv")) {
      const text = new TextDecoder("utf-8").decode(arrayBuffer).replace(/^\uFEFF/, "");
      for (const line of text.split(/\r?\n/)) {
        if (!line.trim()) continue;
        // Simple CSV line splitter supporting quoted fields
        const cols: string[] = [];
        let cur = "";
        let inQuotes = false;
        for (let i = 0; i < line.length; i++) {
          const ch = line[i]!;
          if (ch === '"') {
            if (inQuotes && line[i + 1] === '"') {
              cur += '"';
              i++;
            } else {
              inQuotes = !inQuotes;
            }
          } else if ((ch === "," || ch === ";") && !inQuotes) {
            cols.push(cur.trim());
            cur = "";
          } else {
            cur += ch;
          }
        }
        cols.push(cur.trim());
        rows.push(cols);
      }
    } else if (filename.endsWith(".xlsx")) {
      await wb.xlsx.load(arrayBuffer);
      const ws = wb.worksheets[0];
      if (!ws) throw new ApiError("File Excel không có sheet dữ liệu.", 400);
      ws.eachRow((row) => {
        const vals: string[] = [];
        for (let c = 1; c <= 10; c++) {
          vals.push(cellToString(row.getCell(c).value));
        }
        if (vals.some((v) => v.length > 0)) rows.push(vals);
      });
    } else {
      throw new ApiError("Chỉ hỗ trợ định dạng .xlsx hoặc .csv.", 400);
    }

    if (rows.length <= 1) {
      throw new ApiError("File không có dòng dữ liệu nào ngoài dòng tiêu đề.", 400);
    }

    const positions = await prisma.position.findMany();
    const posMap = new Map(positions.map((p) => [p.code.toUpperCase(), p]));
    const existingUsers = await prisma.user.findMany({
      select: { employeeCode: true, phone: true, email: true, deletedAt: true },
    });
    const usedCodes = new Set(existingUsers.map((u) => u.employeeCode.toUpperCase()));
    const usedPhones = new Set(existingUsers.map((u) => u.phone).filter((x): x is string => Boolean(x)));
    const usedEmails = new Set(existingUsers.map((u) => u.email?.toLowerCase()).filter((x): x is string => Boolean(x)));

    const created: Array<{
      fullName: string;
      phone: string | null;
      email: string | null;
      positionCode: string | null;
      temporaryPassword: string;
    }> = [];
    const errors: Array<{ row: number; fullName: string; reason: string }> = [];

    const headerFirst = (rows[0]?.[0] ?? "").toLowerCase();
    const isLegacyCodeFormat = headerFirst.includes("mã");
    const hasSttCol = headerFirst.includes("stt") || headerFirst === "#";
    const headerRow = rows[0] ?? [];
    const hasPasswordCol = headerRow.some((h) => h.toLowerCase().includes("mật khẩu"));

    const nextUniqueCode = (): string => {
      let c = `NV-${crypto.randomBytes(4).toString("hex").toUpperCase()}`;
      while (usedCodes.has(c)) {
        c = `NV-${crypto.randomBytes(4).toString("hex").toUpperCase()}`;
      }
      return c;
    };

    const toInsert: Array<{
      employeeCode: string;
      fullName: string;
      phone: string | null;
      email: string | null;
      passwordHash: string;
      plainPassword: string;
      role: RbacRole;
      positionCode: string | null;
      block: string | null;
      currentLevel: number | null;
      joinedAt: Date | null;
      lastPromotedAt: Date | null;
      note: string | null;
    }> = [];

    for (let i = 1; i < rows.length; i++) {
      const r = rows[i]!;
      const rowNum = i + 1;
      const legacyCode = isLegacyCodeFormat ? (r[0] ?? "").trim().toUpperCase() : "";
      const off = isLegacyCodeFormat ? 0 : hasSttCol ? 0 : -1;
      const fullName = (r[1 + off] ?? "").trim();
      const phone = (isLegacyCodeFormat ? (r[4] ?? "") : (r[2 + off] ?? "")).replace(/\s+/g, "").trim() || null;
      const email = (isLegacyCodeFormat ? (r[5] ?? "") : (r[3 + off] ?? "")).trim().toLowerCase() || null;
      const posCodeRaw = (isLegacyCodeFormat ? (r[2] ?? "") : (r[4 + off] ?? "")).trim().toUpperCase();
      const levelRaw = (isLegacyCodeFormat ? (r[3] ?? "") : (r[5 + off] ?? "")).trim();
      const joinedRaw = (r[6 + off] ?? "").trim();
      const promotedRaw = (r[7 + off] ?? "").trim();
      const pwRaw = hasPasswordCol ? (r[8 + off] ?? "").trim() : "";
      const note = (hasPasswordCol ? (r[9 + off] ?? "") : (r[8 + off] ?? "")).trim() || null;

      if (!fullName) {
        errors.push({ row: rowNum, fullName: "—", reason: "Thiếu Họ và tên." });
        continue;
      }
      const code = legacyCode && /^[A-Z0-9_-]{2,32}$/.test(legacyCode) && !usedCodes.has(legacyCode)
        ? legacyCode
        : nextUniqueCode();
      if (phone && usedPhones.has(phone)) {
        errors.push({ row: rowNum, fullName, reason: `SĐT ${phone} bị trùng.` });
        continue;
      }
      if (email) {
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
          errors.push({ row: rowNum, fullName, reason: `Email ${email} không hợp lệ.` });
          continue;
        }
        if (usedEmails.has(email)) {
          errors.push({ row: rowNum, fullName, reason: `Email ${email} bị trùng.` });
          continue;
        }
      }

      const pos = posCodeRaw ? posMap.get(posCodeRaw) : undefined;
      if (posCodeRaw && !pos) {
        errors.push({ row: rowNum, fullName, reason: `Mã chức danh "${posCodeRaw}" không có trong danh mục.` });
        continue;
      }

      const role: RbacRole = pos?.defaultRbacRole ?? "STAFF";
      if (!isDirectorOrAdmin(actor.role) && isDirectorOrAdmin(role)) {
        errors.push({ row: rowNum, fullName, reason: "Chỉ Ban Giám đốc / Quản trị được nhập tài khoản cấp quản trị." });
        continue;
      }

      let currentLevel: number | null = role === "TECHNICIAN" ? 1 : null;
      if (levelRaw) {
        const lv = Number(levelRaw);
        if (!Number.isInteger(lv) || lv < 1 || lv > 5) {
          errors.push({ row: rowNum, fullName, reason: "Bậc tay nghề phải là số nguyên 1–5." });
          continue;
        }
        currentLevel = lv;
      }

      const parseDateOpt = (s: string): Date | null => {
        if (!s) return null;
        const d = new Date(s);
        return Number.isNaN(d.getTime()) ? null : d;
      };

      const plainPassword = pwRaw.length >= 8 ? pwRaw : generateRandomPassword(10);
      const passwordHash = await hashPassword(plainPassword);

      usedCodes.add(code);
      if (phone) usedPhones.add(phone);
      if (email) usedEmails.add(email);

      toInsert.push({
        employeeCode: code,
        fullName,
        phone,
        email,
        passwordHash,
        plainPassword,
        role,
        positionCode: pos?.code ?? null,
        block: pos?.block ?? null,
        currentLevel,
        joinedAt: parseDateOpt(joinedRaw),
        lastPromotedAt: parseDateOpt(promotedRaw),
        note,
      });
    }

    if (toInsert.length > 0) {
      await prisma.$transaction(async (tx) => {
        for (const item of toInsert) {
          await tx.user.create({
            data: {
              employeeCode: item.employeeCode,
              fullName: item.fullName,
              phone: item.phone,
              email: item.email,
              passwordHash: item.passwordHash,
              role: item.role,
              positionCode: item.positionCode,
              block: item.block,
              currentLevel: item.currentLevel,
              joinedAt: item.joinedAt,
              lastPromotedAt: item.lastPromotedAt,
              note: item.note,
              status: "ACTIVE",
              mustChangePassword: false,
            },
          });
          created.push({
            fullName: item.fullName,
            phone: item.phone,
            email: item.email,
            positionCode: item.positionCode,
            temporaryPassword: item.plainPassword,
          });
        }
        await writeAuditLog(tx, {
          actorId: actor.id,
          action: "IMPORT",
          entityType: "User",
          entityId: `batch-${created.length}`,
          after: { filename: file.name, importedCount: created.length, errorCount: errors.length },
          ipAddress: getClientIp(request.headers),
        });
      });
    }

    return NextResponse.json({
      importedCount: created.length,
      errorCount: errors.length,
      created,
      errors,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
