import { NextRequest, NextResponse } from "next/server";
import { API_BASE_URL, authHeaders, getAccessToken } from "@/lib/api";

export async function POST(request: NextRequest) {
  const token = getAccessToken(request);
  if (!token) return NextResponse.json({ message: "请先登录" }, { status: 401 });
  const length = Number(request.headers.get("content-length") ?? 0);
  if (length > 10 * 1024 * 1024) return NextResponse.json({ message: "备份文件不能超过 10 MB" }, { status: 413 });
  let payload: unknown;
  try { payload = await request.json(); }
  catch { return NextResponse.json({ message: "备份文件不是有效的 JSON" }, { status: 400 }); }
  const upstream = await fetch(`${API_BASE_URL}/api/projects/archive/import`, {
    method: "POST", headers: { ...authHeaders(token), "Content-Type": "application/json" },
    body: JSON.stringify(payload), cache: "no-store",
  });
  const body = await upstream.text();
  try { return NextResponse.json(JSON.parse(body), { status: upstream.status }); }
  catch { return NextResponse.json({ message: "导入项目备份失败" }, { status: upstream.status }); }
}
