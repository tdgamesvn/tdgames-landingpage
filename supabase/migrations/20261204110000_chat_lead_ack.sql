-- Mail hỏi nhu cầu tự động cho khách chat (2026-12-04): trạng thái xử lý của luồng.
-- null = chưa xử lý; pending | sent | skipped | error | old. Luồng có trước ngày áp dụng → 'old' (không gửi bù).
alter table public.chat_threads add column if not exists lead_ack_status text;
update public.chat_threads set lead_ack_status = 'old' where lead_ack_status is null;
