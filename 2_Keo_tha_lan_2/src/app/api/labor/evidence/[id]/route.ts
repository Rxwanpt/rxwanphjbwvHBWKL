import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { ApiError, handleApiError, requireAuth } from "@/lib/auth";
import { isManagerView } from "@/lib/rbac";

export const dynamic = "force-dynamic";

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { user } = await requireAuth();
    const { id } = await context.params;
    const file = await prisma.evidenceFile.findUnique({
      where: { id },
      include: { entry: { include: { evaluation: { select: { userId: true } } } } },
    });
    if (!file) throw new ApiError("Không tìm thấy chứng từ.", 404);
    const ownerId = file.entry?.evaluation.userId ?? file.uploadedById;
    if (ownerId !== user.id && file.uploadedById !== user.id && !isManagerView(user.role)) {
      throw new ApiError("Không có quyền xem chứng từ này.", 403);
    }

    return new NextResponse(new Uint8Array(file.data), {
      status: 200,
      headers: {
        "Content-Type": file.mimeType,
        "Content-Disposition": `inline; filename="${encodeURIComponent(file.filename)}"`,
        "Cache-Control": "private, max-age=300",
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "default-src 'none'; sandbox",
      },
    });
  } catch (err) {
    return handleApiError(err);
  }
}
