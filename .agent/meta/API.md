# API.md — API Routes

_Cập nhật: 2026-05-23_

Base URL dev: `http://localhost:3000`

---

## Auth

Tất cả admin routes yêu cầu header:
```
x-admin-key: <ADMIN_SECRET>
```
`ADMIN_SECRET` = env var. Local test đã dùng: `tdg-test-secret` (**phải rotate trước production**)

---

## Projects API

### `GET /api/projects`
Lấy danh sách projects từ Supabase.

### `POST /api/projects`
Tạo project mới.
```json
{ "title": "...", "subtitle": "...", "image": "...", "slug": "...", "category": "..." }
```

### `PATCH /api/projects`
Cập nhật project (theo `id` hoặc `slug`).

### `DELETE /api/projects`
Xóa project.

---

## Media — Upload

### `POST /api/admin/upload`
Upload file lên Cloudflare R2.
- Header: `x-admin-key`
- Body: `multipart/form-data` với field `file`
- Response: `{ url, r2Key, ... }`

---

## Media — Management

### `GET /api/admin/media`
Lấy danh sách media assets từ Supabase.

### `POST /api/admin/media/external-scan`
Scan tất cả files tìm URLs external (không phải R2/local).
```bash
curl -X POST http://localhost:3000/api/admin/media/external-scan \
  -H "x-admin-key: $ADMIN_KEY"
```

### `POST /api/admin/media/migrate`
Migrate assets `local_public` → R2.
```bash
curl -X POST http://localhost:3000/api/admin/media/migrate \
  -H "x-admin-key: $ADMIN_KEY"
```

### `POST /api/admin/media/promote-r2`
Promote: set `current_url = r2_url` cho các assets đã upload R2.
```bash
curl -X POST http://localhost:3000/api/admin/media/promote-r2 \
  -H "x-admin-key: $ADMIN_KEY"
```

### `GET|POST /api/admin/media/mapping`
Xem/cập nhật mapping giữa old URL và new URL.

### `POST /api/admin/media/cleanup-external`
Xóa/archive external assets không còn dùng.
```bash
curl -X POST http://localhost:3000/api/admin/media/cleanup-external \
  -H "x-admin-key: $ADMIN_KEY"
```

### `POST /api/admin/media/replace-run`
Chạy bulk replace script (dry-run / apply / rollback) qua API.
```bash
# Dry run
curl -X POST http://localhost:3000/api/admin/media/replace-run \
  -H "content-type: application/json" \
  -H "x-admin-key: $ADMIN_KEY" \
  -d '{"mode":"dry-run"}'

# Apply
curl -X POST http://localhost:3000/api/admin/media/replace-run \
  -H "content-type: application/json" \
  -H "x-admin-key: $ADMIN_KEY" \
  -d '{"mode":"apply"}'

# Rollback
curl -X POST http://localhost:3000/api/admin/media/replace-run \
  -H "content-type: application/json" \
  -H "x-admin-key: $ADMIN_KEY" \
  -d '{"mode":"rollback"}'
```

---

## List Images

### `GET /api/list-images`
Lấy danh sách ảnh (public).

---

## Bulk Replace Script (CLI)

```bash
# Dry run (default)
ADMIN_KEY="..." node scripts/replace-media-urls.mjs

# Apply changes (tạo .media-replace-backup.json)
ADMIN_KEY="..." node scripts/replace-media-urls.mjs --apply

# Rollback từ backup
ADMIN_KEY="..." node scripts/replace-media-urls.mjs --rollback
```

Kết quả gần nhất: changedFiles=22, changedRefs=178

## HR — mail ứng viên (2026-10-26), header `x-hr-key`

- `GET /api/hr/applications/[id]/emails/draft?kind=&interview_id=&prev_scheduled_at=` → `{ mode, test_to, to, subject, text, last_sent_at }` hoặc `{ mode, test_to, error: no_email|no_test|no_schedule, message }`. `test_assignment` tạo `test_token` nếu chưa có.
- `POST /api/hr/applications/[id]/emails` `{ kind, interview_id?, subject, text, sent_by? }` → gửi qua Resend + ghi `candidate_emails`. Người nhận lấy từ DB; `HR_EMAIL_MODE` ≠ `live` ⇒ gửi về `HR_EMAIL_TEST_TO` với tiêu đề `[TEST → <email>]`.
- `GET /api/hr/applications/[id]/emails` → `{ emails }` mới nhất trước.
- Env: `RESEND_API_KEY` (bắt buộc), `HR_EMAIL_MODE`, `HR_EMAIL_TEST_TO`, `HR_EMAIL_FROM`, `HR_EMAIL_REPLY_TO`.

