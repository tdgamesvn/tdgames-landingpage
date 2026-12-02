# Ứng viên tự xác nhận / từ chối offer qua link — Thiết kế ngắn

Ngày: 2026-12-02 · Trạng thái: sếp duyệt (cách A — đổi kết quả ngay).

## Vì sao
Hiện mail offer bảo ứng viên "trả lời email này để xác nhận"; HR đọc thư rồi tự đổi kết quả offer trong /hr.
Sếp muốn ứng viên bấm Xác nhận / Từ chối ngay từ mail và /hr tự cập nhật — bỏ bước tay, kéo luôn các việc sau
(Onboard, hoa hồng, nhắc, mời Platform) chạy sớm.

## Mục tiêu / Không làm / Thất bại nếu
- Mục tiêu: link riêng trong mail offer → trang `/offer/<mã>` → 2 nút → `applications.offer_status` đổi ngay
  (accepted / declined) với đúng các hệ quả như HR đổi tay; báo HR; ghi chú hồ sơ.
- Không làm: tự gửi mail "Xác nhận từ chối offer" (HR gửi tay — mail thật tới ứng viên hỏi trước); cho ứng viên tự
  đổi ý sau khi đã chọn; thư offer gửi trước khi có tính năng (không có link → như cũ); hiện lương trên trang.
- Thất bại nếu: máy quét link của Gmail/Outlook tự "bấm" hộ (mở link đã đổi kết quả); người không có link đoán được
  mã; trang lộ lương/email/SĐT; chọn 2 lần ra 2 hệ quả; link vẫn đổi được kết quả sau khi HR đã chốt tay.

## Cách làm (Approaches)
| Cách | Đánh đổi |
|---|---|
| **Trang riêng + nút POST (CHỌN)** | Mở link chỉ XEM; đổi kết quả chỉ khi bấm nút trên trang (POST) + hộp hỏi lại |
| Link GET thẳng `…/accept` trong mail | Bỏ — máy quét link tự mở = tự nhận offer |
| Chờ HR duyệt (cách B) | Sếp chọn A |

## Thiết kế
1. **Mã link**: bảng mới `offer_links (token_hash text pk, application_id uuid fk on delete cascade, expires_on date,
   created_at, revoked_at, used_at, choice text check in ('accepted','declined'), reason text, ip text, user_agent text)`;
   RLS bật, không policy (chỉ service role). Mã 32 byte ngẫu nhiên base64url, chỉ lưu SHA-256. Tạo **lúc gửi mail
   offer** (route gửi mail, kind `offer`, cả test lẫn live); gửi lại offer → huỷ (`revoked_at`) mã cũ của hồ sơ, tạo
   mã mới. `expires_on` = hạn xác nhận dùng trong chính mail đó (`confirmBy` của thư; trống → giá trị mặc định
   đang tính lúc soạn mail).
2. **Mail offer**: biến mới `{link_xac_nhan}` (kind `offer`) = `https://tdgamestudio.com/offer/<mã>`; mẫu mặc định
   đổi câu "Bạn vui lòng trả lời email này để xác nhận nhận offer trước {han_xac_nhan}…" thành
   "Bạn vui lòng xác nhận nhận việc hoặc từ chối trước {han_xac_nhan} tại: {link_xac_nhan}\nNếu có câu hỏi về công
   việc, vị trí hay chế độ, bạn liên hệ:\n{nguoi_lien_he}". Mẫu đã lưu ở tab Mẫu mail (bảng `hr_email_templates`)
   **không** tự đổi — báo sếp thêm `{link_xac_nhan}` tay nếu đã sửa mẫu offer. Xem trước (draft) hiện link giả
   `https://tdgamestudio.com/offer/…` (mã thật chỉ sinh khi gửi).
3. **Trang `/offer/[token]`** (công khai, `noindex`): tên ứng viên, vị trí (chức danh thư mời), ngày giờ bắt đầu,
   hạn xác nhận, 2 nút. Bấm → hộp hỏi lại ("Bạn xác nhận NHẬN lời mời làm việc vị trí …?" / "Bạn chắc chắn TỪ CHỐI…?" +
   ô lý do không bắt buộc ≤ 1000 ký tự) → POST. Trạng thái hiển thị:
   - còn hiệu lực + `offer_status = 'pending'` → 2 nút;
   - đã chọn qua link → "Bạn đã xác nhận nhận việc / đã từ chối lúc …. Muốn thay đổi, liên hệ {người liên hệ offer}";
   - hết hạn (sau hết ngày `expires_on`, giờ VN), mã bị huỷ, hoặc HR đã đổi kết quả khác pending → "Link không còn
     hiệu lực — liên hệ …"; mã sai → 404 chung chung.
   Không lương, không email/SĐT ứng viên. Người liên hệ = người liên hệ trong mail offer (tên + email công việc).
4. **API công khai** `GET/POST /api/offer/[token]`: kiểm định dạng mã → tra hash → kiểm còn hiệu lực + pending.
   POST `{ choice: 'accepted'|'declined', reason? }`: đổi kết quả **nguyên tử** (update … where offer_status =
   'pending' và mã chưa dùng; 2 lần bấm / 2 tab → lần sau nhận "đã chọn"). Giới hạn tốc độ theo IP như các form
   công khai khác. Ghi `used_at, choice, reason, ip, user_agent`.
5. **Hệ quả như HR đổi tay**: tách phần hệ quả trong PATCH `/api/hr/applications/[id]` (hoa hồng `offerTransition`,
   thông báo Discord/push `notifyApplicationUpdate`, `offer_status_at`) ra hàm dùng chung; link gọi hàm đó với người
   làm = "Ứng viên (qua link)". Thêm comment hệ thống vào hồ sơ: "Ứng viên tự xác nhận nhận việc qua link lúc …" /
   "Ứng viên từ chối offer qua link lúc … — Lý do: …".
6. **HR đổi tay sau đó** vẫn được như cũ; link hết đổi được (vì không còn pending).
7. **Sửa kèm**: hạn xác nhận mặc định không được rơi vào/ sau ngày đi làm (lỗi gặp 30/11 với Trung) — mặc định =
   min(hôm nay + 3 ngày làm việc, ngày làm việc trước ngày bắt đầu).

## Để builder quyết
Bố cục trang (theo hệ chữ site), cách giới hạn tốc độ (dùng lại limiter sẵn có), nơi đặt hàm dùng chung, tên file.
