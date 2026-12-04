# HR — Hạn phản hồi 5 ngày làm việc + Job "Đã tuyển đủ" Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Hồ sơ New/Reviewing quá 5 ngày làm việc tự nhận mail `response_expired` và chuyển cột; job có cờ "Đã tuyển đủ" vẫn nhận đơn nhưng đơn mới vào thẳng Lưu hồ sơ + mail `position_filled`.

**Architecture:** Luật chọn hồ sơ viết thuần trong `src/lib/hr-expire.ts` (test bằng `node --test`). Route cron `GET /api/hr/applications/expire` (x-hr-cron-key hoặc HR `jobs.manage`, `?dry=1` xem thử) gửi mail qua `deliverCandidateEmail` + `resolveCcForApplication` sẵn có, gọi từ `hr-remind.yml` 9h T2–T6. Cờ `jobs.is_filled` đi qua PATCH job sẵn có; POST /api/applications rẽ nhánh như luồng freelancer.

**Tech Stack:** Next.js 16 App Router, TypeScript, Supabase, Resend, node:test (Node 26, chạy thẳng .ts).

**Spec:** `docs/superpowers/specs/2026-12-04-hr-response-deadline-design.md`

## Global Constraints

- Hạn = ngày nộp (giờ VN) + **5 ngày làm việc** (`addWorkingDays` trong `src/lib/offer-letter.ts`, bỏ T7/CN, không tính lễ).
- New → `unreviewed_expired` ("Chưa xem – hết hạn", kind `lost`, color `gray`, position 72, is_system true). Reviewing → `talent_pool`.
- Không bao giờ dùng `rejected`. Freelancer (`work_type = 'freelancer'`) không bị xét.
- Gửi mail lỗi → không chuyển trạng thái. 1 hồ sơ tối đa 1 mail `response_expired`.
- Mail tự động ghi `sent_by = "Hệ thống (tự động)"` (`AUTO_ACK_SENT_BY`), `sent_by_user_id = null`.
- Công tắc `app_settings.hr_auto_expire`: "off" = tắt, không có dòng = bật.
- Tối đa 40 hồ sơ / lần chạy, nghỉ 600 ms giữa 2 mail.
- Job đã tuyển đủ KHÔNG ẩn trên /careers, /api/jobs không đổi.
- Mail thật tới ứng viên ngoài luồng tự động (tồn đọng) chỉ gửi sau khi sếp OK danh sách dry-run.

## Review Focus

1. Hồ sơ HR vừa kéo sang cột khác giữa lúc cron chạy → update có `.eq("status", app.status)`, không ghi đè (Task 3).
2. Cron chạy lại cùng ngày (bấm tay workflow) → hồ sơ đã có `response_expired` không nhận mail lần 2 (Task 3, `expireMailAction`).
3. Hồ sơ nộp T7/CN → hạn = T6 tuần sau, không sớm hơn (Task 1 test).
4. Thiếu dòng status `unreviewed_expired`/`talent_pool` → route trả 409, không gửi mail nào (Task 3).
5. Đơn vào job đã đủ mà đồng thời là nộp trùng bị auto-reject → giữ auto-reject, không thành talent_pool (Task 6 test `filledIntake` + thứ tự trong route).

---

### Task 1: Luật thuần `hr-expire.ts`

**Files:**
- Create: `src/lib/hr-expire.ts`
- Test: `src/lib/hr-expire.test.ts`

