import { after, NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabase-admin";
import { findOfferLink } from "@/lib/offer-link-store";
import { offerLinkState } from "@/lib/offer-link";
import { loadOfferLetterRow, readJsonBody } from "@/lib/offer-letter-store";
import { vnDateString } from "@/lib/offer-letter";
import type { OfferContactUser } from "@/lib/hr-email-templates";
import { applyOfferSideEffects } from "@/lib/offer-status-apply";
import { notifyOfferResponse } from "@/lib/hr-notify";
import { clientIp, createLimiter } from "@/lib/hr-rate-limit";
import {
  OFFER_RESPONSE_AUTHOR,
  buildOfferView,
  buildResponseComment,
  offerContactText,
  parseChoiceBody,
} from "@/lib/offer-response";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ token: string }> };

// Công khai: ai có mã (trong mail offer) là xem + trả lời offer. DB chỉ giữ SHA-256 của mã.
// GET không bao giờ ghi DB; chỉ POST (nút trên trang, sau hộp hỏi lại) mới đổi kết quả offer.

const NOT_FOUND = { error: "Link không hợp lệ" };
const NO_STORE = { "Cache-Control": "no-store" };
const NOT_OPEN = "Link không còn hiệu lực";

/** Tối đa 10 lần trả lời / IP / 10 phút (in-memory). */
const respondLimiter = createLimiter(10, 10 * 60_000);

type AppRow = { id: string; full_name: string; status: string | null; offer_status: string | null; jobs: { title: string } | { title: string }[] | null };

