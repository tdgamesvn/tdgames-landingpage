// Thưởng tuyển dụng HR — luật thuần (client, route, test dùng chung). Spec 2026-12-30-hr-recruit-bonus-design.md.
// Không khoản nào tự sinh: hệ thống chỉ liệt kê ca đủ điều kiện, Sếp chốt từng ca rồi mới sinh đợt.

import {
  isCommissionable,
  milestoneLabel,
  parseRule,
  splitSchedule,
  stepDue,
  stepKey,
  type CommissionRule,
  type PayoutKind,
  type PayoutStatus,
  type ReferrerLite,
  type ScheduleStep,
  type StaffLite,
} from "./referral-commission.ts";
import { resolveRefOwner } from "./hr-ref-codes.ts";

export const HR_BONUS_LEVELS = ["intern", "junior_mid", "senior"] as const;
export type HrBonusLevel = (typeof HR_BONUS_LEVELS)[number];
export const HR_LEVEL_LABEL: Record<HrBonusLevel, string> = {
  intern: "Intern",
  junior_mid: "Junior / Mid",
  senior: "Senior / Lead / Manager",
};
export const isHrBonusLevel = (v: unknown): v is HrBonusLevel => (HR_BONUS_LEVELS as readonly unknown[]).includes(v);

export type HrBonusConfig = { enabled: boolean; levels: Record<HrBonusLevel, number>; schedule: ScheduleStep[] };

/** app_settings key. */
export const HR_BONUS_CONFIG_KEY = "hr_recruit_bonus";

/**
 * Sếp chốt: 500k / 1 triệu / 2 triệu (30/12); 50% đủ 15 ngày + 50% đủ 60 ngày, hết bảo hành (31/12). Ngày tính theo lịch.
 * Chính sách riêng của HR, khác giới thiệu nội bộ (1 tháng / 2 tháng, DEFAULT_RULES). Tắt tới khi Sếp bật.
 */
export const DEFAULT_HR_BONUS: HrBonusConfig = {
  enabled: false,
  levels: { intern: 500_000, junior_mid: 1_000_000, senior: 2_000_000 },
  schedule: [{ months: 0, percent: 50, days: 15 }, { months: 0, percent: 50, days: 60 }],
};

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

export function parseHrBonusConfig(v: unknown): HrBonusConfig | { error: string } {
  if (!isRecord(v) || typeof v.enabled !== "boolean" || !isRecord(v.levels)) return { error: "Cấu hình thưởng HR không hợp lệ" };
  const levels = {} as Record<HrBonusLevel, number>;
  let schedule: ScheduleStep[] = [];
  for (const k of HR_BONUS_LEVELS) {
    const r = parseRule({ amount: { type: "fixed", vnd: v.levels[k] }, schedule: v.schedule });
    if ("error" in r) return { error: `${HR_LEVEL_LABEL[k]}: ${r.error}` };
    levels[k] = v.levels[k] as number;
    schedule = r.schedule;
  }
  return { enabled: v.enabled, levels, schedule };
}

/** Đọc từ app_settings (TEXT chứa JSON). Thiếu / hỏng → mặc định, tức là TẮT. */
export function readHrBonusConfig(v: unknown): HrBonusConfig {
  let raw = v;
  if (typeof raw === "string") {
    try {
      raw = JSON.parse(raw);
    } catch {
      return DEFAULT_HR_BONUS;
    }
  }
  const r = parseHrBonusConfig(raw);
  return "error" in r ? DEFAULT_HR_BONUS : r;
}

/** Mức HR riêng của job: chỉ nhận số tiền cố định. */
export function parseHrJobRule(v: unknown): CommissionRule | { error: string } {
  const r = parseRule(v);
  if (!("error" in r) && r.amount.type !== "fixed") return { error: "Thưởng HR chỉ nhận số tiền cố định" };
  return r;
}

