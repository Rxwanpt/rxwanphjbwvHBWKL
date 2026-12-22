import { NextResponse } from "next/server";
import { z } from "zod";
import { handleApiError, requireAuth } from "@/lib/auth";
import { canViewGovernance } from "@/lib/rbac";
import { saveBackupSnapshot } from "@/lib/backup";
import { getClientIp } from "@/lib/utils";

export const dynamic = "force-dynamic";

const bodySchema = z.object({
  mode: z.enum(["AUTO", "MANUAL"]).default("AUTO"),
  label: z.string().trim().max(160).optional(),
  force: z.boolean().optional(),
});

export async function POST(request: Request) {
  try {
    const { user } = await requireAuth({ check: canViewGovernance });

    let rawBody: unknown = {};
    try {
      const text = await request.text();
      if (text.trim()) {
        rawBody = JSON.parse(text);
      }
    } catch {
      rawBody = {};
    }

    const parsed = bodySchema.parse(rawBody);
    const isManual = parsed.mode === "MANUAL";

    const result = await saveBackupSnapshot({
      type: isManual ? "MANUAL_EXPORT" : "AUTO_SNAPSHOT",
      label: parsed.label,
      actorId: user.id,
      force: isManual ? true : Boolean(parsed.force),
      ipAddress: getClientIp(request.headers),
    });

    return NextResponse.json({
      ok: true,
      created: result.created,
      diskWritten: result.diskWritten,
      snapshot: result.snapshot,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