**Interfaces:**
- Consumes: `addWorkingDays`, `vnDateString` từ `./offer-letter.ts`.
- Produces:
  - `RESPONSE_WORKING_DAYS = 5`, `UNREVIEWED_STATUS = "unreviewed_expired"`, `AUTO_EXPIRE_KEY = "hr_auto_expire"`, `EXPIRE_MAX = 40`, `EXPIRE_GAP_MS = 600`
  - `NON_REPLY_MAIL_KINDS = ["application_received","duplicate_rejection","freelance_received","freelance_not_open","response_expired"]` (mail không tính là "công ty đã phản hồi")
  - `isAutoExpireEnabled(v: unknown): boolean` (chỉ chuỗi "off" → false)
  - `type ExpireApp = { id: string; status: string; work_type: string | null; created_at: string }`
  - `type ExpireMail = { kind: string; created_at: string }`
  - `responseDue(app: ExpireApp, mails: ExpireMail[]): string | null` — "YYYY-MM-DD"; null = HR đã phản hồi (có mail ngoài NON_REPLY và khác on_hold) hoặc không thuộc diện (status ∉ {new, reviewing} / freelancer). Hạn = max(addWorkingDays(vn(created_at),5), addWorkingDays(vn(mỗi on_hold),5)).
  - `expireTarget(status: string): "unreviewed_expired" | "talent_pool" | null`
  - `classifyExpire(app, mails, todayVn): { state: "due" | "tomorrow"; due: string; target: ... } | null` — "due" khi due ≤ today; "tomorrow" khi due === addWorkingDays(today,1).
  - `expireMailAction(i: { email: string|null|undefined; alreadyMailed: boolean }): "send" | "already_mailed" | "no_email"`
  - `expireSummary(i: { moved: { name: string; job: string; target: string }[]; mailed: number; failed: number }): string` và `tomorrowSummary(list: { name: string; job: string; status: string }[]): string` (rỗng → "").

- [ ] **Step 1: Write the failing tests** (`node:test`, `assert/strict`), tối thiểu:
  - `responseDue`: nộp `2026-11-27T03:00:00Z` (T6) → `"2026-12-04"`; nộp `2026-11-28T03:00:00Z` (T7) → `"2026-12-04"`; nộp `2026-11-26T18:00:00Z` (= 01:00 T6 27/11 giờ VN) → `"2026-12-04"`.
  - on_hold gửi `2026-12-01T02:00:00Z` trên hồ sơ nộp 20/11 → `"2026-12-08"`.
  - có mail `interview_invite` → `null`; chỉ có `application_received` → không null; status `test` → null; `work_type: "freelancer"` → null.
  - `classifyExpire(..., "2026-12-04")` với due 04/12 → state `"due"`, target `"unreviewed_expired"` cho new, `"talent_pool"` cho reviewing; today `"2026-12-03"` → `"tomorrow"`; today `"2026-12-02"` → null.
  - today T6 `"2026-12-04"`, due T2 `"2026-12-07"` → `"tomorrow"`.
  - `isAutoExpireEnabled`: undefined/null/"on" → true, "off" → false.
  - `expireMailAction`: alreadyMailed → "already_mailed"; email "x" → "no_email"; hợp lệ → "send" (dùng `isValidEmail` từ `./hr-email.ts`).
- [ ] **Step 2:** `node --test src/lib/hr-expire.test.ts` → FAIL (module chưa có).
- [ ] **Step 3:** Implement theo Interfaces.
- [ ] **Step 4:** `node --test src/lib/hr-expire.test.ts` → PASS.
- [ ] **Step 5:** Commit `feat(hr): luật hạn phản hồi 5 ngày làm việc (thuần + test)`.

### Task 2: Mail `response_expired` + migration + câu chữ 5 ngày

**Files:**
- Modify: `src/lib/hr-email-base.ts` (CANDIDATE_EMAIL_KINDS, KIND_LABEL "Hết hạn phản hồi (tự động)", SYSTEM_ONLY_EMAIL_KINDS, HOLD_REPLY_DAYS → `HOLD_REPLY_WORKING_DAYS = 5` dùng `addWorkingDays`)
- Modify: `src/lib/hr-email-templates.ts` (KIND_VARS = COMMON_VARS, DEFAULT_TEMPLATES.response_expired, câu application_received, VAR_HELP.han_phan_hoi, SAMPLE_DRAFT_INPUT)
- Modify: `src/app/api/hr/applications/[id]/emails/draft/route.ts:180` (comment 14 ngày)
- Create: `supabase/migrations/20261204000000_response_deadline.sql`
- Test: `src/lib/hr-email-templates.test.ts`, test hiện có của `holdReplyBy` nếu có

