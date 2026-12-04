-- Hạn phản hồi 5 ngày làm việc + job "Đã tuyển đủ" vẫn nhận hồ sơ (sếp duyệt 2026-12-04).
-- Spec: docs/superpowers/specs/2026-12-04-hr-response-deadline-design.md

-- 1) Cờ "Đã tuyển đủ": job vẫn hiện trên /careers; đơn mới → Lưu hồ sơ + mail position_filled.
alter table public.jobs add column if not exists is_filled boolean not null default false;
alter table public.jobs add column if not exists filled_at timestamptz;

-- 2) Trạng thái "Chưa xem – hết hạn" (hồ sơ New quá hạn). is_system: cron cần key này.
insert into public.application_statuses (key, label, color, position, kind, remind_days, is_system)
values ('unreviewed_expired', 'Chưa xem – hết hạn', 'slate', 72, 'lost', null, true)
on conflict (key) do nothing;

-- 3) Chống gửi trùng: mỗi hồ sơ tối đa 1 mail response_expired / 1 mail position_filled.
create unique index if not exists candidate_emails_expired_idx
  on public.candidate_emails (application_id) where kind = 'response_expired';
create unique index if not exists candidate_emails_filled_idx
  on public.candidate_emails (application_id) where kind = 'position_filled';

-- 4) Loại mail mới 'response_expired' (cần DROP CONSTRAINT → chạy ở Supabase SQL editor).
alter table public.candidate_emails drop constraint if exists candidate_emails_kind_check;
alter table public.candidate_emails add constraint candidate_emails_kind_check check (kind in (
  'interview_invite', 'interview_reschedule', 'interview_cancel', 'test_assignment', 'rejection', 'offer',
  'application_received', 'on_hold', 'position_filled', 'duplicate_rejection', 'freelance_received',
  'freelance_not_open', 'offer_declined', 'onboard_reminder', 'response_expired'
));

alter table public.hr_email_templates drop constraint if exists hr_email_templates_kind_check;
alter table public.hr_email_templates add constraint hr_email_templates_kind_check check (kind in (
  'interview_invite', 'interview_reschedule', 'interview_cancel', 'test_assignment', 'rejection', 'offer',
  'application_received', 'on_hold', 'position_filled', 'duplicate_rejection', 'freelance_received',
  'freelance_not_open', 'offer_declined', 'onboard_reminder', 'response_expired'
));
