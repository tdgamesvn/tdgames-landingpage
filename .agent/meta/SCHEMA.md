# SCHEMA.md — Database Schema

_Cập nhật: 2026-05-23 (verified từ Supabase MCP)_

---

## Supabase Project

- **URL:** `https://zjunfcyymesfpeikspzf.supabase.co`
- **Region:** (default)
- **Migrations applied:** 2

---

## Table: `public.media_assets`

**Rows:** 210 | **RLS:** ✅ Enabled

| Column | Type | Nullable | Default | Ghi chú |
|--------|------|----------|---------|---------|
| `id` | uuid | NO | `gen_random_uuid()` | PK |
| `kind` | text | NO | — | CHECK: `image`, `video`, `gif`, `other` |
| `source_type` | text | NO | — | CHECK: `local_public`, `external` |
| `original_url` | text | NO | — | UNIQUE |
| `current_url` | text | NO | — | URL đang được dùng |
| `r2_key` | text | YES | — | Key trong R2 bucket |
| `r2_url` | text | YES | — | Public CDN URL từ R2 |
| `status` | text | NO | `'active'` | CHECK: `active`, `archived` |
| `used_by` | jsonb | NO | `'[]'` | Danh sách files/components dùng asset |
| `created_at` | timestamptz | NO | `now()` | |
| `updated_at` | timestamptz | NO | `now()` | Auto-update qua trigger |

**Trigger:** `set_media_assets_updated_at` — auto update `updated_at`
⚠️ Warning: `search_path` chưa được set (security lint)

**Data snapshot (2026-05-23):**
- `local_public` active: 108
- `external` active: 102
- Total: 210

---

## Table: `public.projects`

**Rows:** 1 | **RLS:** ✅ Enabled

| Column | Type | Nullable | Default | Ghi chú |
|--------|------|----------|---------|---------|
| `id` | uuid | NO | `gen_random_uuid()` | PK |
| `title` | text | NO | — | Tên project |
| `subtitle` | text | NO | `''` | Phụ đề |
| `image` | text | NO | — | Cover URL |
| `slug` | text | NO | — | UNIQUE — dùng cho URL |
| `category` | text | NO | — | Ví dụ: "2D Art" |
| `created_at` | timestamptz | NO | `timezone('utc', now())` | |
| `updated_at` | timestamptz | NO | `timezone('utc', now())` | Auto-update qua trigger |

**Trigger:** `set_updated_at_projects` — auto update `updated_at`
⚠️ Warning: `search_path` chưa được set (security lint)

**Data hiện có:**
- `admin-flow-test` — "Admin Flow Test" — 2D Art (test record, tạo 2026-05-22)

---

## Migrations

| Version | Tên | Ngày |
|---------|-----|------|
| 20260522072615 | media_assets_schema | 2026-05-22 |
| 20260522164000 | projects_schema | 2026-05-22 |

Files: `supabase/migrations/`

---

## Security Issues cần fix

### 1. `public.set_media_assets_updated_at` — search_path mutable
### 2. `public.set_updated_at_projects` — search_path mutable

**Fix:** Thêm `SET search_path = public` vào function definition.

```sql
-- Template fix cho mỗi function
CREATE OR REPLACE FUNCTION public.set_media_assets_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;
```

Ref: https://supabase.com/docs/guides/database/database-linter?lint=0011_function_search_path_mutable

---

## API Access

```typescript
// Client-side (anon)
import { createClient } from '@supabase/supabase-js'
const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
)

// Server-side (service role)
// Xem: src/lib/supabase-admin.ts
```

## `candidate_emails` (2026-10-26)

Mail HR gửi ứng viên từ /hr (Resend, `hr@tdgamestudio.com`). RLS bật, chỉ service role.

| Cột | Kiểu | Ghi chú |
|---|---|---|
| `id` | uuid pk | |
| `application_id` | uuid fk applications, cascade | |
| `interview_id` | uuid fk interview_sessions, set null | vòng PV liên quan |
| `kind` | text | `interview_invite`, `interview_reschedule`, `interview_cancel`, `test_assignment`, `rejection` |
| `to_email` | text | email ứng viên |
| `sent_to` | text | địa chỉ thực gửi (test mode → hộp nội bộ) |
| `test_mode` | bool | |
| `subject`, `body_text`, `body_html` | text | nội dung đã gửi |
| `resend_id` | text null | id Resend |
| `sent_by` | text null | tên HR (localStorage `tdg.hr.comment.author`) |
| `created_at` | timestamptz | |

