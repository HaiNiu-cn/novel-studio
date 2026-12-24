import { NextRequest, NextResponse } from "next/server";
import { API_BASE_URL, authHeaders, getAccessToken } from "@/lib/api";

type Context = { params: Promise<{ projectId: string; entityId: string; stateId: string }> };

async function forward(request: NextRequest, context: Context, method: "PATCH" | "DELETE") {
  const token = getAccessToken(request);
  if (!token) return NextResponse.json({ message: "请先登录" }, { status: 401 });
  const { projectId, entityId, stateId } = await context.params;
  const upstream = await fetch(`${API_BASE_URL}/api/projects/${encodeURIComponent(projectId)}/story-bible/${encodeURIComponent(entityId)}/states/${encodeURIComponent(stateId)}`, {
    method, headers: authHeaders(token), body: method === "PATCH" ? JSON.stringify(await request.json()) : undefined, cache: "no-store",
  });
  return NextResponse.json(await upstream.json(), { status: upstream.status });
}

export const PATCH = (request: NextRequest, context: Context) => forward(request, context, "PATCH");
export const DELETE = (request: NextRequest, context: Context) => forward(request, context, "DELETE");
