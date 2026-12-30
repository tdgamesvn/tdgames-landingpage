// Logic thuần (không I/O) nối /hr với TD Games Platform: map lương, ngày, việc cần làm.
import { addDays, isValidDate, type OfferLetterData } from "./offer-letter.ts";
import { prevWorkingDay } from "./hr-onboarding.ts";

export type PlatformSalaryItem = { component_name: string; amount: number };
export type PlatformSteps = {
  invited_at: string | null;
  work_email_at: string | null;
  password_set_at: string | null;
  profile_done_at: string | null;
  rules_done_at: string | null;
  discord_at: string | null;
  accounting_done_at: string | null;
};
export type PlatformStatus = {
  hiring_ref: string;
  employee_id: string;
  status: string;
  onboarding_status: string | null;
  suggested_email: string | null;
  work_email: string | null;
  start_date: string | null;
  /** Ngày làm việc cuối. Platform bản cũ chưa trả trường này. */
  left_date?: string | null;
  steps: PlatformSteps;
};

const OVERTIME = "Tăng ca";
// Khoá chuẩn hoá (thường, bỏ dấu, bỏ "phu cap ") → tên khoản Platform (payroll nhận theo tên).
const NAME_MAP: Record<string, string> = {
  "xang xe": "Phụ cấp xăng xe",
  "dien thoai": "Phụ cấp điện thoại",
  "an trua": "Phụ cấp ăn trưa",
  "an ca": "Phụ cấp ăn trưa",
  "trang phuc": "Phụ cấp trang phục",
  kpi: "Phụ cấp năng suất (KPI)",
  "nang suat (kpi)": "Phụ cấp năng suất (KPI)",
  "nang suat": "Phụ cấp năng suất (KPI)",
  khac: OVERTIME,
  "tang ca": OVERTIME,
  "tang ca mac dinh": OVERTIME,
};

function normName(s: string): string {
  return s
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .replace(/đ/g, "d")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^phu cap /, "");
}

export function mapOfferSalary(d: OfferLetterData): {
  items: PlatformSalaryItem[];
  skipped: string[];
  blocked: null | "net" | "probation_pct" | "empty";
} {
  if (d.salaryBasis === "net") return { items: [], skipped: [], blocked: "net" };
  const pct = /(\d{1,3})\s*%/.exec(d.probationNote || "");
  if (pct && Number(pct[1]) !== 100) return { items: [], skipped: [], blocked: "probation_pct" };

  const sums = new Map<string, number>();
  const skipped: string[] = [];
  if (d.baseSalary && d.baseSalary > 0) sums.set("Lương cơ bản", d.baseSalary);
  for (const a of d.allowances || []) {
    if (!a.amount || a.amount <= 0) continue;
    const target = NAME_MAP[normName(a.name)];
    if (!target) {
      skipped.push(a.name);
      continue;
    }
    sums.set(target, (sums.get(target) || 0) + a.amount);
  }
  const items = [...sums].map(([component_name, amount]) => ({ component_name, amount }));
  if (items.length === 0 && skipped.length === 0) return { items, skipped, blocked: "empty" };
  return { items, skipped, blocked: null };
}

function addMonthsClamped(date: string, months: number): string {
  const [y, m, day] = date.split("-").map(Number);
  const total = y * 12 + (m - 1) + months;
  const ty = Math.floor(total / 12);
  const tm = (total % 12) + 1;
  const last = new Date(Date.UTC(ty, tm, 0)).getUTCDate();
  const dd = Math.min(day, last);
  return `${ty}-${String(tm).padStart(2, "0")}-${String(dd).padStart(2, "0")}`;
}

export function probationEndFrom(start: string, probationNote: string, level: string): string {
  const m = /(\d{1,2})\s*tháng/i.exec(probationNote || "");
  const months = m ? Number(m[1]) : /intern/i.test(level || "") ? 3 : 2;
  return addMonthsClamped(start, months);
}

type PlatformDatesLocal = {
  /** Ngày đang có ở /hr. */
  start: string | null;
  left: string | null;
  /** Ngày Platform trả về ở lần đồng bộ trước (null = chưa có). */
  platform_start: string | null;
  platform_left: string | null;
};
export type PlatformDateChanges = {
  start_date?: string;
  left_date?: string | null;
  seen: { platform_start_date?: string; platform_left_date?: string | null };
};