## HR — tài khoản & phân quyền (2026-10-27)
Auth: cookie httpOnly `hr_session` (đăng nhập tài khoản). `x-hr-key` (mật khẩu chung) vẫn nhận như vai Sếp **trong giai đoạn chuyển** — sẽ gỡ.
Mọi request ghi (POST/PATCH/PUT/DELETE) phải cùng nguồn: header `Origin` = https://tdgamestudio.com (chặn CSRF từ cdn.*).
- `POST /api/hr/auth/login {email,password}` · `POST /api/hr/auth/logout` · `GET /api/hr/auth/me` → `{user,role,roleLabel,perms,legacy}`
- `POST /api/hr/auth/forgot {email}` (luôn 200) · `GET|POST /api/hr/auth/set-password` (`?token=` / `{token,password}`)
- Chỉ Sếp: `GET|POST /api/hr/users`, `PATCH /api/hr/users/[id] {display_name?,role?,disabled?,resend_invite?,discord_user_id?,phone?}` (POST cũng nhận discord_user_id; nhận cả dạng <@id>), `PUT /api/hr/permissions {role,permission,allowed}`
- `GET /api/hr/permissions` (mọi user) · `GET /api/hr/users/leaders` (quyền jobs.assign_leader)
- Cron: `GET /api/hr/remind`, `/api/hr/interviews/remind` header `x-hr-cron-key: $HR_CRON_SECRET` (GitHub secret + VPS .env.local).
- Quyền theo vai: `src/lib/hr-permissions.ts`; phạm vi + ẩn field: `src/lib/hr-scope.ts` (Leader: job có `leader_user_id` = mình; Kế toán: status từ Interview trở đi hoặc có `offer_status`).
- Tạo tài khoản Sếp đầu tiên: `node --env-file=.env.local scripts/hr-create-boss.mjs --email … --name …` (in link đặt mật khẩu).
- Mẫu mail ứng viên (quyền `emails.templates`): `GET /api/hr/email-templates` → `{templates[{kind,label,subject,body,isDefault,updated_by,updated_at}], defaults, vars, varHelp}` · `PUT {kind,subject,body}` (400 tiếng Việt nêu tên biến sai) · `DELETE ?kind=` (về mặc định = xoá dòng). `GET /api/hr/applications/[id]/emails/draft` dùng mẫu này (lỗi đọc DB → mặc định).

### Comment @tag (2026-10-27)
- `GET /api/hr/applications/:id/mentionable` (perm `apps.comment`, 404 ngoài phạm vi) → `{ members: [{ id, display_name, role, roleLabel }] }` — tài khoản chưa khoá xem được hồ sơ, bỏ chính mình, không email.
- `POST /api/hr/applications/:id/comments` body `{ content, mentions?: uuid[] }` — server chỉ giữ id thuộc mentionable (≤20).
- `GET .../comments` mỗi comment thêm `mentions: uuid[]`, `author_role`.

