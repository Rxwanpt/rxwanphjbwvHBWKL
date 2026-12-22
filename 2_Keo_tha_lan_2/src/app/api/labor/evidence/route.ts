import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { ApiError, handleApiError, requireAuth } from "@/lib/auth";
import { matchesEvidenceMagicBytes } from "@/lib/file-magic";

const ALLOWED_MIMES = new Set(["image/jpeg", "image/png", "image/webp", "image/gif", "application/pdf"]);
const MAX_BYTES = 2 * 1024 * 1024;

export async function POST(request: Request) {
  try {
    const { user } = await requireAuth();
    const fd = await request.formData();
    const file = fd.get("file");
    if (!(file instanceof File)) throw new ApiError("Vui lòng chọn ảnh hoặc file PDF chứng từ.", 400);
    if (!ALLOWED_MIMES.has(file.type)) {
      throw new ApiError("Chỉ chấp nhận ảnh (JPG, PNG, WEBP, GIF) hoặc PDF.", 400);
    }
    if (file.size > MAX_BYTES) {
      throw new ApiError("Dung lượng chứng từ tối đa 2 MB.", 400);
    }

    const bytes = new Uint8Array(await file.arrayBuffer());
    if (!matchesEvidenceMagicBytes(file.type, bytes)) {
      throw new ApiError("Nội dung file không khớp định dạng ảnh hoặc PDF hợp lệ.", 400);
    }
    const saved = await prisma.evidenceFile.create({
      data: {
        filename: file.name.slice(0, 180),
        mimeType: file.type,
        sizeBytes: bytes.byteLength,
        data: bytes,
        uploadedById: user.id,
      },
      select: { id: true, filename: true, mimeType: true, sizeBytes: true },
    });

    return NextResponse.json({ file: saved }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
