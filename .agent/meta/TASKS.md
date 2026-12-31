# TASKS

## Doing

- [ ] /hr nút "Đề xuất thưởng" cho HR (2026-12-31) — ĐÃ DEPLOY f5f3b54, thưởng HR ĐÃ BẬT. Theo dõi đề xuất thật đầu tiên (Hà My; Bảo Anh chờ Phương cập nhật offer + ngày đi làm). LOG 2026-12-31
- [ ] /hr hoa hồng giới thiệu nội bộ theo level (2026-12-31) — sếp chốt 500k / 1 triệu / 2 triệu, code + E2E xong ở `feat/referral-level`, chờ sếp OK deploy. Sau đó chờ HR Phương trả lời `thuy-dien`, `dieu-anh` là ai + level của Trung, Ngọc rồi chọn level ở 2 hồ sơ. LOG 2026-12-31
- [ ] /hr tự lấy ngày đi làm / ngày nghỉ từ Platform (2026-12-30) — ĐÃ DEPLOY 509f74d, ngày đi làm chạy thật OK (Ngọc → 07/12). CÒN CHỜ Platform trả `left_date` trong `hiring_status` rồi kiểm Chu Hà My. LOG 2026-12-30
- [x] /hr thưởng tuyển dụng HR + nâng cấp tab Hoa hồng (2026-12-30) — ĐÃ DEPLOY d62e093, SQL phần A + B đã áp prod, E2E 80/80 (đã dọn), smoke prod OK. Thưởng HR đang TẮT, chờ sếp bật trong Hoa hồng › Cài đặt. Theo dõi ca chốt thật đầu tiên. LOG 2026-12-30
- [x] Mail HR: header logo mỏng đi 35% (2026-12-29) — ĐÃ DEPLOY ee3d878. LOG 2026-12-29
- [x] /company-profile: sửa theo rà soát (2026-12-27) — sếp duyệt, đã push deploy. Đã thay 5 logo mẫu ở trang chủ bằng logo khách thật. LOG 2026-12-27
- [x] HR: nút "Tạm dừng" tuyển cho job (2026-12-23) — ĐÃ DEPLOY c796f4c, SQL CHECK sếp đã chạy, smoke prod OK. Theo dõi đơn/mail đầu tiên vào job tạm dừng. LOG 2026-12-23
- [ ] Form báo giá: gửi xong chuyển sang /thank-you (yêu cầu freelancer Ads Diệu Ngoan) (2026-12-10) — trang noindex, không vào sitemap; trackEvent chờ gtag event_callback (≤1,5s) rồi window.location.assign. Test 4/4, E2E local (mock /api/leads) đạt. ĐÃ DEPLOY 57d3dd8 (CI OK, prod 200 + noindex, bundle có redirect + AW conversion). Chờ freelancer đặt chuyển đổi URL + lead thật đầu tiên. LOG 2026-12-10
- [x] HR: hạn phản hồi 5 ngày làm việc + job "Đã tuyển đủ" vẫn nhận hồ sơ (2026-12-04) — ĐÃ DEPLOY 0e45597, SQL CHECK sếp đã chạy, công tắc BẬT, tồn đọng 28 hồ sơ đã gửi (28 delivered). Cron 9h T2–T6 tự chạy. Theo dõi lần chạy đầu 07/12 (Dharmik). Minor hoãn: xem LOG 2026-12-04
- [x] HR: ứng viên tự xác nhận/từ chối offer qua link trong mail (2026-12-02) — ĐÃ DEPLOY 2338cf6, E2E PASS. Spec/plan 2026-12-02-hr-offer-self-confirm. LOG 2026-12-02

- [ ] HR: nối /hr với Platform + mail nhắc trước ngày đi làm (2026-12-01) — ĐÃ DEPLOY (landing c8414cc, Platform a1b9cb6), E2E PASS 13/13. MAIL NHẮC ĐÃ BẬT 02/12 (gửi từ 2 ngày làm việc trước, có bước ClickUp). Theo dõi các lần gửi đầu. Spec/plan 2026-12-01-hr-platform-onboarding. LOG 2026-12-01

