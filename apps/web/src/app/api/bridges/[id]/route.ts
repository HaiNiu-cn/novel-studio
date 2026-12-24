import { NextRequest, NextResponse } from "next/server";
import { API_BASE_URL, authHeaders, getAccessToken } from "@/lib/api";

type Context = { params: Promise<{ id: string }> };

export async function DELETE(request: NextRequest, context: Context) {
  const token = getAccessToken(request);
  if (!token) return NextResponse.json({ message: "请先登录" }, { status: 401 });
  const { id } = await context.params;
  const upstream = await fetch(`${API_BASE_URL}/api/bridges/${encodeURIComponent(id)}`, {
    method: "DELETE", headers: authHeaders(token), cache: "no-store",
  });
  const body = await upstream.text();
  try { return NextResponse.json(JSON.parse(body), { status: upstream.status }); }
  catch { return NextResponse.json({ message: "撤销 Bridge 失败" }, { status: upstream.status }); }
}
