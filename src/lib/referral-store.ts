import "server-only";

/**
 * Đọc/ghi hoa hồng giới thiệu: người giới thiệu, quy tắc theo job, ngày đi làm, các khoản phải trả.
 * Logic tính nằm ở referral-commission.ts (thuần); file này chỉ đọc → gọi hàm thuần → ghi.
 * Hàm throw khi lỗi DB — route bắt và xử lý.
 */

import { getSupabaseAdmin } from "./supabase-admin";
import { loadOfferLetterRow } from "./offer-letter-store";
import { isValidDate } from "./offer-letter.ts";
import { vnDateKey } from "./interview-schedule";
import {
  NEEDS_MANUAL_REASON,
  REFERRAL_DEFAULTS_KEY,
  applyLevel,
  approvedBaseSalary,
  cancelOnLeave,
  effectiveStatus,
  rescheduleDueDates,
  statusAfterDueEdit,
  bankChangedRecent,
  isCommissionable,
  isSelfPayout,
  milestoneLabel,
  needsLevel,
  payoutNeedsAttention,
  parseDefaultRules,
  parseRule,
  pickRule,
  planPayouts,
  resolveBeneficiary,
  type AmountIssue,
  type CommissionKind,
  type CommissionRule,
  type DefaultRules,
  type PayoutKind,
  type PayoutLite,
  type PayoutStatus,
  type ReferrerLite,
  type StaffLite,
} from "./referral-commission.ts";
import { isHrBeneficiary, isHrBonusLevel, isLeftUnconfirmed, placementNotes, type HrBonusLevel, type WorkState } from "./hr-bonus.ts";

export type PayoutRow = {
  id: string;
  application_id: string;
  referrer_id: string | null;
  hr_user_id: string | null;
  beneficiary_name: string;
  beneficiary_kind: PayoutKind | null;
  job_id: string | null;
  milestone_months: number;
  milestone_days: number | null;
  percent: number;
  amount: number | null;
  amount_issue: AmountIssue | null;
  amount_edited: boolean;
  rule_key: string | null;
  rule_source: string | null;
  due_date: string | null;
  status: PayoutStatus;
  approved_by: string | null;
  approved_at: string | null;
  paid_by: string | null;
  paid_date: string | null;
  cancel_reason: string | null;
  note: string;
  edits: unknown[];
  code_no: number | null;
};

export type Placement = {
  start_date: string | null;
  start_confirmed: boolean;
  left_date: string | null;
  /** Level lúc nhận việc, HR / Sếp chọn; quyết định hoa hồng giới thiệu nội bộ. */
  level: HrBonusLevel | null;
  history: unknown[];
  needs_manual: boolean;
  needs_manual_reason: string | null;
};

const PAYOUT_COLUMNS =
  "id, application_id, referrer_id, hr_user_id, beneficiary_name, beneficiary_kind, job_id, milestone_months, milestone_days, percent, amount, amount_issue, amount_edited, rule_key, rule_source, due_date, status, approved_by, approved_at, paid_by, paid_date, cancel_reason, note, edits, code_no";

export async function loadReferralBasics(): Promise<{ staff: StaffLite[]; referrers: ReferrerLite[]; defaults: DefaultRules }> {
  const db = getSupabaseAdmin();
  const [staffRes, refRes, setRes] = await Promise.all([
    db.from("hr_users").select("id, role, display_name, ref_codes"),
    db.from("referrers").select("id, name, kind, ref_codes, hr_user_id, active, rule"),
    db.from("app_settings").select("value").eq("key", REFERRAL_DEFAULTS_KEY).maybeSingle(),
  ]);
  if (staffRes.error) throw new Error(`loadReferralBasics.staff: ${staffRes.error.message}`);
  if (refRes.error) throw new Error(`loadReferralBasics.referrers: ${refRes.error.message}`);
  if (setRes.error) throw new Error(`loadReferralBasics.defaults: ${setRes.error.message}`);
  const referrers: ReferrerLite[] = (refRes.data ?? []).map((r) => {
    const rule = r.rule == null ? null : parseRule(r.rule);
    return {
      id: r.id,
      name: r.name,
      kind: r.kind ?? null,
      ref_codes: Array.isArray(r.ref_codes) ? r.ref_codes : [],
      hr_user_id: r.hr_user_id ?? null,
      active: r.active !== false,
      rule: rule && !("error" in rule) ? rule : null,
    };
  });
  return {
    staff: (staffRes.data ?? []) as StaffLite[],
    referrers,
    defaults: parseDefaultRules(setRes.data?.value), // value là TEXT (chuỗi JSON) — parseDefaultRules tự parse
  };
}