- [x] HR: sửa tên/ghi chú bài test (3be2096) + chọn bài test gửi cho từng ứng viên (d58f725, cột applications.test_ids) (2026-11-25) — ĐÃ DEPLOY. Chờ HR dùng thật. LOG 2026-11-25
- [ ] HR: đặt phòng họp TDC từ lịch PV Offline (2026-11-25) — ĐÃ LÀM (spec bản 2). TDC: migration 20261125235917 room_ext_* (repo TDC c4bb965 + CLAUDE.md 6d0d307, đã áp DB). TDG: cột interview_sessions.ends_at/room_*, form chọn phòng + giờ kết thúc, Thử lại, trả phòng khi xoá. E2E local 4 ca sếp + TDC tự huỷ/Thử lại/xoá: đạt. ĐÃ DEPLOY 687177d (CI OK) + 3 env TDC_* trên VPS (backup .env.local.bak-tdc-room), smoke prod OK. Chờ sếp/HR dùng thật. Nhắc sếp đổi mật khẩu DB TDC (đã đi qua Telegram). LOG 2026-11-25 (đêm)
- [ ] Trang `/services/spine-animation` (2026-11-24) — dựng theo mockup v2 sếp duyệt: hero chọn nhân vật (6 dự án), Monster Legends Spine sống căn giữa + dopesheet key thật, Bosses (Twins + Stickman), Yomi 2, Kayn + Summoner Era, hero kit, form. Menu Services + footer + sitemap + JSON-LD. ĐÃ DEPLOY ed2875d. Chờ sếp xem trên prod. Đã chốt: The Twins = sản phẩm TD Games (không nhãn); căn giữa nhân vật cả 10 trang ML. Mở: cân nhắc link chéo trong nội dung /services/2d-animation; bật lại Ads trỏ trang này. LOG 2026-11-24
- [x] HR: UV rút offer — hỏi lại khi rời Đã nhận + gợi ý dự phòng (từ máy chủ) + mail "Xác nhận từ chối offer" (2026-11-18) — ĐÃ DEPLOY 4fe7e47, SQL CHECK sếp đã chạy. LOG 2026-11-18 (tối)
- [x] HR: Onboard người mới — ngày đi làm trên thẻ + khối Onboard + checklist chung 9 việc (sửa ở Mẫu mail) + nhắc Discord/push (2026-11-18) — ĐÃ DEPLOY (9708e68), E2E prod 16/16 + nhắc 1 lần không trùng + UI 1440/390. Chờ sếp/HR dùng thật khi Tài đánh dấu Đã nhận. Minor tồn: LOG 2026-11-18
- [ ] HR: Đổi vị trí ứng tuyển (⋯ trong hồ sơ) (2026-11-13) — ĐÃ DEPLOY, E2E 10/10. Chờ sếp/HR: tạo đề test job Graphic Designer, chuyển hồ sơ Chu Hà My, xem UI. LOG 2026-11-13
- [ ] SEO + Ads (2026-11-12) — 30/11 ĐÃ BẬT LẠI: nhóm Spine + CPC thủ công + bỏ TNK (LOG 2026-11-30), mốc đánh giá 14/12. Kế hoạch `docs/marketing/2026-11-12-seo-ads-plan.md`. 24/11 tái cấu trúc: em xếp 32 lệnh (phủ định + exact + dừng phrase), chờ sếp bấm theo `docs/marketing/2026-11-24-huong-dan-ads-spine.md` (nhóm Spine → trang spine, CPC thủ công, bỏ Thổ Nhĩ Kỳ, GA4 sự kiện chính, bật lại; dừng sau 14 ngày nếu 0 lead). Trước đó: chiến dịch `Search – Animation – T1` ĐÃ TẠM DỪNG 22/11 (sếp chọn A: ~950k / 16 click / 0 lead, 0 cụm từ của người đi thuê). Em đọc GA4/GSC bằng API, Ads qua Ads Script v2 (hằng giờ) → Sheet + tab `lenh` (DECISIONS 2026-11-20). Em: kiểm Sheet báo PAUSED + phủ định đợt 3 DONE; trước khi bật lại → trang /services/spine-animation, từ khoá exact có ý định thuê, cân nhắc CPC thủ công; audit SEO (lead tự nhiên giảm: 7 lead 15–31/10 → 2 lead 1–22/11). Chờ sếp: đánh dấu generate_lead là Sự kiện chính GA4. LOG 2026-11-22
- [ ] Sếp: đăng nhập lại Claude trong cliproxyapi (Mac mini) — credential Claude hỏng (invalid x-api-key). Tạm thời VPS AI_MODEL=gpt-6-sol (2026-11-16; 6.1-sol chậm ~70s làm sinh câu hỏi PV quá 90s). Claude vẫn 401 khi kiểm 2026-11-16. Đăng nhập xong muốn thì đổi lại. LOG 2026-11-10
- [x] Mail xác nhận tự động cho khách gửi form báo giá — AI viết (chỉ mail đầu, hỏi đúng thông tin thiếu), gửi sau 3 phút, VI xưng anh/chị, huỷ được trong /crm; từ toan.dang@, Reply/BCC về toan.dang@ (2026-11-10) — ĐANG CHẠY THẬT (LEAD_ACK_MODE=live). Theo dõi vài lead đầu (Discord sales: AI viết hay mail mẫu). LOG 2026-11-10
- [ ] HR: ghi âm PV ngay trong app /hr (nút ⏺ Ghi âm trên hồ sơ, iPhone PWA) (2026-11-10) — ĐÃ DEPLOY. Chờ sếp thử trên iPhone thật: ghi → dừng → nghe; khoá máy giữa chừng → Ghi tiếp; tắt hẳn app → mở lại ~30s thấy Khôi phục; Phân tích ra 1 transcript. Spec 2026-11-10-interview-recorder-design. Minor tồn: LOG 2026-11-10. 6 file thử mồ côi trên R2 đã xoá 2026-11-10
- [ ] Chat trên website (khách → sếp, ứng viên → HR; tab Chat trong /hr; giai đoạn 1 KHÔNG AI) (2026-11-05) — ĐÃ DEPLOY. Chờ sếp: cài/bật chuông app /hr để nhận báo, sửa câu có sẵn trong tab Chat ⚙. AI Phase A (nháp) 2026-11-05 → AI TỰ TRẢ LỜI 24/7 BẬT 2026-11-06 (spec 2026-11-05-chat-ai-design). Theo dõi 👎 / câu chờ. 9 minor ĐÃ SỬA 2026-11-05. LOG 2026-11-05
- [x] /hr tab Freelancer — kho freelancer (trạng thái/hạng/rate/có vấn đề/lọc, đổi hình thức) (2026-11-05) — ĐÃ DEPLOY. Minor tồn: LOG 2026-11-05.
- [x] /hr ứng viên Freelancer: cờ "Nhận freelancer" trên job, auto status Freelancer / Lưu hồ sơ + 2 mail riêng (2026-11-04) — ĐÃ DEPLOY, E2E OK. Chờ sếp bật cờ cho job cần nhận freelancer. LOG 2026-11-04
- [ ] HR: thư mời PDF bị đè chữ khi danh sách ngắt trang (mẫu dài mặc định: mục Giấy tờ cuối trang 1) — lỗi cũ, phát hiện 2026-11-18, chưa sửa. LOG 2026-11-18
- [ ] HR: thư mời nhận việc PDF + mail offer mới (2026-10-28) — ĐÃ DEPLOY. Chờ sếp/Kế toán thử: soạn thư 1 hồ sơ Offer thật → gửi (prod đã LIVE). 2026-11-18 thêm tên dòng lương + GROSS/NET. Tồn nhỏ: tải lại file từ lịch sử khi 429/503 hiện JSON thô; header /hr tràn ngang ở 390px (có từ trước). LOG 2026-10-28

