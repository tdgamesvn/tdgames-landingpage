import { NextResponse } from "next/server";
import { freelanceManualMailError } from "@/lib/hr-freelance";
import { getSupabaseAdmin } from "@/lib/supabase-admin";
import { requireHrUser, loadScopedApplication } from "@/lib/hr-session";
import { getHrEmailConfig, isCandidateEmailKind, isSystemOnlyKind, isValidEmail } from "@/lib/hr-email";
import { deliverCandidateEmail, resolveCcForApplication } from "@/lib/hr-email-send";
import { OFFER_DECLINED_ONLY, isOfferFamilyKind } from "@/lib/hr-email-base";
import { redactEmailRow } from "@/lib/hr-scope";
import { NO_OFFER_LETTER, offerFileName, resolveConfirmBy, validateOfferLetter, type OfferLetterData } from "@/lib/offer-letter";
import { pdfErrorResponse, renderOfferLetterPdf } from "@/lib/offer-letter-pdf";
import { loadOfferLetterRow, pdfUserKey } from "@/lib/offer-letter-store";
import { OFFER_LINK_FALLBACK_TEXT, OFFER_LINK_PLACEHOLDER, hashOfferToken, injectOfferLink, maskOfferLinks } from "@/lib/offer-link";
import { createOfferLink, revokeOfferLink, revokeOtherOfferLinks } from "@/lib/offer-link-store";
import { canSendOffer, OFFER_NOT_APPROVED } from "@/lib/offer-letter-approval";


export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

/** Lịch sử mail đã gửi cho ứng viên, mới nhất trước. */
export async function GET(request: Request, { params }: Ctx) {
  const auth = await requireHrUser(request, "apps.view_emails");
  if ("response" in auth) return auth.response;
  const { id } = await params;
  const app = await loadScopedApplication(auth.ctx, id).catch(() => undefined);
  if (app === undefined) return NextResponse.json({ error: "Không đọc được hồ sơ" }, { status: 500 });
  if (!app) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const { data, error } = await getSupabaseAdmin()
    .from("candidate_emails")
    .select("id, application_id, interview_id, kind, to_email, sent_to, cc_emails, test_mode, subject, body_text, body_html, resend_id, sent_by, created_at, attachments")
    .eq("application_id", id)
    .order("created_at", { ascending: false });
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  // Gỡ liên hệ / token test khỏi từng dòng theo quyền (xem redactEmailRow).
  // Mail offer chỉ người có quyền offer (Kế toán + Sếp) thấy — sếp chốt 2026-10-29.
  const canOffer = auth.ctx.perms.has("emails.send_offer");
  const emails = (data ?? [])
    .filter((r) => canOffer || !isOfferFamilyKind(r.kind))
    .map((r) => redactEmailRow(r, auth.ctx.perms));
  return NextResponse.json({ emails });
}

/**
 * Gửi mail HR đã xác nhận trong hộp thoại: `{ kind, interview_id?, subject, text, sent_by? }`.
 * Người nhận lấy từ DB, chế độ test do env quyết — client không chọn được địa chỉ.
 */
