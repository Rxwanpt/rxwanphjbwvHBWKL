import { NextResponse } from "next/server";
import { ApiError, handleApiError, requireAuth } from "@/lib/auth";
import { canManageExams } from "@/lib/rbac";
import { parseExamFile, suggestExamTitleFromFilename } from "@/lib/exam-file-parser";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    await requireAuth({ check: canManageExams });
    const formData = await request.formData();
    const file = formData.get("file");
    if (!(file instanceof File)) {
      throw new ApiError("Vui lòng chọn tệp đề thi (.docx, .xlsx, .csv hoặc .txt).", 400);
    }
    if (file.size === 0) {
      throw new ApiError("Tệp đề thi đang trống.", 400);
    }
    if (file.size > 10 * 1024 * 1024) {
      throw new ApiError("Tệp quá lớn (tối đa 10 MB).", 400);
    }

    const buf = await file.arrayBuffer();
    const result = await parseExamFile(file.name, buf);

    return NextResponse.json({
      filename: file.name,
      format: result.format,
      suggestedTitle: suggestExamTitleFromFilename(file.name),
      questions: result.questions,
      warnings: result.warnings,
    });
  } catch (err) {
    if (err instanceof Error && !(err instanceof ApiError)) {
      return NextResponse.json({ error: err.message }, { status: 400 });
    }
    return handleApiError(err);
  }
}
