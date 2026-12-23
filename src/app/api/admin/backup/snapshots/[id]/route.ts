import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { ApiError, handleApiError, requireAuth } from "@/lib/auth";

export const dynamic = "force-dynamic";

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    await requireAuth({ roles: ["ADMIN", "DIRECTOR"] });
    const { id } = await context.params;
    const snap = await prisma.backupSnapshot.findUnique({ where: { id } });
    if (!snap || !snap.payloadJson) {
      throw new ApiError("Không tìm thấy nội dung snapshot để tải xuống.", 404);
    }
    return new NextResponse(JSON.stringify(snap.payloadJson, null, 2), {
      status: 200,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": `attachment; filename="${snap.filename}"`,
      },
    });
  } catch (err) {
    return handleApiError(err);
  }
}
