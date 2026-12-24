import { NextRequest, NextResponse } from "next/server";
import { ACCESS_COOKIE, API_BASE_URL, REFRESH_COOKIE } from "@/lib/api";

export async function POST(request: NextRequest) {
  const refreshToken = request.cookies.get(REFRESH_COOKIE)?.value;
  if (!refreshToken) return NextResponse.json({ message: "刷新凭据不存在" }, { status: 401 });
  try {
    const upstream = await fetch(`${API_BASE_URL}/api/auth/refresh`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ refreshToken }),
      cache: "no-store",
    });
    const data = await upstream.json();
    if (!upstream.ok) {
      const response = NextResponse.json(data, { status: upstream.status });
      if (upstream.status === 401) {
        response.cookies.set(ACCESS_COOKIE, "", { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "strict", path: "/", maxAge: 0 });
        response.cookies.set(REFRESH_COOKIE, "", { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "strict", path: "/", maxAge: 0 });
      }
      return response;
    }
    const response = NextResponse.json({ user: data.user, expiresIn: data.expiresIn });
    response.cookies.set(ACCESS_COOKIE, data.accessToken, {
      httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "strict", path: "/", maxAge: 15 * 60,
    });
    response.cookies.set(REFRESH_COOKIE, data.refreshToken, {
      httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "strict", path: "/",
      maxAge: data.refreshExpiresIn ?? 30 * 24 * 60 * 60,
    });
    return response;
  } catch {
    return NextResponse.json({ message: "暂时无法刷新登录会话" }, { status: 503 });
  }
}
