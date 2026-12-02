-- Link ứng viên tự xác nhận/từ chối offer. DB chỉ lưu SHA-256 của mã (mã thô nằm trong mail).
-- RLS bật, không policy → chỉ service role đọc/ghi.

CREATE TABLE IF NOT EXISTS public.offer_links (
  token_hash text PRIMARY KEY,
  application_id uuid NOT NULL REFERENCES public.applications(id) ON DELETE CASCADE,
  expires_on date NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz,
  used_at timestamptz,
  choice text CHECK (choice IN ('accepted', 'declined')),
  reason text,
  ip text,
  user_agent text
);

CREATE INDEX IF NOT EXISTS offer_links_application_id_idx ON public.offer_links (application_id);

ALTER TABLE public.offer_links ENABLE ROW LEVEL SECURITY;
