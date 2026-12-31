import "server-only";

// HR gửi / rút đề xuất thưởng, Sếp duyệt / từ chối (spec 2026-12-31-hr-bonus-propose-design.md).
// Route phải kiểm quyền trước: gửi / rút cần referrals.manage, duyệt / từ chối chỉ Sếp.

import { checkProposalSteps, type ProposalInput, type ProposalReview } from "./hr-bonus.ts";
import { stepKey } from "./referral-commission.ts";
import { closeProposal, insertProposal, loadPendingProposal, reopenProposal, type ProposalRow } from "./hr-bonus-proposal-store";
import { decideHrBonus, loadDecision, loadHrBonusConfig, loadHrCases, markCasesNotified } from "./hr-bonus-store";
import { notifyProposalReviewed, notifyReferralPayouts } from "./hr-notify";
import { vnDateKey } from "./interview-schedule";
import { loadPayouts } from "./referral-store";
import { getSupabaseAdmin } from "./supabase-admin";

type Denied = { error: string; status: 400 | 403 | 404 | 409 };
const GONE: Denied = { error: "Đề xuất này đã được xử lý hoặc rút lại — tải lại trang", status: 409 };

async function loadAppName(appId: string): Promise<{ name: string; assignee: string | null } | null> {
  const { data, error } = await getSupabaseAdmin().from("applications").select("full_name, assignee_user_id").eq("id", appId).maybeSingle();
  if (error) throw new Error(`loadAppName: ${error.message}`);
  return data ? { name: String(data.full_name ?? "Ứng viên"), assignee: (data.assignee_user_id as string | null) ?? null } : null;
}

/** null = đã gửi. Kiểm bằng đúng luật đang hiện trên màn hình (loadHrCases). */
export async function createProposal(appId: string, input: ProposalInput, by: { id: string; name: string }): Promise<Denied | null> {
  const { pending, decided } = await loadHrCases(await loadHrBonusConfig(), appId);
  const c = [...pending, ...decided].find((x) => x.application_id === appId);
  if (!c) return { error: "Hồ sơ chưa đủ điều kiện: cần nộp qua link của HR, offer Đã nhận và có ngày đi làm", status: 400 };
  if (c.proposal) return { error: "Hồ sơ này đang có đề xuất chờ Sếp duyệt", status: 409 };
  if (c.propose_blocked) return { error: c.propose_blocked, status: 400 };
  if (!c.job_rule && !input.level) return { error: "Chọn cấp bậc của ứng viên", status: 400 };
  const bad = checkProposalSteps(input.steps, c.steps, input.note);
  if (bad) return { error: bad, status: 400 };

  const row = await insertProposal(appId, { ...input, level: c.job_rule ? null : input.level }, by);
  if (!row) return { error: "Hồ sơ này đang có đề xuất chờ Sếp duyệt", status: 409 };
  // Sếp vừa chốt thưởng trong lúc gửi → đề xuất không còn nghĩa.
  if ((await loadDecision(appId))?.decision === "bonus") {
    await closeProposal({ id: row.id }, "withdrawn", "Hệ thống", "Sếp đã chốt thưởng");
    return { error: "Ca này Sếp vừa chốt thưởng — tải lại trang", status: 409 };
  }
  try {
    const sent = await notifyReferralPayouts("hr_proposal", [{ application_id: appId, candidate_name: c.candidate_name, assignee_user_id: null, amount_issue: null }]);
    if (sent) await markCasesNotified([appId]); // cron khỏi nhắc lại "ca chờ chốt"
  } catch (e) {
    console.error("[referrals] notify proposal", appId, e);
  }
  return null;
}

/** Chỉ người gửi (hoặc Sếp) rút được, khi Sếp chưa xử lý. */
export async function withdrawProposal(appId: string, by: { id: string; name: string; boss: boolean }): Promise<Denied | null> {
  const p = await loadPendingProposal(appId);
  if (!p) return GONE;
  if (!by.boss && p.proposed_by_id !== by.id) return { error: "Chỉ người gửi đề xuất rút lại được", status: 403 };
  return (await closeProposal({ id: p.id }, "withdrawn", by.name)) ? null : GONE;
}

