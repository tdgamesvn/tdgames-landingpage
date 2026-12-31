-- HR đề xuất thưởng, Sếp duyệt (spec 2026-12-31-hr-bonus-propose-design.md). Chỉ thêm, code đang chạy không bị ảnh hưởng.
create table if not exists public.hr_bonus_proposals (
  id uuid primary key default gen_random_uuid(),
  application_id uuid not null references public.applications(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending','approved','rejected','withdrawn')),
  level text check (level in ('intern','junior_mid','senior')), -- null khi job có mức HR riêng
  steps text[] not null check (cardinality(steps) between 1 and 6), -- khoá mốc: d15, m2…
  note text not null default '',
  proposed_by_id uuid references public.hr_users(id) on delete set null,
  proposed_by text not null,
  created_at timestamptz not null default now(),
  decided_by text,
  decided_at timestamptz,
  reason text not null default ''
);
-- Mỗi hồ sơ một đề xuất đang chờ.
create unique index if not exists hr_bonus_proposals_pending_uniq on public.hr_bonus_proposals (application_id) where status = 'pending';
create index if not exists hr_bonus_proposals_app_idx on public.hr_bonus_proposals (application_id, created_at desc);
alter table public.hr_bonus_proposals enable row level security;

-- Đợt đã đủ ngày nhưng không nằm trong đề xuất (vd. đã trả ở nơi khác) → không gợi ý tạo lại.
alter table public.hr_bonus_decisions add column if not exists skipped_steps text[] not null default '{}';