**Interfaces:**
- Produces: kind `"response_expired"` trong `CandidateEmailKind`; `holdReplyBy(now)` = hôm nay VN + 5 ngày làm việc.

Nội dung mặc định (đúng chữ):
- subject: `Thông tin hồ sơ ứng tuyển — {vi_tri} | TD Games`
- body (nối `\n\n`): `Chào {ten_ung_vien},` / `Cảm ơn bạn đã quan tâm và ứng tuyển vị trí {vi_tri} tại TD Games.` / `Rất tiếc ở thời điểm này TD Games chưa thể tiếp tục với hồ sơ của bạn cho vị trí này. Chúng mình đã lưu hồ sơ và sẽ chủ động liên hệ lại khi có cơ hội phù hợp. Bạn vẫn có thể ứng tuyển các vị trí khác đang tuyển bất cứ lúc nào.` / `Chúc bạn nhiều thành công!` / `{chu_ky}`
- application_received: thay câu "Nếu sau 14 ngày…" bằng `TD Games sẽ phản hồi kết quả cho bạn trong vòng 5 ngày làm việc.`
- VAR_HELP.han_phan_hoi: `Hạn TD Games phản hồi = ngày gửi + 5 ngày làm việc, vd “Thứ Sáu 13/11/2026”`

Migration (giữ nguyên danh sách kind hiện có trên prod + thêm `response_expired`):
```sql
alter table public.jobs add column if not exists is_filled boolean not null default false;
alter table public.jobs add column if not exists filled_at timestamptz;
insert into public.application_statuses (key, label, color, position, kind, remind_days, is_system)
values ('unreviewed_expired', 'Chưa xem – hết hạn', 'gray', 72, 'lost', null, true) on conflict (key) do nothing;
create unique index if not exists candidate_emails_expired_idx on public.candidate_emails (application_id) where kind = 'response_expired';
create unique index if not exists candidate_emails_filled_idx on public.candidate_emails (application_id) where kind = 'position_filled';
-- Phần dưới cần DROP → sếp chạy ở SQL editor:
alter table public.candidate_emails drop constraint if exists candidate_emails_kind_check;
alter table public.candidate_emails add constraint candidate_emails_kind_check check (kind in (<14 kind hiện có>, 'response_expired'));
alter table public.hr_email_templates drop constraint if exists hr_email_templates_kind_check;
alter table public.hr_email_templates add constraint hr_email_templates_kind_check check (kind in (<14 kind hiện có>, 'response_expired'));
```
Kiểm `gray` có trong bảng màu status của UI (`StatusesPanel`/màu hợp lệ); không có thì dùng màu trung tính gần nhất đang dùng.

- [ ] **Step 1:** Test mới: `DEFAULT_TEMPLATES.response_expired` render ra có "chưa thể tiếp tục" và tên vị trí; `application_received` có "5 ngày làm việc", không còn "14 ngày"; `isSystemOnlyKind("response_expired") === true`; `holdReplyBy(new Date("2026-12-04T03:00:00Z")) === "Thứ Sáu 11/12/2026"`. Sửa test cũ còn "14".
- [ ] **Step 2:** `node --test src/lib/hr-email-templates.test.ts` → FAIL.
- [ ] **Step 3:** Implement + viết file migration.
- [ ] **Step 4:** `node --test src/lib/*.test.ts` → toàn bộ PASS; `npm run typecheck` sạch (mọi `Record<CandidateEmailKind, …>` đã có key mới).
- [ ] **Step 5:** Commit `feat(hr): mail response_expired + hạn on_hold 5 ngày làm việc`.

### Task 3: Route cron `GET /api/hr/applications/expire` + workflow

**Files:**
- Create: `src/app/api/hr/applications/expire/route.ts`
- Modify: `.github/workflows/hr-remind.yml` (bước mới TRƯỚC "Trigger HR remind endpoint", cùng kiểu curl + x-hr-cron-key, fail khi ≠200)

