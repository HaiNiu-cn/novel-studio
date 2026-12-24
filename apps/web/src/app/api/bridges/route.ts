import { NextRequest, NextResponse } from "next/server";
import { API_BASE_URL, authHeaders, getAccessToken } from "@/lib/api";

export async function GET(request: NextRequest) {
  const token = getAccessToken(request);
  if (!token) return NextResponse.json({ message: "请先登录" }, { status: 401 });
  const upstream = await fetch(`${API_BASE_URL}/api/bridges`, { headers: authHeaders(token), cache: "no-store" });
  const body = await upstream.text();
  try { return NextResponse.json(JSON.parse(body), { status: upstream.status }); }
  catch { return NextResponse.json({ message: "加载 Bridge 列表失败" }, { status: upstream.status }); }
}

export async function POST(request: NextRequest) {
  const token = getAccessToken(request);
  if (!token) return NextResponse.json({ message: "请先登录" }, { status: 401 });
  const body = await request.json();
  const upstream = await fetch(`${API_BASE_URL}/api/bridges`, {
    method: "POST", headers: { ...authHeaders(token), "Content-Type": "application/json" },
    body: JSON.stringify(body), cache: "no-store",
  });
  const text = await upstream.text();
  try { return NextResponse.json(JSON.parse(text), { status: upstream.status }); }
  catch { return NextResponse.json({ message: "创建 Bridge 失败" }, { status: upstream.status }); }
}
