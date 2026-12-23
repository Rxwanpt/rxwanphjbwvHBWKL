import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { handleApiError, requireAuth } from "@/lib/auth";
import { getCompanySetting } from "@/lib/settings";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    await requireAuth();
    const [items, settings] = await Promise.all([
      prisma.laborRegulationItem.findMany({ orderBy: { order: "asc" } }),
      getCompanySetting(),
    ]);
    return NextResponse.json({ items, config: settings.laborConfig });
  } catch (err) {
    return handleApiError(err);
  }
}
