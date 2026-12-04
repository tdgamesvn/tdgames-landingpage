import { NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabase-admin";
import { cronKeyMatches, requireCronOrHr } from "@/lib/hr-session";
import { buildDraft, getHrEmailConfig, isValidEmail } from "@/lib/hr-email";
import { deliverCandidateEmail, resolveCcForApplication } from "@/lib/hr-email-send";
import { AUTO_ACK_SENT_BY } from "@/lib/hr-auto-ack";
import { TALENT_POOL_STATUS } from "@/lib/hr-close-out";
import { vnDateString } from "@/lib/offer-letter";
import {
  AUTO_EXPIRE_KEY,
  EXPIRE_GAP_MS,
  EXPIRE_MAX,
  UNREVIEWED_STATUS,
  classifyExpire,
  expireMailAction,
  expireSummary,
  isAutoExpireEnabled,
  tomorrowSummary,
  type ExpireMail,
} from "@/lib/hr-expire";
import { discordNotify } from "@/lib/discord-notify";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

type AppRow = {
  id: string;
  status: string;
  work_type: string | null;
  created_at: string;
  status_changed_at: string | null;
  full_name: string | null;
  email: string | null;
  job_id: string | null;
  assignee_user_id: string | null;
  jobs: { title: string | null } | null;
};

type Row = {
  id: string;
  name: string;
  job: string;
  status: string;
  applied: string;
  due: string;
  target: string;
  has_email: boolean;
};

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Tự đóng hồ sơ quá hạn phản hồi (sếp chốt 2026-12-04, luật ở `hr-expire.ts`).
 * Cron `.github/workflows/hr-remind.yml` gọi 9h VN T2–T6 (x-hr-cron-key); HR có `jobs.manage` gọi tay được.
 * `?dry=1`: chỉ trả danh sách (đến hạn + mai đến hạn), không gửi mail, không đổi DB, chạy cả khi công tắc tắt.
 * Chạy thật (gửi mail) CHỈ với cron key — HR đăng nhập chỉ được xem thử (GET không có chặn CSRF).
 */
export async function GET(request: Request) {
  const authError = await requireCronOrHr(request);
  if (authError) return authError;
  const dry = new URL(request.url).searchParams.get("dry") === "1";
  if (!dry && !cronKeyMatches(request.headers.get("x-hr-cron-key"))) {
    return NextResponse.json({ error: "Chạy thật chỉ qua cron — HR dùng ?dry=1 để xem trước" }, { status: 403 });
  }
  const supabase = getSupabaseAdmin();

  const { data: setting, error: setErr } = await supabase
    .from("app_settings")
    .select("value")
    .eq("key", AUTO_EXPIRE_KEY)
    .maybeSingle();
  if (setErr) return NextResponse.json({ error: setErr.message }, { status: 500 });
  const enabled = isAutoExpireEnabled(setting?.value);
  if (!enabled && !dry) return NextResponse.json({ enabled, dry, due: [], tomorrow: [] });

  const { data: targets, error: stErr } = await supabase
    .from("application_statuses")
    .select("key")
    .in("key", [UNREVIEWED_STATUS, TALENT_POOL_STATUS]);
  if (stErr) return NextResponse.json({ error: stErr.message }, { status: 500 });
  if ((targets ?? []).length < 2) {
    return NextResponse.json(
      { error: `Thiếu trạng thái đích (${UNREVIEWED_STATUS} / ${TALENT_POOL_STATUS}) — chưa áp migration?` },
      { status: 409 },
    );
  }

  const { data: apps, error: appErr } = await supabase
    .from("applications")
    .select("id, status, work_type, created_at, status_changed_at, full_name, email, job_id, assignee_user_id, jobs(title)")
    .in("status", ["new", "reviewing"])
    .or("work_type.is.null,work_type.neq.freelancer")
    .order("created_at", { ascending: true });
  if (appErr) return NextResponse.json({ error: appErr.message }, { status: 500 });
  const rows = (apps ?? []) as unknown as AppRow[];

  const mailsByApp = new Map<string, ExpireMail[]>();
  if (rows.length) {
    const { data: mails, error: mailErr } = await supabase
      .from("candidate_emails")
      .select("application_id, kind, created_at")
      .in("application_id", rows.map((r) => r.id));
    if (mailErr) return NextResponse.json({ error: mailErr.message }, { status: 500 });
    for (const m of mails ?? []) {
      const id = String(m.application_id);
      const list = mailsByApp.get(id) ?? [];
      list.push({ kind: String(m.kind), created_at: String(m.created_at) });
      mailsByApp.set(id, list);
    }
  }

  const todayVn = vnDateString(new Date());
  const due: (Row & { app: AppRow })[] = [];
  const tomorrow: Row[] = [];
  for (const a of rows) {
    const c = classifyExpire(a, mailsByApp.get(a.id) ?? [], todayVn);
    if (!c) continue;
    const row: Row = {
      id: a.id,
      name: (a.full_name ?? "").trim(),
      job: a.jobs?.title ?? "",
      status: a.status,
      applied: vnDateString(new Date(a.created_at)),
      due: c.due,
      target: c.target,
      has_email: isValidEmail(a.email),
    };
    if (c.state === "due") due.push({ ...row, app: a });
    else tomorrow.push(row);
  }
  const strip = (r: Row & { app: AppRow }): Row => {
    const { app, ...rest } = r;
    void app;
    return rest;
  };
  if (dry) return NextResponse.json({ enabled, dry, today: todayVn, due: due.map(strip), tomorrow });

  const cfg = getHrEmailConfig(process.env);
  if (!cfg.apiKey) return NextResponse.json({ error: "RESEND_API_KEY chưa cấu hình" }, { status: 500 });
  const { data: tpl, error: tplErr } = await supabase
    .from("hr_email_templates")
    .select("subject, body")
    .eq("kind", "response_expired")
    .maybeSingle();
  if (tplErr) return NextResponse.json({ error: tplErr.message }, { status: 500 });
  const template = tpl ? { subject: String(tpl.subject), body: String(tpl.body) } : null;

  const batch = due.slice(0, EXPIRE_MAX);
  const results: { id: string; name: string; job: string; from: string; to: string; mailed: boolean; moved: boolean; error?: string }[] = [];
  let sentAny = false;
  for (const r of batch) {
    const a = r.app;
    const base = { id: a.id, name: r.name, job: r.job, from: a.status, to: r.target };
    const notes: string[] = [];
    let mailed = false;
    const alreadyMailed = (mailsByApp.get(a.id) ?? []).some((m) => m.kind === "response_expired");
    const action = expireMailAction({ email: a.email, alreadyMailed });
    if (action === "already_mailed") notes.push("Đã gửi mail hết hạn trước đó — không gửi lại");
    else if (action === "no_email") notes.push("Không có email");
    else {
      if (sentAny) await sleep(EXPIRE_GAP_MS);
      sentAny = true;
      try {
        const resolved = await resolveCcForApplication(cfg, "response_expired", null, {
          jobId: a.job_id,
          assigneeId: a.assignee_user_id,
        });
        const draft = buildDraft(
          { kind: "response_expired", candidateName: r.name, jobTitle: r.job, support: resolved.support },
          template,
        );
        const sent = await deliverCandidateEmail(cfg, { id: null, name: AUTO_ACK_SENT_BY }, {
          applicationId: a.id,
          kind: "response_expired",
          candidateEmail: a.email as string,
          subject: draft.subject,
          text: draft.text,
          cc: resolved.cc,
          from: resolved.from,
          replyTo: resolved.replyTo,
        });
        if ("error" in sent) {
          // Chưa báo được ứng viên → giữ nguyên cột để lần sau thử lại.
          results.push({ ...base, mailed: false, moved: false, error: `Gửi mail thất bại: ${sent.error}` });
          continue;
        }
        mailed = true;
        if (sent.warning) notes.push(sent.warning);
      } catch (e) {
        results.push({ ...base, mailed: false, moved: false, error: e instanceof Error ? e.message : "Gửi mail thất bại" });
        continue;
      }
    }

    // Chỉ chuyển nếu hồ sơ vẫn ở cột cũ (HR có thể vừa kéo đi trong lúc chạy).
    const { data: moved, error: moveErr } = await supabase
      .from("applications")
      .update({ status: r.target })
      .eq("id", a.id)
      .eq("status", a.status)
      .select("id");
    const ok = !moveErr && (moved?.length ?? 0) > 0;
    if (moveErr) notes.push(`Không chuyển được trạng thái: ${moveErr.message}`);
    else if (!ok) notes.push("Hồ sơ vừa được chuyển cột khác — không đổi");
    results.push({ ...base, mailed, moved: ok, ...(notes.length ? { error: notes.join("; ") } : {}) });
  }

  const movedList = results.filter((x) => x.moved).map((x) => ({ name: x.name, job: x.job, target: x.to }));
  const failed = results.filter((x) => !x.moved).length;
  const parts = [
    movedList.length || failed ? expireSummary({ moved: movedList, mailed: results.filter((x) => x.mailed).length, failed }) : "",
    tomorrowSummary(tomorrow.map((t) => ({ name: t.name, job: t.job, status: t.status }))),
  ].filter(Boolean);
  if (parts.length) {
    // Discord giới hạn 2000 ký tự / tin.
    const content = parts.join("\n\n");
    await discordNotify("hr", {
      allowed_mentions: { parse: [] },
      content: content.length > 1900 ? `${content.slice(0, 1900)}\n… (xem /hr)` : content,
    }).catch((e) => console.error("[expire] Discord lỗi:", e));
  }

  return NextResponse.json({
    enabled,
    dry,
    today: todayVn,
    due: due.map(strip),
    tomorrow,
    results,
    remaining: Math.max(0, due.length - batch.length),
  });
}
