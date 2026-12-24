import { NextRequest, NextResponse } from "next/server";
import { API_BASE_URL, authHeaders, getAccessToken } from "@/lib/api";

export async function POST(request: NextRequest) {
  const token = getAccessToken(request);
  if (!token) return NextResponse.json({ message: "请先登录" }, { status: 401 });
  const body = await request.json();
  const upstream = await fetch(`${API_BASE_URL}/api/billing/checkout`, {
    method: "POST", headers: { ...authHeaders(token), "Content-Type": "application/json" },
    body: JSON.stringify(body), cache: "no-store",
  });
  const text = await upstream.text();
  try { return NextResponse.json(JSON.parse(text), { status: upstream.status }); }
  catch { return NextResponse.json({ message: "创建支付会话失败" }, { status: upstream.status }); }
}