export async function loadJobRules(jobId: string): Promise<Partial<Record<CommissionKind, CommissionRule>>> {
  const { data, error } = await getSupabaseAdmin().from("referral_job_rules").select("kind, rule").eq("job_id", jobId);
  if (error) throw new Error(`loadJobRules: ${error.message}`);
  const out: Partial<Record<CommissionKind, CommissionRule>> = {};
  for (const r of data ?? []) {
    const rule = parseRule(r.rule);
    if (!("error" in rule) && (r.kind === "internal" || r.kind === "external")) out[r.kind as CommissionKind] = rule;
  }
  return out;
}

export async function loadPlacement(appId: string): Promise<Placement | null> {
  const { data, error } = await getSupabaseAdmin()
    .from("referral_placements")
    .select("start_date, start_confirmed, left_date, level, history, needs_manual, needs_manual_reason")
    .eq("application_id", appId)
    .maybeSingle();
  if (error) throw new Error(`loadPlacement: ${error.message}`);
  if (!data) return null;
  return {
    start_date: data.start_date ?? null,
    start_confirmed: data.start_confirmed === true,
    left_date: data.left_date ?? null,
    level: isHrBonusLevel(data.level) ? data.level : null,
    history: Array.isArray(data.history) ? data.history : [],
    needs_manual: data.needs_manual === true,
    needs_manual_reason: (data.needs_manual_reason as string | null) ?? null,
  };
}

/** Ngày đi làm: placement.start_date nếu có, không thì ngày bắt đầu trên thư mời (chỉ nhận YYYY-MM-DD hợp lệ). */
export async function effectiveStartDate(appId: string): Promise<{ date: string | null; confirmed: boolean }> {
  const placement = await loadPlacement(appId);
  if (placement?.start_date && isValidDate(placement.start_date)) {
    return { date: placement.start_date, confirmed: placement.start_confirmed };
  }
  const offer = await loadOfferLetterRow(appId);
  const s = offer?.data.startDate;
  return { date: typeof s === "string" && isValidDate(s) ? s : null, confirmed: false };
}

export async function loadPayouts(appId: string): Promise<PayoutRow[]> {
  const { data, error } = await getSupabaseAdmin().from("referral_payouts").select(PAYOUT_COLUMNS).eq("application_id", appId);
  if (error) throw new Error(`loadPayouts: ${error.message}`);
  return (data ?? []) as PayoutRow[];
}

/**
 * Sinh các khoản hoa hồng còn thiếu của hồ sơ (replaceOpen = "Tính lại": xoá upcoming/due rồi sinh lại).
 * needsManual = đã có khoản duyệt/trả khác snapshot hoặc sửa tay → không sinh, cần Sếp/Kế toán xử lý tay.
 */
