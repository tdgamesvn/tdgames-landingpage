// Logic thuần (không I/O) cho link ứng viên tự xác nhận/từ chối offer.
// Mã 32 byte ngẫu nhiên (base64url); DB chỉ lưu SHA-256 hex.

/** Chỗ giữ link trong bản nháp mail; khi gửi thật được thay bằng link có mã. */
export const OFFER_LINK_PLACEHOLDER = "https://tdgamestudio.com/offer/…";

export function offerLinkUrl(token: string): string {
  return `https://tdgamestudio.com/offer/${token}`;
}

export function newOfferToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export async function hashOfferToken(token: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, "0")).join("");
}

export function isValidOfferToken(token: string): boolean {
  return /^[A-Za-z0-9_-]{40,64}$/.test(token);
}

/** Thay MỌI chỗ giữ link bằng link thật; `injected` = có thay ít nhất 1 chỗ. */
export function injectOfferLink(text: string, token: string): { text: string; injected: boolean } {
  if (!text.includes(OFFER_LINK_PLACEHOLDER)) return { text, injected: false };
  return { text: text.split(OFFER_LINK_PLACEHOLDER).join(offerLinkUrl(token)), injected: true };
}

/** Che mã trong link thật (dùng cho bản lưu lịch sử mail: nhân viên xem lịch sử không được thấy mã). */
export function maskOfferLinks(text: string): string {
  return text.replace(/\/offer\/[A-Za-z0-9_-]{40,64}/g, "/offer/••••••");
}

export type OfferLinkRow = {
  expires_on: string;
  revoked_at: string | null;
  used_at: string | null;
  choice: "accepted" | "declined" | null;
};

/** Câu thay chỗ giữ link khi offer đã có kết quả (không tạo link). */
export const OFFER_LINK_FALLBACK_TEXT = "(liên hệ HR để xác nhận)";

/** answered: đã trả lời; closed: huỷ / quá hạn / offer không còn pending / hồ sơ không còn ở cột Offer; còn lại open. So chuỗi YYYY-MM-DD = so ngày. */
export function offerLinkState(
  link: OfferLinkRow,
  offerStatus: string | null,
  todayVn: string,
  appStatus: string | null,
): "open" | "answered" | "closed" {
  if (link.used_at) return "answered";
  if (link.revoked_at || todayVn > link.expires_on || offerStatus !== "pending" || appStatus !== "offer") return "closed";
  return "open";
}
