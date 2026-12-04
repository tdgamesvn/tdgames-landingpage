-- Nhắc team trả lời chat website (2026-12-04): mốc lần nhắc gần nhất của luồng (cron 10 phút, mỗi 2 giờ / luồng).
alter table public.chat_threads add column if not exists last_remind_at timestamptz;
