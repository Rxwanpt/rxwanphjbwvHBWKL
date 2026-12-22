import { NextResponse } from "next/server";
import { ApiError, handleApiError, requireAuth } from "@/lib/auth";
import { canRestoreBackup } from "@/lib/rbac";
import { restoreFromSnapshotId } from "@/lib/backup";
import { getClientIp } from "@/lib/utils";

export const dynamic = "force-dynamic";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { user } = await requireAuth({ check: canRestoreBackup });
    const { id } = await context.params;
    const result = await restoreFromSnapshotId({
      snapshotId: id,
      actorId: user.id,
      ipAddress: getClientIp(request.headers),
    });
    return NextResponse.json({
      ok: true,
      ...result,
      message: "Khôi phục dữ liệu thành công! Hệ thống đã tự động tạo bản dự phòng trạng thái trước đó.",
    });
  } catch (err) {
    if (err instanceof Error && !(err instanceof ApiError)) {
      return NextResponse.json({ error: err.message }, { status: 400 });
    }
    return handleApiError(err);
  }
}
