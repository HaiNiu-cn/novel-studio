import { NextRequest, NextResponse } from "next/server";
import { API_BASE_URL, authHeaders, getAccessToken } from "@/lib/api";

type Context = { params: Promise<{ projectId: string }> };

export async function GET(request: NextRequest, context: Context) {
  const token = getAccessToken(request);
  if (!token) return NextResponse.json({ message: "请先登录" }, { status: 401 });
  const { projectId } = await context.params;
  const upstream = await fetch(`${API_BASE_URL}/api/projects/${encodeURIComponent(projectId)}/export/docx`, {
    headers: authHeaders(token), cache: "no-store",
  });
  if (!upstream.ok) {
    const body = await upstream.text();
    try { return NextResponse.json(JSON.parse(body), { status: upstream.status }); }
    catch { return NextResponse.json({ message: "DOCX 导出失败" }, { status: upstream.status }); }
  }
  return new NextResponse(await upstream.arrayBuffer(), { status: 200, headers: {
    "Content-Type": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "Content-Disposition": 'attachment; filename="novel-studio-export.docx"',
    "Cache-Control": "no-store",
  } });
}