- [ ] HR: đăng nhập theo tài khoản + phân quyền theo vai (2026-10-27) — ĐÃ DEPLOY. + Discord ID + tag đúng người (2026-10-27) — chờ sếp điền Discord ID trong tab Tài khoản. Mật khẩu chung ĐÃ GỠ 2026-10-28. Minor tồn: clientIp nên ưu tiên x-real-ip (nginx ghi đè) trước cf-connecting-ip; nút ghi trong GET (remind, draft test token); file R2 cũ svg chưa chuyển; /api/hr/upload + upload-cv vẫn tin content-type trình duyệt. LOG 2026-10-27

- [ ] HR: app PWA /hr + thông báo đẩy nhắc lịch PV (2026-10-26) — đã deploy, chờ sếp cài lên điện thoại + bật chuông để thử. LOG 2026-10-26

- [ ] HR: gửi mail ứng viên từ /hr qua Resend (hr@), hộp thoại xác nhận, chế độ test mặc định (2026-10-26) — đã deploy (53db1a4, 2026-10-26). Kiểm 2026-11-04: prod ĐANG LIVE (candidate_emails test_mode=false). LOG 2026-10-26

- [x] HR: giao diện theo styleguide TD Games Work v4 (cam, Inter, chấm trạng thái, icon Lucide, làn Board) + Sáng/Tối/Theo máy (2026-10-22→23) — LOG 2026-10-23. Code xong + build OK; + popup hồ sơ mới + status dropdown (2026-10-23). Sếp duyệt trên local → commit + push 2026-10-23.

- [x] HR: AI xếp hạng ứng viên phù hợp theo job (2026-10-22) — LOG 2026-10-22
  - [x] Chạy lần đầu trên prod (2026-10-22): 111 hồ sơ, 7 job

- [x] HR: MBTI (HR nhập) + AI đọc Note/comment/bài test + Leader chấm bài test (2026-10-20) — LOG 2026-10-20

- [x] HR lịch PV (offline/online + link Meet) + nhắc lịch Discord (2026-10-19) — LOG 2026-10-19
  - [x] Xoá vòng test "TEST lịch (xoá)" ở hồ sơ Nguyễn Hương Giang (đã xoá qua API /hr)

- [x] HR bài test theo job + bài làm ứng viên (2026-10-11) — đã commit + push (LOG 2026-10-11)

- [ ] HR pipeline custom status (2026-09-25)
  - [x] Phase 1: cuộn ngang kiểu ClickUp + thu gọn cột (code xong, chưa commit/deploy)
  - [x] Phase 2: bảng `application_statuses` + UI thêm/bớt/sửa status — code xong (LOG 2026-09-25 tiếp)
  - [x] Migration đã apply prod (version DB 20260925014849) → commit/push
  - [ ] Test /hr trên prod (sửa/thêm/xoá status, Remind)

- [ ] SEO kỹ thuật (2026-09-25): canonical mọi trang, title riêng 16 case study, title dịch vụ
      theo từ khoá, /services 308 + bỏ khỏi sitemap. Đã sitemap submit GSC (chờ Google đọc).
  - [ ] Sếp gửi list URL 404 (5) + "đã thu thập chưa lập chỉ mục" (2) từ GSC → redirect nếu cần
  - [ ] Chờ mã GA4 / Google Ads từ sếp → set env VPS → build lại

## ⚠️ GẤP — chờ sếp quyết

- [x] ~~HR key lộ trong lịch sử git repo PUBLIC~~ (2026-09-17): agent commit nhầm
      `e2e3.tmp.mjs` (key viết cứng) ở `7f4fe1b`. Gỡ khỏi HEAD + `.gitignore *.tmp.mjs`
      (`5461fd1`). **Sếp duyệt đổi key** → `app_settings.hr_secret` = key mới, và
      GitHub Actions secret `HR_SECRET` cập nhật theo (hr-remind.yml dùng chung).
      Verify production: key cũ → **401**, key mới → **200**. VPS không có `HR_SECRET`
      trong env (đọc thẳng từ DB) nên không phải sửa gì thêm.
      ⚠️ Key cũ vẫn nằm trong history — vô hại vì đã đổi, nhưng đừng bao giờ
      `git add -A` mà không soi `git status` trước.

- [x] ~~Cột `phone_screening` không có trong DB enum~~ (2026-09-24): verify production
      `enum_range(application_status)` đã có `phone_screening` (sau `reviewing`).
      File migration `20260924000000_add_phone_screening_status.sql` chưa commit.
      Mô tả gốc: UI (`HRDashboard.tsx`,
      `CareersTab.tsx`, `admin/_lib/types.ts`) dùng `phone_screening` làm 1 cột pipeline
      và đặt luồng `reviewing → phone_screening`, nhưng enum `application_status` trong
      Postgres chỉ có `new, reviewing, test, interview, offer, rejected`. Hậu quả:
      (1) cron `hr-remind.yml` chết **500 mỗi ngày** (ít nhất từ 10/09),
      (2) cột "Phone Screening" trên /hr là bẫy — chuyển ứng viên vào là lỗi.
      Sửa đề xuất: `ALTER TYPE application_status ADD VALUE 'phone_screening' AFTER
      'reviewing'`. → Đã hỏi sếp, chưa trả lời. Không tự đụng schema production.