/** Mức riêng của job > mức theo cấp bậc. */
export function hrBonusRule(
  config: HrBonusConfig,
  jobRule: CommissionRule | null,
  level: HrBonusLevel | null,
): { rule: CommissionRule; source: "job" | "default" } | { error: string } {
  if (jobRule) return { rule: jobRule, source: "job" };
  if (!level) return { error: "Chọn cấp bậc của ứng viên" };
  return { rule: { amount: { type: "fixed", vnd: config.levels[level] }, schedule: config.schedule }, source: "default" };
}

/** Tài khoản vai HR sở hữu mã ref; HR đã gắn referrer thì đi luật hoa hồng cũ → null. */
export function hrSourceOwner(referredBy: unknown, staff: StaffLite[], referrers: ReferrerLite[]): StaffLite | null {
  const owner = resolveRefOwner(referredBy, staff);
  if (!owner || owner.role !== "hr") return null;
  return referrers.some((r) => r.hr_user_id === owner.id) ? null : owner;
}

export type HrDecision = "bonus" | "none" | null;

/** Ca hiện ở "Chờ sếp chốt": đang bật, nhận offer, không freelancer, qua link HR, có ngày đi làm, chưa chốt. */
export function isPendingHrCase(i: {
  enabled: boolean;
  app: { offer_status: string | null; work_type: string | null };
  owner: StaffLite | null;
  startDate: string | null;
  decision: HrDecision;
}): boolean {
  return i.enabled && isCommissionable(i.app) && i.owner !== null && i.startDate !== null && i.decision === null;
}

/** Người nhận khoản là tài khoản vai HR (kể cả qua referrer gắn tài khoản). */
export function isHrBeneficiary(
  p: { beneficiary_kind: PayoutKind | null; hr_user_id: string | null },
  referrerHrUserId: string | null,
  staff: { id: string; role: string }[],
): boolean {
  if (p.beneficiary_kind === "hr") return true;
  const ids = [p.hr_user_id, referrerHrUserId].filter(Boolean);
  return staff.some((u) => u.role === "hr" && ids.includes(u.id));
}

/** Đổi mã ref sang hoặc khỏi mã của tài khoản HR (tức đổi người được hưởng) → chỉ Sếp. */
export function refChangeTouchesHr(oldCode: string | null, newCode: string | null, staff: StaffLite[]): boolean {
  return [oldCode, newCode].some((c) => resolveRefOwner(c, staff)?.role === "hr");
}

export type HrBonusAction =
  | { action: "bonus"; level: HrBonusLevel | null }
  | { action: "none"; reason: string }
  | { action: "refill" }
  | { action: "reset" };

export function parseHrBonusAction(v: unknown): HrBonusAction | { error: string } {
  if (!isRecord(v)) return { error: "Yêu cầu không hợp lệ" };
  if (v.action === "reset" || v.action === "refill") return { action: v.action };
  if (v.action === "none") {
    const reason = typeof v.reason === "string" ? v.reason.trim() : "";
    if (!reason || reason.length > 500) return { error: "Lý do không thưởng phải từ 1 đến 500 ký tự" };
    return { action: "none", reason };
  }
  if (v.action === "bonus") {
    const level = v.level ?? null;
    if (level !== null && !isHrBonusLevel(level)) return { error: "Cấp bậc không hợp lệ" };
    return { action: "bonus", level };
  }
  return { error: "Thao tác không hợp lệ" };
}

// ── HR đề xuất, Sếp duyệt (spec 2026-12-31-hr-bonus-propose-design.md) ─────

/** due = đã đủ ngày, đề xuất được · early = chưa đủ ngày · left = nghỉ trước hạn · taken = đã có khoản. */
export type BonusStepState = "due" | "early" | "left" | "taken";
export type BonusStep = { key: string; label: string; due_date: string; state: BonusStepState };

/** Từng đợt của lịch trả ở thời điểm `today`. taken = khoá các đợt đang có khoản sống. */
export function bonusSteps(i: { schedule: ScheduleStep[]; start: string; left: string | null; today: string; taken: Set<string> }): BonusStep[] {
  return i.schedule.flatMap((s) => {
    const due = stepDue(i.start, s.months, s.days);
    if (!due) return [];
    const key = stepKey(s.months, s.days);
    const state: BonusStepState = i.taken.has(key) ? "taken" : i.left && due > i.left ? "left" : due > i.today ? "early" : "due";
    return [{ key, label: milestoneLabel(s.months, s.days), due_date: due, state }];
  });
}

