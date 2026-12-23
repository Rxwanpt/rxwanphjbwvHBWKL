import { NextResponse } from "next/server";
import { getCurrentSession, handleApiError } from "@/lib/auth";

export async function GET() {
  try {
    const session = await getCurrentSession();
    if (!session) {
      return NextResponse.json({ user: null }, { status: 401 });
    }
    return NextResponse.json({ user: session.user });
  } catch (err) {
    return handleApiError(err);
  }
}