export async function syncApplicationPayouts(
  appId: string,
  opts: { replaceOpen: boolean },
): Promise<{ created: number; deleted: number; skipped: "not_commissionable" | "no_referrer" | "hr_bonus" | null; needsManual: boolean }> {
  const db = getSupabaseAdmin();
  const none = (skipped: "not_commissionable" | "no_referrer" | "hr_bonus") => ({ created: 0, deleted: 0, skipped, needsManual: false });

  const { data: app, error: appErr } = await db
    .from("applications")
    .select("offer_status, work_type, referred_by, job_id")
    .eq("id", appId)
    .maybeSingle();
  if (appErr) throw new Error(`syncApplicationPayouts.app: ${appErr.message}`);
  if (!app || !isCommissionable(app)) return none("not_commissionable");

  const basics = await loadReferralBasics();
  const b = resolveBeneficiary(app.referred_by, basics.staff, basics.referrers);
  if (!b) return none("no_referrer");

  const jobRules = app.job_id ? await loadJobRules(app.job_id) : {};
  const picked = pickRule(b, jobRules, basics.defaults);
  const placement = await loadPlacement(appId);
  const rule = applyLevel(picked.rule, placement?.level ?? null);

  let baseSalary: number | null = null;
  if (rule?.amount.type === "salary_multiple") baseSalary = approvedBaseSalary(await loadOfferLetterRow(appId));

  const start = await effectiveStartDate(appId);
  const existingRows = await loadPayouts(appId);
  // Đã chốt thưởng HR → không sinh thêm hoa hồng, không đụng các đợt của HR.
  if (existingRows.some((p) => p.beneficiary_kind === "hr" && p.status !== "cancelled")) return none("hr_bonus");
  // Sếp đã chốt (thưởng hay không) cho chính tài khoản này → gắn referrer / đổi vai sau đó cũng không trả thêm.
  if (b.hrUserId) {
    const { data: dec, error: decErr } = await db.from("hr_bonus_decisions").select("decision, hr_user_id").eq("application_id", appId).maybeSingle();
    if (decErr) throw new Error(`syncApplicationPayouts.decision: ${decErr.message}`);
    if (dec?.decision && dec.hr_user_id === b.hrUserId) return none("hr_bonus");
  }
  const existing = payoutsLite(existingRows);

  const leftDate = placement?.left_date && isValidDate(placement.left_date) ? placement.left_date : null;
  const plan = planPayouts({
    existing,
    rule,
    baseSalary,
    startDate: start.date,
    leftDate,
    replaceOpen: opts.replaceOpen,
  });

  let deleted = 0;
  if (plan.deleteIds.length) {
    const { data, error } = await db
      .from("referral_payouts")
      .delete()
      .in("id", plan.deleteIds)
      .in("status", ["upcoming", "due"])
      .select("id");
    if (error) throw new Error(`syncApplicationPayouts.delete: ${error.message}`);
    deleted = data?.length ?? 0;
  }

  let created = 0;
  for (const d of plan.inserts) {
    const { error } = await db.from("referral_payouts").insert({
      application_id: appId,
      referrer_id: b.referrerId,
      hr_user_id: b.hrUserId,
      beneficiary_name: b.name,
      beneficiary_kind: b.kind,
      job_id: app.job_id ?? null,
      milestone_months: d.milestone_months,
      milestone_days: d.milestone_days ?? null,
      percent: d.percent,
      amount: d.amount,
      amount_issue: d.amount_issue,
      amount_edited: false,
      rule_key: d.rule_key,
      rule_snapshot: rule,
      rule_source: picked.source,
      due_date: d.due_date,
      status: "upcoming",
    });
    if (error) {
      if (error.code === "23505") continue; // sinh trùng song song: bỏ qua
      throw new Error(`syncApplicationPayouts.insert: ${error.message}`);
    }
    created++;
  }

  // Lưu cờ "cần xử lý tay" để UI hiện lâu dài (không chỉ ngay sau lần bấm).
  if (plan.needsManual || placement?.needs_manual) {
    const { error } = await db.from("referral_placements").upsert(
      {
        application_id: appId,
        needs_manual: plan.needsManual,
        needs_manual_reason: plan.needsManual ? NEEDS_MANUAL_REASON : null,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "application_id" },
    );
    if (error) throw new Error(`syncApplicationPayouts.needsManual: ${error.message}`);
  } else if (created > 0 && !placement) {
    const { error } = await db
      .from("referral_placements")
      .upsert({ application_id: appId }, { onConflict: "application_id", ignoreDuplicates: true });
    if (error) throw new Error(`syncApplicationPayouts.placement: ${error.message}`);
  }

  return { created, deleted, skipped: null, needsManual: plan.needsManual };
}

