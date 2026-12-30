import { NextResponse } from "next/server";
import { requireBoss } from "@/lib/hr-session";
import { parseHrBonusConfig } from "@/lib/hr-bonus";
import { loadHrBonusConfig, logRuleChanges, saveHrBonusConfig } from "@/lib/hr-bonus-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** PUT { enabled, levels: { intern, junior_mid, senior }, schedule } — bật/tắt và mức thưởng HR. Chỉ Sếp. Khoản đã chốt không đổi. */
export async function PUT(req: Request) {
  const auth = await requireBoss(req);
  if ("response" in auth) return auth.response;
  const config = parseHrBonusConfig(await req.json().catch(() => null));
  if ("error" in config) return NextResponse.json({ error: config.error }, { status: 400 });
  try {
    const old = await loadHrBonusConfig();
    await saveHrBonusConfig(config);
    await logRuleChanges([{ scope: "hr_bonus", kind: "hr", old, new: config }], { id: auth.ctx.user.id, name: auth.ctx.user.displayName });
    return NextResponse.json({ hrBonus: config });
  } catch (e) {
    console.error("[referrals] hr-bonus PUT", e);
    return NextResponse.json({ error: "Không lưu được mức thưởng HR" }, { status: 500 });
  }
}
