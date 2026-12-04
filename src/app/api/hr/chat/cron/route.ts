import { after, NextResponse } from "next/server";
import { ackWaitingChats, flushPendingEmails, purgeOld, remindWaitingChats } from "@/lib/chat-server";
import { cronKeyMatches } from "@/lib/hr-session";

export const dynamic = "force-dynamic";

/**
 * Cron 10 phút (.github/workflows/chat-cron.yml): mail câu trả lời cho khách đã rời + xoá chat quá 24 tháng
 * + nhắc luồng cần người chưa ai trả lời (Discord + chuông, chat-remind.ts)
 * + mail hỏi nhu cầu cho khách chat chờ 30 phút (AI, chạy nền sau khi trả lời — chat-lead-ack.ts).
 */
export async function GET(req: Request) {
  if (!cronKeyMatches(req.headers.get("x-hr-cron-key"))) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const [emailed, purged, reminded] = await Promise.all([
    flushPendingEmails(),
    purgeOld(),
    remindWaitingChats().catch((e) => {
      console.error("[chat cron] nhắc lỗi:", e);
      return -1;
    }),
  ]);
  // AI viết mail có thể mất vài chục giây/luồng → chạy nền, không giữ request cron (timeout proxy).
  after(() => ackWaitingChats().catch((e) => console.error("[chat cron] mail hỏi nhu cầu lỗi:", e)));
  return NextResponse.json({ emailed, purged, reminded });
}
