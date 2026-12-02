// Ứng viên tự xác nhận / từ chối offer qua link — phần thuần (không I/O, không server-only):
// đọc body POST, câu ghi lên hồ sơ, dòng người liên hệ, dữ liệu trang công khai.
// Trang công khai KHÔNG có lương, email, SĐT của ứng viên.

import { HIRING_EMAIL } from "./hr-email-base.ts";
import { offerContactUser, type OfferContactUser } from "./hr-email-templates.ts";
import { formatDateVi, formatStartVi } from "./offer-letter.ts";
import { offerLinkState, type OfferLinkRow } from "./offer-link.ts";

export type OfferChoice = "accepted" | "declined";

/** Người làm ghi trên hồ sơ khi ứng viên trả lời qua link. */
export const OFFER_RESPONSE_AUTHOR = "Ứng viên (qua link)";

export const MAX_REASON_CHARS = 1000;

/** "HH:MM dd/mm/yyyy" theo giờ Việt Nam (UTC+7). */
export function vnTimeStamp(at: Date): string {
  const d = new Date(at.getTime() + 7 * 60 * 60 * 1000);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${p(d.getUTCHours())}:${p(d.getUTCMinutes())} ${p(d.getUTCDate())}/${p(d.getUTCMonth() + 1)}/${d.getUTCFullYear()}`;
}

/** Comment ghi lên hồ sơ; lý do chỉ dùng khi từ chối. */
export function buildResponseComment(choice: OfferChoice, reason: string, at: Date): string {
  const when = vnTimeStamp(at);
  if (choice === "accepted") return `Ứng viên tự xác nhận nhận việc qua link lúc ${when}`;
  return `Ứng viên từ chối offer qua link lúc ${when} — Lý do: ${reason.trim() || "(không ghi)"}`;
}

/** Body POST `{ choice, reason? }`: choice phải đúng "accepted"/"declined"; reason trim + cắt 1000 ký tự. */
export function parseChoiceBody(body: unknown): { choice: OfferChoice; reason: string } | { error: string } {
  if (!body || typeof body !== "object" || Array.isArray(body)) return { error: "Dữ liệu không hợp lệ" };
  const b = body as Record<string, unknown>;
  if (b.choice !== "accepted" && b.choice !== "declined") return { error: "Lựa chọn không hợp lệ" };
  const raw = typeof b.reason === "string" ? b.reason.trim() : "";
  const reason = Array.from(raw).slice(0, MAX_REASON_CHARS).join("").trim();
  return { choice: b.choice, reason };
}

/**
 * Người liên hệ trên trang công khai: cùng luật với mail offer (`offerContactUser`) nhưng chỉ
 * "{tên} · {email công việc}" (không SĐT); không có → Phòng Nhân sự.
 */
export function offerContactText(sender: OfferContactUser | null, users: OfferContactUser[]): string {
  const u = offerContactUser(sender, users);
  const line = u ? [u.display_name, u.email].map((x) => (x ?? "").trim()).filter(Boolean).join(" · ") : "";
  return line || `Phòng Nhân sự · ${HIRING_EMAIL}`;
}

export type OfferView = {
  state: "open" | "answered" | "closed";
  candidate_name: string;
  position: string;
  start: string;
  confirm_by: string;
  choice: OfferChoice | null;
  answered_at: string | null;
  contact: string;
};

/** Dữ liệu GET /api/offer/[token]: thư mời (nếu có) trước, rơi về hồ sơ. */
export function buildOfferView(input: {
  link: OfferLinkRow;
  offerStatus: string | null;
  appStatus: string | null;
  todayVn: string;
  letter: { candidateName: string; jobTitle: string; startDate: string; startTime: string } | null;
  fullName: string;
  jobTitle: string;
  contact: string;
}): OfferView {
  const { link, letter } = input;
  return {
    state: offerLinkState(link, input.offerStatus, input.todayVn, input.appStatus),
    candidate_name: letter?.candidateName.trim() || input.fullName.trim(),
    position: letter?.jobTitle.trim() || input.jobTitle.trim(),
    start: letter ? formatStartVi(letter.startDate, letter.startTime) : "",
    confirm_by: formatDateVi(link.expires_on),
    choice: link.used_at ? link.choice : null,
    answered_at: link.used_at,
    contact: input.contact,
  };
}

/** Lý do từ chối đưa vào Discord: gỡ markdown/link che (backslash trước ký tự đặc biệt), xuống dòng → dấu cách. */
export function escapeDiscordText(text: string): string {
  return text.replace(/\s*[\r\n]+\s*/g, " ").replace(/[*_~`|>\[\]()#\\]/g, "\\$&");
}
