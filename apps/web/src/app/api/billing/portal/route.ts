import { NextRequest, NextResponse } from "next/server";
import { API_BASE_URL, authHeaders, getAccessToken } from "@/lib/api";

export async function POST(request: NextRequest) {
  const token = getAccessToken(request);
  if (!token) return NextResponse.json({ message: "请先登录" }, { status: 401 });
  const upstream = await fetch(`${API_BASE_URL}/api/billing/portal`, {
    method: "POST", headers: authHeaders(token), cache: "no-store",
  });
  const text = await upstream.text();
  try { return NextResponse.json(JSON.parse(text), { status: upstream.status }); }
  catch { return NextResponse.json({ message: "打开订阅管理失败" }, { status: upstream.status }); }
}