/**
 * Platform là chuẩn: ngày bên đó khác lần đồng bộ trước → lấy về /hr. Không khác → giữ ngày ở /hr
 * (HR vừa sửa mà chưa đẩy sang được). Ngày nghỉ chỉ nhận khi Platform báo đã nghỉ; Platform rút lại
 * thì chỉ xoá ngày do chính Platform ghi. null = không có gì để ghi.
 */
export function platformDateChanges(local: PlatformDatesLocal, s: PlatformStatus): PlatformDateChanges | null {
  const out: PlatformDateChanges = { seen: {} };
  if (s.start_date && isValidDate(s.start_date) && s.start_date !== local.platform_start) {
    out.seen.platform_start_date = s.start_date;
    if (s.start_date !== local.start) out.start_date = s.start_date;
  }
  const knowsLeft = s.left_date !== undefined && (s.status === "active" || s.status === "inactive") && (!s.left_date || isValidDate(s.left_date));
  const left = (s.status === "inactive" && s.left_date) || null;
  if (knowsLeft && left !== local.platform_left) {
    out.seen.platform_left_date = left;
    if (left ? left !== local.left : local.left === local.platform_left) out.left_date = left;
  }
  return Object.keys(out.seen).length ? out : null;
}

export function isPlatformReady(s: PlatformStatus): boolean {
  return s.steps.rules_done_at !== null;
}

const WEEKDAY_VI = ["Chủ Nhật", "Thứ Hai", "Thứ Ba", "Thứ Tư", "Thứ Năm", "Thứ Sáu", "Thứ Bảy"];

function ddmm(date: string): string {
  return `${date.slice(8, 10)}/${date.slice(5, 7)}`;
}

export function subjectDayLabel(start: string, todayVn: string): string {
  const wd = WEEKDAY_VI[new Date(`${start}T00:00:00Z`).getUTCDay()];
  const label = `${wd} ${ddmm(start)}`;
  return isValidDate(todayVn) && addDays(todayVn, 1) === start ? `ngày mai (${label})` : label;
}

export function hrAlertDate(start: string): string {
  return prevWorkingDay(prevWorkingDay(prevWorkingDay(start)));
}

function invitedDdmm(iso: string): string {
  const t = new Date(new Date(iso).getTime() + 7 * 3600 * 1000);
  return Number.isNaN(t.getTime()) ? "" : ddmm(t.toISOString().slice(0, 10));
}

export function todoLines(s: PlatformStatus | null, offerWorkEmailNote: string): string {
  const lines: string[] = [];
  const note = (offerWorkEmailNote || "").trim();
  if (!s || (!s.steps.invited_at && !s.work_email)) {
    lines.push("- Hoàn tất các bước trong mail mời của TD Games (nếu có)");
    if (note) lines.push(`- Email công việc: ${note}`);
  } else if (s.steps.rules_done_at) {
    lines.push("- ✅ Bạn đã hoàn tất các bước chuẩn bị trên TD Games Platform");
  } else if (s.onboarding_status === "awaiting_work_email" || !s.work_email) {
    const day = s.steps.invited_at ? invitedDdmm(s.steps.invited_at) : "";
    const addr = s.suggested_email ? ` ${s.suggested_email}` : "";
    lines.push(
      `- Tạo Gmail${addr} rồi bấm nút "Điền email công việc" trong mail "Chào mừng bạn đến TD Games — bước đầu tiên" đã gửi tới email cá nhân của bạn${day ? ` ngày ${day}` : ""}. Không thấy mail (kể cả mục Spam/Quảng cáo) thì trả lời mail này để HR gửi lại.`,
    );
  } else {
    lines.push(
      `- Mở mail mời vào TD Games Platform trong hộp ${s.work_email}: đặt mật khẩu, điền hồ sơ, đọc nội quy, kết nối Discord. Link hết hạn thì trả lời mail này để HR gửi lại.`,
    );
  }
  return lines.join("\n");
}
