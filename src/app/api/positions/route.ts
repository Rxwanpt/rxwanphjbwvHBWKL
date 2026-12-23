import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { handleApiError, requireAuth } from "@/lib/auth";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    await requireAuth();
    const positions = await prisma.position.findMany({ orderBy: { sortOrder: "asc" } });
    return NextResponse.json({ positions });
  } catch (err) {
    return handleApiError(err);
  }
}