## Doing

- [x] /hr chống ứng viên trùng / nộp lại (auto reject 6 tháng, quyền giới thiệu 6 tháng) — ĐÃ DEPLOY d5724d4
      (2026-11-03), E2E OK. Minor tồn: xem LOG 2026-11-03 (deploy) Next Step.

## To do

- [ ] Monster Legends (Social Point) — các hệ còn lại (Dark, Light, …), mỗi hệ 1 trang (2026-10-18).
      Fire + Water live (có card + sitemap). Đủ 10 hệ, đã publish hết (2026-10-19). Phần chung: src/app/portfolio/_monster-legends/shared.ts.
      **Làm theo quy chuẩn `.agent/meta/MONSTER-LEGENDS.md`** (sếp chốt 2026-10-18). Hệ mới: `scripts/upload-monster-legends.mjs <Hệ> --apply`,
      thêm scene vào `scripts/gen-monster-legends-bg.mjs`, copy project-data đổi theme + roster, chụp thumbs.

- [ ] **Marketing Google — chờ sếp:** (2026-10-01: GA4 `G-2M5ZNY433F` ĐÃ BẬT; 2026-10-05: Ads AW-18473620402 + conversion ĐÃ BẬT; 2026-10-05: sếp CHỐT giữ GA `G-2M5ZNY433F`, bỏ `G-84PCN1R6HE`; còn verification) code GA4/Ads/verification đã deploy (2026-09-24) nhưng
      inert tới khi set env trên VPS (`/opt/tdgames-landingpage/.env.local`) rồi **build lại**:
      `NEXT_PUBLIC_GA_ID`, `NEXT_PUBLIC_GOOGLE_ADS_ID`, `NEXT_PUBLIC_GOOGLE_ADS_LEAD_CONVERSION`,
      `GOOGLE_SITE_VERIFICATION`. Sau đó: submit sitemap ở Search Console, đánh dấu
      `generate_lead` là Key event trong GA4. Kế tiếp: SEO title/description trang services.
- [x] ~~/hr: AI soạn câu hỏi PV + ghi âm + phân tích sau PV~~ (2026-09-16): bảng
      `interview_sessions`, `src/lib/{interview-ai,transcribe}.ts`, 5 route
      `/api/hr/{upload/audio,applications/[id]/interviews,interviews/[id]{,/questions,/analyze}}`,
      `InterviewPanel.tsx` gắn vào `CandidateModal`. nginx VPS đã nâng 120M + timeout
      900s. tsc/eslint/build sạch. Test end-to-end qua API với ứng viên thật: tạo vòng
      → sinh câu hỏi (13 câu bám CV) → transcript tay → analyze (bắt đúng mâu thuẫn
      CV vs lời khai) → xoá. **Chưa commit.**
