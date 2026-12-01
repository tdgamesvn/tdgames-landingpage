-- Nối /hr với Platform (2026-12-01): cột liên kết nhân viên Platform, bảng chống nhắc trùng,
-- và kind mail 'onboard_reminder'. Chạy lại an toàn. Có DROP CONSTRAINT → chạy ở SQL editor.
alter table public.hr_onboarding add column if not exists platform_employee_id text;
alter table public.hr_onboarding add column if not exists platform_invited_at timestamptz;

create table if not exists public.hr_candidate_reminders (
  application_id uuid not null references public.applications(id) on delete cascade,
  for_date date not null,
  email_id uuid null,
  created_at timestamptz not null default now(),
  primary key (application_id, for_date)
);
alter table public.hr_candidate_reminders enable row level security;

alter table public.candidate_emails drop constraint if exists candidate_emails_kind_check;
alter table public.candidate_emails add constraint candidate_emails_kind_check check (kind = any (array[
  'interview_invite', 'interview_reschedule', 'interview_cancel', 'test_assignment', 'rejection', 'offer',
  'application_received', 'on_hold', 'position_filled', 'duplicate_rejection',
  'freelance_received', 'freelance_not_open', 'offer_declined', 'onboard_reminder'
]));
alter table public.hr_email_templates drop constraint if exists hr_email_templates_kind_check;
alter table public.hr_email_templates add constraint hr_email_templates_kind_check check (kind = any (array[
  'interview_invite', 'interview_reschedule', 'interview_cancel', 'test_assignment', 'rejection', 'offer',
  'application_received', 'on_hold', 'position_filled', 'duplicate_rejection',
  'freelance_received', 'freelance_not_open', 'offer_declined', 'onboard_reminder'
]));