/** Vì sao chưa đề xuất được; null = đề xuất được. */
export function proposeBlocked(i: {
  enabled: boolean;
  decision: HrDecision;
  hasOwner: boolean;
  app: { offer_status: string | null; work_type: string | null };
  hasReferralPayout: boolean;
  platformLeft: boolean;
  /** null = chưa có ngày đi làm. */
  steps: BonusStep[] | null;
}): string | null {
  if (!i.enabled) return "Thưởng HR đang tắt";
  if (i.decision === "bonus") return "Ca này Sếp đã chốt thưởng";
  if (!i.hasOwner) return "Hồ sơ không còn tính cho link của HR nào";
  if (!isCommissionable(i.app)) return i.app.offer_status === "accepted" ? "Freelancer / theo dự án không có thưởng" : "Offer trên hồ sơ chưa ở Đã nhận";
  if (!i.steps) return "Hồ sơ chưa có ngày đi làm";
  if (i.hasReferralPayout) return "Hồ sơ đang có hoa hồng giới thiệu";
  if (i.platformLeft) return "Platform báo đã nghỉ, cần nhập Ngày nghỉ việc trước";
  if (i.steps.some((s) => s.state === "due")) return null;
  const next = i.steps.find((s) => s.state === "early");
  if (next) return `Chưa tới đợt nào. Đợt gần nhất: ${next.label.toLowerCase()}, ${viDate(next.due_date)}`;
  return i.steps.some((s) => s.state === "left") ? "Ứng viên nghỉ trước khi đủ đợt" : "Các đợt đều đã có khoản";
}

/** Kiểm đợt được chọn với lịch hiện tại; null = được. note: chỉ truyền lúc HR gửi (bỏ đợt đã đủ ngày thì phải ghi chú). */
export function checkProposalSteps(selected: string[], steps: BonusStep[], note?: string): string | null {
  for (const key of selected) {
    const s = steps.find((x) => x.key === key);
    if (!s) return "Lịch trả vừa đổi, tải lại trang rồi chọn lại đợt";
    if (s.state === "early") return `${s.label}: tới ${viDate(s.due_date)} mới đủ ngày`;
    if (s.state === "left") return `${s.label}: ứng viên nghỉ trước hạn của đợt này`;
    if (s.state === "taken") return `${s.label}: đợt này đã có khoản`;
  }
  const left = skippedSteps(selected, steps);
  if (left.length && note === "") return `Ghi chú lý do không đề xuất: ${left.map((s) => s.label.toLowerCase()).join(", ")}`;
  return null;
}

/** Đợt đã đủ ngày mà không nằm trong đề xuất (vd. đã trả ở nơi khác) → không sinh khoản. */
export const skippedSteps = (selected: string[], steps: BonusStep[]) => steps.filter((s) => s.state === "due" && !selected.includes(s.key));

/** Tổng tiền các đợt được chọn, chia đúng như lúc sinh khoản. Mức HR luôn là số tiền cố định. */
export function stepsAmount(rule: CommissionRule, keys: string[]): number {
  if (rule.amount.type !== "fixed") return 0;
  return splitSchedule(rule.amount.vnd, rule.schedule).reduce((sum, s) => sum + (keys.includes(stepKey(s.months, s.days)) ? (s.amount ?? 0) : 0), 0);
}

/**
 * Khoản được duyệt theo đề xuất: đợt HR nằm trong đề xuất, đã tới hạn, còn chờ. Tổng phải đúng số Sếp vừa bấm;
 * lệch (có người vừa sửa tiền) → [] để Sếp xem và duyệt tay.
 */
export function rowsToApprove<
  T extends { beneficiary_kind: PayoutKind | null; status: PayoutStatus; amount: number | null; due_date: string | null; milestone_months: number; milestone_days: number | null },
