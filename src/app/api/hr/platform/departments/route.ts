import { NextResponse } from "next/server";
import { requireHrUser } from "@/lib/hr-session";
import { platformBridge } from "@/lib/platform-bridge-client";
import { platformErrorResponse } from "@/lib/hr-platform-route";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Danh sách phòng ban Platform (cho form mời). Quyền: boss hoặc onboard.edit. */
export async function GET(request: Request) {
  const auth = await requireHrUser(request, "onboard.view");
  if ("response" in auth) return auth.response;
  const { ctx } = auth;
  if (!(ctx.role === "boss" || ctx.perms.has("onboard.edit"))) {
    return NextResponse.json({ error: "Bạn không có quyền làm việc này" }, { status: 403 });
  }
  const r = await platformBridge("hiring_departments", {});
  if (!r.ok) return platformErrorResponse(r);
  const list: unknown = r.data?.departments;
  const departments = (Array.isArray(list) ? list : [])
    .filter((d): d is { id: string; name: string } => !!d && typeof d.id === "string" && typeof d.name === "string")
    .map((d) => ({ id: d.id, name: d.name }));
  return NextResponse.json({ departments });
}
