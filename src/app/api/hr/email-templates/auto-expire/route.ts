import { NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabase-admin";
import { requireHrUser } from "@/lib/hr-session";
import { AUTO_EXPIRE_KEY, isAutoExpireEnabled } from "@/lib/hr-expire";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Công tắc tự đóng hồ sơ quá hạn phản hồi (mail "Hết hạn phản hồi"): `{ enabled: boolean }`. Không có dòng = bật. */
export async function GET(req: Request) {
  const auth = await requireHrUser(req, "emails.templates");
  if ("response" in auth) return auth.response;
  const { data, error } = await getSupabaseAdmin().from("app_settings").select("value").eq("key", AUTO_EXPIRE_KEY).maybeSingle();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ enabled: isAutoExpireEnabled(data?.value) });
}

/** PUT { enabled: boolean } — Tắt = ghi "off"; Bật = xoá dòng (mặc định bật). */
export async function PUT(req: Request) {
  const auth = await requireHrUser(req, "emails.templates");
  if ("response" in auth) return auth.response;
  const body = await req.json().catch(() => null);
  if (typeof body?.enabled !== "boolean") return NextResponse.json({ error: "enabled phải là true/false" }, { status: 400 });
  const supabase = getSupabaseAdmin();
  const { error } = body.enabled
    ? await supabase.from("app_settings").delete().eq("key", AUTO_EXPIRE_KEY)
    : await supabase.from("app_settings").upsert({ key: AUTO_EXPIRE_KEY, value: "off", updated_at: new Date().toISOString() }, { onConflict: "key" });
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true, enabled: body.enabled });
}