export async function POST(request: Request, { params }: Ctx) {
  const auth = await requireHrUser(request);
  if ("response" in auth) return auth.response;
  const { ctx } = auth;
  const { id } = await params;

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || !isCandidateEmailKind(body.kind)) {
    return NextResponse.json({ error: "kind không hợp lệ" }, { status: 400 });
  }
  const kind = body.kind;
  if (isSystemOnlyKind(kind)) return NextResponse.json({ error: "Loại mail này chỉ hệ thống tự động gửi" }, { status: 400 });
  if (!ctx.perms.has(isOfferFamilyKind(kind) ? "emails.send_offer" : "emails.send")) {
    return NextResponse.json({ error: "Bạn không có quyền làm việc này" }, { status: 403 });
  }
  // Mail bài test chứa link test → cần cả quyền xem test (khớp với draft).
  if (kind === "test_assignment" && !ctx.perms.has("apps.view_tests")) {
    return NextResponse.json({ error: "Bạn không có quyền làm việc này" }, { status: 403 });
  }
  const subject = typeof body.subject === "string" ? body.subject.trim().slice(0, 200) : "";
  const text = typeof body.text === "string" ? body.text.trim().slice(0, 10_000) : "";
  if (!subject || !text) return NextResponse.json({ error: "Thiếu tiêu đề hoặc nội dung" }, { status: 400 });
  const interviewId = typeof body.interview_id === "string" && body.interview_id ? body.interview_id : null;

  const app = await loadScopedApplication(ctx, id, "id, email, job_id, assignee_user_id, work_type, offer_status").catch(() => undefined);
  if (app === undefined) return NextResponse.json({ error: "Không đọc được hồ sơ" }, { status: 500 });
  if (!app) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const flMail = freelanceManualMailError(app.work_type);
  if (flMail) return NextResponse.json({ error: flMail }, { status: 400 });
  if (kind === "offer_declined" && app.offer_status !== "declined") {
    return NextResponse.json({ error: OFFER_DECLINED_ONLY }, { status: 400 });
  }
  const appEmail = typeof app.email === "string" ? app.email : null;
  if (!isValidEmail(appEmail)) return NextResponse.json({ error: "Ứng viên chưa có email hợp lệ" }, { status: 400 });

  const cfg = getHrEmailConfig(process.env);
  if (!cfg.apiKey) return NextResponse.json({ error: "RESEND_API_KEY chưa cấu hình" }, { status: 500 });

  // Mail offer: PDF thư mời sinh từ dữ liệu ĐÃ LƯU (không nhận từ client), đính kèm qua Resend.
  let offerAttachment: { filename: string; content: string; snapshot: OfferLetterData } | null = null;
  if (kind === "offer") {
    let letter;
    try {
      letter = await loadOfferLetterRow(id);
    } catch (e) {
      return NextResponse.json({ error: e instanceof Error ? e.message : "Không đọc được thư mời" }, { status: 500 });
    }
    if (!letter) return NextResponse.json({ error: NO_OFFER_LETTER }, { status: 400 });
    const invalid = validateOfferLetter(letter.data);
    if (invalid) return NextResponse.json({ error: `Thư mời nhận việc chưa đủ: ${invalid}` }, { status: 400 });
    // Chặn ở server: chỉ gửi mail offer khi Sếp đã duyệt thư (hoặc Sếp tự lưu).
    if (!canSendOffer(letter.approval.status)) {
      return NextResponse.json({ error: OFFER_NOT_APPROVED, code: "offer_not_approved" }, { status: 400 });
    }
    try {
      // Gửi mail: xếp hàng chờ slot render (429 chỉ khi vượt trần; UI hiện lỗi, người gửi bấm lại).
      const pdf = await renderOfferLetterPdf(letter.data, pdfUserKey(ctx), "wait");
      offerAttachment = { filename: offerFileName(letter.data.candidateName), content: pdf.toString("base64"), snapshot: letter.data };
    } catch (e) {
      const known = pdfErrorResponse(e);
      if (known) return NextResponse.json({ error: known.error }, { status: known.status });
      console.error("[offer-letter] render PDF khi gửi lỗi:", e);
      return NextResponse.json({ error: "Không tạo được PDF thư mời" }, { status: 500 });
    }
  }

  // CC: server tính; client chỉ được bớt người (tập con của ccPreview), địa chỉ lạ bị bỏ im lặng.
  let resolved: Awaited<ReturnType<typeof resolveCcForApplication>>;
  try {
    resolved = await resolveCcForApplication(cfg, kind, ctx.user, {
      jobId: (app.job_id as string | null) ?? null,
      assigneeId: (app.assignee_user_id as string | null) ?? null,
    });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Không đọc được danh sách CC" }, { status: 500 });
  }
  const wanted = Array.isArray(body.cc)
    ? new Set(body.cc.filter((x): x is string => typeof x === "string").map((x) => x.trim().toLowerCase()))
    : null;
  // hiring@ (fixed) luôn giữ — client không bỏ được.
  const keep = (list: string[]) => (wanted ? list.filter((e) => wanted.has(e) || resolved.fixed.includes(e)) : list);
  const cc = keep(resolved.cc);

  // Mail offer: thay chỗ giữ link bằng link thật (mã mới, huỷ mã cũ chưa dùng). Hạn = đúng ngày bản nháp đã ghi.
  let finalText = text;
  let offerLinkHash: string | null = null;
  let offerLinkWarning: string | null = null;
  const offerResolved = app.offer_status === "accepted" || app.offer_status === "declined";
  if (kind === "offer" && offerAttachment) {
    if (text.includes(OFFER_LINK_PLACEHOLDER) && offerResolved) {
      // Offer đã có kết quả: không tạo link (sẽ chết ngay), thay chỗ giữ link bằng câu an toàn.
      finalText = text.split(OFFER_LINK_PLACEHOLDER).join(OFFER_LINK_FALLBACK_TEXT);
      offerLinkWarning = "Offer đã có kết quả (Đã nhận/Từ chối) — mail không kèm link xác nhận";
    } else if (text.includes(OFFER_LINK_PLACEHOLDER)) {
      try {
        const d = offerAttachment.snapshot;
        const expiresOn = resolveConfirmBy(d.confirmBy, new Date(), d.startDate).date;
        const token = await createOfferLink(id, expiresOn);
        offerLinkHash = await hashOfferToken(token);
        finalText = injectOfferLink(text, token).text;
      } catch (e) {
        console.error("[offer-link] tạo mã lỗi:", e instanceof Error ? e.message : "unknown");
        return NextResponse.json({ error: "Không tạo được link xác nhận offer, mail chưa gửi" }, { status: 500 });
      }
    } else {
      offerLinkWarning = "Mail không có link xác nhận (đã xoá dòng link hoặc dùng mẫu cũ) — ứng viên sẽ trả lời bằng email như trước";
    }
  }

  let sent: Awaited<ReturnType<typeof deliverCandidateEmail>>;
  try {
    sent = await deliverCandidateEmail(cfg, { id: ctx.user.id, name: ctx.user.displayName }, {
    applicationId: id,
    kind,
    candidateEmail: appEmail as string,
    interviewId,
    subject,
    text: finalText,
    storeText: offerLinkHash ? maskOfferLinks(finalText) : undefined,
    cc,
    from: resolved.from,
    replyTo: resolved.replyTo,
    attachment: offerAttachment
      ? {
          filename: offerAttachment.filename,
          content: offerAttachment.content,
          record: { filename: offerAttachment.filename, kind: "offer_letter", snapshot: offerAttachment.snapshot },
        }
      : null,
  });
  } catch (e) {
    if (offerLinkHash) await revokeOfferLink(offerLinkHash).catch(() => {});
    throw e;
  }
  if ("error" in sent) {
    if (offerLinkHash) await revokeOfferLink(offerLinkHash).catch(() => {});
    return NextResponse.json({ error: `Gửi thất bại: ${sent.error}` }, { status: 502 });
  }
  // Mail đã tới tay ứng viên: giờ mới huỷ các link cũ chưa dùng (chỉ link mới còn hiệu lực).
  if (offerLinkHash) {
    await revokeOtherOfferLinks(id, offerLinkHash).catch((e) =>
      console.error("[offer-link] huỷ mã cũ lỗi:", e instanceof Error ? e.message : "unknown"),
    );
    // Hồ sơ chưa có kết quả offer (dữ liệu cũ) → đặt "Chờ trả lời" để link bấm được.
    if (app.offer_status == null) {
      const { error: pendErr } = await getSupabaseAdmin()
        .from("applications")
        .update({ offer_status: "pending", offer_status_at: new Date().toISOString() })
        .eq("id", id)
        .is("offer_status", null);
      if (pendErr) console.error("[offer-link] đặt offer_status=pending lỗi:", pendErr.message);
    }
  }
  const offer_link = kind === "offer" ? { created: offerLinkHash !== null, warning: offerLinkWarning } : undefined;
  // Mail đã đi rồi — lỗi ghi log không được báo "gửi thất bại" (HR sẽ gửi lại → trùng).
  if (!sent.row) return NextResponse.json({ email: null, cc_preview: resolved.ccPreview, warning: sent.warning, offer_link });
  return NextResponse.json({ email: redactEmailRow(sent.row, ctx.perms), cc_preview: resolved.ccPreview, offer_link });
}
