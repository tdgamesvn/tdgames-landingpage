# HR — Hạn phản hồi 5 ngày làm việc + Job "Đã tuyển đủ" vẫn nhận hồ sơ

Ngày: 2026-12-04 · Sếp duyệt hướng: 04/12 (chat Telegram)

## Vì sao

Ứng viên nộp xong không được phản hồi thì cứ treo ở cột New nhiều tuần (04/12: 25 hồ sơ New
quá hạn, có hồ sơ từ 07/10). Sếp muốn: mỗi ứng viên được trả lời trong 5 ngày; quá hạn thì hệ thống
tự gửi mail lịch sự và dọn hồ sơ khỏi pipeline sang chỗ "xem lại sau". Khi một vị trí đã đủ người,
vẫn để job trên website để **tiếp tục thu hồ sơ làm data**, nhưng người nộp được báo ngay là vị trí đã đủ.

## Mục tiêu

1. Hạn phản hồi = **5 ngày làm việc** (T2–T6) tính từ ngày nộp (giờ VN).
2. Quá hạn, tự động (9h sáng ngày làm việc):
   - cột **New** → trạng thái mới **"Chưa xem – hết hạn"** + mail `response_expired`
   - cột **Reviewing** (sếp coi là đã xem) → **"Lưu hồ sơ"** (`talent_pool`) + mail `response_expired`
3. Job có cờ **Đã tuyển đủ** (`jobs.is_filled`): bật cờ → mail `position_filled` cho ứng viên đang mở
   + chuyển sang Lưu hồ sơ (luồng close-out sẵn có). Job **vẫn hiện trên /careers**, vẫn nhận đơn;
   đơn mới vào job đã đủ → thẳng **Lưu hồ sơ** + mail `position_filled` thay cho mail cảm ơn.
4. Xử lý tồn đọng hiện có (28 hồ sơ, xem cuối file) bằng chính luồng tự động, sau khi sếp OK danh sách.

## Không làm (non-goals)

- Không ẩn/đóng job trên website khi đã tuyển đủ.
- Không áp cho freelancer (họ chỉ nhận 2 mail lúc nộp — quyết định 05/11).
- Không áp cho Test / Phone Screening / Interview / PENDING (HR đã phản hồi ứng viên).
- Không tính ngày lễ (Tết…) — tắt bằng công tắc khi nghỉ dài.

## Anti-goals

- Không gửi trùng: 1 hồ sơ chỉ nhận tối đa 1 mail `response_expired`.
- Không dùng trạng thái `rejected` — `rejected` kích hoạt luật "nộp lại trong 6 tháng → tự loại"
  (`hr-duplicates.ts`). Hai trạng thái đích ở đây đều không bị luật đó bắt.
- Gửi mail lỗi → KHÔNG chuyển trạng thái (giống close-out).

## Quy tắc chi tiết

**Hạn:** `due = ngày nộp (VN) + 5 ngày làm việc`. Cron chạy 9h VN T2–T6, xử lý hồ sơ có `due ≤ hôm nay`.
Ví dụ: nộp T6 27/11 → hạn T6 04/12 → 9h 04/12 xử lý. Nộp T7/CN → đếm từ T2 kế tiếp.

**Hồ sơ bị xét:** `status ∈ {new, reviewing}`, `work_type ≠ freelancer`, có email hợp lệ hoặc không
(không email → vẫn chuyển trạng thái, ghi chú "không có email").

**Coi như công ty đã phản hồi (bỏ qua, không đụng):** hồ sơ có bất kỳ mail **gửi tay** của HR
(mọi kind trừ mail tự động: application_received, freelance_*, duplicate_rejection, position_filled
gửi tự động lúc nộp). Riêng mail **"Hồ sơ đang được xem xét" (on_hold)**: gia hạn — hạn mới =
ngày gửi on_hold + 5 ngày làm việc; quá hạn đó vẫn ở New/Reviewing thì xử lý như trên.
`{han_phan_hoi}` của mail on_hold đổi từ +14 ngày lịch → +5 ngày làm việc cho khớp.

**Mail `response_expired`** (kind mới, sửa được ở tab Mẫu mail, From/chữ ký/Reply-To theo người
support như các mail tự động khác, CC như rejection). Nháp mặc định:

> Chào {ten_ung_vien},
> Cảm ơn bạn đã quan tâm và ứng tuyển vị trí {vi_tri} tại TD Games.
> Rất tiếc ở thời điểm này TD Games chưa thể tiếp tục với hồ sơ của bạn cho vị trí này. Chúng mình đã
> lưu hồ sơ và sẽ chủ động liên hệ lại khi có cơ hội phù hợp. Bạn vẫn có thể ứng tuyển các vị trí
> khác đang tuyển bất cứ lúc nào.
> Chúc bạn nhiều thành công!
> {chu_ky}

