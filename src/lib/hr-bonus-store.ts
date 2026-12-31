import "server-only";

/**
 * Đọc/ghi thưởng tuyển dụng HR: cấu hình, ca chờ Sếp chốt, quyết định, lịch sử đổi mức.
 * Luật ở hr-bonus.ts. Hàm throw khi lỗi DB — route bắt và xử lý.
 */

import { getSupabaseAdmin } from "./supabase-admin";
import {
  HR_BONUS_CONFIG_KEY,
  bonusSteps,
  checkProposalSteps,
  hrBonusRule,
  hrSourceOwner,
  isLeftUnconfirmed,
  isPendingHrCase,
  placementNotes,
  parseHrJobRule,
  proposeBlocked,
  readHrBonusConfig,
  skippedSteps,
  stepsAmount,
  type BonusStep,
  type HrBonusAction,
  type HrBonusConfig,
  type HrBonusLevel,
  type HrDecision,
  type WorkState,
} from "./hr-bonus.ts";
import {
  PLATFORM_LEFT_MSG,
  hasLockedPayout,
  isCommissionable,
  milestoneLabel,
  parseRule,
  planPayouts,
  ruleKey,
  stepKey,
  type CommissionRule,
  type PayoutDraft,
} from "./referral-commission.ts";
import { normalizeRefCode } from "./hr-ref-codes.ts";
import { vnDateKey } from "./interview-schedule";
import { effectiveStartDate, loadPayouts, loadPlacement, loadReferralBasics, payoutsLite, reapplyLeaveCancel, type PayoutRow } from "./referral-store";
import { loadWorkStates } from "./platform-work-status";
import { closeProposal, loadLatestProposals, loadPendingProposal, type ProposalRow } from "./hr-bonus-proposal-store";

type Db = ReturnType<typeof getSupabaseAdmin>;

export async function loadHrBonusConfig(): Promise<HrBonusConfig> {
  const { data, error } = await getSupabaseAdmin().from("app_settings").select("value").eq("key", HR_BONUS_CONFIG_KEY).maybeSingle();
  if (error) throw new Error(`loadHrBonusConfig: ${error.message}`);
  return readHrBonusConfig(data?.value);
}

export async function saveHrBonusConfig(config: HrBonusConfig): Promise<void> {
  const { error } = await getSupabaseAdmin()
    .from("app_settings")
    .upsert({ key: HR_BONUS_CONFIG_KEY, value: JSON.stringify(config), updated_at: new Date().toISOString() }, { onConflict: "key" });
  if (error) throw new Error(`saveHrBonusConfig: ${error.message}`);
}

export async function loadHrJobRule(jobId: string | null): Promise<CommissionRule | null> {
  if (!jobId) return null;
  const { data, error } = await getSupabaseAdmin().from("referral_job_rules").select("rule").eq("job_id", jobId).eq("kind", "hr").maybeSingle();
  if (error) throw new Error(`loadHrJobRule: ${error.message}`);
  const r = data ? parseHrJobRule(data.rule) : null;
  return r && !("error" in r) ? r : null;
}

// ── Lịch sử đổi mức ────────────────────────────────────────────────────────

export type RuleChange = { scope: "default" | "job" | "hr_bonus"; job_id?: string | null; kind: "internal" | "external" | "hr"; old: unknown; new: unknown };

/** Ghi các thay đổi thật sự khác nhau. */
export async function logRuleChanges(changes: RuleChange[], by: { id: string | null; name: string }): Promise<void> {
  const rows = changes
    .filter((c) => JSON.stringify(c.old ?? null) !== JSON.stringify(c.new ?? null))
    .map((c) => ({ ...c, job_id: c.job_id ?? null, by_name: by.name, by_user_id: by.id }));
  if (!rows.length) return;
  const { error } = await getSupabaseAdmin().from("referral_rule_history").insert(rows);
  if (error) throw new Error(`logRuleChanges: ${error.message}`);
}

export type RuleHistoryRow = RuleChange & { id: number; at: string; by_name: string };

export async function loadRuleHistory(limit = 30): Promise<RuleHistoryRow[]> {
  const { data, error } = await getSupabaseAdmin()
    .from("referral_rule_history")
    .select("id, at, by_name, scope, job_id, kind, old, new")
    .order("id", { ascending: false })
    .limit(limit);
  if (error) throw new Error(`loadRuleHistory: ${error.message}`);
  return (data ?? []) as RuleHistoryRow[];
}

