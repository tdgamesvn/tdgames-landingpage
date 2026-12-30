import { NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabase-admin";
import { requireHrUser } from "@/lib/hr-session";
import { vnDateKey } from "@/lib/interview-schedule";
import { referrerTotals, unknownRefCodes } from "@/lib/referral-commission";
import { loadHrBonusConfig, loadHrCases, loadJobRuleTable, loadRuleHistory } from "@/lib/hr-bonus-store";
import { loadWorkStates } from "@/lib/platform-work-status";
import { loadAllPayoutViews, loadNeedsManual, loadReferralBasics } from "@/lib/referral-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Tổng quan tab Hoa hồng: khoản, ca thưởng HR, mức theo job + lịch sử đổi mức, người giới thiệu (kèm tổng), mã ref lạ, mặc định công ty, hồ sơ cần xử lý tay. Không có lương. */
export async function GET(req: Request) {
  const auth = await requireHrUser(req, "referrals.view");
  if ("response" in auth) return auth.response;
  const today = vnDateKey(new Date());
  try {
    const db = getSupabaseAdmin();
    const basics = await loadReferralBasics();
    const me = basics.staff.find((u) => u.id === auth.ctx.user.id);
    const actor = { id: auth.ctx.user.id, ref_codes: me?.ref_codes ?? [] };
    const hrBonus = await loadHrBonusConfig();
    const [payouts, cases, jobRules, ruleHistory, manual, refRes, appRes] = await Promise.all([
      loadAllPayoutViews(today, actor, loadWorkStates),
      loadHrCases(hrBonus),
      loadJobRuleTable(),
      loadRuleHistory(),
      loadNeedsManual(),
      db.from("referrers").select("id, phone, email, bank_info, note"),
      db.from("applications").select("referred_by").not("referred_by", "is", null),
    ]);
    if (refRes.error) throw new Error(refRes.error.message);
    if (appRes.error) throw new Error(appRes.error.message);
    const extra = new Map((refRes.data ?? []).map((r) => [r.id as string, r]));
    const totals = referrerTotals(payouts.filter((p) => p.status !== "cancelled"));
    const referrers = basics.referrers.map((r) => {
      const x = extra.get(r.id);
      return {
        ...r,
        phone: x?.phone ?? "",
        email: x?.email ?? "",
        bank_info: x?.bank_info ?? "",
        note: x?.note ?? "",
        totals: totals.get(r.id) ?? { paid: 0, outstanding: 0 },
      };
    });
    const unknownCodes = unknownRefCodes((appRes.data ?? []).map((a) => a.referred_by as string | null), basics.staff, basics.referrers);
    return NextResponse.json({ today, payouts, referrers, unknownCodes, defaults: basics.defaults, manual, hrBonus, cases, jobRules, ruleHistory });
  } catch (e) {
    console.error("[referrals] GET", e);
    return NextResponse.json({ error: "Không đọc được dữ liệu hoa hồng" }, { status: 500 });
  }
}
