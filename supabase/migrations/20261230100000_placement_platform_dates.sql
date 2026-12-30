-- Ngày Platform trả về ở lần đồng bộ gần nhất. Chỉ khi Platform khác giá trị này mới lấy đè lên /hr
-- (không thì ngày HR vừa sửa ở /hr mà chưa đẩy sang được sẽ bị ngày cũ bên Platform ghi ngược lại).
alter table public.referral_placements
  add column if not exists platform_start_date date,
  add column if not exists platform_left_date date;