## Tài khoản HR (2026-10-27, migration `20261027000000_hr_accounts`, đã áp prod)
- `hr_users` (email lower-case unique, display_name, role boss|hr|leader|accountant, password_hash scrypt, disabled, last_login_at, discord_user_id (17–20 số, để tag <@id> — migration 20261027010000), phone (9–13 số, migration 20261028000000))
- `hr_sessions` (token_hash sha256 PK, user_id, expires_at 30 ngày) · `hr_user_tokens` (invite 7 ngày | reset 1 giờ, used_at)
- `hr_role_permissions` (role hr|leader|accountant, permission, allowed) — chỉ lưu ô khác mặc định
- Cột mới: `jobs.leader_user_id`, `applications.offer_status` (pending|accepted|declined) + `offer_status_at`, `application_comments.author_user_id`, `candidate_emails.cc_emails` + `sent_by_user_id` + kind `offer`, `hr_push_subscriptions.user_id`

## Mẫu mail ứng viên (2026-10-27, migration `20261027020000_hr_email_templates` — chưa áp prod)
- `hr_email_templates` (kind PK ∈ 6 loại mail ứng viên, subject, body, updated_by text, updated_by_user_id → hr_users ON DELETE SET NULL, updated_at). RLS bật, không policy. Không có dòng = mẫu mặc định trong `src/lib/hr-email-templates.ts`.

- `application_comments.mentions uuid[] not null default '{}'` — id hr_users được @tag (migration 20261027030000, chưa áp prod).

## Thư mời nhận việc (2026-10-28, migration `20261028010000_offer_letters` — ĐÃ ÁP prod 2026-10-28)
- `offer_letters` (application_id PK → applications ON DELETE CASCADE, data jsonb = `OfferLetterData` (`src/lib/offer-letter.ts`), updated_by text, updated_by_user_id → hr_users ON DELETE SET NULL, updated_at). RLS bật, không policy (có lương).
  - Duyệt (migration `20261028050000_offer_letter_approval`): `approval_status` text NOT NULL DEFAULT 'draft' CHECK (draft|pending|approved|changes_requested), `submitted_by`, `submitted_by_user_id` → hr_users SET NULL, `submitted_at`, `reviewed_by`, `reviewed_by_user_id` → hr_users SET NULL, `reviewed_at`, `review_note`. Index một phần `offer_letters_pending_idx` (status = pending). Thư có trước migration giữ `draft`.
- `candidate_emails.attachments jsonb not null default '[]'` — `[{ filename, kind: "offer_letter", snapshot: OfferLetterData }]`; PDF không lưu đâu cả, sinh lại từ snapshot. API lịch sử mail luôn chỉ trả `{filename, kind}` (snapshot có lương không bao giờ ra client).
- `app_settings` key `offer_letter_defaults` = JSON `OfferLetterDefaults` (mẫu công ty); thiếu → `DEFAULT_OFFER_LETTER_DEFAULTS`.

## Người phụ trách + mã ref (2026-10-28, migration `20261028020000_assignee_ref_codes` — ĐÃ áp prod 2026-10-28)
- `hr_users.ref_codes text[] not null default '{}'` — mã giới thiệu đã chuẩn hoá (`normalizeRefCode`, `src/lib/hr-ref-codes.ts`: bỏ dấu, đ→d, lowercase, [a-z0-9-]); phần tử đầu = mã chính. ≤10 mã × ≤40 ký tự; 1 mã chỉ thuộc 1 tài khoản (kiểm ở API → 409, không có ràng buộc DB).
- `applications.assignee_user_id uuid → hr_users(id) ON DELETE SET NULL` + index `applications_assignee_user_id_idx` — người phụ trách (nhận mọi thông báo của hồ sơ). Hồ sơ mới có `?ref=` khớp mã tài khoản (chưa khoá) → `referred_by` = mã chính + `assignee_user_id` = chủ mã.
- Backfill: `scripts/hr-backfill-ref.mjs` (dry-run mặc định, `--apply` ghi) — gộp ref_codes cho Phương/Dung/Toàn + chuẩn hoá referred_by + giao người phụ trách cho hồ sơ chưa có.


