# Nối /hr với TD Games Platform + mail nhắc trước ngày đi làm — Thiết kế

Ngày: 2026-12-01 · Trạng thái: sếp duyệt hướng (cách 1 "nối thật", gửi mail tự động), chờ duyệt bản viết.

## 1. Vì sao

Người mới đến ngày đầu hay mất thời gian làm thủ tục (tạo email, tài khoản app, hồ sơ). Sếp muốn:
1. Trước ngày đi làm **ít nhất 1 ngày**, ứng viên nhận mail nhắc lịch + việc cần làm trước, để ngày đầu vào là làm việc.
2. /hr (landingpage) **nối với app TD Games Platform** (`app.tdgamestudio.com`, repo `tdgamesvn/tdgames-platform`):
   người đã nhận offer được mời vào Platform ngay từ /hr; Platform tự tạo tài khoản, gửi link mời; bạn mới đăng nhập,
   điền hồ sơ để vào app.
3. **Lương + chức danh** đã có trong thư mời nhận việc → điền sẵn sang Platform, kế toán không phải gõ lại.

Ưu tiên (sếp chốt): **nhánh tự tạo Gmail trước** (GĐ1). Nhánh Workspace công ty cấp làm sau (GĐ2).

## 2. Hiện trạng

### Platform (đã LIVE từ 05/11 — spec `docs/superpowers/specs/2026-11-05-onboarding-automation-design.md` trong repo platform)
- HR bấm "Mời nhân sự mới" (`QuickAddEmployee.tsx`): họ tên, email cá nhân, phòng ban, chức danh, level, ngày bắt đầu,
  hết thử việc, loại email (`gmail_format` | `workspace`) → tạo `hr_employees` (`work_email=''`,
  `onboarding_status = awaiting_work_email | awaiting_workspace`, `email` = email cá nhân) rồi gọi edge `onboarding`.
- Edge `onboarding` (no-verify-jwt, tự xác thực): `start` (admin/hr JWT), `form_get`/`form_submit` (công khai, token),
  `set_work_email`, `resend`. Nhánh Gmail: gợi ý `toandt.tdgames@gmail.com` (`suggestGmail`), token 32 byte lưu hash,
  hạn 7 ngày, mail tới email cá nhân có link `#join/<token>`; bạn mới điền email công việc → app gửi invite tới email
  công việc (edge `create-employee-auth`) + báo kế toán. Sau đó: đặt mật khẩu → hồ sơ → nội quy → Discord.
- Lương: `hr_salary_components` (danh mục khoản, có `name`, `code`) + `hr_employee_salary`
  (`employee_id, component_id, amount, note, effective_from, effective_to`). RLS: HR **không** đọc được lương; chỉ
  admin + kế toán. 7 khoản: Lương cơ bản, Ăn trưa, Trang phục, Xăng xe, Điện thoại, KPI, Tăng ca mặc định
  (`docs/business/tinh-luong.md`).

### Landingpage /hr
- Khối Onboard (`hr_onboarding`, `src/lib/hr-onboarding*.ts`, `OnboardingSection.tsx`): hiện khi `offer_status=accepted`
  và không phải freelancer; checklist 9 mục (có mục `accounts` "Tạo tài khoản: email công việc…"); nhắc **nội bộ**
  Discord/push lúc ≥08:00 VN ngày làm việc trước ngày đi làm / ngày đầu / hết tuần đầu
  (`/api/hr/onboarding/remind`, cron 15 phút `.github/workflows/hr-interview-remind.yml`, `markReminded`).
- Ngày đi làm: `effectiveStartDate(appId)` (placement đã xác nhận, không thì ngày trong thư mời).
- Thư mời: `offer_letters.data` (`OfferLetterData`): `jobTitle`, `startDate`, `startTime`, `baseSalary`, `salaryLabel`,
  `salaryBasis` (gross|net), `allowances[{name, amount}]`, `probationNote`, `location`, `documents`, `documentsNote`,
  `schedule`, `workEmail`… Tên phụ cấp mặc định: Xăng xe, Điện thoại, Ăn trưa, Trang phục, KPI, Khác
  ("Khác" = Tăng ca mặc định theo công thức Payroll — LOG 2026-11-30).
