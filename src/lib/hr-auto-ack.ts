/**
 * Mail "Cảm ơn ứng tuyển" tự động — phần thuần (không I/O). Gửi thật ở `hr-auto-ack-send.ts`.
 */

import { isValidEmail } from "./hr-email.ts";

/** app_settings key bật/tắt. Giá trị "off" = tắt; không có dòng / giá trị khác = BẬT. */
export const AUTO_ACK_KEY = "hr_auto_ack";

/** Cột sent_by của mail do hệ thống gửi. */
export const AUTO_ACK_SENT_BY = "Hệ thống (tự động)";

/** Cửa sổ chống gửi trùng (cùng email + cùng job). */
export const AUTO_ACK_DEDUPE_HOURS = 24;

export function isAutoAckEnabled(value: unknown): boolean {
  return !(typeof value === "string" && value.trim().toLowerCase() === "off");
}

/** Trần toàn hệ thống: số mail ack tối đa mỗi giờ (chống dùng form làm relay). */
export const AUTO_ACK_HOURLY_CAP = 30;
/** Trần theo IP: số mail ack tối đa / IP / 24 giờ (in-memory). */
export const AUTO_ACK_IP_MAX = 3;

/** Chặt hơn isValidEmail, chỉ cho mail ack: đúng 1 địa chỉ, không ký tự phân tách / ngoặc / dấu nháy / khoảng trắng, ≤ 254. */
export function isStrictAckEmail(email: string | null | undefined): boolean {
  if (typeof email !== "string") return false;
  const e = email.trim();
  if (e.length === 0 || e.length > 254) return false;
  if (/[\s,;<>"'+]/.test(e)) return false;
  return isValidEmail(e);
}

/** Tên hợp lệ cho lời chào mail ack: chỉ chữ cái (kể cả tiếng Việt có dấu), khoảng trắng, gạch nối, nháy đơn. */
const SAFE_NAME = /^[\p{L}\p{M}' -]{1,60}$/u;

/**
 * Tên ứng viên đưa vào mail ack (form công khai — không tin): allowlist chữ cái; có bất kỳ ký tự nào khác
 * (dấu chấm, số, @, /, ký hiệu…) hoặc dài quá 60 → "bạn". Chặn dùng tên làm kênh chèn link/quảng cáo.
 */
export function sanitizeAckName(name: string | null | undefined): string {
  const clean = String(name ?? "")
    .replace(/[\u0000-\u001f\u007f-\u009f]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return clean && SAFE_NAME.test(clean) ? clean : "bạn";
}

export type AckDecision =
  | { send: true }
  | { send: false; reason: "disabled" | "invalid_email" | "job_inactive" | "duplicate" | "hourly_cap" };

/**
 * Quyết định có gửi mail ack không. `recentCount` = số mail ack cùng email trong 24 giờ qua (MỌI job);
 * `hourlyCount` = số mail ack toàn hệ thống trong 1 giờ qua.
 */
export function shouldSendAck(input: {
  enabled: boolean;
  email: string | null | undefined;
  recentCount: number;
  jobActive?: boolean;
  hourlyCount?: number;
}): AckDecision {
  if (!input.enabled) return { send: false, reason: "disabled" };
  if (input.jobActive === false) return { send: false, reason: "job_inactive" };
  if (!isStrictAckEmail(input.email)) return { send: false, reason: "invalid_email" };
  if (input.recentCount > 0) return { send: false, reason: "duplicate" };
  if ((input.hourlyCount ?? 0) >= AUTO_ACK_HOURLY_CAP) return { send: false, reason: "hourly_cap" };
  return { send: true };
}

/** Mail cảm ơn tự động khi nhận đơn — chung chống trùng 24 giờ / hộp thư (mỗi hộp thư 1 mail cảm ơn / ngày). */
export const ACK_KINDS = ["application_received", "freelance_received", "freelance_not_open"] as const;
export type AckKind = (typeof ACK_KINDS)[number];

/**
 * Ứng viên chọn hình thức Freelancer: luôn vào kho freelancer (status 'freelancer', tab Freelancer — 2026-11-05).
 * Job nhận freelancer → mail "sẽ xem xét, phù hợp sẽ liên hệ"; chưa nhận → nhãn "Job chưa mở freelance" +
 * mail "chưa mở freelance, lưu liên hệ" (sếp chốt 2026-11-04).
 * Không phải freelancer → null (đơn đi như cũ: status new + mail application_received).
 */
export function freelanceIntake(
  workType: unknown,
  acceptsFreelance: boolean | null | undefined,
): { status: "freelancer"; jobOpen: boolean; ackKind: Exclude<AckKind, "application_received"> } | null {
  if (workType !== "freelancer") return null;
  const jobOpen = acceptsFreelance === true;
  return { status: "freelancer", jobOpen, ackKind: jobOpen ? "freelance_received" : "freelance_not_open" };
}

/** Mail tự động lúc nộp đơn: mail cảm ơn + "Vị trí đã tuyển đủ" (is_filled) / "tạm dừng tuyển" (is_paused) — chung chống trùng 24 giờ / hộp thư. */
export const ACK_SEND_KINDS = [...ACK_KINDS, "position_filled", "position_paused"] as const;
export type AckSendKind = (typeof ACK_SEND_KINDS)[number];

/**
 * Job đã tuyển đủ (`jobs.is_filled`, sếp chốt 2026-12-04): vẫn nhận đơn để lưu data — đơn fulltime/parttime vào thẳng
 * "Lưu hồ sơ" + mail "Vị trí đã tuyển đủ" thay mail cảm ơn. Freelancer theo luồng freelancer; job chưa đủ → null.
 * Job tạm dừng (`jobs.is_paused`, 2026-12-23): như trên nhưng mail "Vị trí tạm dừng tuyển".
 */
export function filledIntake(
  job: { is_filled?: boolean | null; is_paused?: boolean | null } | null,
  workType: unknown,
): { status: "talent_pool"; ackKind: "position_filled" | "position_paused" } | null {
  if (!job || workType === "freelancer") return null;
  if (job.is_filled === true) return { status: "talent_pool", ackKind: "position_filled" };
  if (job.is_paused === true) return { status: "talent_pool", ackKind: "position_paused" };
  return null;
}

/** Job nhận freelancer: bật "Nhận freelancer", hoặc bản thân job là loại freelancer. */
export function jobAcceptsFreelance(job: { type?: string | null; accepts_freelance?: boolean | null } | null): boolean {
  return !!job && (job.accepts_freelance === true || job.type === "freelancer");
}
