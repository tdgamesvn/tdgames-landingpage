import "server-only";

/**
 * Đọc/ghi thưởng tuyển dụng HR: cấu hình, ca chờ Sếp chốt, quyết định, lịch sử đổi mức.
 * Luật ở hr-bonus.ts. Hàm throw khi lỗi DB — route bắt và xử lý.
 */

import { getSupabaseAdmin } from "./supabase-admin";
import {
  HR_BONUS_CONFIG_KEY,
  hrBonusRule,
  hrSourceOwner,
  isLeftUnconfirmed,
  isPendingHrCase,
  parseHrJobRule,
  readHrBonusConfig,
  type HrBonusAction,
  type HrBonusConfig,
  type HrBonusLevel,
  type HrDecision,
  type WorkState,
} from "./hr-bonus.ts";
import { PLATFORM_LEFT_MSG, hasLockedPayout, isCommissionable, parseRule, planPayouts, ruleKey, type CommissionRule } from "./referral-commission.ts";
import { normalizeRefCode } from "./hr-ref-codes.ts";
import { deleteOpenPayouts, effectiveStartDate, loadPayouts, loadPlacement, loadReferralBasics, payoutsLite } from "./referral-store";
import { loadWorkStates } from "./platform-work-status";

type Db = ReturnType<typeof getSupabaseAdmin>;
type HistoryEntry = { at: string; by: string; field: string; old?: unknown; new?: unknown };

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
};
const DECISION_COLUMNS = "application_id, decision, hr_user_id, level, reason, decided_by, decided_at, history, notified_at";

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
  /** Cảnh báo đỏ (nguy cơ trả hai lần) và thông tin nên xem trước khi chốt. */
  dangers: string[];
  notes: string[];
  notified: boolean;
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