- Mail ứng viên: `CANDIDATE_EMAIL_KINDS` + mẫu sửa được ở tab Mẫu mail (`hr-email-templates.ts`), gửi qua
  `deliverCandidateEmail` (Resend, test/live theo `HR_EMAIL_MODE`, ghi `candidate_emails`). Mail tự động đã có tiền lệ
  (`application_received` qua `hr-auto-ack-send.ts`).

## 3. Mục tiêu / Không làm / Thất bại nếu

**Mục tiêu GĐ1**
- Nút "Mời vào Platform" trong khối Onboard → 1 lần bấm tạo nhân sự trên Platform (tên, email cá nhân, phòng ban,
  **chức danh**, ngày bắt đầu, hết thử việc, **cấu trúc lương**) và chạy nhánh Gmail có sẵn.
- /hr thấy bạn mới đang ở bước nào bên Platform.
- Mail nhắc tự động cho ứng viên trước ngày đi làm 1 ngày làm việc, nội dung theo đúng bước còn thiếu.
- HR được nhắc nếu sát ngày mà chưa mời.

**Không làm**: tự tạo tài khoản Google Workspace (sếp tạo tay — giữ quyết định 05/11 "app không cầm mật khẩu Google");
freelancer; sửa luồng trong app Platform sau khi đã mời (đặt mật khẩu, hồ sơ, nội quy, Discord giữ nguyên);
đồng bộ ngược sửa đổi từ Platform về /hr (trừ trạng thái).

**Thất bại nếu**: lương lộ cho người không được xem (HR bên Platform, vai HR/Leader bên /hr, log, Discord, push);
mời trùng 2 hồ sơ nhân sự cho 1 người; ứng viên nhận mail nhắc sai ngày / nhắc 2 lần / nhắc khi đã từ chối offer;
mail nhắc bảo đi tìm mail không tồn tại.

## 4. Cách làm đã chọn (Approaches)

| Cách | Mô tả | Đánh đổi |
|---|---|---|
| **1. Nối thật (CHỌN)** | /hr gọi Platform server-to-server bằng khoá bí mật riêng; Platform làm phần mời | Sửa 2 app; nhưng 1 lần bấm, thấy tiến độ, mail nhắc đúng bước |
| 2. Không nối | HR tự sang Platform mời; mail nhắc chung chung | Nhanh, nhưng nhập 2 lần, mail không biết bước còn thiếu |
| 3. /hr ghi thẳng DB Platform | Dùng service key Platform trên VPS landing | Bỏ — key toàn quyền Platform nằm ở app khác, vượt RLS |

Mail nhắc: **gửi tự động** (sếp chọn A) thay vì HR bấm (dễ quên).

## 5. Thiết kế

### 5.1 Hợp đồng gọi giữa 2 app
Edge mới trên Platform **`hiring-bridge`** (no-verify-jwt), xác thực bằng header `x-hiring-secret` so với secret
`HIRING_BRIDGE_SECRET` (so sánh thời gian hằng). Landing: env `PLATFORM_BRIDGE_URL`, `PLATFORM_BRIDGE_SECRET` (VPS +
`.env.local`). Không dùng service role key Platform ở landing. Mọi action lỗi → JSON `{ error }` + HTTP ≠ 200.

