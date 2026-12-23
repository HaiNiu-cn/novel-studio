import { NextRequest, NextResponse } from "next/server";
import { API_BASE_URL, authHeaders, getAccessToken } from "@/lib/api";

type Context = { params: Promise<{ projectId: string }> };

export async function POST(request: NextRequest, context: Context) {
  const token = getAccessToken(request);
  if (!token) return NextResponse.json({ message: "请先登录" }, { status: 401 });
  const { projectId } = await context.params;
  const upstream = await fetch(
    `${API_BASE_URL}/api/projects/${encodeURIComponent(projectId)}/duplicate`,
    { method: "POST", headers: authHeaders(token), cache: "no-store" },
  );
  const body = await upstream.text();
  try {
    return NextResponse.json(body ? JSON.parse(body) : {}, { status: upstream.status, headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ message: upstream.ok ? "复制作品失败" : "请求失败" }, { status: upstream.ok ? 502 : upstream.status });
  }
}
