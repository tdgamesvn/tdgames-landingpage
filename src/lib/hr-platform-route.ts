import "server-only";
import { NextResponse } from "next/server";

/**
 * Map lỗi cầu nối Platform → response cho trình duyệt /hr.
 * 400/404/409: câu tiếng Việt cố định do bridge viết (không chứa lương) → giữ nguyên + status.
 * 503 (thiếu env) giữ nguyên; còn lại (401/5xx/timeout) → 502 chung. Không bao giờ kèm body request.
 */
export function platformErrorResponse(r: { error: string; status: number }): NextResponse {
  if (r.status === 400 || r.status === 404 || r.status === 409) {
    return NextResponse.json({ error: r.error }, { status: r.status });
  }
  if (r.status === 503) return NextResponse.json({ error: "Chưa cấu hình kết nối Platform" }, { status: 503 });
  return NextResponse.json({ error: "Không kết nối được Platform — thử lại sau" }, { status: 502 });
}
