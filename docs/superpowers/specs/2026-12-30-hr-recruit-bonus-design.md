# Thưởng tuyển dụng HR + nâng cấp tab Hoa hồng — Design

Ngày: 2026-12-30 · Trạng thái: **SẾP ĐÃ DUYỆT 30/12** · Mở rộng `2026-10-29-referral-commission-design.md`.
Nguồn: đề xuất của HR Phương (Google Docs `1Uw0tyeyF-PkxuM66bKtc6P8O9BcwtH0Q8tJhH3xGqFM`), sếp chốt hướng trong chat 30/12.

## Vì sao
HR muốn được ghi nhận thưởng khi tuyển được người. Hiện `/hr` chỉ tính hoa hồng cho người giới thiệu; HR không hưởng
(sếp chốt 29/10). Kế toán không có số tổng theo tháng và không xuất được danh sách để chi.

## Sếp đã chốt (30/12)
1. Có thưởng HR, **chỉ ca HR tự tìm**, không tính theo người support mặc định.
2. Phiếu TTD-0002 (Trần Nguyễn Bảo Anh, đợt 1, 250.000 đ) đã duyệt và **đã thanh toán ở nơi khác** → không nhập lại.
3. Ca đã có người giới thiệu → HR **không** được thưởng thêm.
4. Mức theo cấp bậc 500k / 1 triệu / 2 triệu; link HR đăng công khai cũng tính là HR tự tìm.
5. **Không có mốc ngày áp dụng**: người vào từ trước mà đủ điều kiện vẫn được thưởng.
6. Người đã nghỉ thì không trả → phải biết ai đã nghỉ, lấy từ Platform.

7. **Lịch trả thưởng HR: 50% đủ 15 ngày, 50% đủ 60 ngày** (hết bảo hành), tính theo ngày lịch. Sếp chốt lại 31/12, thay lịch
   1 tháng / 2 tháng hôm 30/12. Lịch 1 tháng / 2 tháng chỉ áp cho giới thiệu nội bộ.

## Mục tiêu / không làm / coi là hỏng nếu
- Mục tiêu: ca đủ điều kiện tự hiện ra cho sếp chốt, tính đúng mức, sếp duyệt, kế toán trả; có số tổng tháng và file xuất.
- Không làm: ngưỡng Bill 30 triệu; cột TDG/TDC; form tạo phiếu tay, lưu nháp, đính kèm; bước "Từ chối → gửi lại" (dùng Huỷ
  kèm lý do); thưởng đồng thời HR + người giới thiệu; sửa code Platform.
- Hỏng nếu: trả hai lần cho một ca; HR tự đặt được mức, cấp bậc hoặc tự duyệt khoản của mình hay của HR khác; khoản hoa
  hồng giới thiệu đang có bị đổi số tiền, hạn hoặc trạng thái.

## Các cách làm
- **A. Thêm loại người hưởng `hr` vào bảng hoa hồng hiện có (chọn).** Dùng lại sinh khoản, snapshot, huỷ khi nghỉ, nhắc hạn,
  trả tiền. Đổi lại phải nới vài ràng buộc trong database.
- B. Làm phân hệ phiếu thưởng riêng đúng như tài liệu. Đủ form nhưng trùng phần lớn logic, hai nơi cùng tính tiền.
- C. Không code: sếp gắn tài khoản HR làm người giới thiệu với "mức riêng" (đã có). Dùng được ngay, nhưng chỉ một mức cho
  mọi cấp bậc, mốc theo tháng, và HR khác vẫn duyệt được.

## Thiết kế

### 1. Sếp chốt từng ca, rồi khoản mới sinh
Điểm mấu chốt: **không có khoản thưởng HR nào tự sinh.** Hệ thống chỉ đưa ca đủ điều kiện vào danh sách "Chờ sếp chốt"; sếp
bấm một lần cho mỗi ca:
- **Thưởng** + chọn cấp bậc (job có mức HR riêng thì không cần cấp bậc) → sinh các đợt theo mức lúc đó, lưu cứng mức.
- **Không thưởng** + lý do → ra khỏi danh sách, không quay lại.