## Mail cảm ơn ứng tuyển (2026-10-28, migration `20261028030000_application_received_mail` — chưa áp prod)
- CHECK `kind` của `candidate_emails` (`candidate_emails_kind_check`) và `hr_email_templates` (`hr_email_templates_kind_check`) thêm `application_received`.
- `app_settings` key `hr_auto_ack`: giá trị `off` = tắt tự gửi; không có dòng = bật.

## Hoa hồng giới thiệu (2026-10-29, migration `20261029000000_referral_commissions` — ĐÃ áp prod 2026-10-29)
- `referrers`: name, kind internal|external|null(chưa phân loại), ref_codes[], hr_user_id (unique, ngoại lệ HR/Kế toán), phone, email, bank_info, note, active, rule (mức riêng), history jsonb, bank_changed_at/by.
- `referral_job_rules` (job_id, kind) → rule jsonb. Mặc định công ty: `app_settings.referral_default_rules` (JSON text).
- `referral_placements` (application_id PK): start_date, start_confirmed, left_date, history, needs_manual, needs_manual_reason, platform_start_date / platform_left_date (ngày Platform trả ở lần đồng bộ trước, migration 20261230100000, đã áp prod 30/12).
- `referral_payouts`: application_id (ON DELETE RESTRICT), referrer_id, hr_user_id, beneficiary_name/kind, job_id, milestone_months 0–36, percent 1–100, amount ≥0 (null khi amount_issue no_rule/no_salary), amount_edited, rule_key/rule_snapshot/rule_source, due_date, status upcoming|due|approved|paid|cancelled, approved_*/paid_*/cancel_reason/note/edits, due_notified_at/approved_notified_at. Unique (application_id, milestone_months) where status<>'cancelled'. RLS bật, không policy.

## applications — cột chống ứng viên trùng (migration 20261103000000, đã áp prod + deploy 2026-11-03)
- `email_norm` (generated: lower(btrim(email))), `phone_norm` (generated: chỉ số, 84xxxxxxxxx → 0…, <9 số → null) — có index.
- `status_changed_at` — trigger BEFORE UPDATE OF status; backfill rejected = ngày mail rejection gần nhất hoặc created_at.
- `duplicate_of` (FK applications), `duplicate_kind` ('auto_rejected'|'open_duplicate'|'returning').
- `referred_by_submitted`, `referrer_notified_at`, `referrer_notified_by`.
- candidate_emails/hr_email_templates: thêm kind `duplicate_rejection`; unique index `candidate_emails_dup_reject_idx` (application_id) where kind='duplicate_rejection'.

## Chat trên website (migration 20261105100000_website_chat, đã áp prod 2026-11-05)
- `chat_threads`: visitor_token_hash (sha256 mã khách, unique), audience client|candidate, status open|answered|closed, needs_human, name, email (lower), country (cf-ipcountry, chỉ hiển thị), user_agent, first_page/last_page/pages (5 trang gần nhất), lead_id → leads, email_link_token_hash/expires_at (link 1 lần, 30 ngày), email_pending, last_visitor_seen_at (chỉ cập nhật khi khung mở + tab xem), last_message_at, last_push_at, last_email_at. `merged_into` có cột nhưng KHÔNG dùng (bỏ Gộp).
- `chat_threads.last_preview` / `last_sender` (migration 20261105110000): tin cuối cho danh sách (chỉ text/quick_reply).
- `chat_messages`: thread_id (cascade), sender visitor|staff|system|ai, staff_user_id, staff_name, kind text|quick_reply|canned_answer|contact_form, body, quick_reply_id, link_label/link_url.
- `chat_quick_replies`: label, audience client|candidate|any, answer, link_label/link_url (/… hoặc https), sort_order, active.
- app_settings: chat_widget_enabled (tắt widget toàn site), chat_ai_enabled (false, chưa dùng), chat_hours JSON.
- RLS bật, không policy (service role qua API). Giữ 24 tháng từ tin cuối; luồng rỗng >1 ngày bị cron xoá.

