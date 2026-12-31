// Hoa hồng giới thiệu (refer) — lõi thuần, không import server (dùng cả client, route, test).
// Tiền VND số nguyên; ngày YYYY-MM-DD theo giờ VN.

import { findRefConflict, normalizeRefCode, parseRefCodes, resolveRefOwner } from "./hr-ref-codes.ts";
import type { HrRole, PermissionKey } from "./hr-permissions.ts";
import type { RecipientStaff } from "./hr-notify-recipients.ts";
import { isValidDate } from "./offer-letter.ts";
import { HR_BONUS_LEVELS, HR_LEVEL_LABEL, isHrBonusLevel, type HrBonusLevel } from "./recruit-level.ts";

export type CommissionKind = "internal" | "external";
/** Loại trên dòng khoản: thêm "hr" = thưởng tuyển dụng HR (sếp chốt từng ca, xem hr-bonus.ts). */
export type PayoutKind = CommissionKind | "hr";
export type PayoutStatus = "upcoming" | "due" | "approved" | "paid" | "cancelled";
export type AmountIssue = "no_rule" | "no_salary";
/** Mốc trả: đủ N tháng, hoặc đủ N ngày (có `days`, khi đó months = 0). Khoá `days` chỉ có ở mốc theo ngày → rule_key cũ không đổi. */
export type ScheduleStep = { months: number; percent: number; days?: number };
/** by_level chỉ có ở mặc định công ty của giới thiệu nội bộ; ra số tiền khi hồ sơ đã chọn level (applyLevel). */
export type CommissionAmount =
  | { type: "fixed"; vnd: number }
  | { type: "salary_multiple"; multiple: number }
  | { type: "by_level"; levels: Record<HrBonusLevel, number> };
export type CommissionRule = { amount: CommissionAmount; schedule: ScheduleStep[] };
export type DefaultRules = Record<CommissionKind, CommissionRule | null>;

/** app_settings key lưu mặc định công ty. */
export const REFERRAL_DEFAULTS_KEY = "referral_default_rules";

/** Nội bộ theo level 500k / 1 triệu / 2 triệu (Sếp chốt 31/12, thay mức chung 2 triệu). Headhunter đặt theo từng job. */
export const DEFAULT_RULES: DefaultRules = {
  internal: {
    amount: { type: "by_level", levels: { intern: 500_000, junior_mid: 1_000_000, senior: 2_000_000 } },
    schedule: [{ months: 1, percent: 50 }, { months: 2, percent: 50 }],
  },
  external: null,
};

const MAX_VND = 1_000_000_000;
const MAX_MULTIPLE = 12;
const MAX_STEPS = 6;
const MAX_MONTHS = 36;
const MAX_DAYS = 365;

