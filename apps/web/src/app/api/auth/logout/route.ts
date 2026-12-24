import { NextRequest, NextResponse } from "next/server";
import { ACCESS_COOKIE, API_BASE_URL, REFRESH_COOKIE, authHeaders, getAccessToken } from "@/lib/api";

export async function POST(request: NextRequest) {
  const token = getAccessToken(request);
  let revoked = !token;
  let unavailable = false;

  if (token) {
    try {
      const upstream = await fetch(`${API_BASE_URL}/api/auth/logout`, {
        method: "POST",
        headers: authHeaders(token),
        cache: "no-store",
      });
      // A 401 means the token is already invalid; every other non-2xx
      // response means server-side revocation could not be confirmed.
      revoked = upstream.ok || upstream.status === 401;
      unavailable = !revoked;
    } catch {
      unavailable = true;
    }
  }

  const response = NextResponse.json(
    { success: true, revoked },
    { status: unavailable ? 503 : 200 },
  );
  // Always clear the browser cookie, even if the API is temporarily down.
  response.cookies.set(REFRESH_COOKIE, "", {\n    httpOnly: true,\n    secure: process.env.NODE_ENV === "production",\n    sameSite: "strict",\n    path: "/",\n    maxAge: 0,\n  });\n  response.cookies.set(ACCESS_COOKIE, "", {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict",
    path: "/",
    maxAge: 0,
  });
  return response;
}