## AI chat — Phase A (migration 20261105120000_chat_ai_drafts, đã áp prod 2026-11-05)
- `chat_kb`: title, content, audience client|candidate|any, active, sort_order — thẻ sự thật AI được dùng (seed: 11 câu có sẵn + 8 thẻ công ty từ /company-profile).
- `chat_ai_drafts`: thread_id (cascade), trigger_message_id, status pending|sent|discarded|superseded|failed|skipped, answer, needs_human, confidence, sources jsonb [{ref,title}], warnings jsonb, model, input/output_tokens, cost_usd (ước tính $2/$10 per MTok), error, rating ±1, edited, decided_by/at. Tổng cost_usd tháng (giờ VN) = ngân sách đã dùng.
- app_settings: chat_ai_mode off|draft (= draft), chat_ai_budget_usd (100), chat_ai_alert_<loại> (mốc ms lần báo admin cuối, gộp 30'). chat_ai_enabled cũ không dùng.

## Onboard người mới (migration 20261118000000_hr_onboarding, đã áp prod 2026-11-18)
- `hr_onboarding`: application_id PK (FK applications cascade), items jsonb `[{id,label,stage before|day1|week1,leader,done_at,done_by_user_id,done_by_name}]` (chụp mẫu lúc tạo), reminded jsonb `{stage:{at,for_date}}`, created_at, updated_at (store tự đặt — dùng làm khoá lạc quan khi tích). RLS bật, chỉ service role.
- app_settings `hr_onboarding_checklist` (JSON text; thiếu → 9 mục mặc định trong src/lib/hr-onboarding.ts).
- Quyền mới: onboard.view (HR/Leader/Kế toán), onboard.edit (HR/Kế toán), onboard.template (HR).
- Ngày đi làm: dùng chung effectiveStartDate (referral_placements.start_date → offer_letters.data.startDate).

## Hạn phản hồi + job đã tuyển đủ (migration 20261204000000_response_deadline)
- `jobs.is_filled boolean not null default false`, `jobs.filled_at timestamptz` — job vẫn hiện trên /careers.
- application_statuses `unreviewed_expired` "Chưa xem – hết hạn" (lost, slate, pos 72, is_system).
- candidate_emails kind mới `response_expired` (CHECK ở candidate_emails + hr_email_templates), unique index `(application_id) where kind='response_expired'` và `… where kind='position_filled'`.
- app_settings `hr_auto_expire` ("off" = tắt tự đóng).

## Job tạm dừng tuyển (migration 20261223000000_job_paused)
- `jobs.is_paused boolean not null default false`, `jobs.paused_at timestamptz` — loại trừ với is_filled.
- candidate_emails / hr_email_templates kind mới `position_paused` (CHECK), unique index `(application_id) where kind='position_paused'`.

## Thưởng tuyển dụng HR (migration 20261230000000_hr_recruit_bonus — đã áp prod 30/12; PHẦN B có DROP, sếp chạy tay)
- `referral_payouts.milestone_days` (1–365, khi đó milestone_months = 0), `code_no` (identity → mã phiếu `TDG-0001`); `beneficiary_kind` thêm `hr` (phần B); unique khoản sống `(application_id, milestone_months, coalesce(milestone_days,0))` (phần B).
- `referral_job_rules.kind` thêm `hr` (phần B). `referral_placements.left_alerted_at`: đã nhắc thiếu ngày nghỉ.
- `hr_bonus_decisions` (application_id PK, decision bonus/none/null, hr_user_id, level, reason, decided_by/at, history, notified_at). `referral_rule_history` (đổi mức: scope default/job/hr_bonus, kind, old, new). RLS bật, không policy.
- app_settings `hr_recruit_bonus` (JSON `{enabled, levels, schedule}`); thiếu / hỏng = TẮT.

### hr_bonus_proposals (2026-12-31)
HR đề xuất thưởng, Sếp duyệt. `application_id`, `status` pending/approved/rejected/withdrawn, `level`, `steps text[]` (khoá mốc `d15`, `m2`), `note`, `proposed_by(_id)`, `decided_by/at`, `reason`. Unique: mỗi hồ sơ 1 đề xuất pending. RLS bật, chỉ service role.
`hr_bonus_decisions.skipped_steps text[]`: đợt đã đủ ngày nhưng không nằm trong đề xuất đã duyệt (vd. đã trả nơi khác) → không gợi ý tạo lại.

`referral_placements.level` (2026-12-31): `intern` / `junior_mid` / `senior`, null = chưa chọn. Quyết định hoa hồng giới thiệu nội bộ khi mặc định công ty là "Theo level".
