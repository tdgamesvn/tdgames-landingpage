// Nhắc team trả lời chat website (sếp yêu cầu 2026-12-04 sau vụ khách Jovin chờ 8 ngày) — luật thuần + câu chữ.
// - Khách/ứng viên vừa cần người → báo Discord ngay (chatNeedMessage, gọi cùng lúc với chuông).
// - Cron 10 phút: trong giờ trực, luồng cần người chờ ≥30 phút → 1 tin Discord + chuông liệt kê mọi luồng đang chờ,
//   lặp lại mỗi 2 giờ tới khi có người trả lời / đóng. Tin nhắn đêm → nhắc lúc mở giờ trực sáng hôm sau.
import { CHAT_HOURS_DEFAULT, isWithinHours, type ChatAudience, type ChatHours, type ChatStatus } from "./chat.ts";

export const CHAT_REMIND_AFTER_MIN = 30;
export const CHAT_REMIND_GAP_MIN = 120;
const MAX_LINES = 10;

export type RemindThread = {
  id: string;
  audience: ChatAudience;
  status: ChatStatus;
  needs_human: boolean;
  merged_into: string | null;
  last_message_at: string;
  last_remind_at: string | null;
  name: string | null;
  email: string | null;
  country: string | null;
  last_preview: string | null;
};

export function countryFlag(cc: string | null): string {
  if (!cc || !/^[A-Z]{2}$/.test(cc) || cc === "XX" || cc === "T1") return "";
  return String.fromCodePoint(...[...cc].map((c) => 0x1f1e6 + c.charCodeAt(0) - 65));
}

const minutesSince = (iso: string, now: Date) => (now.getTime() - Date.parse(iso)) / 60_000;

/**
 * Luồng cần nhắc theo nhóm. Nhóm được nhắc khi trong giờ trực và có ít nhất 1 luồng chờ ≥30 phút chưa nhắc
 * trong 2 giờ qua; khi nhắc thì liệt kê MỌI luồng đang chờ ≥30 phút của nhóm (cũ nhất trước).
 */
export function pickChatReminders<T extends RemindThread>(
  threads: T[],
  now: Date,
  hours: ChatHours = CHAT_HOURS_DEFAULT,
): { client: T[]; candidate: T[] } {
  const out = { client: [] as T[], candidate: [] as T[] };
  if (!isWithinHours(now, hours)) return out;
  const waiting = threads
    .filter((x) => x.status === "open" && x.needs_human && !x.merged_into && minutesSince(x.last_message_at, now) >= CHAT_REMIND_AFTER_MIN)
    .sort((a, b) => a.last_message_at.localeCompare(b.last_message_at));
  for (const aud of ["client", "candidate"] as const) {
    const group = waiting.filter((x) => x.audience === aud);
    const due = group.some((x) => !x.last_remind_at || minutesSince(x.last_remind_at, now) >= CHAT_REMIND_GAP_MIN);
    if (due) out[aud] = group;
  }
  return out;
}

export function waitLabel(fromIso: string, now: Date): string {
  const min = Math.max(0, Math.floor(minutesSince(fromIso, now)));
  if (min < 60) return `${min} phút`;
  if (min < 1440) return `${Math.floor(min / 60)} giờ`;
  return `${Math.floor(min / 1440)} ngày`;
}

/** Chữ do khách nhập → 1 dòng, không tạo @mention / link markdown / định dạng trên Discord. */
function clean(s: string | null | undefined, max: number): string {
  const one = (s ?? "").replace(/\s+/g, " ").trim().replace(/[[\]()`*_~|>\\]/g, "").replace(/@/g, "@​");
  return one.length > max ? `${one.slice(0, max - 1)}…` : one;
}

function who(t: RemindThread): string {
  const label = [clean(t.name, 40), clean(t.email, 60)].filter(Boolean).join(" · ") || `Khách #${t.id.slice(-4)}`;
  const flag = countryFlag(t.country);
  return flag ? `${label} ${flag}` : label;
}

const link = (t: RemindThread, origin: string) => `${origin}/hr?view=chat&thread=${t.id}`;

/** Tin nhắc định kỳ (1 tin / nhóm). */
export function chatRemindMessage(audience: ChatAudience, threads: RemindThread[], now: Date, origin: string): string {
  const noun = audience === "client" ? "khách" : "ứng viên";
  const head = `⏰ **${threads.length} ${noun} đang chờ người trả lời chat** (lâu nhất ${waitLabel(threads[0]?.last_message_at ?? now.toISOString(), now)})`;
  const lines = threads
    .slice(0, MAX_LINES)
    .map((t) => `• **${who(t)}** — chờ ${waitLabel(t.last_message_at, now)} — “${clean(t.last_preview, 80)}” → <${link(t, origin)}>`);
  if (threads.length > MAX_LINES) lines.push(`… và ${threads.length - MAX_LINES} luồng khác — mở tab Chat trên /hr`);
  return [head, ...lines].join("\n");
}

/** Báo ngay khi khách / ứng viên vừa cần người thật. */
export function chatNeedMessage(t: RemindThread, origin: string): string {
  const noun = t.audience === "client" ? "Khách" : "Ứng viên";
  return `💬 **${noun} cần người trả lời chat:** ${who(t)}\n“${clean(t.last_preview, 140)}” → <${link(t, origin)}>`;
}