/** Huỷ khoản chưa trả; luôn kèm lọc status nên không bao giờ chạm khoản paid. Trả số dòng đã huỷ. */
export async function setPayoutStatus(ids: string[], status: "cancelled", reason: string): Promise<number> {
  if (!ids.length) return 0;
  const { data, error } = await getSupabaseAdmin()
    .from("referral_payouts")
    .update({ status, cancel_reason: reason })
    .in("id", ids)
    .in("status", ["upcoming", "due", "approved"])
    .select("id");
  if (error) throw new Error(`setPayoutStatus: ${error.message}`);
  return data?.length ?? 0;
}

/**
 * Chuẩn bị xoá hồ sơ: có khoản approved/paid → false (chặn xoá); không thì xoá các khoản còn lại → true.
 * FK application_id là RESTRICT nên phải xoá khoản trước khi xoá hồ sơ.
 */
export async function deletePayoutsForApplication(appId: string): Promise<boolean> {
  const db = getSupabaseAdmin();
  const { data, error } = await db
    .from("referral_payouts")
    .select("id")
    .eq("application_id", appId)
    .in("status", ["approved", "paid"])
    .limit(1);
  if (error) throw new Error(`deletePayoutsForApplication.check: ${error.message}`);
  if (data?.length) return false;
  // Lọc trạng thái: khoản vừa được duyệt giữa hai lệnh thì còn lại và FK chặn việc xoá hồ sơ.
  const { error: delErr } = await db.from("referral_payouts").delete().eq("application_id", appId).in("status", ["upcoming", "due", "cancelled"]);
  if (delErr) throw new Error(`deletePayoutsForApplication.delete: ${delErr.message}`);
  return true;
}

export type PayoutView = Omit<PayoutRow, "status" | "edits"> & {
  status: PayoutStatus;
  label: string;
  due_estimated: boolean;
  candidate_name: string;
  job_title: string;
  bank_changed_recent: boolean;
  bank_changed_by: string | null;
  needs_attention: boolean;
  attention_reason: "offer_changed" | null;
  /** Người đang xem là người hưởng khoản này (isSelfPayout) — không phải Sếp thì không duyệt/sửa/trả. */
  is_self: boolean;
  edits: unknown[];
  /** Người nhận là tài khoản HR → chỉ Sếp duyệt. */
  is_hr: boolean;
  approved_date: string | null;
  start_date: string | null;
  left_date: string | null;
  /** Ngày đi làm / ngày nghỉ từng bị ai đổi (chỉ khoản của HR). */
  date_notes: string[];
  /** Platform báo còn làm / đã nghỉ; null = không hỏi (khoản đã trả / đã huỷ). */
  work_state: WorkState | null;
  /** Platform báo đã nghỉ mà chưa có ngày nghỉ → không duyệt / trả được. */
  platform_left: boolean;
  /** Level đã chọn trên hồ sơ; needs_level = mức theo level mà chưa chọn nên chưa có số tiền. */
  level: HrBonusLevel | null;
  needs_level: boolean;
  /** Cấp bậc ghi trên job (chữ tự do, vd. "Junior - Senior") để gợi ý lúc chọn level. */
  job_level: string;
};

export type PayoutActor = { id: string | null; ref_codes: string[] | null };

/** Mã ref của tài khoản đang thao tác (để nhận ra khoản của chính mình). */
export async function loadPayoutActor(userId: string | null): Promise<PayoutActor> {
  if (!userId) return { id: null, ref_codes: [] };
  const { data, error } = await getSupabaseAdmin().from("hr_users").select("ref_codes").eq("id", userId).maybeSingle();
  if (error) throw new Error(`loadPayoutActor: ${error.message}`);
  return { id: userId, ref_codes: Array.isArray(data?.ref_codes) ? (data.ref_codes as string[]) : [] };
}

