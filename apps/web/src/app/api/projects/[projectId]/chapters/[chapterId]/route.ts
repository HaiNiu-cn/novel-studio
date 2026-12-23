import { NextRequest, NextResponse } from "next/server";
import { API_BASE_URL, authHeaders, getAccessToken } from "@/lib/api";

type Context = { params: Promise<{ projectId: string; chapterId: string }> };

export async function GET(request: NextRequest, context: Context) {
  const token = getAccessToken(request);
  if (!token) return NextResponse.json({ message: "请先登录" }, { status: 401 });
  const { projectId, chapterId } = await context.params;
  const upstream = await fetch(`${API_BASE_URL}/api/projects/${encodeURIComponent(projectId)}/chapters/${encodeURIComponent(chapterId)}`, {
    headers: authHeaders(token), cache: "no-store",
  });
  return NextResponse.json(await upstream.json(), { status: upstream.status });
}

export async function PATCH(request: NextRequest, context: Context) {
  const token = getAccessToken(request);
  if (!token) return NextResponse.json({ message: "请先登录" }, { status: 401 });
  const { projectId, chapterId } = await context.params;
  const upstream = await fetch(`${API_BASE_URL}/api/projects/${encodeURIComponent(projectId)}/chapters/${encodeURIComponent(chapterId)}`, {
    method: "PATCH", headers: authHeaders(token), body: JSON.stringify(await request.json()), cache: "no-store",
  });
  return NextResponse.json(await upstream.json(), { status: upstream.status });
}