- [x] ~~Cắm key gỡ băng + test nhánh tự động~~ (2026-09-17): `GEMINI_API_KEY` đã có ở
      `.env.local` local. Model mặc định phải là **`gemini-3.6-flash`** —
      `gemini-2.5-flash` bị Google khoá với key mới (404 "no longer available to new
      users") dù vẫn hiện trong `GET /v1beta/models`. Test thật: audio tiếng Việt 19s
      → transcript đúng format (nhãn người nói, mốc `[mm:ss]`, không dịch). Đi Gemini
      nên KHÔNG dính trần 25MB của Whisper.
- [x] ~~Deploy + verify trên production~~ (2026-09-17): VPS đã có sẵn `GEMINI_API_KEY`.
      Test thật trên tdgamestudio.com: upload mp3 → R2 → analyze trả
      `transcript_source: gemini` (33.1s) → xoá sạch. UI `/hr` đã xem bằng mắt, section
      PHỎNG VẤN render đúng trong modal ứng viên. **Feature XONG, chạy production.**
- [x] ~~Xoá vòng PV không xoá file ghi âm trên R2~~ (2026-09-17, `a9bbdc2`): thêm
      `deleteFromR2()`, gọi trong cả DELETE (xoá vòng PV) lẫn PATCH (thay file ghi âm).
      Verify production: file 200 trước khi xoá → **404** sau khi xoá.
- [ ] **Purge cache Cloudflare sau khi xoá file R2** — xoá khỏi R2 không cắt được quyền
      truy cập ngay: edge cache vẫn phục vụ bản cũ cho URL đã từng fetch (origin 404
      nhưng URL trần vẫn 200). Với ghi âm phỏng vấn đây là lỗ hổng riêng tư trong thời
      gian cache còn sống. Cần CF API token + gọi purge-by-URL trong `deleteFromR2`.
      MCP `cloudflare-api` hiện chưa auth → cần sếp cấp token.
- [ ] `.agent/meta/SCHEMA.md` stale nặng (ghi "2026-05-23, migrations applied: 2") và
      `API.md` không có route `/hr` nào. Cần rà lại cả hai, đừng tin số liệu trong đó.

- [x] ~~AI gợi ý email trả lời ở /crm~~ (2026-09-06): `/api/crm/leads/[id]/reply` +
      `ReplyDraft` trong panel. Copy / mở mail prefill. Draft không lưu DB.
- [x] ~~Sửa `AI_MODEL` chết~~ (2026-09-06): gpt-5.4-mini → **gpt-5.5** ở .env.local
      local + VPS (pm2 restart) + 5 fallback hardcode trong src. /hr eval production
      trước đó đang 502 âm thầm vì lỗi này.

- [x] ~~Redesign /crm cho dễ quét~~ (2026-09-06): card full-message → list 1 dòng/lead
      + panel chi tiết slide phải. Thêm tiêu đề cột sort được, nhãn tiếng Việt, vạch
      màu trạng thái, filter dịch vụ, badge "chưa xử lý" bấm được, search, xoá lọc.
      Chỉ 1 file `CRMBoard.tsx`, không đụng API/DB. Verify Playwright + data thật.
      **Chưa commit — chờ sếp duyệt.**
- [ ] Khi lead >50/tháng mới tính: kanban kéo-thả, bulk action, phân trang. Chưa cần.

- [x] ~~Trang /tools — hub + khung~~ (2026-09-06): `src/app/tools/{tools.ts,page.tsx}`,
      nav + sitemap. 4 tool đều `coming-soon`, chưa có tool thật nào.
- [x] ~~Waitlist email trên card coming-soon~~ (2026-09-06): `/api/tools/waitlist` +
      `waitlist-form.tsx`, lưu vào `leads` với `source="tool-waitlist"`, hiện ở `/crm`
      qua chip riêng. Chưa xem /crm bằng mắt (thiếu CRM_SECRET local).
- [ ] **Chờ sếp gửi tool đầu tiên.** Thêm = 1 thư mục `src/app/tools/<slug>/` +
      1 object vào mảng `TOOLS`. Trang tool phải là server component (SEO), widget
      tương tác tách thành client component riêng.
- [ ] Khi có tool loại `runsOn: "server"` đầu tiên: dựng `/api/tools/<slug>`, và
      chỉ khi đó mới làm login (Supabase Auth + Google) + quota. Chưa cần trước đó.
- [ ] Sếp tính mua Mac mini chạy 24/7 làm worker cho tool nặng — chưa có, chưa cấu hình.

- [x] ~~Privacy Policy + Terms of Use~~ (2026-08-28): 2 trang mới + `legal-page.tsx`
      dùng chung, footer INFO nối link thật. Nội dung phỏng med-notes.com nhưng bỏ hết
      phần subscription/ads, thêm Recruitment Data + IP + Governing Law VN.
- [ ] Footer INFO còn "FAQ" và "Glossary" là `href="#"` — hoặc dựng trang, hoặc gỡ khỏi footer.

- [x] ~~Blog SEO cơ bản~~ (2026-08-11): JSON-LD BlogPosting + canonical + og:type=article
      + twitter card + related posts "Keep reading" trong `src/app/blog/[slug]/page.tsx`.
- [ ] Blog reach — còn lại: RSS `/feed.xml`, link chéo blog ↔ case study portfolio,
      và quan trọng nhất là phân phối tay (LinkedIn / ArtStation / r/gamedev mỗi bài).

- [x] ~~Auto-blog: cron sáng tự viết + đăng bài~~ (2026-08-10): `scripts/blog-auto.mjs`
      chạy sau radar, bật/tắt + số bài/ngày ở /admin tab Blog. Mặc định TẮT.
- [x] ~~Bật auto-blog~~ (2026-08-10): `blog_auto_enabled='1'`, count=1. Cron 8:00 sáng mai
      chạy thật lần đầu.
- [ ] Sáng 11/08 kiểm bài đầu tiên. ⚠ Chủ đề đầu hàng đợi "Báo Giá Outsource Art Game"
      [10/10] có **0 ký tự chất liệu** ⇒ AI viết chay. Đọc xong mà nhạt thì chuyển sang
      chốt chặn duyệt tay (đăng `published:false`) thay vì tự publish.

- [x] ~~/company-profile mobile quá dài + logo client lệch size~~ (2026-08-05):
      5 khối phụ gập trên mobile (<details>, desktop tự mở), nén py/mb, eyebrow 11px
      → 29.1k px còn 23.5k px (−19%). Logo client chuẩn hoá theo diện tích
      (src/components/client-logo.tsx) — mọi logo cùng ~3100px² bất kể tỉ lệ.

- [x] ~~Xoá dữ liệu bịa trong `/company-profile`~~ (2026-08-05): TESTIMONIALS +
      RATES đã xoá, TEAM/CAPACITY thay bằng Vision/Mission + Core values,
      thêm Key people + 2D Game Production, địa chỉ/hotline theo PDF chính thức.
- [x] ~~Verify số liệu `/company-profile`~~ (2026-08-10): 2 mục này ĐÃ STALE — sếp chốt
      số thật ngay trong session 08-05/08-06, code đã sửa theo, chỉ TASKS.md quên đóng.
      Thực tế trong `page.tsx`: MST 0111386856 · Founded 2023 · 50+ project · 15+ studio ·
      1000+ asset · ORCA 50+ hero/4 tháng · team 10+ năm KN, 100+ dự án.
      Các số bịa cũ (12+ clients, 1200+ assets, team 7) KHÔNG còn trong code.
      CLIENTS không phải hardcode — đọc logo thật từ `page_slots` (home/client-logos).


- [x] ~~Smoke test "Dựng bài" ở /admin tab Blog~~ (2026-08-02): đã dựng 2 bài thật
      qua luồng `/interview` → `/topics`, ~110s, cover + 2-3 ảnh inline,
      `imageErrors: []`, 4 chất liệu khác nhau. Luật nền tối verify riêng:
      mean brightness 30.7/255 (PASS).

- [x] ~~Badge intent/score/keyword trong panel radar~~ (2026-08-01, 9e8f655):
      hiện `[BOFU 9/10]` + keyword, sắp theo điểm giảm dần. Production verify OK.
- [ ] 9 topic cũ (trước khi có chấm điểm) đang `score = null` nên trôi xuống cuối
      panel. Không xoá — để `expireOld` tự dọn sau 7 ngày.

- [x] ~~Cron cho radar~~ (2026-08-01): crontab VPS ĐÃ có sẵn entry 8:00 nhưng chết im
      vì thư mục `logs/` không tồn tại → redirect `>> logs/blog-radar.log` fail.
      `mkdir -p logs` là xong. Chạy tay verify: quét 34 tin, lưu 5 chủ đề, ping Discord ✓
- [x] ~~`HR_SECRET` trên GitHub~~ (2026-08-01): sếp bảo "bạn chạy cho tôi được không"
      → đã set từ `app_settings.hr_secret`, không in giá trị ra đâu cả.
      Chạy thử `gh workflow run hr-remind.yml` → **HTTP 200 success**, trả
      `{"sent":true,"staleCount":3,"needsReview":3}` ⇒ nhắc HR sống lại sau 5+ ngày chết.
- [x] ~~274 file mồ côi~~ (2026-08-01): sếp duyệt dọn → chuyển sang `trash/2026-08-01/`
      (KHÔNG xoá thẳng — "mồ côi" là kết luận heuristic). Manifest
      `scripts/.orphan-manifest.jsonl`. Row `media_assets` vẫn còn.
- [x] ~~Xoá `trash/2026-08-01/` + `backup/pre-compress/`~~ (2026-08-10): cả 2 nằm trên
      **R2** (không phải filesystem VPS — VPS không hề có thư mục `trash/`).
      Trước khi xoá: 0 ref trong `src/`, 0 row `media_assets` trỏ vào 2 prefix đó,
      271 object khớp đúng 271 dòng `.orphan-manifest.jsonl`. Đã purge:
      1.507 GiB + 645 MiB = **2.15 GB**. Cả 2 prefix giờ = 0 object.
- [x] ~~GIF lossless bên bot~~ — sếp chốt KHÔNG cần `-lossy`, giữ chất lượng.


- [x] ~~Bot `tdgames-discord`: `POST /compress`~~ (2026-08-01) — bot live tại
  `http://100.126.162.96:8787` (launchd `com.tdgames.discord-bot`, KHÔNG phải PM2).
  `COMPRESSOR_URL` đã set trên VPS. Production verify: PNG 15.6MB → 517KB,
  MP4 1.28MB → 94KB. ⚠ env là BASE, không kèm `/compress`.
- [x] ~~Điều tra `POST /api/admin/upload` trả 400~~ (2026-08-01): KHÔNG phải bug app.
  `.env.local` là CRLF → key lấy bằng grep dính `\r` → header không hợp lệ, Node HTTP
  parser vứt request trước khi vào Next. Body JSON cũng 400 y hệt ⇒ không liên quan
  multipart. Ngoài ra secret thật ở DB `app_settings.admin_secret`, không phải env.
  Curl test: `-H 'x-admin-key: <value trong app_settings>'`.

## Done (mới)

- [x] /hr Bảng hoa hồng refer (2026-10-29) — tab Hoa hồng, quy tắc theo job, khoản tự sinh khi nhận offer, cron nhắc, phân quyền xác nhận/trả. Còn: Phương phân loại các mã ref cũ lần đầu.

- [x] **Nén ảnh mọi đường upload** (2026-08-01): nén trong `uploadToR2()` —
  image/(jpeg|png|webp|avif|tiff) + >400KB → webp q90, max 2400px, key đổi .webp.
  `spine/upload` skipCompress. `generate-image` bỏ sharp riêng. Verify: tsc sạch,
  PNG 3.47MB → 226KB. Khảo sát cũ:
  nén trong `src/lib/r2.ts` → `uploadToR2()` — cổng duy nhất của 6 route
  (admin/upload, hr/upload, applications/upload-cv, admin/spine/upload,
  admin/media/migrate, admin/generate-image). Nén ở 1 chỗ, route mới tự hưởng.
  - Tham số chốt từ `tdgames-discord` (sếp đã tune thực tế): **quality 90**,
    ngưỡng ~400KB, max width ~2400px. `sharp` đã có sẵn (0.35.3), không thêm dep.
  - ⚠️ `admin/spine/upload` PHẢI `skipCompress: true` — file `.png` là atlas,
    tên bị `.atlas` tham chiếu cứng, đổi sang `.webp` là vỡ runtime Spine.
  - ⚠️ gif/svg bỏ qua (mất animation / vector). PDF (CV) tự động không match.
  - `admin/upload` trả `size: file.size` → đổi thành `body.length` sau nén.
- [x] **Video: nén qua bot, không dựng ffmpeg trên VPS** (2026-08-01). Landing page
  POST thẳng tới bot qua tailscale (`COMPRESSOR_URL`), KHÔNG đi vòng channel Discord
  (limit 10MB cả 2 chiều). Bot chết → video upload thô, ảnh lùi về sharp. Lý do cũ:
  ffmpeg trên vps6core (6 core, 11 app) =
  30–90s ăn hết CPU/clip + route timeout. Dùng bot `tdgames-discord` đã deploy
  trên Mac: thả video vào channel `compressor-ai` → nhận file nén
  (`libx264 -crf 20 -preset slow`) → upload `/admin`. Chỉ dựng pipeline thật khi
  có box nén 24/7 (Mac ngủ = chết, xem LOG 2026-07-31 bot im lặng 19 ngày).

- [ ] Set `DISCORD_WEBHOOK_SALES` trên VPS (chưa set → lead notify rơi về
  `DISCORD_WEBHOOK_URL` chung). Không set thì vẫn lưu lead, chỉ mất ping.
- [ ] `/crm` chưa link từ đâu cả (giống `/hr`) — sếp muốn nút trong `/admin` thì nói.

## Done

- [x] ImagePicker 3 tab + ảnh AI (2026-08-01): cột `media_assets.ai_prompt`,
  `POST /api/admin/generate-image` (gpt-image-2 → R2 → media_assets row),
  component `ImagePicker` (Kho/Upload/AI) cắm vào BlogTab cover. Guard chặn
  prompt character theo DECISIONS 07-31. Verify end-to-end trên dev: CDN 200 +
  DB row đúng. ĐÃ DEPLOY 2026-08-01 (0c62953); ảnh AI giờ đi đường nén → .webp 21KB.

- [x] CRM pass riêng (2026-07-30): `app_settings.crm_secret` = pass CRM riêng,
  `crm-auth.ts` bỏ fallback sang `getHRSecret()` → CRM không bao giờ dùng chung
  pass với HR nữa (rỗng → 500 chứ không âm thầm mượn pass HR).

- [x] CRM leads (2026-07-30): table `leads` + trigger updated_at + RLS,
  `POST /api/leads` (validate whitelist service/budget, Discord `sales` notify
  fire-and-forget), `GET /api/crm/leads` + `PATCH/DELETE /api/crm/leads/[id]`
  (x-admin-key), board `/crm`. Form contact chuyển từ `mailto:` → POST thật,
  thêm 2 select Service/Budget. Smoke test 201/400/401/200 + build OK.

- [x] Testimonial trang chủ (2026-07-29): đã commit ở a6a3e64, không còn dirty.

- [x] Card "What we do" 3 trang service vào Page Slots (2026-07-29):
  `resolveServiceCards()`, seed 18 row id 65-82, admin quick slot `service-card`.

- [x] ART SHOWCASE trang chủ còn 3 tag Art/Animation/VFX (2026-07-29): bỏ nhóm
  Environment, đổi nhãn Character Art → Art (giữ id `character-art`).

- [x] Logo header/footer vào Page Slots (2026-07-29): hook `useSlotUrl()` dùng chung,
  header + footer đọc slot `global/brand-logo`, fallback `BRAND_LOGO_FALLBACK`.
  Admin thêm page "Global (header + footer)". Seed row id 49.

- [x] Logo client trang chủ đọc từ Page Slots (2026-07-29): hook `useClientLogos()`
  fetch slot `home/client-logos`, fallback về 5 URL cũ. Không cần migration.

- [x] Rút gọn hero copy 3 trang service (2026-07-29): title bỏ "OUTSOURCING"
  (3 dòng → 2), description 85/72/72 từ → 29/31/25, CTA "Consult with our experts"
  → "Get a quote". Chỉ đổi chuỗi, không đụng layout; keyword SEO giữ ở metadata.

- [x] Dọn doc stale (2026-07-27): CLAUDE.md ghi Careers/jobs/applications "sắp tạo"
  trong khi đã production từ 2026-05-24; admin 6 tab → thực tế 13; thiếu mục /hr.
  Task "test AI Eval + set env VPS" cũng đã xong từ LOG 2026-07-09 (verified 200).

- [x] Dọn dead data blog (2026-07-27): `blog` trong site.json không render ở đâu
  (blog thật ở Supabase `blog_posts`) → xoá 184 dòng + type `BlogPost`;
  sitemap thêm blog routes đọc từ DB (34 URL); sửa CLAUDE.md đang chỉ sai nguồn
- [x] USP & CTA audit + fix P1-P3 (2026-07-27): gỡ text nội bộ ở services section,
  bỏ định vị "3D" khỏi hero, gộp CTA hero ("Get a Free Quote" + "View Our Work"
  + micro-copy), đồng bộ 5 nhãn CTA header; WHY CHOOSE → PAID TRIAL BATCH +
  ENGINE-READY DELIVERY, bỏ 2 CTA trùng (careers band + LET'S TALK),
  footer bỏ "Developer"/"Game Design"; hạ số liệu về đúng tầm studio mới
  (cards 30+/25+/15+, band 70+ projects · 12+ clients · 1200+ assets)

- [x] HR Feature 2 — AI Evaluation (2026-07-09): migration ai_score/ai_evaluation,
  `POST /api/hr/applications/[id]/evaluate` qua cliproxyapi (gpt-5.4-mini),
  badge trên AppCard + panel trong CandidateModal

- [x] HR Candidate Modal kiểu ClickUp (2026-07-09): click tên ứng viên → modal lớn,
  info + actions trái / comments phải; bỏ nút ▼ Detail inline (`HRDashboard.tsx`)
- [x] HR Dashboard fixes (2026-07-07): Pipeline grid `xl:grid-cols-6` (cột Rejected không rớt
  hàng nữa) + Discord notify comment ứng viên thêm tag `@everyone`
- [x] Pre-push type-check gate (2026-07-06): `npm run typecheck` + `.githooks/pre-push`,
  chặn push nếu lỗi TypeScript, tránh lặp lại hotfix 500 ✅
- [x] Hotfix production 500 (2026-07-06): CareersTab.tsx thiếu status "test" gây build fail
  giữa chừng, làm hỏng `.next` đang chạy → fix + rebuild + pm2 restart, verified ✅
- [x] Page Slots feature (plan 2026-05-27-page-slots):
  - [x] Task 1–2: DB migration + seed 10 rows (home carousel + 5 single-slot pages)
  - [x] Task 3: `src/lib/page-slots.ts` — `resolveSlot` / `resolveSlots` helpers
  - [x] Task 4: Public API `GET /api/page-slots`
  - [x] Task 5: Admin API CRUD `/api/admin/page-slots` (GET/POST/PATCH/DELETE/reorder)
  - [x] Task 6: About page → `resolveSlot("about", "hero")`
  - [x] Task 7: 3 services pages → `resolveSlot` + `force-dynamic` (commit 2439e53)
  - [x] Task 8: Careers → Server wrapper + `careers-client.tsx` (commit c7c85ae)
  - [x] Task 9: Home hero carousel fetches from `page_slots` API (commit f7f224b)
  - [x] Task 10: `PageSlotsTab` admin UI component (commit 9ff8eed)
  - [x] Task 11: Register tab "11. Page Slots" (commit a88970e)

- [x] Runtime Media URL Resolution (plan 2026-05-27):
  - [x] Task 1: DB migration — thêm cột `label` vào `media_assets`
  - [x] Task 2: Helper `resolveMediaUrl` / `resolveMediaUrls` (`src/lib/resolve-media.ts`)
  - [x] Task 3: About page dùng `resolveMediaUrl("about-hero")`
  - [x] Task 4: API PATCH cho phép update `label`
  - [x] Task 5: `MediaAsset.label` type + `patchMediaAsset` helper
  - [x] Task 6: Admin UI — inline label editor trên asset card (commit 893ed6f)
  - [x] Task 7: Gán label "about-hero" thủ công trong Admin → verified ✅
- [x] About page hero — swap sang video URL ✅
- [x] Team — ảnh/tên thật đã cập nhật qua Admin tab "6. Team" ✅
- [x] About page workspace — ảnh studio thật thay Unsplash ✅
- [x] Footer social links — điền URL thật (LinkedIn, Facebook, Instagram, Behance, ArtStation) ✅
- [x] Careers Spine hero — premultipliedAlpha đã ổn ✅
- [x] Nginx + SSL + Cache — Let's Encrypt cert, Cache-Control headers, Cloudflare real IP ✅
- [x] Bootstrap project + agent memory
- [x] Scaffold Next.js 16 + Tailwind v4
- [x] Layout cơ bản (header, footer, fonts)
- [x] Trang chủ (hero, services, projects sections)
- [x] Portfolio pages (10+ case studies)
- [x] Services pages (2D Art, 2D Animation, 2D VFX)
- [x] About, Contact, Careers pages
- [x] Admin UI — 6 tabs: Projects, Project Content, Media Library, Create, Bulk Replace, **Team**
- [x] Supabase integration (`projects` + `media_assets` tables)
- [x] Cloudflare R2 media pipeline
- [x] Bulk replace script (`scripts/replace-media-urls.mjs`)
- [x] Tạo bộ nhớ agent (.agent/meta/) đầy đủ từ repo thực tế
- [x] Fix security warnings (`search_path` trigger functions)
- [x] SEO hoàn chỉnh (sitemap.xml, robots.txt, OG/Twitter metadata)
- [x] CI/CD pipeline (GitHub Actions deploy workflow)
- [x] Production deploy — site live tại https://www.tdgamestudio.com (PM2 + Nginx + Cloudflare SSL)
- [x] Rotate ADMIN_SECRET
- [x] Tách content hardcode → `src/content/site.json`
- [x] Portfolio grid chuyển sang Supabase (commit 75e0c99)
- [x] Migrate 78 Behance images lên R2 (commit e636b8a)
- [x] Migrate toàn bộ Behance template-literal URLs → R2 (commit a467c0c) — 92 replaced
- [x] Migrate 30 hardcoded Behance URLs + replace 135 URLs trong 6 files (commit 6112732)
- [x] CDN subdomain: R2_PUBLIC_BASE_URL → https://cdn.tdgamestudio.com (commit d755af6)
- [x] Convert GIFs to MP4, admin Project Content tab, fix DB URLs (commit 4a7fc7c)
- [x] Team feature: site.json team[], about/page.tsx overlay, Admin tab "6. Team", API route (commit 9e14234)
- [x] Careers feature — DB (jobs + applications tables), public API (GET /api/jobs, POST /api/applications + Telegram notify), admin API (CRUD jobs, GET+PATCH applications), Careers page UI (listing, filter, detail panel, apply form), Admin tab "7. Careers" (commit c4565b2)
- [x] Blog feature — DB (blog_posts table), public API (GET /api/blog, GET /api/blog/[slug] + view increment), admin API (CRUD /api/admin/blog), Admin tab "8. Blog", seeded 8 real posts (commit 8ba7635)
- [x] Spine visual controls — DB (scale/offset_x/offset_y/premultiplied_alpha), API, SpineTab sliders, home-page-lower reads from DB
- [x] Spine Animation & Skin Picker — DB `animations JSONB`, SpineCharacter sequence loop, Admin skin dropdown + animation multi-select + reorder UI
- [x] Spine Demo embed page — `/spine-demo/[slug]` bare iframe page, URL params (bg/color/image/scale/x/y), Admin Embed URL Builder + iframe code generator (commit 26d8eeb)
- [x] `/apply/[slug]` dedicated apply page with CV upload (R2), `upload-cv` API route, careers panel now navigates there (commit 25e0792)
- [x] Bulk Replace fix — eliminate self-HTTP call, inject MAPPING_JSON from Supabase, use process.execPath (commit 6f309ca)
- [x] Discord notification khi có ứng viên mới apply (commit f1bfa36)
- [x] Referral tracking `?ref=` param — DB col + apply page + admin badge + notifications (commit 11fec9b)
- [x] HR Dashboard `/hr` — pipeline kanban, KPI table, Discord remind, GitHub Actions cron (commit 9568846)
- [x] Rejection Reason feature — DB col `rejection_reason`, RejectModal with presets, AppCard/QuickAction reject flow, AppDetail display, KPI rejection stats breakdown