/** Gắn tên ứng viên / job / nhãn mốc / trạng thái hiển thị. Không bao giờ chứa lương. */
async function toPayoutViews(rows: PayoutRow[], today: string, actor: PayoutActor, work?: Map<string, WorkState>): Promise<PayoutView[]> {
  if (!rows.length) return [];
  const db = getSupabaseAdmin();
  const appIds = [...new Set(rows.map((r) => r.application_id))];
  const jobIds = [...new Set(rows.map((r) => r.job_id).filter((x): x is string => !!x))];
  const [appRes, jobRes] = await Promise.all([
    db.from("applications").select("id, full_name, offer_status, referred_by").in("id", appIds),
    jobIds.length ? db.from("jobs").select("id, title, level").in("id", jobIds) : Promise.resolve({ data: [], error: null }),
  ]);
  if (appRes.error) throw new Error(`toPayoutViews.apps: ${appRes.error.message}`);
  if (jobRes.error) throw new Error(`toPayoutViews.jobs: ${jobRes.error.message}`);
  const apps = new Map((appRes.data ?? []).map((a) => [a.id as string, a as { full_name: string | null; offer_status: string | null; referred_by: string | null }]));
  const jobs = new Map((jobRes.data ?? []).map((j) => [j.id as string, { title: String(j.title ?? ""), level: String(j.level ?? "") }]));
  const refIds = [...new Set(rows.map((r) => r.referrer_id).filter((x): x is string => !!x))];
  const refRes = refIds.length
    ? await db.from("referrers").select("id, bank_changed_at, bank_changed_by, hr_user_id").in("id", refIds)
    : { data: [], error: null };
  if (refRes.error) throw new Error(`toPayoutViews.referrers: ${refRes.error.message}`);
  const banks = new Map((refRes.data ?? []).map((x) => [x.id as string, x as { bank_changed_at: string | null; bank_changed_by: string | null; hr_user_id: string | null }]));
  const nowMs = Date.now();
  const [plRes, olRes, staffRes] = await Promise.all([
    db.from("referral_placements").select("application_id, start_confirmed, start_date, left_date, level, history").in("application_id", appIds),
    db.from("offer_letters").select("application_id, start:data->>startDate").in("application_id", appIds),
    db.from("hr_users").select("id, role"),
  ]);
  for (const x of [plRes, olRes, staffRes]) if (x.error) throw new Error(`toPayoutViews.extra: ${x.error.message}`);
  const placements = new Map(
    (plRes.data ?? []).map((x) => [x.application_id as string, x as { start_confirmed: boolean; start_date: string | null; left_date: string | null; level: unknown; history: unknown }]),
  );
  const offerStart = new Map((olRes.data ?? []).map((x) => [x.application_id as string, x.start as string | null]));
  const staff = (staffRes.data ?? []) as { id: string; role: string }[];
  return rows.map((r) => {
    const app = apps.get(r.application_id);
    const attention = payoutNeedsAttention(r.status, app?.offer_status ?? null);
    const pl = placements.get(r.application_id);
    const refHrUserId = r.referrer_id ? (banks.get(r.referrer_id)?.hr_user_id ?? null) : null;
    const start = pl?.start_date ?? offerStart.get(r.application_id) ?? null;
    const workState = work?.get(r.application_id) ?? null;
    const isHr = isHrBeneficiary(r, refHrUserId, staff);
    return {
      ...r,
      status: effectiveStatus(r, today),
      label: milestoneLabel(r.milestone_months, r.milestone_days),
      due_estimated: r.due_date !== null && pl?.start_confirmed !== true,
      is_hr: isHr,
      date_notes: isHr || r.status === "approved" ? placementNotes(pl?.history) : [],
      approved_date: r.approved_at ? vnDateKey(new Date(r.approved_at)) : null,
      start_date: start && isValidDate(start) ? start : null,
      left_date: pl?.left_date ?? null,
      work_state: workState,
      platform_left: isLeftUnconfirmed(workState ?? undefined, pl?.left_date ?? null, today),
      candidate_name: app?.full_name ?? "",
      job_title: r.job_id ? (jobs.get(r.job_id)?.title ?? "") : "",
      job_level: r.job_id ? (jobs.get(r.job_id)?.level ?? "") : "",
      level: isHrBonusLevel(pl?.level) ? pl.level : null,
      needs_level: needsLevel(r),
      bank_changed_recent: r.referrer_id ? bankChangedRecent(banks.get(r.referrer_id)?.bank_changed_at ?? null, nowMs) : false,
      bank_changed_by: r.referrer_id && bankChangedRecent(banks.get(r.referrer_id)?.bank_changed_at ?? null, nowMs) ? (banks.get(r.referrer_id)?.bank_changed_by ?? null) : null,
      needs_attention: attention,
      attention_reason: attention ? "offer_changed" : null,
      is_self: isSelfPayout(
        r,
        { referrerHrUserId: refHrUserId, referredBy: app?.referred_by ?? null },
        actor,
      ),
    };
  });
}