### Người phụ trách + mã ref + luật thông báo (2026-10-28, migration `20261028020000_assignee_ref_codes` — đã áp prod)
- `GET|POST /api/hr/users`, `PATCH /api/hr/users/[id]` nhận/trả `ref_codes: string[]` (server normalize, bỏ trùng, ≤10 mã, mỗi mã ≤40; mã đã thuộc tài khoản khác → **409** “Mã ref “x” đã thuộc tài khoản Y”). Phần tử đầu = mã chính; link giới thiệu `https://tdgamestudio.com/careers?ref=<mã chính>` (careers chuyển tiếp `?ref=` sang `/apply/<slug>` → form gửi `referred_by`).
- `GET /api/hr/users/directory` (mọi user đăng nhập) → `{ users: [{ id, display_name }] }` tài khoản chưa khoá (không email/SĐT/vai) — hiện tên người phụ trách.
- `GET /api/hr/applications/:id/assignable` (perm `apps.edit`, 404 ngoài phạm vi) → `{ members: [{ id, display_name, role, roleLabel }] }` — tài khoản chưa khoá xem được hồ sơ (boss/hr, Leader của job, Kế toán nếu trong phạm vi), gồm cả chính mình.
- `PATCH /api/hr/applications/:id` nhận `assignee_user_id: uuid | null` (cần `apps.edit`; id phải thuộc `assignable` → không thì 400). Giao cho người mới → Discord tag + push “X giao hồ sơ Y cho bạn”.
- `GET /api/hr/applications` trả `assignee_user_id` (BASE field — mọi vai thấy).
- `POST /api/applications` (công khai): `referred_by` được chuẩn hoá; khớp mã tài khoản chưa khoá → lưu mã chính + `assignee_user_id`.
- Luật người nhận thông báo gắn 1 ứng viên (`candidateRecipients`, `src/lib/hr-notify-recipients.ts`): Sếp luôn; người phụ trách mọi sự kiện; Leader của job (comment, ghi chú, đổi trạng thái, nhắc PV, đặt/đổi lịch PV, ứng viên nộp bài, hồ sơ mới); Kế toán khi sang offer; người được @tag; HR khác KHÔNG tự nhận; loại người thực hiện; hồ sơ chưa giao → Discord `@everyone` + push mọi HR. Push: người phụ trách + người được tag luôn nhận (chỉ cần phạm vi xem hồ sơ), người nhận theo vai cần thêm `push.receive`; thiếu quyền xem field (ghi chú/ref → apps.view_notes, chấm bài → apps.view_tests, comment → apps.comment) nhận body chung chung; hồ sơ mới chỉ tự giao khi chủ mã xem được hồ sơ; tag push `hr-<event>-<appId>` (comment @tag giữ `hr-mention-<commentId>`, nhắc PV giữ `interview-<id>`). Nhắc hằng ngày `/api/hr/remind` giữ @everyone.

### Thư mời nhận việc PDF (2026-10-28, migration `20261028010000_offer_letters` đã áp prod)
- Giới hạn chung: body > 200KB → 413 (kiểm Content-Length trước khi đọc); mỗi danh sách ≤ 15 mục, mỗi mục / trường ngắn ≤ 300 ký tự, đoạn văn ≤ 1500; số tiền 0…1e10. Tạo PDF: tối đa 2 bản cùng lúc toàn server. Xem trước (offer-letter/preview, offer-letter-defaults/preview): thêm 1 bản/người, hết slot → **429** ngay. Gửi mail offer + tải lại file đính kèm: xếp hàng chờ slot tối đa 15s; trần cứng → **429** cùng câu “Đang tạo PDF khác, thử lại sau giây lát”: 2 việc chờ/người (đang chờ + đang chạy), hàng chờ toàn server 10, hết 15s mà đã có ≥ 4 bản chạy. Render quá 20s → **503** “Tạo PDF quá lâu, thử lại”. Hạn xác nhận tự tính luôn ≤ ngày bắt đầu (ngày bắt đầu sớm → ngày bắt đầu − 1, không trước hôm nay).
- `GET /api/hr/applications/:id/offer-letter` (perm `emails.send_offer`, 404 ngoài phạm vi) → `{ data: OfferLetterData (mẫu công ty + đã lưu), saved, updated_by, updated_at, total, expected_salary, approval: { status, submitted_by, submitted_at, reviewed_by, reviewed_at, review_note } }` — `expected_salary` chỉ có giá trị khi có `apps.view_salary` (tham khảo, không tự điền). `confirmBy` mặc định "" (tính lúc soạn mail).
- **Duyệt thư mời (Sếp chốt 2026-10-28)** — trạng thái `draft` | `pending` | `approved` | `changes_requested`. `PUT offer-letter`: Sếp lưu → `approved` (reviewed_by = Sếp); người khác đổi nội dung (so JSON ổn định sau sanitize) → `draft`; không đổi → giữ nguyên; trả thêm `approval`.
- `POST /api/hr/applications/:id/offer-letter/submit` (perm `emails.send_offer` + phạm vi; Sếp → 400) body `{}` → thư phải đã lưu + hợp lệ, status `draft`|`changes_requested` → `pending`, ghi submitted_*; thông báo mọi Sếp (Discord `<@id>` Sếp có Discord ID, không ai có → @everyone; push Sếp): "📝 X gửi thư mời nhận việc của Y (vị trí) chờ duyệt" (không có lương). Trả `{ approval }`. 400 sai trạng thái, 409 trạng thái vừa đổi.
- `POST /api/hr/applications/:id/offer-letter/review` (CHỈ Sếp — `requireBoss`) body `{ decision: "approve" | "changes", note? }` (changes bắt buộc note ≤ 500) → `approved` | `changes_requested` + reviewed_*; thông báo người gửi duyệt + người support (push + Discord tag): "✅ Sếp đã duyệt thư mời … — có thể gửi mail offer" / "✏️ Sếp yêu cầu sửa thư mời …: {note}". Thư không ở `pending` → 400.
- `POST /emails` kind `offer` khi thư ≠ `approved` → **400** "Thư mời chưa được Sếp duyệt" (`code: "offer_not_approved"`). `GET /emails/draft?kind=offer` cùng 400 + `code`; khi đã duyệt trả thêm `approval`.
- `GET /api/hr/applications` mỗi hồ sơ thêm `offer_approval_status` ("pending" khi thư chờ Sếp duyệt, còn lại null; field BASE) để card hiện nhãn "Chờ duyệt offer".
- `PUT` cùng route, body OfferLetterData → sanitize + validate (400 tiếng Việt: thiếu tên/chức danh/ngày bắt đầu/lương cơ bản; hạn xác nhận sau ngày bắt đầu; giới hạn) → upsert.
- `POST /api/hr/applications/:id/offer-letter/preview` body OfferLetterData (chưa lưu; chỉ kiểm giới hạn) → `application/pdf` inline. Không ghi gì.
- `GET /api/hr/offer-letter-defaults` (`emails.send_offer` hoặc `emails.templates`) → `{ defaults, saved, builtin }` · `PUT` (`emails.templates`) body OfferLetterDefaults.
- `POST /api/hr/offer-letter-defaults/preview` (`emails.templates`) body OfferLetterData (thư mẫu dựng từ mẫu công ty đang sửa) → PDF inline. Không gắn hồ sơ, không ghi gì.
- `GET /api/hr/emails/:emailId/attachment?i=0` (`emails.send_offer` + phạm vi hồ sơ của mail; emailId không phải UUID → 404) → PDF sinh lại từ snapshot lúc gửi.
- Mail offer: `GET .../emails/draft?kind=offer` bắt buộc đã lưu thư (chưa → 400 `{error:"Chưa soạn thư mời…", code:"no_offer_letter"}`; thiếu trường → 400 `code:"offer_letter_invalid"`), trả thêm `attachment: { filename }` và `notice` khi hạn xác nhận đã lưu đã qua (“Hạn xác nhận đã qua — đã tự đổi thành …”, tính lại = hôm nay giờ VN + 3 ngày làm việc). `{muc_luong}` luôn “…”. `POST .../emails` kind offer: đọc lại thư đã lưu → render PDF → Resend `attachments` (base64) → ghi `candidate_emails.attachments`. `GET .../emails` trả `attachments: [{filename, kind}]` (không snapshot).

