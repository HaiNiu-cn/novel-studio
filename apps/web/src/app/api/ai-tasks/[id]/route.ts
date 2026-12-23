import { NextRequest, NextResponse } from "next/server";
import { API_BASE_URL, authHeaders, getAccessToken } from "@/lib/api";

type Context = { params: Promise<{ id: string }> };

export async function GET(request: NextRequest, context: Context) {
  const token = getAccessToken(request);
  if (!token) return NextResponse.json({ message: "请先登录" }, { status: 401 });
  const { id } = await context.params;
  const upstream = await fetch(`${API_BASE_URL}/api/ai-tasks/${encodeURIComponent(id)}`, { headers: authHeaders(token), cache: "no-store" });
  return NextResponse.json(await upstream.json(), { status: upstream.status });
}