/** Khoá mốc (chống sinh trùng): "m1" = 1 tháng, "d15" = 15 ngày. */
export function stepKey(months: number, days?: number | null): string {
  return days != null ? `d${days}` : `m${months}`;
}
/** Thứ tự mốc khi trộn ngày và tháng. */
function stepRank(s: ScheduleStep): number {
  return s.days ?? s.months * 30.4375;
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/**
 * Đọc quy tắc từ JSON: hợp lệ → quy tắc chuẩn hoá (lịch sắp tăng theo months); sai → { error } tiếng Việt.
 * allowLevels: chỉ nơi đọc mặc định nội bộ mới nhận mức theo level.
 */
export function parseRule(v: unknown, allowLevels = false): CommissionRule | { error: string } {
  if (!isRecord(v)) return { error: "Quy tắc không hợp lệ" };
  const a = v.amount;
  if (!isRecord(a)) return { error: "Thiếu số tiền hoa hồng" };
  let amount: CommissionAmount;
  if (a.type === "fixed") {
    if (typeof a.vnd !== "number" || !Number.isInteger(a.vnd) || a.vnd < 1 || a.vnd > MAX_VND) {
      return { error: "Số tiền cố định phải là số nguyên từ 1 đến 1.000.000.000 đồng" };
    }
    amount = { type: "fixed", vnd: a.vnd };
  } else if (a.type === "salary_multiple") {
    if (typeof a.multiple !== "number" || !Number.isFinite(a.multiple) || a.multiple <= 0 || a.multiple > MAX_MULTIPLE) {
      return { error: `Hệ số lương phải lớn hơn 0 và không quá ${MAX_MULTIPLE}` };
    }
    const multiple = Math.round(a.multiple * 100) / 100;
    if (multiple <= 0) return { error: `Hệ số lương phải lớn hơn 0 và không quá ${MAX_MULTIPLE}` };
    amount = { type: "salary_multiple", multiple };
  } else if (a.type === "by_level" && allowLevels) {
    const levels = {} as Record<HrBonusLevel, number>;
    for (const k of HR_BONUS_LEVELS) {
      const vnd = isRecord(a.levels) ? a.levels[k] : undefined;
      if (typeof vnd !== "number" || !Number.isInteger(vnd) || vnd < 1 || vnd > MAX_VND) {
        return { error: `${HR_LEVEL_LABEL[k]}: số tiền phải là số nguyên từ 1 đến 1.000.000.000 đồng` };
      }
      levels[k] = vnd;
    }
    amount = { type: "by_level", levels };
  } else {
    return { error: "Loại số tiền phải là cố định hoặc theo lương" };
  }
  if (!Array.isArray(v.schedule) || v.schedule.length < 1 || v.schedule.length > MAX_STEPS) {
    return { error: `Lịch trả phải có từ 1 đến ${MAX_STEPS} mốc` };
  }
  const schedule: ScheduleStep[] = [];
  const seen = new Set<string>();
  let total = 0;
  for (const s of v.schedule as unknown[]) {
    if (!isRecord(s) || typeof s.percent !== "number") return { error: "Mốc trả không hợp lệ" };
    const byDays = s.days !== undefined && s.days !== null;
    if (byDays) {
      if (typeof s.days !== "number" || !Number.isInteger(s.days) || s.days < 1 || s.days > MAX_DAYS) {
        return { error: `Số ngày của mốc phải là số nguyên từ 1 đến ${MAX_DAYS}` };
      }
    } else if (typeof s.months !== "number") return { error: "Mốc trả không hợp lệ" };
    else if (!Number.isInteger(s.months) || s.months < 0 || s.months > MAX_MONTHS) return { error: `Số tháng của mốc phải là số nguyên từ 0 đến ${MAX_MONTHS}` };
    if (!Number.isInteger(s.percent) || s.percent < 1 || s.percent > 100) return { error: "Phần trăm mỗi mốc phải là số nguyên từ 1 đến 100" };
    const step: ScheduleStep = byDays ? { months: 0, percent: s.percent, days: s.days as number } : { months: s.months as number, percent: s.percent };
    const key = stepKey(step.months, step.days);
    if (seen.has(key)) return { error: byDays ? "Hai mốc không được trùng số ngày" : "Hai mốc không được trùng số tháng" };
    seen.add(key);
    total += s.percent;
    schedule.push(step);
  }
  if (total !== 100) return { error: "Tổng phần trăm phải bằng 100" };
  schedule.sort((x, y) => stepRank(x) - stepRank(y));
  return { amount, schedule };
}

/**
 * Đọc mặc định công ty từ app_settings; phần thiếu/hỏng → DEFAULT_RULES của loại đó.
 * app_settings.value là TEXT → nhận chuỗi JSON (JSON hỏng → mặc định) hoặc object đã parse.
 */
export function parseDefaultRules(v: unknown): DefaultRules {
  let raw = v;
  if (typeof raw === "string") {
    try {
      raw = JSON.parse(raw);
    } catch {
      raw = null;
    }
  }
  const src = isRecord(raw) ? raw : {};
  const one = (kind: CommissionKind): CommissionRule | null => {
    if (!(kind in src)) return DEFAULT_RULES[kind];
    if (src[kind] === null) return null;
    const r = parseRule(src[kind], kind === "internal");
    return "error" in r ? DEFAULT_RULES[kind] : r;
  };
  return { internal: one("internal"), external: one("external") };
}

function daysInMonth(y: number, m: number): number {
  if (m === 2) return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0 ? 29 : 28;
  return [4, 6, 9, 11].includes(m) ? 30 : 31;
}

/** Cộng n tháng vào YYYY-MM-DD, kẹp cuối tháng (31/1 + 1 → 28/2). Không dùng Date (tránh lệch múi giờ). */
export function addMonthsClamped(ymd: string, n: number): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return null;
  const [y0, m, d] = ymd.split("-").map(Number);
  if (m < 1 || m > 12 || d < 1 || d > daysInMonth(y0, m)) return null;
  const m0 = m - 1 + n;
  const y = y0 + Math.floor(m0 / 12);
  const mm = (((m0 % 12) + 12) % 12) + 1;
  const dd = Math.min(d, daysInMonth(y, mm));
  return `${String(y).padStart(4, "0")}-${String(mm).padStart(2, "0")}-${String(dd).padStart(2, "0")}`;
}