- Mail "Cảm ơn ứng tuyển" tự động (`application_received`): `POST /api/applications` chạy nền `after()` gửi mail cho ứng viên (không CC; From/Reply-To/chữ ký theo người support vừa giao; test/live theo `HR_EMAIL_MODE`; ghi `candidate_emails` sent_by "Hệ thống (tự động)"). Bỏ qua khi tắt, email sai, hoặc đã có ack cùng email + job trong 24h. Lỗi chỉ `console.error`. `POST /api/hr/applications/[id]/emails` và `GET .../emails/draft` với kind này → 400 (chỉ hệ thống gửi). Công tắc (quyền `emails.templates`): `GET /api/hr/email-templates/auto-ack` → `{enabled}` · `PUT {enabled:boolean}` (Tắt ghi app_settings `hr_auto_ack`="off"; Bật xoá dòng). `GET /api/hr/email-templates` giờ trả 7 loại (thêm `application_received`).

### Hoa hồng giới thiệu (2026-10-29, migration `20261029000000_referral_commissions` — ĐÃ áp prod)
Quyền: `referrals.view` (Sếp, HR, Kế toán), `referrals.manage` (Sếp, HR), `referrals.pay` (Sếp, Kế toán). Không trả lương ra API.
- `GET /api/hr/referrals` — tổng quan: khoản (status, needs_attention, bank_changed_recent, is_self…), người giới thiệu, mã chưa phân loại, mặc định (view)
- `PUT /api/hr/referrals/defaults` — mặc định công ty internal/external (manage)
- `GET|PUT /api/hr/referrals/job-rules/[jobId]` — quy tắc theo job (view / manage)
- `GET|POST /api/hr/referrals/referrers`, `PATCH /api/hr/referrals/referrers/[id]` — người giới thiệu; gắn tài khoản / mức riêng chỉ Sếp; nhật ký đổi bank/mã
- `PATCH /api/hr/referrals/payouts/[id]` — `approve` (manage) / `pay` / `edit` (pay) / `cancel` / `note`; không tự duyệt/sửa/trả khoản của mình (trừ Sếp); offer đã đổi → chặn duyệt/trả
- `GET|PATCH /api/hr/referrals/applications/[id]` — ngày đi làm/nghỉ, đổi người giới thiệu (409 nếu đã có khoản duyệt/trả), `level` intern/junior_mid/senior (lưu rồi tính lại luôn; 409 nếu đã có khoản duyệt/trả; khoản của tài khoản HR hoặc của chính mình chỉ Sếp), Tính lại (trả needsManual)
- `GET /api/hr/referrals/cron` — `x-hr-cron-key`; upcoming→due + nhắc HR, approved → báo Kế toán (chạy trong hr-remind.yml)
- PATCH hồ sơ: offer → accepted sinh khoản; rời accepted huỷ khoản upcoming/due. DELETE hồ sơ có khoản duyệt/trả → 409.

