-- Job "Tạm dừng tuyển" (chưa tuyển được, tạm không tuyển) — sếp duyệt 2026-12-23.
-- Job vẫn hiện trên /careers; đơn mới → Lưu hồ sơ + mail position_paused. Không bật cùng is_filled (route đảm bảo).

-- 1) Cờ trên job.
alter table public.jobs add column if not exists is_paused boolean not null default false;
alter table public.jobs add column if not exists paused_at timestamptz;

-- 2) Mỗi hồ sơ tối đa 1 mail position_paused.
create unique index if not exists candidate_emails_paused_idx
  on public.candidate_emails (application_id) where kind = 'position_paused';

-- 3) Loại mail mới (cần DROP CONSTRAINT → chạy ở Supabase SQL editor).
begin;
alter table public.candidate_emails drop constraint if exists candidate_emails_kind_check;
alter table public.candidate_emails add constraint candidate_emails_kind_check check (kind in (
  'interview_invite', 'interview_reschedule', 'interview_cancel', 'test_assignment', 'rejection', 'offer',
  'application_received', 'on_hold', 'position_filled', 'position_paused', 'duplicate_rejection', 'freelance_received',
  'freelance_not_open', 'offer_declined', 'onboard_reminder', 'response_expired'
));
alter table public.hr_email_templates drop constraint if exists hr_email_templates_kind_check;
alter table public.hr_email_templates add constraint hr_email_templates_kind_check check (kind in (
  'interview_invite', 'interview_reschedule', 'interview_cancel', 'test_assignment', 'rejection', 'offer',
  'application_received', 'on_hold', 'position_filled', 'position_paused', 'duplicate_rejection', 'freelance_received',
  'freelance_not_open', 'offer_declined', 'onboard_reminder', 'response_expired'
));
commit;
