import { NextResponse } from "next/server";
import { clearSessionCookie } from "@/lib/auth";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  await clearSessionCookie();
  return NextResponse.redirect(new URL("/dashboard", request.url));
}
