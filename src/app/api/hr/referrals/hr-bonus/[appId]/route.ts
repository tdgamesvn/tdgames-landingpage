import { NextResponse } from "next/server";
import { requireBoss } from "@/lib/hr-session";
import { parseHrBonusAction } from "@/lib/hr-bonus";
import { decideHrBonus } from "@/lib/hr-bonus-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** POST { action: "bonus", level } | { action: "none", reason } | { action: "reset" } — chốt / bỏ chốt 1 ca. Chỉ Sếp. */
export async function POST(req: Request, { params }: { params: Promise<{ appId: string }> }) {
  const auth = await requireBoss(req);
  if ("response" in auth) return auth.response;
  const { appId } = await params;
  if (!UUID_RE.test(appId)) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const action = parseHrBonusAction(await req.json().catch(() => null));
  if ("error" in action) return NextResponse.json({ error: action.error }, { status: 400 });
  try {
    const denied = await decideHrBonus(appId, action, { name: auth.ctx.user.displayName });
    if (denied) return NextResponse.json({ error: denied.error }, { status: denied.status });
    return NextResponse.json({ ok: true });
  } catch (e) {
    console.error("[referrals] hr-bonus POST", appId, e);
    return NextResponse.json({ error: "Không chốt được ca này" }, { status: 500 });
  }
}