**Interfaces:**
- Consumes: Task 1 toàn bộ; `requireCronOrHr` (`@/lib/hr-session`); `getHrEmailConfig`, `buildDraft` (`@/lib/hr-email`); `resolveCcForApplication`, `deliverCandidateEmail` (`@/lib/hr-email-send`); `discordNotify("hr", …)`; `AUTO_ACK_SENT_BY`; `TALENT_POOL_STATUS`.
- Produces: JSON `{ enabled: boolean; dry: boolean; due: Row[]; tomorrow: Row[]; results?: { id; name; job; from; to; mailed; moved; error? }[] }`, `Row = { id; name; job; status; applied; due; target; has_email }`.

Luồng: auth → đọc công tắc (tắt và không phải dry → `{enabled:false}` 200, không làm gì; `?dry=1` luôn chạy để xem trước) → kiểm 2 status đích tồn tại (thiếu → 409) → đọc applications `status in (new, reviewing)` `work_type ≠ freelancer` (+ `jobs(title)`, email, assignee_user_id) → đọc `candidate_emails(application_id, kind, created_at)` của các id đó → `classifyExpire` với `vnDateString(new Date())` → `?dry=1` trả due/tomorrow luôn. Chạy thật: lấy ≤ `EXPIRE_MAX` hồ sơ due (nộp sớm trước); mỗi hồ sơ: `expireMailAction` → send: mẫu DB `hr_email_templates` kind response_expired (hoặc mặc định), `resolveCcForApplication(cfg, "response_expired", null, {jobId, assigneeId})`, `buildDraft`, `deliverCandidateEmail(cfg, {id:null, name: AUTO_ACK_SENT_BY}, …)`; lỗi → không chuyển; ok/no_email/already_mailed → `update({status: target}).eq("id").eq("status", app.status)`. Nghỉ `EXPIRE_GAP_MS` giữa 2 mail. Cuối: 1 tin Discord `expireSummary` (nếu có gì) + `tomorrowSummary` (nếu có), `allowed_mentions: { parse: [] }`.

- [ ] **Step 1:** Viết route + bước workflow.
- [ ] **Step 2:** `npm run typecheck` + `npm run lint` sạch.
- [ ] **Step 3:** Dev local (DB prod): `curl -s -H "x-hr-cron-key: $HR_CRON_SECRET" "http://localhost:3000/api/hr/applications/expire?dry=1"` → `due` có 28 hồ sơ (25 target unreviewed_expired, 3 talent_pool), không gửi gì, không đổi DB (kiểm lại count status new = 35).
- [ ] **Step 4:** Commit `feat(hr): cron tự đóng hồ sơ quá hạn phản hồi`.

### Task 4: Công tắc bật/tắt ở tab Mẫu mail

**Files:**
- Create: `src/app/api/hr/email-templates/auto-expire/route.ts` (sao theo `auto-ack/route.ts`, key `AUTO_EXPIRE_KEY`, cùng quyền)
- Modify: `src/app/hr/_components/EmailTemplatesPanel.tsx` (công tắc như autoAck, hiện khi đang xem kind `response_expired`, nhãn "Tự động gửi khi hồ sơ quá 5 ngày làm việc chưa phản hồi")

- [ ] **Step 1:** Implement theo mẫu auto-ack.
- [ ] **Step 2:** typecheck/lint sạch; dev: bật/tắt → `app_settings` đổi đúng, route Task 3 trả `enabled:false` khi tắt.
- [ ] **Step 3:** Commit `feat(hr): công tắc tự đóng hồ sơ quá hạn`.

### Task 5: Cờ job "Đã tuyển đủ" ở /hr

**Files:**
- Modify: `src/app/api/hr/jobs/[id]/route.ts` (EDITABLE_JOB_COLUMNS + `is_filled`; khi body có `is_filled` boolean → đặt `filled_at = is_filled ? now : null`; không phải boolean → 400)
- Modify: `src/app/hr/_components/CloseOutDialog.tsx` (trước khi chạy lô đầu: PATCH `{is_filled: true}`; danh sách rỗng → nút "Đánh dấu đã tuyển đủ" chỉ PATCH; prop mới `onFilled?: () => void`)
- Modify: `src/app/hr/_components/HRDashboard.tsx` (type job thêm `is_filled?: boolean`; thẻ job: nhãn "Đã tuyển đủ" khi bật; nút "Tuyển lại" (PATCH false, confirm 1 câu) thay cho "Đã tuyển đủ" khi bật; cập nhật state job tại chỗ qua `onFilled`)