Ca vào danh sách khi đủ cả bốn:
- `applications.referred_by` thuộc một tài khoản `/hr` vai **HR** không gắn referrer.
- `isCommissionable`: offer "Đã nhận", không phải freelancer / theo dự án.
- Thưởng HR đang bật.
- Đã có ngày đi làm (`effectiveStartDate`). Không giới hạn từ ngày nào.

Danh sách tính lúc đọc, nên bật/tắt chỉ ảnh hưởng ca chưa chốt. Tắt → khoản đã chốt vẫn chạy tiếp.

Trên mỗi ca hiện sẵn thông tin để sếp quyết, vì `referred_by` không phải lúc nào cũng có nghĩa là HR tự tìm:
- Cùng người (email / SĐT) có hồ sơ khác: ngày nộp, nguồn, và **đã có khoản thưởng / hoa hồng nào chưa** (cảnh báo đỏ).
- Mã ref hoặc ngày đi làm từng bị sửa: ai, lúc nào. Ứng viên bị chuyển job sau khi nộp.

### 2. Mức thưởng
- Theo cấp bậc: Intern 500.000 · Junior/Mid 1.000.000 · Senior/Lead/Manager 2.000.000. Mức HR riêng theo job ghi đè.
- Lịch trả mặc định: 50% đủ 15 ngày, 50% đủ 60 ngày tính từ ngày đi làm (sửa 31/12).
- Đổi cấp bậc hoặc bỏ chốt: chỉ khi chưa đợt nào được duyệt / đã trả. Sau đó sếp sửa tay số tiền từng đợt.
- Offer rời "Đã nhận" → huỷ đợt chưa duyệt. Nhận lại → ca quay về "Chờ sếp chốt", không tự sinh lại.
- Lịch trả của mọi loại (HR, nội bộ, headhunter) chọn được ngày hoặc tháng cho từng mốc. Mức hiện tại giữ nguyên số.

### 2b. Người đã nghỉ việc (áp cho cả 3 loại)
Hiện `/hr` chỉ biết ai nghỉ khi HR tự nhập "Ngày nghỉ việc". Cầu nối có sẵn (`hiring_status`) trả `status` của nhân sự trên Platform
(`active` / `inactive`) nhưng **không trả ngày nghỉ**.
- Hỏi Platform khi mở tab Hoa hồng, trong cron hằng ngày, và **ngay lúc bấm Chốt / Duyệt / Đã trả**.
- `inactive` → không chốt, không duyệt, không đánh dấu đã trả được cho tới khi có "Ngày nghỉ việc" trên hồ sơ. Có ngày rồi thì luật cũ chạy:
  huỷ đợt đến hạn sau ngày nghỉ, đợt đã đủ ngày trước khi nghỉ vẫn được trả. Không tự đoán ngày nghỉ.
- Người không có trên Platform (vào trước 01/12, vd. Trần Nguyễn Bảo Anh) → nhãn "Chưa nối Platform, kiểm tay". Platform không trả lời →
  nhãn "Chưa kiểm được". Cả hai chỉ cảnh báo, không chặn.
- Kiểm thật 30/12: Phạm Minh Giang, Tran Hong Ngoc, Nguyễn Quốc Trung `active`; Chu Hà My `inactive` (chưa có ngày nghỉ trên `/hr`).
  Tran Hong Ngoc lệch ngày đi làm: `/hr` 03/12, Platform 07/12.

### 3. Quyền (chặn ở server, giao diện chỉ ẩn nút)
| Việc | Ai |
|---|---|
| Bật/tắt, mức HR, mức HR theo job | Chỉ sếp |
| Chốt ca, chọn cấp bậc, duyệt từng đợt | Chỉ sếp |
| Đổi mã ref của hồ sơ **sang hoặc khỏi** mã của tài khoản HR | Chỉ sếp |
| Bật lại referrer đang gắn tài khoản `/hr` | Chỉ sếp |
| Huỷ đợt chưa trả (bắt buộc lý do, ghi tên người huỷ) | Sếp, HR |
| Đánh dấu đã trả, sửa số tiền | Sếp, kế toán; kế toán sửa tiền khoản đã duyệt → sếp duyệt lại |
| Mức nội bộ / headhunter, xác nhận khoản giới thiệu | Như cũ (HR làm được) |