## Chat trên website (2026-11-05)
- Công khai (header `x-chat-token`, không có/sai → 404): `GET /api/chat` (enabled, online, quickReplies), `POST /api/chat/thread {page}` (mở/tạo; trả token khi tạo), `GET /api/chat/thread?after=<iso>&seen=1`, `POST /api/chat/message {kind:text|talk_to_person|quick_reply, body?, quickReplyId?, page?}` (ngoài giờ + chưa email → 400 email_required), `POST /api/chat/contact {name?, email}`, `POST /api/chat/resume {t}` (link email, 1 lần). 503 chat_disabled khi tắt; 429 rate limit.
- App (cookie /hr + chat.clients/chat.candidates; loại luồng không có quyền → 404): `GET /api/hr/chat/threads?filter=needs|answered|closed&audience=all|client|candidate` (+counts.needs), `GET|PATCH /api/hr/chat/threads/[id]` (close|reopen|set_audience|delete — delete cần chat.manage), `POST .../[id]/messages {body}`, `POST .../[id]/lead` (khách có email → leads source=chat). `GET|POST /api/hr/chat/quick-replies`, `PATCH|DELETE /api/hr/chat/quick-replies/[id]` (chat.manage).
- Cron: `GET /api/hr/chat/cron` header `x-hr-cron-key` — mail trả lời gộp (khách rời ≥2', 1 mail/10'/luồng, theo HR_EMAIL_MODE) + xoá >24 tháng + luồng rỗng. Workflow `.github/workflows/chat-cron.yml` */10.
- AI chat (Phase A): `GET .../threads/[id]` trả thêm `aiDraft` (nháp pending/failed mới nhất); `POST .../[id]/messages {body, aiDraftId?}` (gửi từ nháp → sent+edited, các nháp chờ khác → superseded); `PATCH .../[id]/ai-draft {draftId, action:"discard"|"rate", rating:1|-1|null}`. `GET|POST /api/hr/chat/kb` (thẻ + settings + usage tháng), `PUT /api/hr/chat/kb {mode:"off"|"draft", budgetUsd}`, `PATCH|DELETE /api/hr/chat/kb/[id]` (chat.manage). Nháp sinh trong `after()` của `POST /api/chat/message` (kind text).