Không nhắc "5 ngày" trong mail này → dùng được cho cả hồ sơ cũ.

**Mail cảm ơn ứng tuyển** (mặc định trong code, DB chưa có bản sửa): thay câu "Nếu sau 14 ngày bạn
chưa nhận được phản hồi…" bằng "TD Games sẽ phản hồi kết quả cho bạn trong vòng 5 ngày làm việc."

**Trạng thái mới:** `unreviewed_expired` — "Chưa xem – hết hạn", kind `lost`, màu xám, position 72
(giữa Rejected 70 và Lưu hồ sơ 75), `is_system = true` (không cho xoá/đổi key vì cron cần nó).

**Công tắc:** `app_settings.hr_auto_expire` ("off" = tắt; không có dòng = bật), bật/tắt ở tab Mẫu mail
cạnh mail `response_expired` (giống công tắc mail cảm ơn).

**Báo Discord (kênh HR, không tag):** mỗi sáng 1 tin:
- "Đã tự đóng N hồ sơ quá hạn: … (New → Chưa xem: a, Reviewing → Lưu hồ sơ: b, gửi mail c, lỗi d)"
- "Mai tự đóng M hồ sơ: tên → vị trí (cột)" để HR kịp xử lý ai đáng giữ.

**Giới hạn mỗi lần chạy:** tối đa 40 hồ sơ, nghỉ 600 ms giữa 2 mail; dư thì lần sau làm tiếp.

## Job "Đã tuyển đủ"

- Cột mới `jobs.is_filled boolean not null default false`, `jobs.filled_at timestamptz`.
- Tab Jobs (/hr): nút "Đã tuyển đủ" mở hộp thoại close-out như hiện tại, thêm bước bật `is_filled`
  (bật cờ kể cả khi không còn ứng viên đang mở). Job đã đủ có nhãn "Đã tuyển đủ" + nút "Tuyển lại"
  (tắt cờ, không gửi mail gì). Gợi ý sau khi offer "Đã nhận" giữ như cũ, dẫn vào cùng hộp thoại.
- /careers và /api/jobs: không đổi gì (job vẫn hiện, vẫn nộp được).
- POST /api/applications: job `is_filled` + đơn fulltime + không bị auto-reject trùng →
  `status = talent_pool`, mail tự động `position_filled` (thay `application_received`, cùng hàng đợi/
  trần/chống trùng của mail cảm ơn). Tin Telegram/Discord đơn mới thêm dòng "Job đã tuyển đủ → Lưu
  hồ sơ". Freelancer vẫn theo luồng freelancer; auto-reject trùng vẫn ưu tiên trước.

## Cách làm (approaches)

1. **Chọn — route cron mới `/api/hr/applications/expire` (x-hr-cron-key), gọi từ workflow
   `hr-remind.yml` (9h T2–T6) TRƯỚC bước nhắc HR.** Dùng hạ tầng sẵn có (cron key, lịch, Discord,
   `deliverCandidateEmail`), logic chọn hồ sơ viết thuần + test trong `src/lib/hr-expire.ts`.
2. Kiểm tra khi HR mở /hr — loại: không ai mở thì không chạy, ứng viên không được trả lời đúng hạn.
3. Trigger/pg_cron trong Supabase — loại: gửi mail Resend + mẫu mail + Discord đều nằm ở app Next,
   chuyển sang DB phải viết lại.

## Migration (cần sếp)

- Thêm cột jobs, thêm dòng status, dòng mẫu: chạy được qua MCP (không DROP).
- Thêm `response_expired` vào CHECK kind của `candidate_emails` + `hr_email_templates` cần
  DROP CONSTRAINT → **sếp chạy 2 lệnh trong Supabase SQL editor** (như các lần trước).

## Tồn đọng hiện tại (04/12, hạn = nộp ≤ 27/11)

- 25 hồ sơ **New** (07/10 → 27/11) → Chưa xem – hết hạn + mail. Trong đó 7 bạn nộp 07/10–23/10
  chưa từng nhận mail nào (trước khi có mail cảm ơn).
- 3 hồ sơ **Reviewing** (13/11, 21/11, 25/11) → Lưu hồ sơ + mail.
- Không hồ sơ nào có mail gửi tay. Chế độ mail prod: LIVE.
- Chạy: sau deploy, gọi route ở chế độ xem thử (`?dry=1`) → gửi sếp danh sách → sếp OK → chạy thật.

## Để builder tự quyết

Tên file/component, vị trí nút trong tab Jobs, câu chữ Discord, cách test.