export async function loadAllPayoutViews(
  today: string,
  actor: PayoutActor,
  askPlatform: (appIds: string[]) => Promise<Map<string, WorkState>>,
): Promise<PayoutView[]> {
  const { data, error } = await getSupabaseAdmin().from("referral_payouts").select(PAYOUT_COLUMNS).order("due_date", { ascending: true, nullsFirst: false });
  if (error) throw new Error(`loadAllPayoutViews: ${error.message}`);
  const rows = (data ?? []) as PayoutRow[];
  const open = rows.filter((p) => p.status !== "paid" && p.status !== "cancelled").map((p) => p.application_id);
  return toPayoutViews(rows, today, actor, await askPlatform(open));
}

export async function loadPayoutRow(id: string): Promise<PayoutRow | null> {
  const { data, error } = await getSupabaseAdmin().from("referral_payouts").select(PAYOUT_COLUMNS).eq("id", id).maybeSingle();
  if (error) throw new Error(`loadPayoutRow: ${error.message}`);
  return (data as PayoutRow | null) ?? null;
}

export async function toPayoutView(row: PayoutRow, today: string, actor: PayoutActor, work?: Map<string, WorkState>): Promise<PayoutView> {
  return (await toPayoutViews([row], today, actor, work))[0];
}

/** Hồ sơ đang có cờ "cần Sếp/Kế toán xử lý tay" (banner tab Hoa hồng). */
export async function loadNeedsManual(): Promise<{ application_id: string; candidate_name: string; reason: string | null }[]> {
  const { data, error } = await getSupabaseAdmin()
    .from("referral_placements")
    .select("application_id, needs_manual_reason, applications(full_name)")
    .eq("needs_manual", true);
  if (error) throw new Error(`loadNeedsManual: ${error.message}`);
  return (data ?? []).map((r) => {
    const a = (Array.isArray(r.applications) ? r.applications[0] : r.applications) as { full_name?: string | null } | null | undefined;
    return { application_id: r.application_id as string, candidate_name: String(a?.full_name ?? "Ứng viên"), reason: (r.needs_manual_reason as string | null) ?? null };
  });
}

/** Ghi placement (upsert) và nối thêm 1 dòng lịch sử nếu có. */
export async function savePlacement(
  appId: string,
  patch: {
    start_date?: string | null; start_confirmed?: boolean; left_date?: string | null; level?: HrBonusLevel;
    platform_start_date?: string; platform_left_date?: string | null;
  },
  historyEntry?: Record<string, unknown>,
): Promise<void> {
  const current = historyEntry ? await loadPlacement(appId) : null;
  const row: Record<string, unknown> = { application_id: appId, ...patch, updated_at: new Date().toISOString() };
  if (historyEntry) row.history = [...(current?.history ?? []), historyEntry];
  const { error } = await getSupabaseAdmin().from("referral_placements").upsert(row, { onConflict: "application_id" });
  if (error) throw new Error(`savePlacement: ${error.message}`);
}