export type JobRuleRow = { job_id: string; title: string; is_active: boolean; internal: CommissionRule | null; external: CommissionRule | null; hr: CommissionRule | null };

/** Mức theo job: mọi job đang hiện + job đã tắt nhưng còn mức riêng. */
export async function loadJobRuleTable(): Promise<JobRuleRow[]> {
  const db = getSupabaseAdmin();
  const [jobs, rules] = await Promise.all([db.from("jobs").select("id, title, is_active").order("title"), db.from("referral_job_rules").select("job_id, kind, rule")]);
  if (jobs.error) throw new Error(`loadJobRuleTable.jobs: ${jobs.error.message}`);
  if (rules.error) throw new Error(`loadJobRuleTable.rules: ${rules.error.message}`);
  return (jobs.data ?? [])
    .map((j) => {
      const row: JobRuleRow = { job_id: j.id, title: j.title ?? "", is_active: j.is_active === true, internal: null, external: null, hr: null };
      for (const r of rules.data ?? []) {
        const rule = r.job_id === j.id ? parseRule(r.rule) : null;
        if (rule && !("error" in rule)) row[r.kind as "internal" | "external" | "hr"] = rule;
      }
      return row;
    })
    .filter((r) => r.is_active || r.internal || r.external || r.hr);
}

// ── Ca chờ chốt / đã chốt ──────────────────────────────────────────────────

type DecisionRow = {
  application_id: string;
  decision: HrDecision;
  hr_user_id: string | null;
  level: HrBonusLevel | null;
  reason: string;
  decided_by: string | null;
  decided_at: string | null;
  history: unknown;
  notified_at: string | null;
  /** Đợt đã đủ ngày nhưng Sếp duyệt đề xuất không gồm đợt đó (vd. đã trả ở nơi khác) → không gợi ý tạo lại. */
  skipped_steps: string[];
};
const DECISION_COLUMNS = "application_id, decision, hr_user_id, level, reason, decided_by, decided_at, history, notified_at, skipped_steps";

export type HrCase = {
  application_id: string;
  candidate_name: string;
  job_title: string;
  job_level: string;
  hr_name: string;
  start_date: string | null;
  start_confirmed: boolean;
  left_date: string | null;
  work_state: WorkState;
  platform_left: boolean;
  /** Job có mức HR riêng → không cần chọn cấp bậc. */
  job_rule: CommissionRule | null;
  decision: HrDecision;
  level: HrBonusLevel | null;
  reason: string;
  decided_by: string | null;
  decided_at: string | null;
  /** Có đợt đã duyệt / đã trả → không bỏ chốt được. */
  locked: boolean;
  /** Đợt của ca đã thưởng mà không còn khoản sống (vd. nhập nhầm ngày nghỉ rồi sửa, offer rút rồi nhận lại) → Sếp tạo lại được. */
  refillable: string[];
  /** Cảnh báo đỏ (nguy cơ trả hai lần) và thông tin nên xem trước khi chốt. */
  dangers: string[];
  notes: string[];
  notified: boolean;
  /** Đề xuất của HR đang chờ Sếp duyệt. */
  proposal: Pick<ProposalRow, "id" | "level" | "steps" | "note" | "proposed_by" | "proposed_by_id" | "created_at"> | null;
  /** Lần đề xuất gần nhất bị từ chối (chưa đề xuất lại). */
  rejected: { reason: string; by: string | null; at: string | null } | null;
  /** Từng đợt theo lịch trả hiện tại; rỗng khi chưa có ngày đi làm. */
  steps: BonusStep[];
  /** Vì sao HR chưa đề xuất được; null = đề xuất được. */
  propose_blocked: string | null;
  /** Nhãn các đợt không trả vì không nằm trong đề xuất đã duyệt. */
  skipped: string[];
};

