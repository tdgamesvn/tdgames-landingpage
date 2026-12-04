/**
 * Hạn phản hồi ứng viên (sếp chốt 2026-12-04) — phần thuần (không I/O).
 * Hồ sơ New / Reviewing quá 5 ngày làm việc (tính từ ngày nộp, giờ VN) mà HR chưa gửi mail tay nào →
 * mail `response_expired` + New → "Chưa xem – hết hạn", Reviewing → "Lưu hồ sơ".
 * Mail "Hồ sơ đang được xem xét" (on_hold) gia hạn: ngày gửi + 5 ngày làm việc.
 * Route: GET /api/hr/applications/expire (cron 9h T2–T6). Spec docs/superpowers/specs/2026-12-04-hr-response-deadline-design.md
 */

import { isValidEmail } from "./hr-email.ts";
import { addWorkingDays, vnDateString } from "./offer-letter.ts";

export const RESPONSE_WORKING_DAYS = 5;
/** Trạng thái "Chưa xem – hết hạn" (kind lost) — tạo ở migration 20261204000000_response_deadline.sql. */
export const UNREVIEWED_STATUS = "unreviewed_expired";
/** app_settings: "off" = tắt tự đóng; không có dòng = bật. */
export const AUTO_EXPIRE_KEY = "hr_auto_expire";
/** Tối đa hồ sơ mỗi request (~2s/hồ sơ, dưới timeout proxy ~100s); workflow gọi lại khi còn `remaining`. */
export const EXPIRE_MAX = 15;
/** Nghỉ giữa 2 mail (tránh dồn Resend). */
export const EXPIRE_GAP_MS = 600;

/** Mail hệ thống tự gửi — không tính là "công ty đã phản hồi". */
export const NON_REPLY_MAIL_KINDS: readonly string[] = [
  "application_received",
  "duplicate_rejection",
  "freelance_received",
  "freelance_not_open",
  "response_expired",
];

const TARGET: Record<string, ExpireTargetStatus> = { new: UNREVIEWED_STATUS, reviewing: "talent_pool" };
const STATUS_LABEL: Record<string, string> = { new: "New", reviewing: "Reviewing" };
const TARGET_LABEL: Record<string, string> = { [UNREVIEWED_STATUS]: "Chưa xem – hết hạn", talent_pool: "Lưu hồ sơ" };

export type ExpireTargetStatus = "unreviewed_expired" | "talent_pool";
export type ExpireApp = {
  id: string;
  status: string;
  work_type: string | null;
  created_at: string;
  /** Lần đổi cột gần nhất (trigger DB). Dùng để biết HR mở lại hồ sơ sau mail hết hạn. */
  status_changed_at?: string | null;
};
export type ExpireMail = { kind: string; created_at: string };

export function isAutoExpireEnabled(v: unknown): boolean {
  return v !== "off";
}

export function expireTarget(status: string): ExpireTargetStatus | null {
  return TARGET[status] ?? null;
}

const vnDay = (iso: string) => vnDateString(new Date(iso));

/**
 * Hạn phản hồi "YYYY-MM-DD"; null = không thuộc diện (status khác New/Reviewing, freelancer)
 * hoặc HR đã phản hồi (có mail ngoài mail tự động, trừ on_hold — on_hold chỉ gia hạn).
 */
export function responseDue(app: ExpireApp, mails: ExpireMail[]): string | null {
  if (!expireTarget(app.status) || app.work_type === "freelancer") return null;
  // Đã gửi mail hết hạn mà HR kéo hồ sơ về New/Reviewing sau đó → HR chủ động xem lại, không đóng lần 2.
  // (Status không đổi từ lúc gửi mail = lần trước chuyển cột lỗi → vẫn xét để chuyển lại, không gửi mail nữa.)
  const expiredMail = mails.filter((m) => m.kind === "response_expired").map((m) => m.created_at).sort().at(-1);
  if (expiredMail && app.status_changed_at && Date.parse(app.status_changed_at) > Date.parse(expiredMail)) return null;
  let due = addWorkingDays(vnDay(app.created_at), RESPONSE_WORKING_DAYS);
  for (const m of mails) {
    if (NON_REPLY_MAIL_KINDS.includes(m.kind)) continue;
    if (m.kind !== "on_hold") return null;
    const held = addWorkingDays(vnDay(m.created_at), RESPONSE_WORKING_DAYS);
    if (held > due) due = held;
  }
  return due;
}

/** "due" = hạn ≤ hôm nay (xử lý ngay); "tomorrow" = hạn đúng ngày làm việc kế tiếp (báo HR trước). */
export function classifyExpire(
  app: ExpireApp,
  mails: ExpireMail[],
  todayVn: string,
): { state: "due" | "tomorrow"; due: string; target: ExpireTargetStatus } | null {
  const due = responseDue(app, mails);
  const target = expireTarget(app.status);
  if (!due || !target) return null;
  if (due <= todayVn) return { state: "due", due, target };
  if (due === addWorkingDays(todayVn, 1)) return { state: "tomorrow", due, target };
  return null;
}

export function expireMailAction(i: { email: string | null | undefined; alreadyMailed: boolean }): "send" | "already_mailed" | "no_email" {
  if (i.alreadyMailed) return "already_mailed";
  if (!isValidEmail(i.email)) return "no_email";
  return "send";
}

/** Tin Discord sau khi tự đóng (kênh hr, không tag). */
export function expireSummary(i: { moved: { name: string; job: string; target: string }[]; mailed: number; failed: number }): string {
  const count = (t: string) => i.moved.filter((m) => m.target === t).length;
  const head =
    `⏳ Đã tự đóng ${i.moved.length} hồ sơ quá 5 ngày làm việc chưa phản hồi ` +
    `(Chưa xem – hết hạn: ${count(UNREVIEWED_STATUS)}, Lưu hồ sơ: ${count("talent_pool")}; gửi mail ${i.mailed}` +
    `${i.failed ? `, lỗi ${i.failed}` : ""})`;
  const lines = i.moved.map((m) => `• ${m.name || "(không tên)"} → ${m.job} — ${TARGET_LABEL[m.target] ?? m.target}`);
  return [head, ...lines].join("\n");
}

/** Báo trước hồ sơ sẽ tự đóng vào ngày làm việc kế tiếp; rỗng → "". */
export function tomorrowSummary(list: { name: string; job: string; status: string }[]): string {
  if (!list.length) return "";
  return [
    `🔔 Mai tự đóng ${list.length} hồ sơ nếu chưa ai xử lý (kéo sang cột khác hoặc gửi mail để giữ lại):`,
    ...list.map((a) => `• ${a.name || "(không tên)"} → ${a.job} (${STATUS_LABEL[a.status] ?? a.status})`),
  ].join("\n");
}
