import { NextResponse } from "next/server";
import { z } from "zod";
import { ApiError, handleApiError, requireAuth } from "@/lib/auth";
import { canRestoreBackup } from "@/lib/rbac";
import { dryRunBackupRestore, executeBackupRestore, verifyBackupPayload } from "@/lib/backup";
import { getClientIp } from "@/lib/utils";

const schema = z.object({
  mode: z.enum(["DRY_RUN", "EXECUTE"]),
  backup: z.unknown(),
  filename: z.string().max(200).optional(),
  confirmText: z.string().optional(),
});

export async function POST(request: Request) {
  try {
    const { user } = await requireAuth({ check: canRestoreBackup });
    const parsed = schema.parse(await request.json());

    const verified = verifyBackupPayload(parsed.backup);
    if (!verified.ok) {
      throw new ApiError(verified.error, 400);
    }

    const preview = await dryRunBackupRestore(verified.payload);

    if (parsed.mode === "DRY_RUN") {
      return NextResponse.json({
        valid: true,
        schemaVersion: verified.payload.schemaVersion,
        exportedAt: verified.payload.exportedAt,
        checksumSha256: verified.payload.checksumSha256,
        preview,
      });
    }

    if ((parsed.confirmText ?? "").trim().toUpperCase() !== "KHOI PHUC") {
      throw new ApiError('Vui lòng gõ chính xác "KHOI PHUC" để xác nhận ghi đè dữ liệu.', 400);
    }

    const result = await executeBackupRestore({
      payload: verified.payload,
      actorId: user.id,
      sourceFilename: parsed.filename,
      ipAddress: getClientIp(request.headers),
    });

    return NextResponse.json({
      ok: true,
      ...result,
      message: "Khôi phục dữ liệu thành công! Bản dự phòng trước đó đã được lưu tự động.",
    });
  } catch (err) {
    return handleApiError(err);
  }
}
