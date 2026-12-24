import { NextRequest, NextResponse } from "next/server";
import { API_BASE_URL, authHeaders, getAccessToken } from "@/lib/api";

type Context = { params: Promise<{ projectId: string; entityId: string }> };

async function forward(request: NextRequest, context: Context, method: "GET" | "POST") {
  const token = getAccessToken(request);
  if (!token) return NextResponse.json({ message: "请先登录" }, { status: 401 });
  const { projectId, entityId } = await context.params;
  const upstream = await fetch(`${API_BASE_URL}/api/projects/${encodeURIComponent(projectId)}/story-bible/${encodeURIComponent(entityId)}/states`, {
    method, headers: authHeaders(token), body: method === "POST" ? JSON.stringify(await request.json()) : undefined, cache: "no-store",
  });
  return NextResponse.json(await upstream.json(), { status: upstream.status });
}

export const GET = (request: NextRequest, context: Context) => forward(request, context, "GET");
export const POST = (request: NextRequest, context: Context) => forward(request, context, "POST");