| Action | Vào | Ra |
|---|---|---|
| `departments` | — | `[{ id, name }]` phòng ban **TD GAMES** đang dùng |
| `invite` | `hiring_ref` (= `applications.id` landing), `full_name`, `personal_email`, `department_id`, `position`, `level?`, `start_date`, `probation_end`, `email_mode` (GĐ1 chỉ `gmail_format`), `salary?` `[{ component_code, amount }]` | `{ employee_id, onboarding_status, suggested_email, start_date, salary_written: n, salary_skipped: [code] }` |
| `status` | `hiring_refs[]` (≤ 50) | `[{ hiring_ref, employee_id, status, onboarding_status, suggested_email, work_email, start_date, steps: { invited_at, work_email_at, password_set_at, profile_done_at, rules_done_at, discord_at, accounting_done_at } }]` |
| `cancel` | `hiring_ref` | huỷ token mời còn hạn + chuyển nhân sự sang `inactive` (chỉ khi chưa đặt mật khẩu; đã vào app → lỗi "xử lý tay trên Platform") |

- **Không có action tạo lại link `#join`** và mail nhắc **không chứa link** (xem 5.4): link `#join` có giá trị như mật
  khẩu (ai cầm link điền email của mình sẽ nhận invite và xem được lương qua quyền tự đọc lương `hr_salary_self_read`),
  nên chỉ đi trong mail riêng của Platform tới email cá nhân, không CC, không lưu ở landing.
- **Chống trùng**: cột mới `hr_employees.hiring_ref text unique` (Platform). `invite` với `hiring_ref` đã có → trả bản
  ghi hiện có, không tạo nhân sự mới. Ngoại lệ "mời dở": nhân sự có nhưng không có token mời còn hạn/chưa dùng và vẫn
  `awaiting_work_email` → tạo token + gửi lại mail mời (như action `resend` hiện có). Email cá nhân trùng nhân sự khác
  → lỗi rõ ràng, giữ đúng quy tắc hiện tại của Platform (`checkEmailConflict` chặn mọi trạng thái; người cũ quay lại
  HR xử lý tay trên Platform).
- **Tạo nhân sự phải viết lại trong edge** (không gọi được code trình duyệt): làm đúng những gì `saveEmployee`
  (`apps/hr/services/hrService.ts`) làm khi thêm mới — gồm `entity = 'TD GAMES'` (mọi tuyển dụng /hr là TD Games),
  rate (`upsertRate`), đồng bộ workforce (`syncEmployeeToWorkforce`) — rồi `createGmailInvite` có sẵn trong edge
  `onboarding` (tách sang `_shared` để 2 edge dùng chung). Role hệ thống **luôn `member`** (bridge không cấp
  hr/ke_toan/admin — tránh khoá bí mật thành đường nâng quyền; cần vai khác thì admin đổi trên Platform).
- `steps`: **không** gọi RPC `hr_onboarding_progress()` (lọc theo role JWT, service role không có) — truy vấn lại cùng
  nguồn dữ liệu trong bridge. `onboarding_status` chỉ có `awaiting_work_email | awaiting_workspace | invited`; "xong"
  = `rules_done_at` có (vào được app). `discord_at`, `accounting_done_at` chỉ để HR xem, không chặn "xong".
- **Lỗi trả về** là câu ngắn do bridge tự đặt (vd "Email cá nhân đã có hồ sơ nhân sự"), **không** chuyển nguyên
  `e.message` của Postgres (có thể chứa số lương trong "Failing row contains…"); chi tiết chỉ ghi log phía Platform đã
  lược `amount`.

### 5.2 Lương + chức danh (điền sẵn)
- Chỉ gửi khi thư mời `salaryBasis = "gross"` và đã được duyệt. Thư NET → không gửi lương, ghi chú
  "thư mời ghi NET — kế toán chia từ Net trên Payroll".
- Ánh xạ (landing làm, Platform kiểm `component_code` tồn tại + đang active, sai thì bỏ khoản đó và trả cảnh báo):
  `baseSalary` → Lương cơ bản; phụ cấp theo tên (không phân biệt hoa thường/dấu): Ăn trưa, Trang phục, Xăng xe,
  Điện thoại, KPI; **"Khác" → Tăng ca mặc định**. Tên lạ → không gửi, liệt kê trong cảnh báo. Mã `component_code`
  thật lấy từ DB Platform khi làm (builder tra `hr_salary_components`, ghi bảng ánh xạ vào code).
