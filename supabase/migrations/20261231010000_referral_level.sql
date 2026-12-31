-- Hoa hồng giới thiệu nội bộ theo level (Sếp chốt 31/12/2026): level của ứng viên do HR / Sếp chọn trên từng hồ sơ.
-- Chỉ thêm. Chạy TRƯỚC khi deploy (loadPlacement đọc cột này).
alter table public.referral_placements
  add column if not exists level text check (level in ('intern','junior_mid','senior')); -- null = chưa chọn