export async function loadHrCases(config: HrBonusConfig): Promise<{ pending: HrCase[]; decided: HrCase[] }> {
  const db = getSupabaseAdmin();
  const [basics, accepted, decisions] = await Promise.all([
    loadReferralBasics(),
    rowsOf<AppRow>(db.from("applications").select(APP_COLUMNS).eq("offer_status", "accepted").not("referred_by", "is", null), "apps"),
    rowsOf<DecisionRow>(db.from("hr_bonus_decisions").select(DECISION_COLUMNS), "decisions"),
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
      const pending = isPendingHrCase({ enabled: config.enabled, app, owner, startDate: start.date, decision: decision?.decision ?? null });
      return pending || decision?.decision ? { app, owner, decision, start, pending } : null;
    }),
  );
  const cases = base.filter((x) => x !== null);
  if (!cases.length) return { pending: [], decided: [] };

  const ids = cases.map((c) => c.app.id);
  const work = await loadWorkStates(ids);
  const context = await loadCaseContext(db, cases.map((c) => c.app));
  const view = await Promise.all(
    cases.map(async ({ app, owner, decision, start }): Promise<HrCase> => {
      const [placement, payouts, jobRule] = await Promise.all([loadPlacement(app.id), loadPayouts(app.id), loadHrJobRule(app.job_id)]);
      const state = work.get(app.id) ?? "unknown";
      const notes = [...context.notes(app)];
      for (const h of (placement?.history ?? []) as HistoryEntry[]) {
        if (h?.field === "referred_by") notes.push(`Mã giới thiệu đổi từ ${h.old ?? "trống"} sang ${h.new ?? "trống"} (${h.by}, ${viDate(h.at)})`);
        if (h?.field === "start_date") notes.push(`Ngày đi làm đổi từ ${viDate(h.old as string) || "trống"} sang ${viDate(h.new as string) || "trống"} (${h.by}, ${viDate(h.at)})`);
      }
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
        platform_left: isLeftUnconfirmed(state, placement?.left_date ?? null),
        job_rule: jobRule,
        decision: decision?.decision ?? null,
        level: decision?.level ?? null,
        reason: decision?.reason ?? "",
        decided_by: decision?.decided_by ?? null,
        decided_at: decision?.decided_at ?? null,
        locked: hasLockedPayout(payouts),
        dangers: context.dangers(app),
        notes,
        notified: !!decision?.notified_at,
      };
    }),
  );
  const isPending = new Set(cases.filter((c) => c.pending).map((c) => c.app.id));
  return {
    pending: view.filter((v) => isPending.has(v.application_id)).sort((a, b) => (a.start_date ?? "").localeCompare(b.start_date ?? "")),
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

async function saveDecision(current: DecisionRow | null, appId: string, patch: Partial<Omit<DecisionRow, "history">>, by: string): Promise<void> {
  const at = new Date().toISOString();
  const entry = { at, by, decision: patch.decision ?? null, level: patch.level ?? null, reason: patch.reason ?? "" };
  const { error } = await getSupabaseAdmin().from("hr_bonus_decisions").upsert(
    { application_id: appId, level: null, reason: "", decided_by: by, decided_at: at, ...patch, history: [...(Array.isArray(current?.history) ? current.history : []), entry] },
    { onConflict: "application_id" },
  );
  if (error) throw new Error(`saveDecision: ${error.message}`);
}

/** Bỏ quyết định "Thưởng" (offer rút lại, đổi nguồn): ca quay về chờ chốt. "Không thưởng" giữ nguyên. */
export async function clearHrBonusDecision(appId: string, reason: string, by: string): Promise<void> {
  const current = await loadDecision(appId);
  if (current?.decision !== "bonus") return;
  await saveDecision(current, appId, { decision: null, reason, decided_by: null, decided_at: null, notified_at: null }, by);
}

type Denied = { error: string; status: 400 | 404 | 409 };

/** Sếp chốt 1 ca. Route phải kiểm vai Sếp trước khi gọi. null = xong. */
export async function decideHrBonus(appId: string, action: HrBonusAction, by: { name: string }): Promise<Denied | null> {
  const db = getSupabaseAdmin();
  const { data: app, error } = await db.from("applications").select("id, offer_status, work_type, referred_by, job_id").eq("id", appId).maybeSingle();
  if (error) throw new Error(`decideHrBonus.app: ${error.message}`);
  if (!app) return { error: "Not found", status: 404 };
  const [current, payouts] = await Promise.all([loadDecision(appId), loadPayouts(appId)]);

  if (action.action === "reset") {
    if (!current?.decision) return { error: "Ca này chưa chốt", status: 409 };
    if (current.decision === "bonus") {
      if (hasLockedPayout(payouts)) return { error: "Đã có đợt được duyệt / đã trả — sửa số tiền từng đợt thay vì bỏ chốt", status: 409 };
      await deleteOpenPayouts(appId);
    }
    await saveDecision(current, appId, { decision: null, decided_by: null, decided_at: null }, by.name);
    return null;
  }
  if (current?.decision) return { error: "Ca này đã chốt — bỏ chốt trước khi chốt lại", status: 409 };

  const [config, basics, start, placement, jobRule] = await Promise.all([
    loadHrBonusConfig(),
    loadReferralBasics(),
    effectiveStartDate(appId),
    loadPlacement(appId),
    loadHrJobRule(app.job_id),
  ]);
  const owner = hrSourceOwner(app.referred_by, basics.staff, basics.referrers);

  if (action.action === "none") {
    if (payouts.some((p) => p.beneficiary_kind === "hr" && p.status === "approved")) return { error: "Còn đợt đã duyệt chờ trả — huỷ đợt đó trước", status: 409 };
    await saveDecision(current, appId, { decision: "none", reason: action.reason, hr_user_id: owner?.id ?? null }, by.name);
    return null;
  }

  if (!config.enabled) return { error: "Thưởng HR đang tắt — bật trong Cài đặt trước", status: 400 };
  if (!owner) return { error: "Hồ sơ không còn tính cho link của HR nào", status: 400 };
  if (!isCommissionable(app)) return { error: "Ứng viên chưa nhận offer hoặc là freelancer", status: 400 };
  if (!start.date) return { error: "Hồ sơ chưa có ngày đi làm", status: 400 };
  if (payouts.some((p) => p.status !== "cancelled" && p.beneficiary_kind !== "hr")) return { error: "Hồ sơ đang có hoa hồng giới thiệu — không thưởng thêm HR", status: 409 };
  const left = placement?.left_date ?? null;
  if (isLeftUnconfirmed((await loadWorkStates([appId])).get(appId), left)) return { error: PLATFORM_LEFT_MSG, status: 400 };

  const picked = hrBonusRule(config, jobRule, action.level);
  if ("error" in picked) return { error: picked.error, status: 400 };
  const plan = planPayouts({ existing: payoutsLite(payouts), rule: picked.rule, baseSalary: null, startDate: start.date, leftDate: left, replaceOpen: false });
  if (plan.needsManual) return { error: "Đã có đợt duyệt / trả theo mức khác — chọn đúng mức cũ hoặc nhờ Kế toán sửa tay", status: 409 };
  if (!plan.inserts.length && !payouts.some((p) => p.status !== "cancelled")) {
    return { error: "Ứng viên nghỉ trước khi đủ đợt nào — chọn Không thưởng", status: 400 };
  }

  let insertedIds: string[] = [];
  if (plan.inserts.length) {
    // Một lệnh insert: hoặc đủ các đợt, hoặc không đợt nào. Hai người cùng chốt → unique index chặn người sau.
    const { data, error: insErr } = await db
      .from("referral_payouts")
      .insert(
        plan.inserts.map((d) => ({
          application_id: appId,
          referrer_id: null,
          hr_user_id: owner.id,
          beneficiary_name: owner.display_name,
          beneficiary_kind: "hr",
          job_id: app.job_id ?? null,
          milestone_months: d.milestone_months,
          milestone_days: d.milestone_days ?? null,
          percent: d.percent,
          amount: d.amount,
          amount_issue: d.amount_issue,
          rule_key: ruleKey(picked.rule),
          rule_snapshot: picked.rule,
          rule_source: picked.source,
          due_date: d.due_date,
          status: "upcoming",
        })),
      )
      .select("id");
    if (insErr?.code === "23505") return { error: "Ca này vừa được chốt ở nơi khác — tải lại trang", status: 409 };
    if (insErr) throw new Error(`decideHrBonus.insert: ${insErr.message}`);
    insertedIds = (data ?? []).map((x) => x.id as string);
  }
  try {
    await saveDecision(current, appId, { decision: "bonus", level: jobRule ? null : action.level, hr_user_id: owner.id }, by.name);
  } catch (e) {
    if (insertedIds.length) await db.from("referral_payouts").delete().in("id", insertedIds).in("status", ["upcoming", "due"]);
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
