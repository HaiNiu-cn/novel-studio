import { NextRequest, NextResponse } from "next/server";
import { ACCESS_COOKIE, API_BASE_URL, REFRESH_COOKIE, authHeaders, getAccessToken } from "@/lib/api";

export async function POST(request: NextRequest) {
  const token = getAccessToken(request);
  let revoked = !token;
  let unavailable = false;
  if (token) {
    try {
      const upstream = await fetch(`${API_BASE_URL}/api/auth/logout`, {
        method: "POST", headers: authHeaders(token), cache: "no-store",
      });
      revoked = upstream.ok || upstream.status === 401;
      unavailable = !revoked;
    } catch {
      unavailable = true;
    }
  }
  const response = NextResponse.json({ success: true, revoked }, { status: unavailable ? 503 : 200 });
  for (const cookie of [ACCESS_COOKIE, REFRESH_COOKIE]) {
    response.cookies.set(cookie, "", {
      httpOnly: true, secure: process.env.NODE_ENV === "production",
      sameSite: "strict", path: "/", maxAge: 0,
    });
  }
  return response;
}
