import type { NextRequest } from "next/server";

export const API_BASE_URL = process.env.API_INTERNAL_URL ?? "http://localhost:4000";
export const ACCESS_COOKIE = "novel_studio_access";
export const REFRESH_COOKIE = "novel_studio_refresh";

export function getAccessToken(request: NextRequest) {
  return request.cookies.get(ACCESS_COOKIE)?.value;
}

export function authHeaders(token: string) {
  return { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };
}