## Onboard người mới (2026-11-18)
- `GET /api/hr/applications/[id]/onboarding` (onboard.view) → `{eligible:false}` | `{eligible:true, start:{date,confirmed}, items[], progress:{done,total}, reminded, can:{edit,tickIds}}`. Đủ điều kiện = offer_status accepted + không freelancer.
- `PATCH` cùng URL: `{item_id, done}` (canTickItem: Sếp/onboard.edit mọi mục; Leader chỉ mục leader ở job mình) hoặc `{start_date:'YYYY-MM-DD'|null}` (Sếp/onboard.edit; null = về ngày trên thư mời; chạy applyStartDateChange — cùng logic hoa hồng). 409 khi chưa nhận offer / xung đột.
- `GET|PUT|DELETE /api/hr/onboarding-template` (GET onboard.view; PUT/DELETE onboard.template) — mẫu checklist app_settings `hr_onboarding_checklist`.
- `GET /api/hr/applications`: hồ sơ đủ điều kiện có `onboarding:{start_date,confirmed,done,total}` (chỉ khi có onboard.view).
- Cron `GET /api/hr/onboarding/remind` (x-hr-cron-key hoặc HR có jobs.manage) — bước 2 của workflow hr-interview-remind (15'), gửi ≥08:00 VN: trước 1 ngày làm việc / ngày đầu / ngày đi làm + 4 ngày làm việc; 1 lần mỗi mốc cho 1 ngày đi làm.
- Đồng bộ ngày Platform → /hr (`src/lib/platform-date-sync.ts`): chạy đầu 2 cron `onboarding/remind` (15') và `referrals/cron` (9h), và khi mở khối Onboard. Đọc `hiring_status.start_date` + `left_date` (YYYY-MM-DD, chỉ nhận khi status inactive; Platform chưa trả thì bỏ qua). Chiều /hr → Platform vẫn là `hiring_update_start`.

## HR — hạn phản hồi 5 ngày làm việc + job đã tuyển đủ (2026-12-04)
- `GET /api/hr/applications/expire[?dry=1]` — cron (`x-hr-cron-key`) hoặc HR `jobs.manage` (HR chỉ được `?dry=1`; chạy thật cần cron key → 403). Trả `{ enabled, dry, today, due[], tomorrow[], results?, remaining? }`. Chạy thật: ≤15 hồ sơ/lần, gửi mail `response_expired` rồi New → `unreviewed_expired`, Reviewing → `talent_pool`; gửi lỗi thì không chuyển; 1 tin Discord hr (đã đóng + mai đóng). Công tắc tắt → `{enabled:false}`. Workflow `hr-remind.yml` gọi lặp khi `remaining > 0`.
- `GET/PUT /api/hr/email-templates/auto-expire` `{ enabled }` (emails.templates) — app_settings `hr_auto_expire` ("off" = tắt).
- `PATCH /api/hr/jobs/[id]` nhận thêm `is_filled: boolean` (apps.edit hoặc jobs.manage) → server đặt `filled_at`.
- `POST /api/applications`: job `is_filled` + đơn không phải freelancer + không auto-reject trùng → status `talent_pool` + mail tự động `position_filled` (1/hồ sơ, 1/hộp thư/24h).

## HR — job tạm dừng tuyển (2026-12-23)
- `PATCH /api/hr/jobs/[id]` nhận `is_paused: boolean` (apps.edit hoặc jobs.manage) → server đặt `paused_at`; bật cờ này tắt `is_filled` và ngược lại; cả hai true → 400.
- `GET /api/hr/jobs/[id]/close-out?reason=paused`, `POST … { application_ids, send_mail, reason: "paused" }` → mail `position_paused`; thiếu reason = "filled".
- `POST /api/applications`: job `is_paused` + đơn không phải freelancer → `talent_pool` + mail tự động `position_paused`.

### Thưởng tuyển dụng HR (2026-12-30)
- `GET /api/hr/referrals` trả thêm `hrBonus`, `cases {pending, decided}`, `jobRules`, `ruleHistory`; khoản có thêm `code_no, is_hr, start_date, approved_date, work_state, platform_left, date_notes`. Có hỏi Platform (tối đa 6 giây, lỗi → "unknown").
- `PUT /api/hr/referrals/hr-bonus` `{enabled, levels:{intern,junior_mid,senior}, schedule}` — chỉ Sếp.
- `POST /api/hr/referrals/hr-bonus/[appId]` `{action:"bonus",level}` | `{action:"none",reason}` | `{action:"refill"}` (tạo đợt còn thiếu) | `{action:"reset"}` — chỉ Sếp.
- `POST /api/hr/referrals/hr-bonus/[appId]/proposal` `{level, steps:["d15"], note}` — HR đề xuất thưởng (`referrals.manage`); chỉ đợt đã đủ ngày. `DELETE` — người gửi rút lại.
- `PATCH /api/hr/referrals/hr-bonus/[appId]/proposal` `{action:"approve", proposal_id, level, amount}` | `{action:"reject", proposal_id, reason}` — chỉ Sếp. `amount` = tổng tiền đang thấy, lệch thì 409.
- `PUT job-rules/[jobId]` nhận thêm `hr` (chỉ Sếp, chỉ số tiền cố định). `PATCH payouts/[id]` approve nhận thêm `amount` (số đang thấy; khác → 409).
- `PATCH applications/[id]`: đổi mã ref sang / khỏi mã của HR → chỉ Sếp. Mốc trong mọi quy tắc nhận `{months}` hoặc `{days}`.
- Cron trả thêm `notifiedHrDue, notifiedCases, notifiedLeft`; bước nào lỗi thì 500 kèm `failed`, các bước khác vẫn chạy.