/** Duyệt các đợt trong đề xuất: khoản vừa sinh → "Đã duyệt". Trả số đợt đã duyệt. */
async function approveSteps(appId: string, steps: string[], by: string): Promise<number> {
  const today = vnDateKey(new Date());
  const ids = (await loadPayouts(appId))
    .filter((p) => p.beneficiary_kind === "hr" && (p.status === "upcoming" || p.status === "due") && p.amount !== null)
    .filter((p) => p.due_date !== null && p.due_date <= today && steps.includes(stepKey(p.milestone_months, p.milestone_days)))
    .map((p) => p.id);
  if (!ids.length) return 0;
  const { data, error } = await getSupabaseAdmin()
    .from("referral_payouts")
    .update({ status: "approved", approved_by: by, approved_at: new Date().toISOString() })
    .in("id", ids)
    .in("status", ["upcoming", "due"])
    .select("id");
  if (error) throw new Error(`approveSteps: ${error.message}`);
  return data?.length ?? 0;
}

async function tellAccountant(appId: string, app: { name: string; assignee: string | null }, count: number): Promise<void> {
  try {
    const row = { application_id: appId, candidate_name: app.name, assignee_user_id: app.assignee, amount_issue: null };
    if (!(await notifyReferralPayouts("approved", Array.from({ length: count }, () => row)))) return; // cron gửi lại
    const { error } = await getSupabaseAdmin()
      .from("referral_payouts").update({ approved_notified_at: new Date().toISOString() })
      .eq("application_id", appId).eq("beneficiary_kind", "hr").eq("status", "approved").is("approved_notified_at", null);
    if (error) throw new Error(error.message);
  } catch (e) {
    console.error("[referrals] notify approved proposal", appId, e);
  }
}

/** Sếp duyệt / từ chối. warning = đã chốt nhưng còn đợt phải duyệt tay ở bảng khoản. */
export async function reviewProposal(appId: string, review: ProposalReview, by: { name: string }): Promise<Denied | { warning: string | null }> {
  const app = await loadAppName(appId);
  if (!app) return { error: "Not found", status: 404 };
  const pending = await loadPendingProposal(appId);
  if (!pending || pending.id !== review.proposal_id) return GONE;
  const tellProposer = (p: ProposalRow, approved: boolean) =>
    notifyProposalReviewed({ appId, candidateName: app.name, proposerId: p.proposed_by_id, approved, reason: p.reason });

  if (review.action === "reject") {
    const done = await closeProposal({ id: pending.id }, "rejected", by.name, review.reason);
    if (!done) return GONE;
    await tellProposer(done, false);
    return { warning: null };
  }

  // Giữ chỗ đề xuất trước: bấm hai lần hoặc hai người cùng duyệt thì chỉ một lần sinh khoản.
  const claimed = await closeProposal({ id: pending.id }, "approved", by.name);
  if (!claimed) return GONE;
  let denied: Denied | null;
  try {
    denied = await decideHrBonus(appId, { action: "bonus", level: review.level }, by, { steps: claimed.steps, proposedOn: vnDateKey(new Date(claimed.created_at)), amount: review.amount });
  } catch (e) {
    await reopenProposal(claimed.id);
    throw e;
  }
  if (denied) {
    await reopenProposal(claimed.id);
    return denied;
  }
  // Từ đây ca đã chốt và khoản đã sinh: duyệt lỗi thì khoản vẫn nằm ở "Chờ xác nhận" cho Sếp duyệt tay.
  let approved = 0;
  try {
    approved = await approveSteps(appId, claimed.steps, by.name);
  } catch (e) {
    console.error("[referrals] approveSteps", appId, e);
  }
  if (approved) await tellAccountant(appId, app, approved);
  await tellProposer(claimed, true);
  return { warning: approved < claimed.steps.length ? "Đã chốt thưởng nhưng còn đợt chưa duyệt được — duyệt ở bảng khoản bên dưới" : null };
}
