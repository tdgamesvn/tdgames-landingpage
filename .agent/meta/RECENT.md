# RECENT.md — SINH TỰ ĐỘNG, ĐỪNG SỬA TAY

Bản trích 2 entry cuối của LOG.md, ghi lại mỗi lần mở phiên bởi
`~/Work/control/bin/ctx-session-start.sh`. Muốn sửa nội dung thì sửa LOG.md.

---

## 2026-12-06 — Kiểm số liệu Ads (ngày 6/14 kể từ bật lại 30/11)
- Sheet cập nhật 23:44 UTC 05/12. Chiến dịch ENABLED/SERVING, MANUAL_CPC, 100k/ngày, 12 nước. RSA Spine 833239474537 đã APPROVED nhưng ad strength POOR; RSA chung GOOD.
- 01–05/12: 18 hiển thị, 3 click, 158.444đ, 0 chuyển đổi (04/12 1 click "spine animation studio" 69.726đ; 05/12 2 click "game animation studio" 88.718đ). Chỉ tiêu ~30k/ngày; mất IS do thứ hạng 62–79%, không mất do ngân sách → giá thầu/QS là nút thắt, không phải tiền.
- Nhóm Spine: chỉ 4/8 exact đủ lượt tìm; search term nhóm Spine có "spine animation program" (người tìm phần mềm). GA4 28 ngày: Paid Search 16 phiên, 0 key event; 4 lead đều từ direct/organic/facebook.
- Còn xa điều kiện dừng (≥25 click). Đề xuất sếp: phủ định "program"; cải thiện RSA Spine (POOR); cân nhắc nâng CPC hoặc chờ tới 14/12.

## 2026-12-10 — Form báo giá: trang /thank-you sau khi gửi (yêu cầu freelancer Ads)
- Freelancer Ads (Diệu Ngoan) xin: mail+pass để tạo tài khoản Google, giấy ĐKKD, và sửa form — gửi xong chỉ hiện 1 dòng chữ nhỏ, URL vẫn /contact nên "Google khó tối ưu chuyển đổi". Em báo sếp: conversion Ads (AW-18473620402/N9AB…) + GA4 generate_lead VỐN ĐÃ bắn khi gửi form; khuyên mời Gmail freelancer vào Ads/GA4/GSC sẵn có thay vì đưa mật khẩu/tạo tài khoản mới; ĐKKD sếp tự tải lên mục Xác minh nhà quảng cáo. Popup: không làm (freelancer nói chuyển về /contact cũng ok).
- Sếp OK hướng (a). Code: `src/app/thank-you/page.tsx` (mới — cùng nền bgcontact + Rajdhani/AccentHighlight như form, 3 bước tiếp theo, nút Portfolio/Home; robots noindex,follow; KHÔNG thêm vào sitemap). `analytics.ts` trackEvent trả Promise, resolve khi gtag event_callback của mọi hit về hoặc 1,5s (gtag.js bị chặn). `contact-showcase-section.tsx` handleSubmit: await trackEvent → window.location.assign("/thank-you") (tải hẳn trang để gtag ghi page_view đúng URL — config đang đặt page_location cố định nên router.push không chắc ghi URL mới); nút "Sent ✓" khoá; pageshow persisted (Back từ bfcache) → mở lại form. Áp dụng cho mọi trang dùng form (/contact, 5 trang services, portfolio).
- Kiểm: `node --test src/lib/analytics.test.ts` 4/4 (có/không mã Ads, user_data, timeout), tsc + eslint sạch, gitnexus impact LOW / detect_changes low. E2E Playwright local, mock /api/leads (không tạo lead thật): gửi → chờ callback → /thank-you; Back → form mở lại; ảnh 1440/390 ổn, không tràn ngang.
- Next: deploy; báo freelancer URL `https://tdgamestudio.com/thank-you` (có thể đặt chuyển đổi "Lượt xem trang" URL chứa /thank-you — nếu đặt thêm thì để Phụ, tránh đếm trùng với conversion sự kiện đang là Chính).
- (tiếp) Sếp chọn Gmail công ty thay vì Workspace: tạo `tdgames.mkt@gmail.com` (khôi phục = sếp, 2FA = số freelancer). Em gửi hướng dẫn mời: Ads 620-246-9844 quyền Chuẩn; GA4 cấp TÀI SẢN tdgamestudio.com quyền Biên tập viên (không cấp account Firebase); GSC Toàn quyền. Xác minh nhà quảng cáo chỉ Admin làm → sếp tự tải ĐKKD. Dặn freelancer không xoá Ads Script báo cáo hằng giờ + chuyển đổi URL /thank-you để Phụ.
- (tiếp) Xác minh nhà quảng cáo Ads ĐÃ XONG (4 nhiệm vụ ✓, "Advertiser identity verified – TD GAMES COMPANY LIMITED") → không cần gửi ĐKKD. Banner Ads: "Yêu cầu hình thức thanh toán mới — không thể tính phí phương thức hiện tại" (1/3 cảnh báo) → sếp tự sửa. Sheet 08:44 UTC 10/12: chiến dịch PAUSED, 0 hiển thị 08–09/12 — sếp xác nhận TỰ dừng để freelancer tiếp quản. Từ giờ em chỉ đọc/báo cáo Ads, không tự đẩy lệnh tab `lenh` trừ khi sếp bảo.