async function loadApp(appId: string): Promise<AppRow | null> {
  const { data, error } = await getSupabaseAdmin()
    .from("applications")
    .select("id, full_name, status, offer_status, jobs(title)")
    .eq("id", appId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return (data as AppRow | null) ?? null;
}

/** Người liên hệ: như mail offer — người gửi mail offer gần nhất (chưa khoá), không thì Kế toán / Phòng Nhân sự. */
async function loadContact(appId: string): Promise<string> {
  const supabase = getSupabaseAdmin();
  const [mail, users] = await Promise.all([
    supabase
      .from("candidate_emails")
      .select("sent_by_user_id")
      .eq("application_id", appId)
      .eq("kind", "offer")
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
    supabase.from("hr_users").select("id, role, display_name, email, phone, disabled, created_at"),
  ]);
  if (mail.error) throw new Error(mail.error.message);
  if (users.error) throw new Error(users.error.message);
  const staff = (users.data ?? []) as (OfferContactUser & { id: string })[];
  const senderId = (mail.data?.sent_by_user_id as string | null | undefined) ?? null;
  const sender = (senderId && staff.find((u) => u.id === senderId && !u.disabled)) || null;
  return offerContactText(sender, staff);
}

export async function GET(_request: Request, { params }: Ctx) {
  const { token } = await params;
  try {
    const link = await findOfferLink(token);
    if (!link) return NextResponse.json(NOT_FOUND, { status: 404, headers: NO_STORE });
    const app = await loadApp(link.application_id);
    if (!app) return NextResponse.json(NOT_FOUND, { status: 404, headers: NO_STORE });
    const [row, contact] = await Promise.all([loadOfferLetterRow(app.id), loadContact(app.id)]);
    const job = Array.isArray(app.jobs) ? app.jobs[0] : app.jobs;
    return NextResponse.json(
      buildOfferView({
        link,
        offerStatus: app.offer_status,
        appStatus: app.status,
        todayVn: vnDateString(new Date()),
        letter: row?.data ?? null,
        fullName: app.full_name ?? "",
        jobTitle: job?.title ?? "",
        contact,
      }),
      { headers: NO_STORE },
    );
  } catch (e) {
    console.error("[offer-link] GET lỗi:", e instanceof Error ? e.message : "unknown");
    return NextResponse.json({ error: "Không tải được thông tin, vui lòng thử lại" }, { status: 500, headers: NO_STORE });
  }
}

/** Trạng thái hiện tại để trả kèm 409 (đọc lỗi → closed). */
async function currentState(token: string): Promise<"open" | "answered" | "closed"> {
  try {
    const link = await findOfferLink(token);
    if (!link) return "closed";
    const app = await loadApp(link.application_id);
    return offerLinkState(link, app?.offer_status ?? null, vnDateString(new Date()), app?.status ?? null);
  } catch {
    return "closed";
  }
}

export async function POST(request: Request, { params }: Ctx) {
  const { token } = await params;

  const ip = clientIp(request.headers);
  if (!respondLimiter.tryHit(ip))
    return NextResponse.json({ error: "Bạn thao tác quá nhiều lần, vui lòng thử lại sau" }, { status: 429 });

  const body = await readJsonBody(request);
  if ("response" in body) return body.response;
  const parsed = parseChoiceBody(body.data);
  if ("error" in parsed) return NextResponse.json({ error: parsed.error }, { status: 400 });
  const { choice } = parsed;
  // Lý do chỉ có nghĩa khi từ chối.
  const reason = choice === "declined" ? parsed.reason : "";

  const supabase = getSupabaseAdmin();
  const now = new Date();
  const todayVn = vnDateString(now);

  let link: Awaited<ReturnType<typeof findOfferLink>>;
  let app: AppRow | null;
  try {
    link = await findOfferLink(token);
    if (!link) return NextResponse.json(NOT_FOUND, { status: 404 });
    app = await loadApp(link.application_id);
    if (!app) return NextResponse.json(NOT_FOUND, { status: 404 });
  } catch (e) {
    console.error("[offer-link] POST đọc lỗi:", e instanceof Error ? e.message : "unknown");
    return NextResponse.json({ error: "Không lưu được, vui lòng thử lại" }, { status: 500 });
  }
  const state = offerLinkState(link, app.offer_status, todayVn, app.status);
  if (state !== "open") return NextResponse.json({ state, error: NOT_OPEN }, { status: 409 });

  // (1) Giữ mã: chỉ khi chưa dùng, chưa huỷ, chưa quá hạn — 2 request đua nhau chỉ 1 cái thắng.
  const { data: claimed, error: claimErr } = await supabase
    .from("offer_links")
    .update({
      used_at: now.toISOString(),
      choice,
      reason: reason || null,
      ip,
      user_agent: (request.headers.get("user-agent") ?? "").slice(0, 500) || null,
    })
    .eq("token_hash", link.token_hash)
    .is("used_at", null)
    .is("revoked_at", null)
    .gte("expires_on", todayVn)
    .select("token_hash");
  if (claimErr) {
    console.error("[offer-link] giữ mã lỗi:", claimErr.message);
    return NextResponse.json({ error: "Không lưu được, vui lòng thử lại" }, { status: 500 });
  }
  if (!claimed?.length) return NextResponse.json({ state: await currentState(token), error: NOT_OPEN }, { status: 409 });

  // (2) Đổi kết quả offer chỉ khi hồ sơ còn "Chờ trả lời".
  const { data: updated, error: updErr } = await supabase
    .from("applications")
    .update({ offer_status: choice, offer_status_at: now.toISOString() })
    .eq("id", app.id)
    .eq("offer_status", "pending")
    .eq("status", "offer")
    .select("id");
  if (updErr || !updated?.length) {
    // Hoàn tác (1): trả mã về trạng thái chưa dùng.
    const { error: undoErr } = await supabase
      .from("offer_links")
      .update({ used_at: null, choice: null, reason: null, ip: null, user_agent: null })
      .eq("token_hash", link.token_hash);
    if (undoErr) console.error("[offer-link] hoàn tác giữ mã lỗi:", undoErr.message);
    if (updErr) {
      console.error("[offer-link] đổi kết quả offer lỗi:", updErr.message);
      return NextResponse.json({ error: "Không lưu được, vui lòng thử lại" }, { status: 500 });
    }
    return NextResponse.json({ state: await currentState(token), error: NOT_OPEN }, { status: 409 });
  }

  // (3) Hệ quả — lỗi chỉ ghi log, kết quả offer đã đổi.
  await applyOfferSideEffects(app.id, "pending", choice);
  const { error: cmtErr } = await supabase.from("application_comments").insert({
    application_id: app.id,
    author_name: OFFER_RESPONSE_AUTHOR,
    author_user_id: null,
    content: buildResponseComment(choice, reason, now),
  });
  if (cmtErr) console.error("[offer-link] ghi comment lỗi:", cmtErr.message);
  after(() => notifyOfferResponse(app.id, choice, reason));

  return NextResponse.json({ state: "answered", choice });
}