"Chỉ sếp duyệt" áp theo **người nhận là tài khoản HR**, kể cả HR được gắn làm referrer, không chỉ theo loại khoản.

### 4. Màn hình (tab Hoa hồng)
- **Khoản:** trên cùng là danh sách "Chờ sếp chốt" (HR xem được, không bấm được). 4 thẻ: Chờ duyệt (mọi tháng) · Đã duyệt trong
  tháng · Tổng tiền đã duyệt (theo ngày duyệt, gồm cả khoản sau đó đã trả) · Tổng tiền đã trả (theo ngày trả). Bảng và file xuất
  lọc theo ngày đến hạn, ghi rõ trên màn hình. Thêm lọc loại người hưởng và cột mã phiếu `TDG-0001`.
- **Xuất Excel:** CSV UTF-8 có BOM, đúng danh sách đang lọc. Chặn công thức ở ô chữ (tên ứng viên đến từ form công khai). Không có lương.
- **Cài đặt:** khối "Thưởng tuyển dụng HR" + bảng chỉ đọc "Mức theo job" cho cả 3 loại, bấm để mở form job. HR xem được, không sửa.
- **Lịch sử đổi mức:** ai, lúc nào, cũ → mới, cho mức mặc định và mức theo job của cả 3 loại.

### 5. Nhắc
Có ca mới chờ chốt, đợt HR đến hạn → nhắc sếp (không nhắc HR). Đã duyệt → nhắc kế toán như cũ. Không đưa số tiền vào Discord.

### 6. Database
- Chỉ thêm (chạy trước): cột `milestone_days`, `code_no`; bảng quyết định chốt ca; bảng lịch sử đổi mức (RLS bật, không policy).
- Cần DROP (sếp chạy trong SQL editor): nới CHECK loại ở `referral_payouts` và `referral_job_rules`, unique index mốc tính thêm ngày.
- Chạy xong SQL mới deploy. Thưởng HR **mặc định TẮT** sau deploy; sếp bật trong Cài đặt.
- Ghi sẵn quyết định "Không thưởng: đã trả ở nơi khác" cho hồ sơ Trần Nguyễn Bảo Anh (ref `minh-phuong`, offer còn "Chờ trả lời"),
  để đổi offer hay ngày đi làm cũng không sinh lại khoản đã trả.

## Kiểm trước khi deploy
- Toàn bộ test hoa hồng cũ vẫn đạt, không sửa kỳ vọng cũ. So khoản đang có trên prod trước và sau migration: không đổi.
- Test mới: 4 điều kiện mục 1, Platform báo nghỉ / không nối / không trả lời, mốc ngày qua tháng/năm, mỗi dòng của bảng quyền, nhận offer → rút → nhận lại, ca Bảo Anh.

## Quyết định của em (sếp xem lại)
- "HR tự tìm" = ứng viên nộp qua link của HR, kể cả link HR đăng công khai. Từ 29/10 có 50/101 đơn vào theo link HR. Sếp vẫn chốt từng ca.
- Đợt 2 của Trần Nguyễn Bảo Anh trả ở nơi đã trả đợt 1, không đưa vào `/hr`.
- Mã phiếu dùng `TDG-` để không trùng dãy `TTD-` ở nơi kia.
- Mức nội bộ và headhunter: HR vẫn sửa được như cũ, nay có lịch sử.

## Để builder tự quyết
Tên cột/bảng cụ thể, cách biểu diễn mốc ngày trong quy tắc JSON (dữ liệu và `rule_key` cũ phải đọc y như trước), chia file, bố cục.
