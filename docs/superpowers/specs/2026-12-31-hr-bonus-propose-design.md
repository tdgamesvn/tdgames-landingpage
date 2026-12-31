# HR đề xuất thưởng, Sếp duyệt — Design ngắn

Ngày: 2026-12-31 · Trạng thái: **SẾP OK 31/12** · Bổ sung `2026-12-30-hr-recruit-bonus-design.md`.

## Vì sao
HR Phương không có chỗ xin duyệt thưởng, phải nhắn Discord. Muốn giống TDC: HR gửi đề xuất, Sếp bấm duyệt.

## Luồng
1. HR mở Hoa hồng › Khoản, bấm **Đề xuất thưởng** ở ca của mình: chọn cấp bậc, đợt đã đủ ngày, ghi chú → gửi.
2. Sếp nhận push + Discord (không có số tiền), bấm **Duyệt** hoặc **Từ chối** (bắt buộc lý do). Sếp đổi được cấp bậc khi duyệt.
3. Duyệt → chốt thưởng, đợt được đề xuất thành "Đã duyệt" và báo Kế toán; đợt chưa đến hạn tự sinh, tới hạn nhắc Sếp như cũ.
4. Từ chối → HR thấy lý do, sửa rồi đề xuất lại được. Muốn đóng hẳn ca thì Sếp bấm "Không thưởng".

## Luật
- Chỉ đề xuất được đợt đã đủ ngày (ngày lịch), không sau ngày nghỉ, chưa có khoản sống.
- Đợt đã đủ ngày mà HR không chọn → bắt buộc ghi chú, không sinh khoản, không hiện ở "Tạo đợt còn thiếu" (`skipped_steps`).
  Đây là ca Bảo Anh: đợt 1 đã trả ở phiếu TTD-0002, chỉ đề xuất đợt 2.
- Ca đã chốt "Không thưởng" vẫn đề xuất lại được; Sếp duyệt thì thay quyết định cũ.
- Mỗi hồ sơ một đề xuất đang chờ (unique index). HR rút lại được khi Sếp chưa xử lý.
- Duyệt kiểm lại toàn bộ điều kiện + đúng số tiền Sếp đang thấy; chặn ở server, HR không tự duyệt được.
- Đổi người giới thiệu / offer rời "Đã nhận" → đề xuất đang chờ tự đóng.

## Các cách làm
- **A. Bảng đề xuất riêng `hr_bonus_proposals`, duyệt thì chạy qua `decideHrBonus` có sẵn (chọn).** Giữ mọi chốt chặn cũ, có lịch sử.
- B. Thêm trạng thái "đề xuất" vào `referral_payouts`: ít bảng hơn nhưng khoản chưa được duyệt lẫn vào tổng tiền, nhắc hạn và file xuất.
- C. Dùng comment tag Sếp: không cần code nhưng không chặn được sai đợt, sai mức.

## Không làm
Đính kèm file, lưu nháp, đề xuất cho hoa hồng giới thiệu nội bộ / headhunter.
