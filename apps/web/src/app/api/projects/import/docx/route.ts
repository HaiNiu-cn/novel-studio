import { NextRequest, NextResponse } from "next/server";
import { API_BASE_URL, authHeaders, getAccessToken } from "@/lib/api";

export async function POST(request: NextRequest) {
  const token = getAccessToken(request);
  if (!token) return NextResponse.json({ message: "请先登录" }, { status: 401 });
  const form = await request.formData();
  const file = form.get("file");
  if (!(file instanceof File)) return NextResponse.json({ message: "请选择 DOCX 文件" }, { status: 400 });
  if (file.size > 10 * 1024 * 1024 || !file.name.toLowerCase().endsWith(".docx")) {
    return NextResponse.json({ message: "仅支持不超过 10 MB 的 DOCX 文件" }, { status: 415 });
  }
  const upstreamForm = new FormData();
  upstreamForm.set("file", file, file.name);
  const upstream = await fetch(`${API_BASE_URL}/api/projects/import/docx`, {
    method: "POST", headers: authHeaders(token), body: upstreamForm, cache: "no-store",
  });
  const body = await upstream.text();
  try { return NextResponse.json(JSON.parse(body), { status: upstream.status }); }
  catch { return NextResponse.json({ message: "DOCX 导入失败" }, { status: upstream.status }); }
}