- [ ] **Step 1:** Implement.
- [ ] **Step 2:** typecheck/lint sạch. Dev UI 1440 + 390: bấm Đã tuyển đủ trên job test (không có ứng viên mở) → nhãn hiện, `jobs.is_filled = true`, `filled_at` có; Tuyển lại → false/null. Trả job test về trạng thái cũ.
- [ ] **Step 3:** Commit `feat(hr): cờ job đã tuyển đủ + tuyển lại`.

### Task 6: Đơn mới vào job đã tuyển đủ

**Files:**
- Modify: `src/lib/hr-auto-ack.ts` (thêm `filledIntake`, `ACK_SEND_KINDS`)
- Modify: `src/lib/hr-auto-ack-send.ts` (`AckInput.kind` nhận `"position_filled"`; `AUTO_MAIL_KINDS` thêm; đếm chống trùng 24h dùng `ACK_SEND_KINDS`)
- Modify: `src/app/api/applications/route.ts` (select jobs thêm `is_filled`; `filled = autoRejected || freelance ? null : filledIntake(job.data, work_type)`; `initialStatus = freelance?.status ?? filled?.status ?? "new"`; `extra.status/status_changed_at` khi filled; ack kind `freelance?.ackKind ?? filled?.ackKind ?? "application_received"`; dòng tin team `🔒 Job đã tuyển đủ → Lưu hồ sơ`)
- Test: `src/lib/hr-auto-ack.test.ts`

**Interfaces:**
- Produces: `filledIntake(job: { is_filled?: boolean | null } | null, workType: unknown): { status: "talent_pool"; ackKind: "position_filled" } | null` (null khi job null/không filled hoặc workType === "freelancer"); `ACK_SEND_KINDS = [...ACK_KINDS, "position_filled"] as const`.

- [ ] **Step 1:** Test `filledIntake`: filled + fulltime → `{status:"talent_pool", ackKind:"position_filled"}`; filled + freelancer → null; không filled → null; job null → null.
- [ ] **Step 2:** `node --test src/lib/hr-auto-ack.test.ts` → FAIL.
- [ ] **Step 3:** Implement lib + route.
- [ ] **Step 4:** Test PASS; typecheck/lint sạch. E2E dev (mail test mode → hộp nội bộ, đặt `HR_EMAIL_MODE=test` trong phiên dev): bật is_filled cho 1 job → nộp đơn "ZZ Test (tạm)" → status talent_pool + 1 mail position_filled sent_by hệ thống; tắt cờ → nộp lại email khác → status new + application_received. Xoá hồ sơ/mail test, trả cờ.
- [ ] **Step 5:** Commit `feat(hr): job đã tuyển đủ vẫn nhận đơn → Lưu hồ sơ + mail báo`.

### Task 7: Áp DB, deploy, xử lý tồn đọng

- [ ] **Step 0:** Đặt `app_settings.hr_auto_expire = 'off'` TRƯỚC khi push (cron 9h không tự gửi trước khi sếp duyệt tồn đọng).
- [ ] **Step 1:** Áp phần không DROP của migration qua MCP `execute_sql`; gửi sếp 2 lệnh CHECK để chạy ở SQL editor; verify bằng `pg_get_constraintdef` có `response_expired`.
- [ ] **Step 2:** `node --test src/lib/*.test.ts`, `npm run build` sạch; `gitnexus detect_changes`; cập nhật `.agent/meta/{LOG,TASKS,DECISIONS,API,SCHEMA}.md`; commit; `git push origin main`; `gh run watch` CI xanh.
- [ ] **Step 3:** Prod: gọi `?dry=1` → gửi sếp danh sách 28 hồ sơ (tên, vị trí, ngày nộp, cột đích).
- [ ] **Step 4:** Sếp OK → bật công tắc → gọi route thật (không dry) → kiểm `results` + Resend delivered + Discord; báo sếp.
