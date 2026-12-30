import { NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabase-admin";
import { requireCronOrHr } from "@/lib/hr-session";
import { vnDateKey } from "@/lib/interview-schedule";
import { notifyReferralPayouts } from "@/lib/hr-notify";
import type { AmountIssue, PayoutKind } from "@/lib/referral-commission";
import { isHrBeneficiary, isLeftUnconfirmed } from "@/lib/hr-bonus";
import { loadHrBonusConfig, loadHrCases, markCasesNotified } from "@/lib/hr-bonus-store";
import { loadWorkStates } from "@/lib/platform-work-status";
import { loadReferralBasics } from "@/lib/referral-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Row = {
  id: string; application_id: string; amount_issue: AmountIssue | null; applications: unknown;
  beneficiary_kind: PayoutKind | null; hr_user_id: string | null; referrer_id: string | null;
};

function toNotifyRows(rows: Row[]) {
  return rows.map((r) => {
    const a = (Array.isArray(r.applications) ? r.applications[0] : r.applications) as
      | { full_name?: string; assignee_user_id?: string | null } | null | undefined;
    return {
      application_id: r.application_id,
      candidate_name: String(a?.full_name ?? "Ứng viên"),
      assignee_user_id: a?.assignee_user_id ?? null,
      amount_issue: r.amount_issue,
    };
  });
}

/** Người đã nghỉ trên Platform mà hồ sơ chưa có ngày nghỉ, còn khoản chưa trả → nhắc HR nhập (1 lần/hồ sơ). */
async function remindLeft(): Promise<number> {
  const db = getSupabaseAdmin();
  const { data, error } = await db
    .from("referral_payouts")
    .select("application_id, applications(full_name, assignee_user_id)")
    .in("status", ["upcoming", "due", "approved"]);
  if (error) throw new Error(error.message);
  const byApp = new Map((data ?? []).map((r) => [r.application_id as string, r as unknown as Row]));
  if (!byApp.size) return 0;
  const [work, pl] = await Promise.all([
    loadWorkStates([...byApp.keys()]),
    db.from("referral_placements").select("application_id, left_date, left_alerted_at").in("application_id", [...byApp.keys()]),
  ]);
  if (pl.error) throw new Error(pl.error.message);
  const placement = new Map((pl.data ?? []).map((x) => [x.application_id as string, x]));
  const rows = [...byApp.values()].filter((r) => {
    const p = placement.get(r.application_id);
    return !p?.left_alerted_at && isLeftUnconfirmed(work.get(r.application_id), (p?.left_date as string | null) ?? null);
  });
  if (!rows.length || !(await notifyReferralPayouts("left", toNotifyRows(rows)))) return 0;
  const at = new Date().toISOString();
  const { error: upErr } = await db
    .from("referral_placements")
    .upsert(rows.map((r) => ({ application_id: r.application_id, left_alerted_at: at })), { onConflict: "application_id" });
  if (upErr) throw new Error(upErr.message);
  return rows.length;
}

/** Ca thưởng HR mới đủ điều kiện → nhắc Sếp chốt (1 lần/ca). */
async function remindCases(): Promise<number> {
  const config = await loadHrBonusConfig();
  if (!config.enabled) return 0;
  const fresh = (await loadHrCases(config)).pending.filter((c) => !c.notified);
  if (!fresh.length) return 0;
  const delivered = await notifyReferralPayouts(
    "hr_cases",
    fresh.map((c) => ({ application_id: c.application_id, candidate_name: c.candidate_name, assignee_user_id: null, amount_issue: null })),
  );
  if (!delivered) return 0;
  await markCasesNotified(fresh.map((c) => c.application_id));
  return fresh.length;
}

/**
 * Cron hằng ngày: upcoming → due khi đến hạn; nhắc 1 lần/khoản cho due (khoản của HR → nhắc Sếp) và approved;
 * nhắc ca thưởng HR chờ chốt và người đã nghỉ thiếu ngày nghỉ. Idempotent.
 */
export async function GET(request: Request) {
  const authError = await requireCronOrHr(request);
  if (authError) return authError;
  const supabase = getSupabaseAdmin();
  const today = vnDateKey(new Date());
  try {
    // Chỉ đụng upcoming (không chạm approved/paid/cancelled).
    const moved = await supabase
      .from("referral_payouts")
      .update({ status: "due" })
      .eq("status", "upcoming")
      .not("due_date", "is", null)
      .lte("due_date", today)
      .select("id");
    if (moved.error) throw new Error(moved.error.message);

    const out = { today, movedToDue: moved.data?.length ?? 0, notifiedDue: 0, notifiedHrDue: 0, notifiedApproved: 0, notifiedCases: 0, notifiedLeft: 0 };
    const { staff, referrers } = await loadReferralBasics();
    const isHr = (r: Row) => isHrBeneficiary(r, referrers.find((x) => x.id === r.referrer_id)?.hr_user_id ?? null, staff);
    for (const [status, col, event, counter] of [
      ["due", "due_notified_at", "due", "notifiedDue"],
      ["due", "due_notified_at", "hr_due", "notifiedHrDue"],
      ["approved", "approved_notified_at", "approved", "notifiedApproved"],
    ] as const) {
      const { data, error } = await supabase
        .from("referral_payouts")
        .select("id, application_id, amount_issue, beneficiary_kind, hr_user_id, referrer_id, applications(full_name, assignee_user_id)")
        .eq("status", status)
        .is(col, null);
      if (error) throw new Error(error.message);
      const rows = ((data ?? []) as Row[]).filter((r) => event === "approved" || isHr(r) === (event === "hr_due"));
      if (!rows.length) continue;
      const delivered = await notifyReferralPayouts(event, toNotifyRows(rows));
      if (!delivered) continue; // chưa gửi được kênh nào → để ngày mai thử lại
      const { error: upErr } = await supabase
        .from("referral_payouts")
        .update({ [col]: new Date().toISOString() })
        .in("id", rows.map((r) => r.id))
        .eq("status", status);
      if (upErr) throw new Error(upErr.message);
      out[counter] = rows.length;
    }
    out.notifiedLeft = await remindLeft();
    out.notifiedCases = await remindCases();
    return NextResponse.json(out);
  } catch (e) {
    console.error("[referrals] cron", e);
    return NextResponse.json({ error: "Cron hoa hồng lỗi" }, { status: 500 });
  }
}
