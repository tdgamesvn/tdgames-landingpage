import "server-only";

/**
 * Gửi mail nhắc lịch đi làm cho ứng viên (chạy từ cron, không có người đăng nhập). Chống trùng bằng dòng đặt chỗ
 * `hr_candidate_reminders (application_id, for_date)`: đặt trước khi gửi, gửi lỗi thì nhả chỗ để lần sau thử lại.
 * Test/live theo `HR_EMAIL_MODE` (lõi gửi dùng chung). Không throw cho lỗi gửi/Platform; lỗi DB đọc dữ liệu → throw.
 */

import { AUTO_ACK_SENT_BY } from "./hr-auto-ack";
import { buildDraft, getHrEmailConfig } from "./hr-email";
import { deliverCandidateEmail, resolveCcForApplication } from "./hr-email-send";
import { buildReminderVars, isOnboardReminderEnabled, ONBOARD_REMINDER_KEY } from "./hr-onboard-reminder";
import { loadPlatformLink } from "./hr-onboarding-store";
import type { PlatformStatus } from "./hr-platform-bridge";
import { loadOfferLetterRow } from "./offer-letter-store";
import { platformBridge } from "./platform-bridge-client";
import { getSupabaseAdmin } from "./supabase-admin";

export type OnboardReminderResult = { sent: boolean; reason?: "duplicate" | "no_email" | "error" };

export async function readOnboardReminderEnabled(): Promise<boolean> {
  try {
    const { data, error } = await getSupabaseAdmin().from("app_settings").select("value").eq("key", ONBOARD_REMINDER_KEY).maybeSingle();
    if (error) return false;
    return isOnboardReminderEnabled(data?.value);
  } catch {
    return false;
  }
}

/** Trạng thái Platform của hồ sơ; chưa mời / Platform lỗi → null (mail dùng dòng việc chung). */
async function loadStatus(appId: string): Promise<PlatformStatus | null> {
  try {
    const link = await loadPlatformLink(appId);
    if (!link?.employee_id) return null;
    const res = await platformBridge("hiring_status", { hiring_refs: [appId] });
    if (!res.ok) return null;
    const items: PlatformStatus[] = Array.isArray(res.data?.items) ? res.data.items : [];
    return items.find((i) => i.hiring_ref === appId) ?? items[0] ?? null;
  } catch {
    return null;
  }
}

export async function sendOnboardReminder(appId: string, startDate: string, todayVn: string): Promise<OnboardReminderResult> {
  const supabase = getSupabaseAdmin();
  const { data: app, error: appErr } = await supabase
    .from("applications")
    .select("full_name, email, job_id, assignee_user_id")
    .eq("id", appId)
    .maybeSingle();
  if (appErr) throw new Error(`onboard_reminder application: ${appErr.message}`);
  const toEmail = String(app?.email ?? "").trim();
  if (!app || !toEmail) return { sent: false, reason: "no_email" };

  // Đặt chỗ trước: cron + HR gọi tay cùng lúc thì chỉ một bên gửi.
  const { error: resErr } = await supabase.from("hr_candidate_reminders").insert({ application_id: appId, for_date: startDate });
  if (resErr) {
    if (resErr.code === "23505") return { sent: false, reason: "duplicate" };
    throw new Error(`onboard_reminder đặt chỗ: ${resErr.message}`);
  }
  const release = async () => {
    await supabase.from("hr_candidate_reminders").delete().eq("application_id", appId).eq("for_date", startDate);
  };

  try {
    const jobId = (app.job_id as string | null) ?? null;
    const [offerRow, status, jobRes, offerMail, tplRes] = await Promise.all([
      loadOfferLetterRow(appId),
      loadStatus(appId),
      jobId ? supabase.from("jobs").select("title").eq("id", jobId).maybeSingle() : Promise.resolve({ data: null, error: null }),
      supabase
        .from("candidate_emails")
        .select("sent_by_user_id")
        .eq("application_id", appId)
        .eq("kind", "offer")
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle(),
      supabase.from("hr_email_templates").select("subject, body").eq("kind", "onboard_reminder").maybeSingle(),
    ]);
    if (jobRes.error) throw new Error(`job: ${jobRes.error.message}`);
    if (offerMail.error) throw new Error(`offer mail: ${offerMail.error.message}`);
    if (tplRes.error) throw new Error(`template: ${tplRes.error.message}`);

    const cfg = getHrEmailConfig(process.env);
    const senderId = (offerMail.data?.sent_by_user_id as string | null | undefined) ?? null;
    let sender: { id: string | null; email: string } | null = null;
    if (senderId) {
      const { data: u, error: uErr } = await supabase.from("hr_users").select("id, email").eq("id", senderId).maybeSingle();
      if (uErr) throw new Error(`sender: ${uErr.message}`);
      if (u) sender = { id: String(u.id), email: String(u.email) };
    }
    const resolved = await resolveCcForApplication(cfg, "onboard_reminder", sender, {
      jobId,
      assigneeId: (app.assignee_user_id as string | null) ?? null,
    });

    const draft = buildDraft(
      {
        kind: "onboard_reminder",
        candidateName: String(app.full_name ?? ""),
        jobTitle: offerRow?.data.jobTitle?.trim() || String(jobRes.data?.title ?? ""),
        support: resolved.support,
        reminder: buildReminderVars({
          startDate,
          todayVn,
          offer: offerRow?.data ?? null,
          status,
          contact: resolved.contactText,
        }),
      },
      tplRes.data ? { subject: String(tplRes.data.subject), body: String(tplRes.data.body) } : null,
    );

    const sent = await deliverCandidateEmail(cfg, { id: null, name: AUTO_ACK_SENT_BY }, {
      applicationId: appId,
      kind: "onboard_reminder",
      candidateEmail: toEmail,
      subject: draft.subject,
      text: draft.text,
      cc: resolved.cc,
      from: resolved.from,
      replyTo: resolved.replyTo,
    });
    if ("error" in sent) {
      await release();
      return { sent: false, reason: "error" };
    }
    // Đã gửi: giữ chỗ (kể cả khi không ghi được email_id) để không gửi lặp.
    const emailId = sent.row && typeof sent.row.id === "string" ? sent.row.id : null;
    if (emailId) {
      await supabase.from("hr_candidate_reminders").update({ email_id: emailId }).eq("application_id", appId).eq("for_date", startDate);
    }
    return { sent: true };
  } catch (e) {
    console.error(`[onboard-reminder] ${appId}: ${e instanceof Error ? e.message : "lỗi"}`);
    await release();
    return { sent: false, reason: "error" };
  }
}