const viDate = (v: string | null | undefined) => {
  if (!v) return "";
  const d = /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : new Date(v).toLocaleDateString("en-CA", { timeZone: "Asia/Ho_Chi_Minh" });
  return `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;
};

const APP_COLUMNS =
  "id, full_name, job_id, offer_status, work_type, referred_by, referred_by_submitted, email_norm, phone_norm, created_at, jobs(title, level)";
type AppRow = {
  id: string; full_name: string | null; job_id: string | null; offer_status: string | null; work_type: string | null; referred_by: string | null;
  referred_by_submitted: string | null; email_norm: string | null; phone_norm: string | null; created_at: string; jobs: unknown;
};
const jobOf = (a: { jobs: unknown }) => (Array.isArray(a.jobs) ? a.jobs[0] : a.jobs) as { title?: string | null; level?: string | null } | null | undefined;

async function rowsOf<T>(q: PromiseLike<{ data: unknown; error: { message: string } | null }>, what: string): Promise<T[]> {
  const { data, error } = await q;
  if (error) throw new Error(`loadHrCases.${what}: ${error.message}`);
  return (data ?? []) as T[];
}

/** onlyId: chỉ xét một hồ sơ (kiểm lại lúc HR gửi đề xuất / Sếp duyệt) — cùng luật với danh sách đang hiện. */
export async function loadHrCases(config: HrBonusConfig, onlyId?: string): Promise<{ pending: HrCase[]; decided: HrCase[] }> {
  const db = getSupabaseAdmin();
  let appsQ = db.from("applications").select(APP_COLUMNS).eq("offer_status", "accepted").not("referred_by", "is", null);
  let decisionsQ = db.from("hr_bonus_decisions").select(DECISION_COLUMNS);
  if (onlyId) {
    appsQ = appsQ.eq("id", onlyId);
    decisionsQ = decisionsQ.eq("application_id", onlyId);
  }
  const [basics, accepted, decisions, proposals] = await Promise.all([
    loadReferralBasics(),
    rowsOf<AppRow>(appsQ, "apps"),
    rowsOf<DecisionRow>(decisionsQ, "decisions"),
    loadLatestProposals(onlyId),
  ]);
  const decided = new Map(decisions.map((d) => [d.application_id, d]));
  const decidedIds = decisions.filter((d) => d.decision !== null).map((d) => d.application_id);
  const known = new Set(accepted.map((a) => a.id));
  const missing = decidedIds.filter((id) => !known.has(id));
  const rest = missing.length ? await rowsOf<AppRow>(db.from("applications").select(APP_COLUMNS).in("id", missing), "decidedApps") : [];

  const base = await Promise.all(
    [...accepted, ...rest].map(async (app) => {
      const decision = decided.get(app.id) ?? null;
      const owner = hrSourceOwner(app.referred_by, basics.staff, basics.referrers);
      if (!owner && !decision?.decision) return null;
      const start = await effectiveStartDate(app.id);
      const latest = proposals.get(app.id) ?? null;
      // Ca đã chốt "Không thưởng" mà HR đề xuất lại → quay về nhóm chờ Sếp.
      const reproposed = config.enabled && decision?.decision === "none" && latest?.status === "pending";
      const pending = reproposed || isPendingHrCase({ enabled: config.enabled, app, owner, startDate: start.date, decision: decision?.decision ?? null });
      return pending || decision?.decision ? { app, owner, decision, start, pending, latest } : null;
    }),
  );
  const cases = base.filter((x) => x !== null);
  if (!cases.length) return { pending: [], decided: [] };

  const today = vnDateKey(new Date());
  const ids = cases.map((c) => c.app.id);
  const work = await loadWorkStates(ids);
  const context = await loadCaseContext(db, cases.map((c) => c.app));
  const view = await Promise.all(
    cases.map(async ({ app, owner, decision, start, latest }): Promise<HrCase> => {
      const [placement, payouts, jobRule] = await Promise.all([loadPlacement(app.id), loadPayouts(app.id), loadHrJobRule(app.job_id)]);
      const state = work.get(app.id) ?? "unknown";
      const missing = decision?.decision === "bonus" ? await missingDrafts(app.id, payouts, start.date, placement?.left_date ?? null, decision.skipped_steps) : null;
      const left = placement?.left_date ?? null;
      const platformLeft = isLeftUnconfirmed(state, left, today);
      const live = payouts.filter((p) => p.status !== "cancelled");
      const steps = start.date
        ? bonusSteps({ schedule: (jobRule ?? config).schedule, start: start.date, left, today, taken: new Set(live.map((p) => stepKey(p.milestone_months, p.milestone_days))) })
        : null;
      const open = latest?.status === "pending" && decision?.decision !== "bonus" ? latest : null;
      return {
        application_id: app.id,
        candidate_name: app.full_name ?? "Ứng viên",
        job_title: jobOf(app)?.title ?? "",
        job_level: jobOf(app)?.level ?? "",
        hr_name: owner?.display_name ?? basics.staff.find((u) => u.id === decision?.hr_user_id)?.display_name ?? "—",
        start_date: start.date,
        start_confirmed: start.confirmed,
        left_date: placement?.left_date ?? null,
        work_state: state,
        platform_left: platformLeft,
        job_rule: jobRule,
        decision: decision?.decision ?? null,
        level: decision?.level ?? null,
        reason: decision?.reason ?? "",
        decided_by: decision?.decided_by ?? null,
        decided_at: decision?.decided_at ?? null,
        locked: hasLockedPayout(payouts),
        refillable: (missing?.drafts ?? []).map((d) => milestoneLabel(d.milestone_months, d.milestone_days)),
        dangers: context.dangers(app),
        notes: [...context.notes(app), ...placementNotes(placement?.history)],
        notified: !!decision?.notified_at || !!open,
        proposal: open && { id: open.id, level: open.level, steps: open.steps, note: open.note, proposed_by: open.proposed_by, proposed_by_id: open.proposed_by_id, created_at: open.created_at },
        rejected: latest?.status === "rejected" && decision?.decision !== "bonus" ? { reason: latest.reason, by: latest.decided_by, at: latest.decided_at } : null,
        steps: steps ?? [],
        propose_blocked: proposeBlocked({
          enabled: config.enabled,
          decision: decision?.decision ?? null,
          hasOwner: owner !== null,
          app,
          hasReferralPayout: live.some((p) => p.beneficiary_kind !== "hr"),
          platformLeft,
          steps,
        }),
        skipped: (steps ?? []).filter((x) => decision?.skipped_steps.includes(x.key)).map((x) => x.label),
      };
    }),
  );
  const isPending = new Set(cases.filter((c) => c.pending).map((c) => c.app.id));
  return {
    // Ca có đề xuất lên trước, rồi theo ngày đi làm.
    pending: view
      .filter((v) => isPending.has(v.application_id))
      .sort((a, b) => Number(!!b.proposal) - Number(!!a.proposal) || (a.start_date ?? "").localeCompare(b.start_date ?? "")),
    decided: view.filter((v) => !isPending.has(v.application_id)).sort((a, b) => (b.decided_at ?? "").localeCompare(a.decided_at ?? "")),
  };
}

/** Hồ sơ khác của cùng người (email / SĐT), khoản đã có ở các hồ sơ đó, việc chuyển job. */
async function loadCaseContext(db: Db, apps: AppRow[]) {
  const emails = [...new Set(apps.map((a) => a.email_norm).filter((x): x is string => !!x))];
  const phones = [...new Set(apps.map((a) => a.phone_norm).filter((x): x is string => !!x))];
  const [byEmail, byPhone, moves] = await Promise.all([
    emails.length ? rowsOf<AppRow>(db.from("applications").select(APP_COLUMNS).in("email_norm", emails), "sameEmail") : [],
    phones.length ? rowsOf<AppRow>(db.from("applications").select(APP_COLUMNS).in("phone_norm", phones), "samePhone") : [],
    rowsOf<{ application_id: string; author_name: string; content: string; created_at: string }>(
      db.from("application_comments").select("application_id, author_name, content, created_at").in("application_id", apps.map((a) => a.id)).like("content", "🔀 Đã chuyển vị trí ứng tuyển:%"),
      "moves",
    ),
  ]);
  const all = [...new Map([...byEmail, ...byPhone].map((a) => [a.id, a])).values()];
  const others = (app: AppRow) =>
    all.filter((o) => o.id !== app.id && ((!!app.email_norm && o.email_norm === app.email_norm) || (!!app.phone_norm && o.phone_norm === app.phone_norm)));
  const otherIds = [...new Set(apps.flatMap((a) => others(a).map((o) => o.id)))];
  const [paid, decisions] = otherIds.length
    ? await Promise.all([
        rowsOf<{ application_id: string }>(db.from("referral_payouts").select("application_id").in("application_id", otherIds).neq("status", "cancelled"), "otherPayouts"),
        rowsOf<{ application_id: string; reason: string }>(db.from("hr_bonus_decisions").select("application_id, reason").in("application_id", otherIds).eq("decision", "none"), "otherDecisions"),
      ])
    : [[], []];
  const hasPayout = new Set(paid.map((p) => p.application_id));
  const refused = new Map(decisions.map((d) => [d.application_id, d.reason]));
  return {
    dangers: (app: AppRow) =>
      others(app).flatMap((o) => {
        const where = `hồ sơ ${jobOf(o)?.title ?? "khác"} nộp ${viDate(o.created_at)}`;
        if (hasPayout.has(o.id)) return [`Người này đã có khoản thưởng / hoa hồng ở ${where}`];
        if (refused.has(o.id)) return [`Người này đã được chốt Không thưởng ở ${where}: ${refused.get(o.id)}`];
        return [];
      }),
    notes: (app: AppRow) => [
      ...others(app).filter((o) => !hasPayout.has(o.id) && !refused.has(o.id)).map((o) => `Có hồ sơ khác: ${jobOf(o)?.title ?? "—"}, nộp ${viDate(o.created_at)}, nguồn ${o.referred_by ?? "không mã"}`),
      ...(app.referred_by_submitted && normalizeRefCode(app.referred_by_submitted) !== normalizeRefCode(app.referred_by) ? [`Lần này nộp với mã ${app.referred_by_submitted}, tính cho mã nộp trước đó`] : []),
      ...moves.filter((m) => m.application_id === app.id).map((m) => `${m.content.replace(/^🔀\s*/u, "").split(". ")[0]} (${m.author_name}, ${viDate(m.created_at)})`),
    ],
  };
}

// ── Chốt ───────────────────────────────────────────────────────────────────

export async function loadDecision(appId: string): Promise<DecisionRow | null> {
  const { data, error } = await getSupabaseAdmin().from("hr_bonus_decisions").select(DECISION_COLUMNS).eq("application_id", appId).maybeSingle();
  if (error) throw new Error(`loadDecision: ${error.message}`);
  return (data as DecisionRow | null) ?? null;
}

/**
 * Chuyển quyết định `from` → patch.decision trong MỘT lệnh có điều kiện: hai người cùng chốt thì chỉ một người ghi được.
 * false = quyết định đã bị người khác đổi trước.
 */
async function moveDecision(
  appId: string,
  current: DecisionRow | null,
  from: HrDecision,
  patch: Partial<Omit<DecisionRow, "application_id" | "history">>,
  by: string,
  action?: string,
): Promise<boolean> {
  const table = () => getSupabaseAdmin().from("hr_bonus_decisions");
  if (!current) {
    const { error } = await table().upsert({ application_id: appId }, { onConflict: "application_id", ignoreDuplicates: true });
    if (error) throw new Error(`moveDecision.row: ${error.message}`);
  }
  const at = new Date().toISOString();
  const entry = { at, by, decision: patch.decision ?? null, level: patch.level ?? null, reason: patch.reason ?? "", ...(action ? { action } : {}) };
  const q = table()
    .update({ level: null, reason: "", skipped_steps: [], decided_by: by, decided_at: at, ...patch, history: [...(Array.isArray(current?.history) ? current.history : []), entry] })
    .eq("application_id", appId);
  const { data, error } = await (from === null ? q.is("decision", null) : q.eq("decision", from)).select("application_id");
  if (error) throw new Error(`moveDecision: ${error.message}`);
  return !!data?.length;
}

/** Giữ nguyên quyết định đang có (chỉ thêm dòng lịch sử). */
const keep = (d: DecisionRow) => ({ decision: d.decision, level: d.level, reason: d.reason, hr_user_id: d.hr_user_id, decided_by: d.decided_by, decided_at: d.decided_at, skipped_steps: d.skipped_steps });
const UNDECIDED = { decision: null, decided_by: null, decided_at: null } as const;

/**
 * Bỏ quyết định "Thưởng" (offer rút lại, đổi nguồn): ca quay về chờ chốt, đề xuất đang chờ bị đóng. "Không thưởng" giữ nguyên.
 * Đã có đợt duyệt / trả thì giữ quyết định: chốt lại từ đầu sẽ kẹt vì khác mức, Sếp bấm "Tạo đợt còn thiếu" khi cần.
 */
export async function clearHrBonusDecision(appId: string, reason: string, by: string): Promise<void> {
  await closeProposal({ application_id: appId }, "rejected", by, reason); // đề xuất đang chờ không còn đúng hồ sơ nữa
  const [current, payouts] = await Promise.all([loadDecision(appId), loadPayouts(appId)]);
  if (current?.decision !== "bonus" || hasLockedPayout(payouts)) return;
  await moveDecision(appId, current, "bonus", { ...UNDECIDED, reason, notified_at: null }, by);
}

type Denied = { error: string; status: 400 | 404 | 409 };
const RACE: Denied = { error: "Ca này vừa được người khác cập nhật — tải lại trang", status: 409 };

/** Xoá các đợt HR chưa duyệt của hồ sơ; không chạm approved / paid và hoa hồng giới thiệu. */
async function deleteOpenHrPayouts(appId: string): Promise<void> {
  const { error } = await getSupabaseAdmin()
    .from("referral_payouts").delete().eq("application_id", appId).eq("beneficiary_kind", "hr").in("status", ["upcoming", "due"]);
  if (error) throw new Error(`deleteOpenHrPayouts: ${error.message}`);
}

type Recipient = { hr_user_id: string; name: string; job_id: string | null; rule: CommissionRule; source: string };

/** Thêm mọi đợt trong MỘT lệnh: hoặc đủ, hoặc không đợt nào. null = trùng đợt đang có (unique index chặn). */
async function insertDrafts(appId: string, to: Recipient, drafts: PayoutDraft[]): Promise<string[] | null> {
  if (!drafts.length) return [];
  const { data, error } = await getSupabaseAdmin()
    .from("referral_payouts")
    .insert(
      drafts.map((d) => ({
        application_id: appId,
        referrer_id: null,
        hr_user_id: to.hr_user_id,
        beneficiary_name: to.name,
        beneficiary_kind: "hr",
        job_id: to.job_id,
        milestone_months: d.milestone_months,
        milestone_days: d.milestone_days ?? null,
        percent: d.percent,
        amount: d.amount,
        amount_issue: d.amount_issue,
        rule_key: ruleKey(to.rule),
        rule_snapshot: to.rule,
        rule_source: to.source,
        due_date: d.due_date,
        status: "upcoming",
      })),
    )
    .select("id");
  if (error?.code === "23505") return null;
  if (error) throw new Error(`insertDrafts: ${error.message}`);
  return (data ?? []).map((x) => x.id as string);
}

/** Đợt của ca đã chốt mà hiện không còn khoản sống nào, tính theo đúng mức đã lưu lúc chốt. */
async function missingDrafts(appId: string, payouts: PayoutRow[], start: string | null, left: string | null, skipped: string[]): Promise<{ to: Recipient; drafts: PayoutDraft[] } | null> {
  if (!start || !payouts.some((p) => p.beneficiary_kind === "hr")) return null;
  const { data, error } = await getSupabaseAdmin()
    .from("referral_payouts")
    .select("hr_user_id, beneficiary_name, job_id, rule_snapshot, rule_source")
    .eq("application_id", appId)
    .eq("beneficiary_kind", "hr")
    .order("code_no", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(`missingDrafts: ${error.message}`);
  const rule = data ? parseHrJobRule(data.rule_snapshot) : null;
  if (!data?.hr_user_id || !rule || "error" in rule) return null;
  // Đợt đã duyệt / đã trả (kể cả đã sửa tiền tay) giữ nguyên; chỉ bù đợt không còn khoản sống.
  const existing = payoutsLite(payouts).map((p) => ({ ...p, rule_key: ruleKey(rule), amount_edited: false, amount_issue: null }));
  const { inserts } = planPayouts({ existing, rule, baseSalary: null, startDate: start, leftDate: left, replaceOpen: false });
  return { to: { hr_user_id: data.hr_user_id, name: data.beneficiary_name, job_id: data.job_id, rule, source: data.rule_source }, drafts: inserts.filter((d) => !skipped.includes(stepKey(d.milestone_months, d.milestone_days))) };
}

/**
 * Duyệt theo đề xuất: sinh mọi đợt trừ đợt HR chủ ý bỏ, tức đã đủ ngày vào hôm gửi (proposedOn) mà không chọn.
 * Đợt mới đủ ngày trong lúc chờ duyệt vẫn được sinh. amount = tổng tiền các đợt được chọn mà Sếp đang thấy.
 */
export type FromProposal = { steps: string[]; proposedOn: string; amount: number };

/**
 * Sếp chốt / bỏ chốt / tạo đợt còn thiếu của 1 ca. Route phải kiểm vai Sếp trước khi gọi. null = xong.
 * from: gọi từ việc duyệt đề xuất (hr-bonus-review.ts) — được phép thay quyết định "Không thưởng".
 */
export async function decideHrBonus(appId: string, action: HrBonusAction, by: { name: string }, from?: FromProposal): Promise<Denied | null> {
  const db = getSupabaseAdmin();
  const loadApp = async () => {
    const { data, error } = await db.from("applications").select("id, offer_status, work_type, referred_by, job_id").eq("id", appId).maybeSingle();
    if (error) throw new Error(`decideHrBonus.app: ${error.message}`);
    return data;
  };
  const app = await loadApp();
  if (!app) return { error: "Not found", status: 404 };
  const [current, payouts] = await Promise.all([loadDecision(appId), loadPayouts(appId)]);

  if (action.action === "reset") {
    if (!current?.decision) return { error: "Ca này chưa chốt", status: 409 };
    const LOCKED: Denied = { error: "Đã có đợt được duyệt / đã trả — sửa số tiền từng đợt thay vì bỏ chốt", status: 409 };
    const wasBonus = current.decision === "bonus";
    if (wasBonus && hasLockedPayout(payouts)) return LOCKED;
    // Bỏ quyết định trước, xoá đợt sau: người đang tạo đợt cùng lúc sẽ thấy ca không còn chốt và tự rút.
    if (!(await moveDecision(appId, current, current.decision, UNDECIDED, by.name))) return RACE;
    if (!wasBonus) return null;
    const restore = () => moveDecision(appId, current, null, keep(current), by.name, "undo");
    try {
      await deleteOpenHrPayouts(appId);
      if (!hasLockedPayout(await loadPayouts(appId))) return null;
    } catch (e) {
      await restore();
      throw e;
    }
    await restore(); // vừa có đợt được duyệt trong lúc bỏ chốt
    return LOCKED;
  }
  const replaces = from && current?.decision === "none" ? "none" : null;
  if (action.action === "refill" ? current?.decision !== "bonus" : (current?.decision ?? null) !== replaces) {
    return { error: action.action === "refill" ? "Ca này chưa chốt thưởng" : "Ca này đã chốt — bỏ chốt trước khi chốt lại", status: 409 };
  }

  const [config, basics, start, placement, jobRule] = await Promise.all([
    loadHrBonusConfig(),
    loadReferralBasics(),
    effectiveStartDate(appId),
    loadPlacement(appId),
    loadHrJobRule(app.job_id),
  ]);
  const owner = hrSourceOwner(app.referred_by, basics.staff, basics.referrers);
  if (action.action === "bonus" && !from && (await loadPendingProposal(appId))) return { error: "HR đang có đề xuất chờ duyệt — duyệt hoặc từ chối đề xuất đó", status: 409 };

  if (action.action === "none") {
    if (payouts.some((p) => p.beneficiary_kind === "hr" && p.status === "approved")) return { error: "Còn đợt đã duyệt chờ trả — huỷ đợt đó trước", status: 409 };
    if (!(await moveDecision(appId, current, null, { decision: "none", reason: action.reason, hr_user_id: owner?.id ?? null }, by.name))) return RACE;
    try {
      await deleteOpenHrPayouts(appId); // đợt sót của lần chốt hỏng trước đó
    } catch (e) {
      await moveDecision(appId, current, "none", UNDECIDED, by.name, "undo");
      throw e;
    }
    await closeProposal({ application_id: appId }, "rejected", by.name, action.reason);
    return null;
  }

  if (action.action === "bonus" && !config.enabled) return { error: "Thưởng HR đang tắt — bật trong Cài đặt trước", status: 400 };
  if (!owner) return { error: "Hồ sơ không còn tính cho link của HR nào", status: 400 };
  if (!isCommissionable(app)) return { error: "Ứng viên chưa nhận offer hoặc là freelancer", status: 400 };
  if (!start.date) return { error: "Hồ sơ chưa có ngày đi làm", status: 400 };
  if (payouts.some((p) => p.status !== "cancelled" && p.beneficiary_kind !== "hr")) return { error: "Hồ sơ đang có hoa hồng giới thiệu — không thưởng thêm HR", status: 409 };
  const left = placement?.left_date ?? null;
  if (isLeftUnconfirmed((await loadWorkStates([appId])).get(appId), left, vnDateKey(new Date()))) return { error: PLATFORM_LEFT_MSG, status: 400 };

  /** Sau khi thêm đợt: huỷ đợt sau ngày nghỉ, rồi soát lại — trong lúc chờ Platform hồ sơ có thể vừa đổi nguồn / offer / quyết định. */
  const stillValid = async (): Promise<boolean> => {
    await reapplyLeaveCancel(appId);
    const [now, rows, dec] = await Promise.all([loadApp(), loadPayouts(appId), loadDecision(appId)]);
    return (
      !!now && now.referred_by === app.referred_by && isCommissionable(now) && dec?.decision === "bonus" &&
      !rows.some((p) => p.status !== "cancelled" && p.beneficiary_kind !== "hr")
    );
  };

  if (action.action === "refill") {
    const missing = await missingDrafts(appId, payouts, start.date, left, current!.skipped_steps);
    if (!missing?.drafts.length) return { error: "Không có đợt nào cần tạo lại", status: 400 };
    if (!(await moveDecision(appId, current, "bonus", keep(current!), by.name, "refill"))) return RACE;
    const added = await insertDrafts(appId, missing.to, missing.drafts);
    if (added === null) return RACE;
    if (await stillValid()) return null;
    const { error } = await db.from("referral_payouts").delete().in("id", added).in("status", ["upcoming", "due"]);
    if (error) throw new Error(`decideHrBonus.refill: ${error.message}`);
    return RACE;
  }

  const picked = hrBonusRule(config, jobRule, action.level);
  if ("error" in picked) return { error: picked.error, status: 400 };
  // Chưa chốt thì không đợt HR nào được mở: đợt mở còn sót (lần trước hỏng giữa chừng) bị thay, không giữ mức cũ.
  const plan = planPayouts({ existing: payoutsLite(payouts), rule: picked.rule, baseSalary: null, startDate: start.date, leftDate: left, replaceOpen: true });
  if (plan.needsManual) return { error: "Đã có đợt duyệt / trả theo mức khác — chọn đúng mức cũ hoặc nhờ Kế toán sửa tay", status: 409 };
  if (!plan.inserts.length && !hasLockedPayout(payouts)) return { error: "Ứng viên nghỉ trước khi đủ đợt nào — chọn Không thưởng", status: 400 };

  let inserts = plan.inserts;
  let skipped: string[] = [];
  if (from) {
    // Kiểm lại từng đợt theo lịch, ngày đi làm, ngày nghỉ ở thời điểm duyệt.
    const base = {
      schedule: picked.rule.schedule, start: start.date, left,
      taken: new Set(payouts.filter((p) => p.status === "approved" || p.status === "paid").map((p) => stepKey(p.milestone_months, p.milestone_days))),
    };
    const bad = checkProposalSteps(from.steps, bonusSteps({ ...base, today: vnDateKey(new Date()) }));
    if (bad) return { error: bad, status: 409 };
    if (stepsAmount(picked.rule, from.steps) !== from.amount) return { error: "Mức thưởng vừa đổi — tải lại trang rồi duyệt lại", status: 409 };
    skipped = skippedSteps(from.steps, bonusSteps({ ...base, today: from.proposedOn })).map((s) => s.key);
    inserts = inserts.filter((d) => !skipped.includes(stepKey(d.milestone_months, d.milestone_days)));
  }

  // Giữ chỗ quyết định trước, sinh khoản sau: người chốt thứ hai bị từ chối ngay từ đây.
  if (!(await moveDecision(appId, current, replaces, { decision: "bonus", level: jobRule ? null : action.level, hr_user_id: owner.id, skipped_steps: skipped }, by.name, from && "proposal"))) return RACE;
  // Xoá theo hồ sơ chứ không theo id: lệnh thêm có thể đã ghi xong dù phản hồi bị mất. Xoá lỗi thì ca vẫn là "đã chốt", Sếp bỏ chốt được.
  const undo = async () => {
    await deleteOpenHrPayouts(appId);
    await moveDecision(appId, current, "bonus", replaces ? keep(current!) : UNDECIDED, by.name, "undo");
  };
  try {
    if (plan.deleteIds.length) await deleteOpenHrPayouts(appId);
    const inserted = await insertDrafts(appId, { hr_user_id: owner.id, name: owner.display_name, job_id: app.job_id ?? null, rule: picked.rule, source: picked.source }, inserts);
    if (inserted === null || !(await stillValid())) {
      await undo();
      return RACE;
    }
  } catch (e) {
    await undo();
    throw e;
  }
  return null;
}

/** Đánh dấu đã nhắc Sếp về các ca chờ chốt. */
export async function markCasesNotified(appIds: string[]): Promise<void> {
  if (!appIds.length) return;
  const at = new Date().toISOString();
  const { error } = await getSupabaseAdmin().from("hr_bonus_decisions").upsert(appIds.map((id) => ({ application_id: id, notified_at: at })), { onConflict: "application_id" });
  if (error) throw new Error(`markCasesNotified: ${error.message}`);
}