- Platform ghi `hr_employee_salary` (`effective_from = start_date`, `note = "Từ thư mời nhận việc (/hr)"`) bằng
  service role trong edge. Kế toán vẫn nhận thông báo như cũ để **kiểm lại** + điền hợp đồng/MST/BHXH; nội dung thông báo
  thêm câu "Lương đã điền sẵn từ thư mời — kiểm lại".
- `position` = `jobTitle` của thư mời (ô "Chức danh" trên form thư mời), trống thì tên job. `probation_end` landing tự
  tính (Platform không tự tính — việc này nằm ở form trình duyệt): đọc số tháng trong `probationNote` ("Thử việc 2
  tháng" → +2 tháng), không đọc được → Intern 3 tháng / còn lại 2 tháng như `defaultProbationEnd` của Platform; HR sửa
  được trong hộp thoại.
- **Lương thử việc**: công ty trả 100% lương thử việc (sếp chốt 27/11). Ghi đúng mức trong thư. Nếu `probationNote`
  ghi tỉ lệ khác 100% (vd "hưởng 85% lương") → **không gửi lương**, cảnh báo "thư mời có lương thử việc khác 100% —
  kế toán nhập tay".
- Khoản có `amount` null/0 → bỏ qua. So tên: thường hoá (chữ thường, bỏ dấu, bỏ tiền tố "Phụ cấp").
- Thư mời sửa sau khi đã mời → **không** tự cập nhật lương bên Platform; kế toán đã được báo kiểm lại khi nhận người.
- **Bảo mật**: lương chỉ đi server→server; UI nút mời ở /hr **không hiển thị số lương** (chỉ dòng "Gửi kèm cấu trúc
  lương từ thư mời: có / không (lý do)"); không log body, không đưa vào Discord/push/`candidate_emails`.

### 5.3 /hr — khối Onboard
- Nút **"Mời vào Platform"** (quyền `onboard.edit`, Sếp luôn được): hộp thoại điền sẵn họ tên, email cá nhân (email ứng
  tuyển, sửa được), chức danh, ngày đi làm (= `effectiveStartDate`), chọn **phòng ban** (từ `departments`), level
  (tuỳ chọn). GĐ1 loại email cố định "Tự tạo Gmail" (Workspace hiện mờ "sắp có").
- Sau khi mời: lưu `hr_onboarding.platform_employee_id`, `platform_invited_at` (migration landing). Khối Onboard hiện
  dải tiến độ: Đã mời → Có email công việc → Đặt mật khẩu → Hồ sơ đủ → Nội quy → Discord (đọc `status`, tải khi mở hồ
  sơ; cron mail nhắc cũng đọc). Lỗi gọi Platform → hiện lỗi, nút "Thử lại".
- Mục checklist `accounts` tự tích (người tích "Platform") khi Platform báo đã có email công việc (`work_email_at`
  có giá trị). Chỉ tự tích 1 chiều; HR vẫn tích/bỏ tích tay bình thường.
- Ngày đi làm đổi ở /hr sau khi đã mời → **không** tự sửa Platform (GĐ1); so với `status.start_date`, lệch thì hiện
  cảnh báo "Ngày bên Platform: …, sửa tay trên Platform".
- Offer chuyển **Từ chối** sau khi đã mời → khối Onboard (đang ẩn khi từ chối) hiện dòng trong phần offer: "Đã mời vào
  Platform — [Huỷ trên Platform]" (gọi `cancel`), để Platform ngừng gửi mail/nhắc cho người không đến. Không tự huỷ
  (UV có thể "suy nghĩ lại"). Quay lại Đã nhận sau khi đã huỷ → mời lại bình thường (invite với `hiring_ref` cũ:
  bridge bật lại nhân sự `active` + gửi mail mời mới).

### 5.4 Mail nhắc ứng viên `onboard_reminder`
- Kind mới `onboard_reminder` "Nhắc lịch đi làm" (`CANDIDATE_EMAIL_KINDS`, `KIND_LABEL`, `DEFAULT_TEMPLATES`,
  `KIND_VARS`). Migration sửa **2** CHECK: `candidate_emails.kind` và `hr_email_templates_kind_check` (khuôn mẫu:
  `20261118120000_offer_declined_mail.sql`) — có DROP nên nhờ sếp chạy SQL editor (memory).
- Gửi tự động trong `/api/hr/onboarding/remind`, **độc lập** với nhắc nội bộ (nhắc nội bộ chỉ gửi khi còn mục checklist;
  mail ứng viên luôn gửi). Cửa sổ gửi: `prevWorkingDay(start) ≤ hôm nay < start`, ≥08:00 VN — ngày đi làm đặt muộn
  vẫn kịp gửi. Ngày đi làm = `effectiveStartDate` (kể cả chưa xác nhận); không tính ngày lễ.
- **Chống gửi trùng** (cron + HR gọi tay route cùng lúc): giữ chỗ trước khi gửi bằng dòng có unique index như
  `hr-auto-ack-send.ts` (vd bảng/ cột `(application_id, kind, for_date)`), gửi lỗi thì nhả chỗ để lần sau thử lại.
  Đổi ngày đi làm → `for_date` mới → gửi lại.
- `toReminded`/`markReminded` (`hr-onboarding-store.ts`) hiện chỉ giữ khoá `before/day1/week1` và ghi đè cả object →
  phải sửa để giữ khoá khác (`platform_invite`), nếu không lần nhắc nội bộ kế tiếp xoá mất.
- Không có người đăng nhập (cron) nên **không** dùng thẳng `resolveCcForApplication`/`deliverCandidateEmail` (cần
  `HrContext`): tách lõi gửi dùng chung nhận người gửi tường minh. Người gửi/người liên hệ = người đã gửi mail offer
  (`candidate_emails` kind `offer` mới nhất → `sent_by_user_id`), không có thì Kế toán như `offerContactUser`; CC như
  mail offer (hiring@ + Kế toán + Sếp) — an toàn vì mail **không chứa link/bí mật**. `sent_by = AUTO_ACK_SENT_BY`
  ("Hệ thống (tự động)"), `sent_by_user_id = null`. Test/live theo `HR_EMAIL_MODE`.
- Biến mẫu mới: `ngay_bat_dau` (giờ + ngày, từ thư mời / placement), `dia_diem`, `viec_can_lam`, `giay_to`,
  `lich_ngay_dau`, `nguoi_lien_he`. `viec_can_lam` dựng theo trạng thái Platform:
  - chưa mời Platform → "Email công việc: tạo theo hướng dẫn trong thư mời ({workEmail})" (dùng `workEmail` thư mời);
  - `awaiting_work_email` → "Tạo Gmail **{suggested_email}** rồi điền vào link trong mail 'Mời tham gia TD Games' đã
    gửi tới email này ngày {invited_at}. Không thấy mail (kể cả mục Spam/Quảng cáo) thì trả lời mail này để HR gửi
    lại." (không chèn link — xem 5.1);
  - đã có email, chưa xong app → "Mở mail mời vào TD Games Platform trong hộp {work_email}: đặt mật khẩu, điền hồ sơ,
    đọc nội quy, kết nối Discord. Link hết hạn thì trả lời mail này để HR gửi lại.";
  - đã xong → "✅ Tài khoản TD Games Platform đã sẵn sàng".
  - Platform không trả lời → coi như "chưa biết": dòng chung "Hoàn tất các bước trong mail mời của TD Games (nếu có)".
- Mẫu mặc định (sửa được ở tab Mẫu mail):

```
Tiêu đề: [TD Games] Hẹn gặp bạn ngày mai — {vi_tri}
Chào {ten_ung_vien},
TD Games rất mong được gặp bạn lúc {ngay_bat_dau} tại {dia_diem}.
Để ngày đầu suôn sẻ, bạn hoàn tất giúp trước khi đến:
{viec_can_lam}
Giấy tờ cần chuẩn bị: {giay_to}
Lịch ngày đầu:
{lich_ngay_dau}
Nếu cần hỗ trợ, bạn liên hệ: {nguoi_lien_he}
Hẹn gặp bạn!
{chu_ky}
```
  Tiêu đề "ngày mai" sai khi ngày đi làm là thứ Hai (gửi thứ Sáu) → mặc định dùng "Hẹn gặp bạn {thu_ngay}" với biến
  `thu_ngay` = "Thứ Hai 07/12" (builder chọn cách, miễn đúng).

### 5.5 Nhắc HR khi chưa mời
- Mốc mới trong cùng cron: **3 ngày làm việc trước ngày đi làm** (≥08:00 VN), hồ sơ chưa có `platform_employee_id` →
  Discord kênh HR + push quyền `onboard.view`: "Chưa mời {tên} vào Platform — đi làm {ngày}". 1 lần / ngày đi làm.
  Ngày đi làm < 3 ngày làm việc nữa lúc nhận offer → nhắc ngay lần cron kế.

## 6. Dữ liệu

- Platform: `hr_employees.hiring_ref text unique null`. Secret `HIRING_BRIDGE_SECRET`. Thông báo kế toán khi có email
  công việc (`finishWithWorkEmail`) thêm câu "Lương đã điền sẵn từ thư mời — kiểm lại" nếu nhân sự đã có dòng
  `hr_employee_salary`.
- Landing: `hr_onboarding` + `platform_employee_id text null`, `platform_invited_at timestamptz null`;
  `reminded` thêm khoá `platform_invite`; chỗ giữ chống gửi trùng mail ứng viên (5.4). CHECK kind ở 2 bảng thêm
  `onboard_reminder`.
- Tự tích mục `accounts`: chỉ khi mục đó còn trong checklist của hồ sơ; `done_by_user_id = null`, `done_by_name =
  "Platform"`.

## 7. GĐ2 — Workspace (làm sau)
`email_mode=workspace` qua `invite`; tiến độ thêm bước "Chờ sếp tạo Workspace"; nhắc sếp 3 ngày làm việc trước nếu
còn `awaiting_workspace`; `viec_can_lam` = "Email công việc sẽ được gửi riêng" khi sếp chưa tạo, sau đó "Mở mail của
Google trong hộp cá nhân → đăng nhập {work_email} → mở mail mời vào app".

## 8. Ràng buộc thực thi
- Phiên bot Telegram chỉ được thao tác file trong repo landingpage. Phần Platform: sửa qua GitHub API vào
  `tdgamesvn/tdgames-platform` (tiền lệ TDC) hoặc làm trong phiên mở ở `tdgames-platforms`; deploy edge
  `supabase functions deploy hiring-bridge --no-verify-jwt --project-ref fifuhkupaqcfjwyouwpa`; migration Platform theo
  quy trình của repo đó. Builder chọn, ghi rõ trong plan.
- Kiểm bằng nhân sự test (`@tdgames.local` / email cá nhân sếp) như spec 05/11; mail ứng viên test mode trước, live chỉ
  sau khi sếp OK (memory: mail thật cho ứng viên hỏi trước).

## 9. Quyết định em tự đưa (báo sếp)
Tuyển qua /hr = sổ TD GAMES; role Platform luôn `member`; mail nhắc không chứa link `#join` (an toàn hơn, đổi lại bạn
mới phải tìm mail cũ); lương thử việc ghi 100% như thư, thư khác 100% → không gửi lương; thư NET → không gửi lương;
email cá nhân trùng → theo quy tắc Platform (chặn, xử lý tay); từ chối offer → nút "Huỷ trên Platform", không tự huỷ;
"xong" = đã đọc nội quy (Discord/kế toán chỉ để xem).

## 10. Để builder quyết
Bố cục hộp thoại / dải tiến độ; cache `status`; tên hàm/file; cách tách hàm dùng chung trong edge Platform; giới hạn
tốc độ `hiring-bridge`.
