# Thưởng tuyển dụng HR — Implementation Plan

> Thực hiện: superpowers:executing-plans (một phiên), review độc lập cuối nhánh. Sếp đã cho code ngay (chat 30/12).

**Goal:** Sếp chốt từng ca HR tự tìm → sinh các đợt thưởng; chặn trả cho người đã nghỉ; KPI, xuất CSV, lịch sử đổi mức.

**Architecture:** Thêm loại `hr` vào `referral_payouts`. Luật thuần ở `src/lib/hr-bonus.ts`, đọc/ghi ở `src/lib/hr-bonus-store.ts`; `referral-commission.ts`
chỉ thêm mốc theo ngày và chốt chặn duyệt/trả. HR không bao giờ đi qua `syncApplicationPayouts`.

**Spec:** `docs/superpowers/specs/2026-12-30-hr-recruit-bonus-design.md`

## Global Constraints
- Test cũ của hoa hồng giữ nguyên kỳ vọng; `rule_key` cũ không đổi (khoá `days` chỉ xuất hiện khi mốc theo ngày).
- Mức: intern 500.000, junior_mid 1.000.000, senior 2.000.000; lịch 1 tháng 50% + 2 tháng 50%; mặc định TẮT.
- Không đưa số tiền vào Discord. Không trả lương ra client. Quyền chặn ở server.
- SQL chỉ-thêm chạy trước; phần DROP sếp chạy; xong mới deploy.

## Review Focus
- Hai tab cùng bấm chốt một ca → chỉ một bộ đợt (unique index + insert một lệnh).
- Nhận offer → rút → nhận lại sau khi đợt 1 đã trả → chốt lại chỉ sinh đợt 2.
- Platform không trả lời lúc duyệt → vẫn duyệt được, có nhãn "Chưa kiểm được".
- Tên ứng viên bắt đầu bằng `=`/`+`/`-`/`@` trong file CSV → không thành công thức.
- Ứng viên nghỉ trước đợt 1 → chốt "Thưởng" báo lỗi rõ, không sinh khoản rỗng.

## Tasks
- [ ] 1. Mốc theo ngày trong `referral-commission.ts` + chặn duyệt (người nhận là HR → chỉ sếp; Platform báo nghỉ) + test.
- [ ] 2. `hr-bonus.ts`: config, ca đủ điều kiện, chọn mức, đọc quyết định, cổng Platform, KPI, CSV + test.
- [ ] 3. Migration `20261230000000_hr_recruit_bonus.sql` (phần A chỉ thêm, phần B sếp chạy).
- [ ] 4. `hr-bonus-store.ts`, `platform-work-status.ts`; sửa `referral-store`, `offer-status-apply`.
- [ ] 5. API: `hr-bonus` (PUT cấu hình), `hr-bonus/[appId]` (POST chốt), job-rules thêm `hr`, defaults ghi lịch sử, applications/payouts/referrers siết quyền, cron + nhắc.
- [ ] 6. UI: ca chờ chốt, KPI, lọc, CSV, cài đặt HR, mức theo job, lịch sử.
- [ ] 7. tsc, eslint, test, build, xem giao diện local; review độc lập; gửi sếp SQL; E2E sau khi sếp chạy SQL; deploy.
