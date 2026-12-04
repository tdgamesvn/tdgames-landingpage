-- IP (băm sha256) của người nhập email trong chat — giới hạn mail hỏi nhu cầu tự động 3 mail/giờ/IP (2026-12-04).
alter table public.chat_threads add column if not exists contact_ip_hash text;