>(rows: T[], steps: string[], today: string, amount: number): T[] {
  const out = rows.filter(
    (p) =>
      p.beneficiary_kind === "hr" && (p.status === "upcoming" || p.status === "due") && p.due_date !== null && p.due_date <= today &&
      steps.includes(stepKey(p.milestone_months, p.milestone_days)),
  );
  return out.reduce((s, p) => s + (p.amount ?? 0), 0) === amount ? out : [];
}

export type ProposalInput = { level: HrBonusLevel | null; steps: string[]; note: string };

export function parseProposal(v: unknown): ProposalInput | { error: string } {
  if (!isRecord(v)) return { error: "Yêu cầu không hợp lệ" };
  const level = v.level ?? null;
  if (level !== null && !isHrBonusLevel(level)) return { error: "Cấp bậc không hợp lệ" };
  if (!Array.isArray(v.steps) || !v.steps.length || v.steps.length > 6 || v.steps.some((s) => typeof s !== "string" || !/^[md]\d{1,3}$/.test(s))) {
    return { error: "Chọn ít nhất một đợt cần trả" };
  }
  const note = v.note === undefined || v.note === null ? "" : typeof v.note === "string" ? v.note.trim() : null;
  if (note === null || note.length > 500) return { error: "Ghi chú tối đa 500 ký tự" };
  return { level, steps: [...new Set(v.steps as string[])], note };
}

export type ProposalReview =
  | { action: "approve"; proposal_id: string; level: HrBonusLevel | null; amount: number }
  | { action: "reject"; proposal_id: string; reason: string };

/** amount = tổng tiền Sếp đang thấy trên nút Duyệt; server so với số tính lại. */
export function parseProposalReview(v: unknown): ProposalReview | { error: string } {
  if (!isRecord(v) || typeof v.proposal_id !== "string" || !/^[0-9a-f-]{36}$/i.test(v.proposal_id)) return { error: "Yêu cầu không hợp lệ" };
  if (v.action === "reject") {
    const reason = typeof v.reason === "string" ? v.reason.trim() : "";
    if (!reason || reason.length > 500) return { error: "Lý do từ chối phải từ 1 đến 500 ký tự" };
    return { action: "reject", proposal_id: v.proposal_id, reason };
  }
  if (v.action !== "approve") return { error: "Thao tác không hợp lệ" };
  const level = v.level ?? null;
  if (level !== null && !isHrBonusLevel(level)) return { error: "Cấp bậc không hợp lệ" };
  if (typeof v.amount !== "number" || !Number.isInteger(v.amount) || v.amount < 1) return { error: "Thiếu số tiền đang duyệt" };
  return { action: "approve", proposal_id: v.proposal_id, level, amount: v.amount };
}

// ── Platform: còn làm hay đã nghỉ ──────────────────────────────────────────

/** not_linked = không có trên Platform (vào trước khi nối /hr); unknown = Platform không trả lời / trạng thái lạ. */
export type WorkState = "active" | "inactive" | "not_linked" | "unknown";

/** items = null khi gọi Platform lỗi. */
export function workStatesFrom(appIds: string[], items: { hiring_ref?: unknown; status?: unknown }[] | null): Map<string, WorkState> {
  const by = new Map((items ?? []).map((x) => [String(x.hiring_ref), x.status]));
  return new Map(
    appIds.map((id): [string, WorkState] => {
      if (items === null) return [id, "unknown"];
      if (!by.has(id)) return [id, "not_linked"];
      const st = by.get(id);
      return [id, st === "active" || st === "inactive" ? st : "unknown"];
    }),
  );
}

/** Platform báo đã nghỉ mà hồ sơ chưa có ngày nghỉ (hoặc ghi ngày ở tương lai) → chặn chốt / duyệt / trả. */
export const isLeftUnconfirmed = (state: WorkState | undefined, leftDate: string | null, today: string) =>
  state === "inactive" && (!leftDate || leftDate > today);