/** Bản rút gọn của khoản cho các hàm thuần trong referral-commission. */
export function payoutsLite(rows: PayoutRow[]): PayoutLite[] {
  return rows.map((p) => ({
    id: p.id,
    milestone_months: p.milestone_months,
    milestone_days: p.milestone_days,
    status: p.status,
    due_date: p.due_date,
    rule_key: p.rule_key,
    amount_edited: p.amount_edited,
    amount_issue: p.amount_issue,
  }));
}

/**
 * Áp lại huỷ các mốc có hạn sau ngày nghỉ (nếu placement có left_date hợp lệ).
 * keepApproved = ngày lấy tự động từ Platform: đợt đã duyệt giữ nguyên để người huỷ tay (checkPayoutAction chặn trả).
 */
export async function reapplyLeaveCancel(appId: string, keepApproved = false): Promise<void> {
  const left = (await loadPlacement(appId))?.left_date ?? null;
  if (left && isValidDate(left)) {
    const [dd, mm, yyyy] = [left.slice(8, 10), left.slice(5, 7), left.slice(0, 4)];
    const rows = payoutsLite(await loadPayouts(appId)).filter((p) => !(keepApproved && p.status === "approved"));
    await setPayoutStatus(cancelOnLeave(rows, left), "cancelled", `UV nghỉ ngày ${dd}/${mm}/${yyyy}`);
  }
}

/**
 * Đổi ngày đi làm (một nguồn duy nhất cho hoa hồng + onboard):
 * ghi placement (null = bỏ ngày, không còn "đã chốt") → dời hạn các khoản còn mở theo ngày mới
 * (trạng thái theo hạn mới, xoá dấu đã nhắc) → áp lại huỷ mốc sau ngày nghỉ nếu có.
 */
export async function applyStartDateChange(appId: string, date: string | null, by: string, keepApproved = false): Promise<void> {
  // Ngày đi làm quyết định hạn trả → ghi lại ai đổi (Sếp thấy khi chốt thưởng HR).
  const before = (await effectiveStartDate(appId)).date;
  const entry = before === date ? undefined : { at: new Date().toISOString(), by, field: "start_date", old: before, new: date };
  await savePlacement(appId, { start_date: date, start_confirmed: date !== null }, entry);
  const start = await effectiveStartDate(appId);
  const rows = await loadPayouts(appId);
  const today = vnDateKey(new Date());
  for (const c of rescheduleDueDates(payoutsLite(rows), start.date)) {
    const old = rows.find((r) => r.id === c.id);
    if (!old) continue;
    // Hạn đổi → trạng thái theo hạn mới, xoá dấu đã nhắc để được nhắc lại khi tới hạn mới.
    const { error } = await getSupabaseAdmin()
      .from("referral_payouts")
      .update({ due_date: c.due_date, status: statusAfterDueEdit(old.status, c.due_date, today), due_notified_at: null })
      .eq("id", c.id)
      .eq("status", old.status);
    if (error) throw new Error(`applyStartDateChange: ${error.message}`);
  }
  // Hạn có thể vừa được tính từ ngày đi làm mới → áp lại huỷ mốc sau ngày nghỉ.
  await reapplyLeaveCancel(appId, keepApproved);
}

/** Xoá mọi khoản upcoming/due của hồ sơ (đổi người giới thiệu); không chạm approved/paid. Trả số dòng xoá. */
export async function deleteOpenPayouts(appId: string): Promise<number> {
  const { data, error } = await getSupabaseAdmin()
    .from("referral_payouts")
    .delete()
    .eq("application_id", appId)
    .in("status", ["upcoming", "due"])
    .select("id");
  if (error) throw new Error(`deleteOpenPayouts: ${error.message}`);
  return data?.length ?? 0;
}
