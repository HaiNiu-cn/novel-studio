import { NextRequest, NextResponse } from "next/server";
import { API_BASE_URL, authHeaders, getAccessToken } from "@/lib/api";

export async function GET(request: NextRequest) {
  const token = getAccessToken(request);
  if (!token) return NextResponse.json({ message: "请先登录" }, { status: 401 });
  const upstream = await fetch(`${API_BASE_URL}/api/projects`, { headers: authHeaders(token), cache: "no-store" });
  return NextResponse.json(await upstream.json(), { status: upstream.status });
}

export async function POST(request: NextRequest) {
  const token = getAccessToken(request);
  if (!token) return NextResponse.json({ message: "请先登录" }, { status: 401 });
  const upstream = await fetch(`${API_BASE_URL}/api/projects`, {
    method: "POST",
    headers: authHeaders(token),
    body: JSON.stringify(await request.json()),
    cache: "no-store",
  });
  return NextResponse.json(await upstream.json(), { status: upstream.status });
}