/** Cộng n ngày vào YYYY-MM-DD (lịch thuần, không lệch múi giờ). Ngày sai → null. */
export function addDays(ymd: string, n: number): string | null {
  if (addMonthsClamped(ymd, 0) === null) return null;
  const [y, m, d] = ymd.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

/** Ngày đến hạn của mốc tính từ ngày đi làm. */
export function stepDue(start: string, months: number, days?: number | null): string | null {
  return days != null ? addDays(start, days) : addMonthsClamped(start, months);
}

/** Chia tổng theo lịch: sắp theo months, mỗi mốc làm tròn xuống, mốc cuối nhận phần dư. total null → amount null. */
export function splitSchedule(
  total: number | null,
  schedule: ScheduleStep[],
): (ScheduleStep & { amount: number | null })[] {
  const sorted = [...schedule].sort((a, b) => stepRank(a) - stepRank(b));
  let given = 0;
  return sorted.map((s, i) => {
    const unit = s.days !== undefined ? { days: s.days } : {};
    if (total === null) return { months: s.months, percent: s.percent, amount: null, ...unit };
    const amount = i === sorted.length - 1 ? total - given : Math.floor((total * s.percent) / 100);
    given += amount;
    return { months: s.months, percent: s.percent, amount, ...unit };
  });
}

export function computeAmount(
  rule: CommissionRule | null,
  baseSalary: number | null,
): { amount: number | null; issue: AmountIssue | null } {
  if (!rule) return { amount: null, issue: "no_rule" };
  if (rule.amount.type === "fixed") return { amount: rule.amount.vnd, issue: null };
  if (rule.amount.type === "by_level") return { amount: null, issue: "no_rule" }; // chưa chọn level (needsLevel)
  if (baseSalary === null || !(baseSalary > 0)) return { amount: null, issue: "no_salary" };
  // Số nguyên (multiple có ≤ 2 chữ số thập phân) — tránh sai số float làm hụt 1 đồng.
  return { amount: Math.floor((Math.round(rule.amount.multiple * 100) * baseSalary) / 100), issue: null };
}

/** Mức theo level + level đã chọn → số tiền cố định (cũng là snapshot lưu trên khoản). Chưa chọn / quy tắc khác → giữ nguyên. */
export function applyLevel(rule: CommissionRule | null, level: HrBonusLevel | null): CommissionRule | null {
  if (rule?.amount.type !== "by_level" || !level) return rule;
  return { amount: { type: "fixed", vnd: rule.amount.levels[level] }, schedule: rule.schedule };
}

/** Khoản chưa có tiền vì chưa chọn level: có quy tắc (rule_key) mà chưa ra số. Chưa đặt mức thì rule_key null. */
export function needsLevel(p: { status: PayoutStatus; amount: number | null; amount_issue: AmountIssue | null; rule_key: string | null }): boolean {
  return (p.status === "upcoming" || p.status === "due") && p.amount === null && p.amount_issue === "no_rule" && p.rule_key !== null;
}

/** Trạng thái hiển thị: upcoming đã tới hạn (≤ hôm nay) → due (phòng cron lỗi). */
export function effectiveStatus(p: { status: PayoutStatus; due_date: string | null }, today: string): PayoutStatus {
  return p.status === "upcoming" && p.due_date !== null && p.due_date <= today ? "due" : p.status;
}

/** Trạng thái sau khi sửa hạn: upcoming/due tính lại theo hạn mới (hạn ≤ hôm nay → due, còn lại upcoming); approved/paid/cancelled giữ nguyên. */
export function statusAfterDueEdit(status: PayoutStatus, newDue: string | null, today: string): PayoutStatus {
  if (status !== "upcoming" && status !== "due") return status;
  return newDue !== null && newDue <= today ? "due" : "upcoming";
}

export function milestoneLabel(months: number, days?: number | null): string {
  if (days != null) return `Đủ ${days} ngày`;
  return months === 0 ? "Ngay khi đi làm" : `Đủ ${months} tháng`;
}

// ── Ai được hưởng ──────────────────────────────────────────────────────────

export type StaffLite = { id: string; role: HrRole; display_name: string; ref_codes: string[] | null };
export type ReferrerLite = {
  id: string;
  name: string;
  kind: CommissionKind | null;
  ref_codes: string[];
  hr_user_id: string | null;
  active: boolean;
  rule: CommissionRule | null;
};
export type Beneficiary = {
  referrerId: string | null;
  hrUserId: string | null;
  name: string;
  kind: CommissionKind | null;
  override: CommissionRule | null;
};

/**
 * Người hưởng hoa hồng của mã ref `code`; không ai hưởng → null.
 * Mã tài khoản: Kế toán → internal; HR/Leader/Sếp → chỉ khi có referrer active gắn hr_user_id (ngoại lệ).
 * Mã không thuộc tài khoản: referrer độc lập đang hoạt động khớp mã (kind null = chưa phân loại).
 */
export function resolveBeneficiary(code: unknown, staff: StaffLite[], referrers: ReferrerLite[]): Beneficiary | null {
  const c = normalizeRefCode(code);
  if (!c) return null;
  const owner = resolveRefOwner(c, staff);
  if (owner) {
    const linked = referrers.find((x) => x.hr_user_id === owner.id);
    if (linked && !linked.active) return null; // ngừng hoạt động → không hưởng, kể cả Kế toán
    const r = linked;
    if (r) return { referrerId: r.id, hrUserId: owner.id, name: r.name, kind: r.kind ?? "internal", override: r.rule };
    if (owner.role === "accountant") {
      return { referrerId: null, hrUserId: owner.id, name: owner.display_name, kind: "internal", override: null };
    }
    return null;
  }
  const r = referrers.find((x) => x.hr_user_id === null && x.active && x.ref_codes.some((k) => normalizeRefCode(k) === c));
  return r ? { referrerId: r.id, hrUserId: null, name: r.name, kind: r.kind, override: r.rule } : null;
}

/** Ghi đè người > quy tắc job (theo loại) > mặc định công ty. Chưa phân loại (kind null) → không có quy tắc. */
export function pickRule(
  b: Beneficiary,
  jobRules: Partial<Record<CommissionKind, CommissionRule>>,
  defaults: DefaultRules,
): { rule: CommissionRule | null; source: "override" | "job" | "default" | null } {
  if (b.override) return { rule: b.override, source: "override" };
  if (!b.kind) return { rule: null, source: null };
  const job = jobRules[b.kind];
  if (job) return { rule: job, source: "job" };
  const def = defaults[b.kind];
  return def ? { rule: def, source: "default" } : { rule: null, source: null };
}

/** Hồ sơ đủ điều kiện sinh hoa hồng: đã nhận offer và không phải freelancer / theo dự án. */
export function isCommissionable(app: { offer_status: string | null; work_type: string | null }): boolean {
  return app.offer_status === "accepted" && app.work_type !== "freelancer";
}

/** Lương cơ bản của thư mời đã được Sếp duyệt; chưa duyệt / không có thư → null. */
export function approvedBaseSalary(
  row: { data: { baseSalary: number | null }; approval: { status: string } } | null,
): number | null {
  if (!row || row.approval.status !== "approved") return null;
  const s = row.data.baseSalary;
  return typeof s === "number" && s > 0 ? s : null;
}

/** Mã ref trên hồ sơ chưa thuộc tài khoản nào / referrer nào (kể cả ngừng hoạt động), gộp sau normalize. */
export function unknownRefCodes(
  codes: (string | null)[],
  staff: StaffLite[],
  referrers: ReferrerLite[],
): { code: string; count: number }[] {
  const known = new Set<string>();
  for (const u of staff) for (const k of u.ref_codes ?? []) known.add(normalizeRefCode(k) ?? "");
  for (const r of referrers) for (const k of r.ref_codes) known.add(normalizeRefCode(k) ?? "");
  const counts = new Map<string, number>();
  for (const raw of codes) {
    const c = normalizeRefCode(raw);
    if (!c || known.has(c)) continue;
    counts.set(c, (counts.get(c) ?? 0) + 1);
  }
  return [...counts].map(([code, count]) => ({ code, count })).sort((a, b) => b.count - a.count || a.code.localeCompare(b.code));
}

// ── Lập kế hoạch khoản ─────────────────────────────────────────────────────

/**
 * rule_key = ruleKey(quy tắc lúc sinh) lưu trên dòng khoản; amount_edited = đã sửa tay số tiền;
 * amount_issue = lý do chưa có số tiền (placeholder "Chưa đặt mức"). Thiếu → coi như không rõ nguồn.
 */
export type PayoutLite = {
  id: string;
  milestone_months: number;
  milestone_days?: number | null;
  status: PayoutStatus;
  due_date: string | null;
  rule_key?: string | null;
  amount_edited?: boolean;
  amount_issue?: AmountIssue | null;
};

/** Khoá ổn định của quy tắc (snapshot so sánh giữa các lần sinh); null → null. */
export function ruleKey(rule: CommissionRule | null): string | null {
  if (!rule) return null;
  const x = rule.amount;
  const a =
    x.type === "fixed" ? { type: "fixed", vnd: x.vnd }
    : x.type === "salary_multiple" ? { type: "salary_multiple", multiple: x.multiple }
    : { type: "by_level", levels: Object.fromEntries(HR_BONUS_LEVELS.map((l) => [l, x.levels[l]])) };
  const schedule = [...rule.schedule].sort((x, y) => stepRank(x) - stepRank(y))
    .map((x) => ({ months: x.months, percent: x.percent, ...(x.days !== undefined ? { days: x.days } : {}) }));
  return JSON.stringify({ amount: a, schedule });
}
export type PayoutDraft = {
  milestone_months: number;
  milestone_days?: number;
  percent: number;
  amount: number | null;
  amount_issue: AmountIssue | null;
  due_date: string | null;
  rule_key: string | null;
};

const OPEN: PayoutStatus[] = ["upcoming", "due"];

/**
 * Các khoản cần sinh mới + id cần xoá. replaceOpen (nút "Tính lại") xoá upcoming/due rồi sinh lại;
 * mốc đã có (approved/paid/…, trừ cancelled) không sinh trùng; mốc đến hạn sau ngày nghỉ bị bỏ.
 * Không có quy tắc → 1 dòng "Chưa đặt mức" (mốc 0, 100%).
 */
export function planPayouts(i: {
  existing: PayoutLite[];
  rule: CommissionRule | null;
  baseSalary: number | null;
  startDate: string | null;
  leftDate: string | null;
  replaceOpen: boolean;
}): { deleteIds: string[]; inserts: PayoutDraft[]; needsManual: boolean } {
  const deleteIds = i.replaceOpen ? i.existing.filter((p) => OPEN.includes(p.status)).map((p) => p.id) : [];
  const taken = new Set(
    i.existing.filter((p) => p.status !== "cancelled" && !deleteIds.includes(p.id)).map((p) => stepKey(p.milestone_months, p.milestone_days)),
  );
  // Đã có khoản approved/paid: chỉ sinh bù khi tất cả cùng snapshot quy tắc hiện tại, không sửa tay, không phải
  // placeholder; ngược lại giữ nguyên và báo cần xử lý tay (tránh trả chồng).
  const key = ruleKey(i.rule);
  const locked = i.existing.filter((p) => p.status === "approved" || p.status === "paid");
  if (locked.length && (key === null || locked.some((p) => p.rule_key !== key || p.amount_edited || p.amount_issue))) {
    return { deleteIds: [], inserts: [], needsManual: true }; // cần xử lý tay: không đụng gì
  }
  // Đã nghỉ nhưng chưa có ngày đi làm → không biết mốc nào còn hiệu lực: không sinh.
  if (i.leftDate && !i.startDate) return { deleteIds, inserts: [], needsManual: false };
  const { amount, issue } = computeAmount(i.rule, i.baseSalary);
  const schedule: ScheduleStep[] = i.rule ? i.rule.schedule : [{ months: 0, percent: 100 }];
  const inserts: PayoutDraft[] = [];
  for (const s of splitSchedule(amount, schedule)) {
    if (taken.has(stepKey(s.months, s.days))) continue;
    const due = i.startDate ? stepDue(i.startDate, s.months, s.days) : null;
    if (i.leftDate && due && due > i.leftDate) continue;
    inserts.push({ ...(s.days !== undefined ? { milestone_days: s.days } : {}), milestone_months: s.months, percent: s.percent, amount: s.amount, amount_issue: issue, due_date: due, rule_key: key });
  }
  return { deleteIds, inserts, needsManual: false };
}

/** Lý do lưu trên referral_placements.needs_manual_reason khi planPayouts trả needsManual. */
export const NEEDS_MANUAL_REASON = "Đã có khoản duyệt/đã trả theo quy tắc cũ hoặc đã sửa tay — chưa sinh các mốc còn lại";

/** Đổi ngày đi làm → ngày đến hạn mới của khoản upcoming/due (chỉ dòng đổi ngày). Route ghi kèm status "upcoming". */
export function rescheduleDueDates(existing: PayoutLite[], startDate: string | null): { id: string; due_date: string | null }[] {
  const out: { id: string; due_date: string | null }[] = [];
  for (const p of existing) {
    if (!OPEN.includes(p.status)) continue;
    const due = startDate ? stepDue(startDate, p.milestone_months, p.milestone_days) : null;
    if (due !== p.due_date) out.push({ id: p.id, due_date: due });
  }
  return out;
}

/** UV nghỉ: khoản chưa trả có ngày đến hạn SAU ngày nghỉ bị huỷ (nghỉ đúng ngày đến hạn vẫn đủ mốc). */
export function cancelOnLeave(existing: PayoutLite[], leftDate: string): string[] {
  return existing
    .filter((p) => p.status !== "paid" && p.status !== "cancelled" && p.due_date !== null && p.due_date > leftDate)
    .map((p) => p.id);
}

/** Khoản còn huỷ được (offer bị rút): upcoming | due | approved. */
export function cancellableIds(existing: PayoutLite[]): string[] {
  return existing.filter((p) => p.status === "upcoming" || p.status === "due" || p.status === "approved").map((p) => p.id);
}

/** Offer không còn "Đã nhận": chỉ tự huỷ khoản chưa duyệt (upcoming/due); approved giữ nguyên để xử lý tay. */
export function autoCancelIds(existing: PayoutLite[]): string[] {
  return existing.filter((p) => p.status === "upcoming" || p.status === "due").map((p) => p.id);
}

export function offerTransition(oldStatus: string | null, newStatus: string | null): "generate" | "cancel" | null {
  if (oldStatus !== "accepted" && newStatus === "accepted") return "generate";
  if (oldStatus === "accepted" && newStatus !== "accepted") return "cancel";
  return null;
}

// ── Thao tác khoản + dữ liệu người giới thiệu ─────────────────────────────

export type PayoutAction =
  | { action: "approve"; amount?: number }
  | { action: "cancel"; reason: string }
  | { action: "pay"; paid_date: string }
  | { action: "edit"; amount?: number; due_date?: string | null; note?: string };

/** Đọc body thao tác khoản; key lạ bị bỏ qua. approve.amount = số tiền người duyệt đang thấy (route so với số hiện tại). */
export function parsePayoutAction(v: unknown): PayoutAction | { error: string } {
  if (!isRecord(v)) return { error: "Yêu cầu không hợp lệ" };
  switch (v.action) {
    case "approve":
      return typeof v.amount === "number" ? { action: "approve", amount: v.amount } : { action: "approve" };
    case "cancel": {
      const reason = typeof v.reason === "string" ? v.reason.trim() : "";
      if (!reason || reason.length > 500) return { error: "Lý do huỷ phải từ 1 đến 500 ký tự" };
      return { action: "cancel", reason };
    }
    case "pay": {
      if (typeof v.paid_date !== "string" || !isValidDate(v.paid_date)) return { error: "Ngày chuyển khoản không hợp lệ" };
      return { action: "pay", paid_date: v.paid_date };
    }
    case "edit": {
      const out: Extract<PayoutAction, { action: "edit" }> = { action: "edit" };
      if (v.amount !== undefined) {
        if (typeof v.amount !== "number" || !Number.isInteger(v.amount) || v.amount < 0 || v.amount > MAX_VND) {
          return { error: "Số tiền phải là số nguyên từ 0 đến 1.000.000.000 đồng" };
        }
        out.amount = v.amount;
      }
      if (v.due_date !== undefined) {
        if (v.due_date !== null && (typeof v.due_date !== "string" || !isValidDate(v.due_date))) return { error: "Hạn thanh toán không hợp lệ" };
        out.due_date = v.due_date;
      }
      if (v.note !== undefined) {
        if (typeof v.note !== "string" || v.note.length > 1000) return { error: "Ghi chú tối đa 1000 ký tự" };
        out.note = v.note;
      }
      if (out.amount === undefined && out.due_date === undefined && out.note === undefined) return { error: "Không có gì để sửa" };
      return out;
    }
    default:
      return { error: "Thao tác không hợp lệ" };
  }
}

export type PayoutDenied = { code: "forbidden" | "state"; message: string };

export const HR_BOSS_ONLY_MSG = "Khoản của tài khoản HR chỉ Sếp được duyệt";
export const LEFT_BEFORE_DUE_MSG = "Ứng viên nghỉ trước hạn của đợt này — huỷ đợt thay vì trả";
export const PLATFORM_LEFT_MSG = "Platform báo người này đã nghỉ — nhập Ngày nghỉ việc trên hồ sơ trước";

export const SELF_PAYOUT_MSG = "Không tự duyệt/sửa/trả khoản hoa hồng của chính mình — nhờ Sếp";

/**
 * Khoản hoa hồng mà người đang thao tác chính là người hưởng: khoản gắn tài khoản của họ, referrer gắn tài khoản
 * của họ, hoặc mã ref trên hồ sơ là mã tài khoản của họ (vd. Kế toán Thảo qua "thaodtx").
 */
export function isSelfPayout(
  p: { hr_user_id: string | null },
  extra: { referrerHrUserId: string | null; referredBy: string | null },
  actor: { id: string | null; ref_codes: string[] | null },
): boolean {
  if (!actor.id) return false;
  if (p.hr_user_id === actor.id || extra.referrerHrUserId === actor.id) return true;
  return resolveRefOwner(extra.referredBy, [actor]) !== null;
}

/** Mọi cờ đều bắt buộc: quên truyền một cờ chặn thì không biên dịch được. */
export type PayoutGuard = { boss: boolean; self: boolean; hrBeneficiary: boolean; platformLeft: boolean; leftDate: string | null };

/**
 * Lỗi nếu người có quyền `perms` không được làm `a` trên khoản `p`; null = được.
 * code "forbidden" → 403 (thiếu quyền), "state" → 400 (sai trạng thái).
 * offerAccepted = offer của hồ sơ đang ở "Đã nhận"; không thì chỉ huỷ / ghi chú được (duyệt, chuyển khoản bị chặn).
 * actor.self = khoản của chính người thao tác (isSelfPayout): không phải Sếp thì không duyệt/sửa/trả được.
 * actor.hrBeneficiary = người nhận là tài khoản HR → chỉ Sếp duyệt (HR khác cũng không).
 * actor.platformLeft = Platform báo đã nghỉ mà hồ sơ chưa có ngày nghỉ → không ai duyệt/trả được, kể cả Sếp.
 * actor.leftDate = ngày nghỉ trên hồ sơ: đợt có hạn sau ngày này không duyệt/trả được
 * (ngày nghỉ lấy từ Platform không tự huỷ đợt đã duyệt nên phải chặn ở đây), cũng không sửa hạn được để lách.
 */
export function checkPayoutAction(
  perms: Set<PermissionKey>,
  p: { status: PayoutStatus; due_date: string | null; amount: number | null },
  a: PayoutAction,
  today: string,
  offerAccepted: boolean,
  actor: PayoutGuard,
): PayoutDenied | null {
  const forbidden = (message: string): PayoutDenied => ({ code: "forbidden", message });
  const state = (message: string): PayoutDenied => ({ code: "state", message });
  const OFFER_MSG = "Offer của ứng viên không còn ở Đã nhận — cần xử lý tay";
  const selfLocked = actor.self && !actor.boss;
  const leftBeforeDue = !!actor.leftDate && (!p.due_date || p.due_date > actor.leftDate);
  switch (a.action) {
    case "approve":
      if (!perms.has("referrals.manage")) return forbidden("Bạn không có quyền xác nhận khoản hoa hồng");
      if (selfLocked) return forbidden(SELF_PAYOUT_MSG);
      if (actor.hrBeneficiary && !actor.boss) return forbidden(HR_BOSS_ONLY_MSG);
      if (!offerAccepted) return state(OFFER_MSG);
      if (actor.platformLeft) return state(PLATFORM_LEFT_MSG);
      if (leftBeforeDue) return state(LEFT_BEFORE_DUE_MSG);
      if (effectiveStatus(p, today) !== "due") return state("Khoản chưa đến hạn hoặc không ở trạng thái chờ xác nhận");
      if (p.amount === null) return state("Khoản chưa có số tiền — hãy đặt mức hoặc chọn level trước");
      return null;
    case "cancel":
      if (!perms.has("referrals.manage")) return forbidden("Bạn không có quyền huỷ khoản hoa hồng");
      if (p.status === "paid") return state("Khoản đã chuyển khoản không thể huỷ");
      if (p.status === "cancelled") return state("Khoản đã huỷ rồi");
      return null;
    case "pay":
      if (!perms.has("referrals.pay")) return forbidden("Bạn không có quyền đánh dấu đã chuyển khoản");
      if (selfLocked) return forbidden(SELF_PAYOUT_MSG);
      if (p.status !== "approved") return state("Chỉ khoản đã được xác nhận còn làm mới đánh dấu chuyển khoản được");
      if (!offerAccepted) return state(OFFER_MSG);
      if (actor.platformLeft) return state(PLATFORM_LEFT_MSG);
      if (leftBeforeDue) return state(LEFT_BEFORE_DUE_MSG);
      if (a.paid_date > today) return state("Ngày chuyển khoản không được ở tương lai");
      return null;
    case "edit":
      if (!perms.has("referrals.pay")) return forbidden("Bạn không có quyền sửa số tiền / hạn khoản hoa hồng");
      if (selfLocked) return forbidden(SELF_PAYOUT_MSG);
      if (p.status === "cancelled") return state("Khoản đã huỷ không sửa được");
      if (a.due_date !== undefined && a.due_date !== p.due_date && leftBeforeDue) return state(LEFT_BEFORE_DUE_MSG);
      if (p.status === "paid" && (a.amount !== undefined || a.due_date !== undefined)) return state("Khoản đã chuyển khoản chỉ được sửa ghi chú");
      return null;
  }
}

/**
 * Trạng thái sau khi sửa khoản: người không phải Sếp sửa số tiền khoản đã duyệt → về "due" (phải duyệt lại);
 * đổi hạn → statusAfterDueEdit (upcoming/due theo hạn mới; approved/paid giữ nguyên).
 */
export function statusAfterPayoutEdit(
  status: PayoutStatus,
  e: { amountChanged: boolean; dueChanged: boolean; newDue: string | null; oldDue: string | null },
  boss: boolean,
  today: string,
): PayoutStatus {
  let s = status;
  if (e.amountChanged && s === "approved" && !boss) s = "due";
  if (e.dueChanged || s !== status) s = statusAfterDueEdit(s, e.dueChanged ? e.newDue : e.oldDue, today);
  return s;
}

/** Có khoản đã duyệt/đã trả → không đổi người giới thiệu của hồ sơ được. */
export function hasLockedPayout(rows: { status: PayoutStatus }[]): boolean {
  return rows.some((p) => p.status === "approved" || p.status === "paid");
}

export type ReferrerAuditEntry = { at: string; by_user_id: string | null; by_name: string; field: string; old: unknown; new: unknown };
const AUDIT_FIELDS = ["bank_info", "ref_codes", "hr_user_id", "kind", "active"] as const;

/** Dòng lịch sử cho các trường nhạy cảm (đổi tài khoản nhận tiền) đã thay đổi giữa bản cũ và bản mới. */
export function referrerAuditEntries(
  old: Record<(typeof AUDIT_FIELDS)[number], unknown>,
  next: Record<(typeof AUDIT_FIELDS)[number], unknown>,
  by: { id: string | null; name: string },
  at: string,
): ReferrerAuditEntry[] {
  const out: ReferrerAuditEntry[] = [];
  for (const f of AUDIT_FIELDS) {
    if (JSON.stringify(old[f] ?? null) === JSON.stringify(next[f] ?? null)) continue;
    out.push({ at, by_user_id: by.id, by_name: by.name, field: f, old: old[f] ?? null, new: next[f] ?? null });
  }
  return out;
}

/** Đổi thông tin chuyển khoản trong 30 ngày gần đây? */
export function bankChangedRecent(changedAt: string | null, nowMs: number): boolean {
  if (!changedAt) return false;
  const t = Date.parse(changedAt);
  return Number.isFinite(t) && nowMs - t <= 30 * 86_400_000 && nowMs - t >= -86_400_000;
}

export type ReferrerInput = {
  name: string;
  kind: CommissionKind | null;
  ref_codes: string[];
  hr_user_id: string | null;
  phone: string;
  email: string;
  bank_info: string;
  note: string;
  active: boolean;
  rule: CommissionRule | null;
};

export const REFERRER_BOSS_ONLY_MSG = "Chỉ Sếp được gắn tài khoản /hr hoặc đặt mức hoa hồng riêng cho người giới thiệu";

/**
 * Đọc + kiểm body tạo/sửa người giới thiệu (400 sai dữ liệu, 409 trùng mã / trùng liên kết tài khoản,
 * 403 người không phải Sếp đặt/đổi hr_user_id hoặc mức riêng). previous = bản đang lưu (sửa); không có = tạo mới.
 */
export function parseReferrerInput(
  v: unknown,
  ctx: {
    staff: StaffLite[];
    referrers: ReferrerLite[];
    selfId: string | null;
    actorIsBoss: boolean;
    previous?: { hr_user_id: string | null; rule: unknown; active: boolean } | null;
  },
): ReferrerInput | { error: string; status: 400 | 403 | 409 } {
  const bad = (error: string, status: 400 | 403 | 409 = 400) => ({ error, status });
  if (!isRecord(v)) return bad("Yêu cầu không hợp lệ");
  const name = typeof v.name === "string" ? v.name.trim() : "";
  if (!name || name.length > 120) return bad("Tên người giới thiệu phải từ 1 đến 120 ký tự");
  const kind = v.kind ?? null;
  if (kind !== null && kind !== "internal" && kind !== "external") return bad("Loại người giới thiệu không hợp lệ");
  const codes = parseRefCodes(v.ref_codes);
  if ("error" in codes) return bad(codes.error);

  const text = (x: unknown, label: string): string | { error: string } => {
    if (x === undefined || x === null) return "";
    if (typeof x !== "string" || x.trim().length > 500) return { error: `${label} tối đa 500 ký tự` };
    return x.trim();
  };
  const phone = text(v.phone, "Số điện thoại");
  const email = text(v.email, "Email");
  const bank = text(v.bank_info, "Thông tin chuyển khoản");
  const note = text(v.note, "Ghi chú");
  for (const t of [phone, email, bank, note]) if (typeof t !== "string") return bad(t.error);

  const hrUserId = v.hr_user_id ?? null;
  if (hrUserId !== null) {
    if (typeof hrUserId !== "string" || !ctx.staff.some((u) => u.id === hrUserId)) return bad("Tài khoản /hr không tồn tại");
    if (codes.length) return bad("Người giới thiệu gắn tài khoản /hr dùng mã của tài khoản, không có mã riêng");
    if (ctx.referrers.some((r) => r.hr_user_id === hrUserId && r.id !== ctx.selfId)) {
      return bad("Tài khoản này đã có hồ sơ người giới thiệu", 409);
    }
  } else if (!codes.length) {
    return bad("Cần ít nhất một mã ref");
  }
  const acct = findRefConflict(codes, ctx.staff, null);
  if (acct) return bad(`Mã ${acct.code} đã thuộc tài khoản ${acct.owner.display_name}`, 409);
  const other = findRefConflict(codes, ctx.referrers, ctx.selfId);
  if (other) return bad(`Mã ${other.code} đã thuộc người giới thiệu ${other.owner.name}`, 409);

  let rule: CommissionRule | null = null;
  if (v.rule !== undefined && v.rule !== null) {
    const r = parseRule(v.rule);
    if ("error" in r) return bad(r.error);
    rule = r;
  }
  if (v.active !== undefined && typeof v.active !== "boolean") return bad("Trạng thái hoạt động không hợp lệ");
  if (!ctx.actorIsBoss) {
    const prevHr = ctx.previous?.hr_user_id ?? null;
    const prevParsed = ctx.previous?.rule == null ? null : parseRule(ctx.previous.rule);
    const prevRule = prevParsed && !("error" in prevParsed) ? prevParsed : null;
    if (hrUserId !== prevHr || ruleKey(rule) !== ruleKey(prevRule)) return bad(REFERRER_BOSS_ONLY_MSG, 403);
    // Bật lại người giới thiệu đang gắn tài khoản /hr = cho tài khoản đó hưởng tiền → chỉ Sếp.
    if (hrUserId !== null && ctx.previous && !ctx.previous.active && v.active !== false) return bad(REFERRER_BOSS_ONLY_MSG, 403);
  }
  return {
    name,
    kind: hrUserId !== null ? "internal" : kind,
    ref_codes: codes,
    hr_user_id: hrUserId,
    phone: phone as string,
    email: email as string,
    bank_info: bank as string,
    note: note as string,
    active: v.active ?? true,
    rule,
  };
}

// ── Bảng Hoa hồng: lọc, tổng, đọc body hồ sơ ───────────────────────────────

/** statuses [] = mọi trạng thái; month "YYYY-MM" theo due_date. */
export type PayoutFilter = { statuses: PayoutStatus[]; beneficiaryKey: string | null; jobId: string | null; month: string | null; kind?: PayoutKind | "none" | null };

/** Khoá người hưởng: referrer_id, không có thì `user:<hr_user_id>`. */
export function beneficiaryKey(p: { referrer_id: string | null; hr_user_id: string | null }): string {
  return p.referrer_id ?? `user:${p.hr_user_id}`;
}

export function filterPayouts<
  T extends { status: PayoutStatus; amount: number | null; due_date: string | null; job_id: string | null; referrer_id: string | null; hr_user_id: string | null; beneficiary_kind?: PayoutKind | null },
>(rows: T[], f: PayoutFilter): { rows: T[]; total: number } {
  const out = rows.filter(
    (p) =>
      (f.statuses.length === 0 || f.statuses.includes(p.status)) &&
      (f.beneficiaryKey === null || beneficiaryKey(p) === f.beneficiaryKey) &&
      (f.jobId === null || p.job_id === f.jobId) &&
      (!f.kind || (p.beneficiary_kind ?? "none") === f.kind) &&
      (f.month === null || (p.due_date !== null && p.due_date.startsWith(f.month))),
  );
  return { rows: out, total: out.reduce((s, p) => s + (p.amount ?? 0), 0) };
}

/** Tổng đã trả / còn phải trả (upcoming|due|approved) theo người hưởng; khoản huỷ không tính. */
export function referrerTotals(
  rows: { status: PayoutStatus; amount: number | null; referrer_id: string | null; hr_user_id: string | null }[],
): Map<string, { paid: number; outstanding: number }> {
  const m = new Map<string, { paid: number; outstanding: number }>();
  for (const p of rows) {
    const key = beneficiaryKey(p);
    const t = m.get(key) ?? { paid: 0, outstanding: 0 };
    if (p.status === "paid") t.paid += p.amount ?? 0;
    else if (p.status !== "cancelled") t.outstanding += p.amount ?? 0;
    m.set(key, t);
  }
  return m;
}

/** Khoản đã duyệt nhưng offer không còn "Đã nhận": không tự huỷ, UI phải báo để xử lý tay. */
export function payoutNeedsAttention(status: PayoutStatus, offerStatus: string | null): boolean {
  return status === "approved" && offerStatus !== "accepted";
}

export type AppReferralPatch = { referred_by?: string | null; start_date?: string | null; left_date?: string | null; level?: HrBonusLevel; recalc?: true };

/** Đọc body PATCH hồ sơ (tab Hoa hồng); key lạ bỏ qua, cần ít nhất 1 thao tác. */
export function parseAppReferralPatch(
  v: unknown,
): AppReferralPatch | { error: string } {
  if (!isRecord(v)) return { error: "Yêu cầu không hợp lệ" };
  const out: AppReferralPatch = {};
  if (v.referred_by !== undefined) {
    if (v.referred_by !== null && typeof v.referred_by !== "string") return { error: "Mã người giới thiệu không hợp lệ" };
    out.referred_by = normalizeRefCode(v.referred_by);
  }
  for (const k of ["start_date", "left_date"] as const) {
    const x = v[k];
    if (x === undefined) continue;
    if (x !== null && (typeof x !== "string" || !isValidDate(x))) return { error: k === "start_date" ? "Ngày đi làm không hợp lệ" : "Ngày nghỉ việc không hợp lệ" };
    out[k] = x;
  }
  if (v.level !== undefined) {
    if (!isHrBonusLevel(v.level)) return { error: "Level không hợp lệ" };
    out.level = v.level;
  }
  if (v.recalc !== undefined) {
    if (v.recalc !== true) return { error: "recalc chỉ nhận true" };
    out.recalc = true;
  }
  if (Object.keys(out).length === 0) return { error: "Không có gì để cập nhật" };
  return out;
}

/** Ai nhận nhắc hoa hồng: due → người phụ trách (nếu có referrals.manage) → mặc định → mọi HR → Sếp; approved → Kế toán (referrals.pay) → Sếp. */
/** due: khoản giới thiệu tới hạn · hr_due: thưởng HR tới hạn · hr_cases: ca chờ Sếp chốt · hr_proposal: HR vừa gửi đề xuất · left: Platform báo nghỉ, thiếu ngày nghỉ. */
export type ReferralNotifyEvent = "due" | "approved" | "hr_due" | "hr_cases" | "hr_proposal" | "left";

export function referralNotifyTargets(i: {
  event: ReferralNotifyEvent;
  staff: RecipientStaff[];
  perms: Map<HrRole, Set<PermissionKey>>;
  assigneeId: string | null;
  defaultAssigneeId: string | null;
}): string[] {
  const live = i.staff.filter((u) => !u.disabled);
  const can = (u: RecipientStaff, k: PermissionKey) => !!i.perms.get(u.role)?.has(k);
  const boss = () => live.filter((u) => u.role === "boss").map((u) => u.id);
  if (i.event === "approved") {
    const acc = live.filter((u) => u.role === "accountant" && can(u, "referrals.pay")).map((u) => u.id);
    return acc.length ? acc : boss();
  }
  if (i.event === "hr_due" || i.event === "hr_cases" || i.event === "hr_proposal") return boss(); // tiền của HR: nhắc Sếp, không nhắc HR
  for (const id of [i.assigneeId, i.defaultAssigneeId]) {
    const u = id ? live.find((x) => x.id === id) : undefined;
    if (u && can(u, "referrals.manage")) return [u.id];
  }
  const hr = live.filter((u) => u.role === "hr" && can(u, "referrals.manage")).map((u) => u.id);
  return hr.length ? hr : boss();
}