/** Ai đã đổi ngày đi làm / ngày nghỉ / mã giới thiệu — hiện cho Sếp trước khi chốt, duyệt. */
export function placementNotes(history: unknown): string[] {
  const label: Record<string, string> = { start_date: "Ngày đi làm", left_date: "Ngày nghỉ", referred_by: "Mã giới thiệu" };
  const vnDay = (iso: unknown) => viDate(new Date(String(iso)).toLocaleDateString("en-CA", { timeZone: "Asia/Ho_Chi_Minh" }));
  return (Array.isArray(history) ? history : []).flatMap((h) => {
    if (!isRecord(h) || typeof h.field !== "string" || !label[h.field]) return [];
    const text = (v: unknown) => (typeof v !== "string" || !v ? "trống" : h.field === "referred_by" ? v : viDate(v));
    return [`${label[h.field]} đổi từ ${text(h.old)} sang ${text(h.new)} (${h.by}, ${vnDay(h.at)})`];
  });
}

// ── Thẻ tổng + xuất file ───────────────────────────────────────────────────

type KpiRow = { status: PayoutStatus; amount: number | null; approved_date: string | null; paid_date: string | null };

/** month "YYYY-MM". Chờ duyệt: mọi tháng. Đã duyệt: theo ngày duyệt, gồm cả khoản sau đó đã trả. Đã trả: theo ngày trả. */
export function payoutKpis(rows: KpiRow[], month: string) {
  const k = { waiting: 0, noRule: 0, approvedCount: 0, approvedTotal: 0, paidTotal: 0 };
  for (const p of rows) {
    if (p.status === "due" && p.amount !== null) k.waiting++;
    if ((p.status === "due" || p.status === "upcoming") && p.amount === null) k.noRule++;
    if ((p.status === "approved" || p.status === "paid") && p.approved_date?.startsWith(month)) {
      k.approvedCount++;
      k.approvedTotal += p.amount ?? 0;
    }
    if (p.status === "paid" && p.paid_date?.startsWith(month)) k.paidTotal += p.amount ?? 0;
  }
  return k;
}

export const payoutCode = (n: number | null | undefined) => (n ? `TDG-${String(n).padStart(4, "0")}` : "—");

/** Một ô CSV: chữ bắt đầu bằng = + - @ (tab, xuống dòng) bị Excel coi là công thức → thêm dấu nháy. */
export function csvCell(v: string | number | null | undefined): string {
  if (v === null || v === undefined) return "";
  if (typeof v === "number") return String(v);
  const s = /^\s*[=+\-@]|^[\t\r\n]/.test(v) ? `'${v}` : v;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export type CsvPayout = {
  code_no: number | null;
  beneficiary_name: string;
  beneficiary_kind: PayoutKind | null;
  candidate_name: string;
  job_title: string;
  milestone_months: number;
  milestone_days: number | null;
  percent: number;
  start_date: string | null;
  due_date: string | null;
  amount: number | null;
  status: PayoutStatus;
  approved_by: string | null;
  approved_date: string | null;
  paid_date: string | null;
  note: string;
  cancel_reason: string | null;
};

const viDate = (d: string | null) => (d ? `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}` : "");

/** File mở thẳng bằng Excel: UTF-8 có BOM, xuống dòng CRLF. Không có lương. */
export function payoutsCsv(
  rows: CsvPayout[],
  label: { kind: (k: PayoutKind | null) => string; status: Record<PayoutStatus, string> },
): string {
  const head = [
    "Mã phiếu", "Người nhận", "Loại", "Ứng viên", "Job", "Đợt", "%", "Ngày đi làm", "Ngày đến hạn", "Số tiền (đ)",
    "Trạng thái", "Người duyệt", "Ngày duyệt", "Ngày trả", "Ghi chú", "Lý do huỷ",
  ];
  const body = rows.map((p) => [
    payoutCode(p.code_no), p.beneficiary_name, label.kind(p.beneficiary_kind), p.candidate_name, p.job_title,
    milestoneLabel(p.milestone_months, p.milestone_days), p.percent, viDate(p.start_date), viDate(p.due_date), p.amount,
    label.status[p.status], p.approved_by, viDate(p.approved_date), viDate(p.paid_date), p.note, p.cancel_reason,
  ]);
  return "\uFEFF" + [head, ...body].map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";
}
