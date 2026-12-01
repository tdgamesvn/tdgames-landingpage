# Nối /hr với TD Games Platform + mail nhắc trước ngày đi làm — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Từ khối Onboard ở /hr, 1 nút mời người đã nhận offer vào TD Games Platform (nhánh tự tạo Gmail, kèm chức danh + lương từ thư mời), theo dõi tiến độ, và tự gửi mail nhắc ứng viên trước ngày đi làm 1 ngày làm việc.

**Architecture:** Platform thêm 4 action vào edge `onboarding` sẵn có (xác thực bằng header `x-hiring-secret`) để tái dùng `createGmailInvite`/`suggestGmail` — đây là lựa chọn builder thay cho edge riêng `hiring-bridge` của spec (spec §10 để builder quyết cách tách hàm; gộp vào edge cũ tránh phải tách `_shared`). Landing: lib thuần (ánh xạ lương, ngày, dòng việc cần làm) + client gọi Platform phía server + route API + UI + cron mở rộng.

**Tech Stack:** Landing: Next.js 16 App Router, TypeScript, Supabase service client, `node --test` (Node 26 chạy .ts thẳng). Platform: Supabase Edge Function (Deno), Postgres migration.

**Spec:** `docs/superpowers/specs/2026-12-01-hr-platform-onboarding-design.md`

## Global Constraints

- GĐ1 chỉ `email_mode = "gmail_format"`; Workspace hiện mờ "sắp có".
- Lương **không bao giờ** xuất hiện ở: response trả cho trình duyệt /hr, log landing, Discord, push, `candidate_emails`, câu lỗi.
- Bridge Platform: role luôn `member`; `entity = 'TD GAMES'`; không trả nguyên `e.message` Postgres.
- Mail nhắc **không chứa link `#join`** hay token nào.
- Tên khoản lương Platform (payroll nhận theo **tên**, `apps/payroll/services/payrollService.ts:385` `SALARY_NAME_MAP`) — dùng đúng chuỗi: `Lương cơ bản`, `Phụ cấp ăn trưa`, `Phụ cấp xăng xe`, `Phụ cấp điện thoại`, `Phụ cấp trang phục`, `Phụ cấp năng suất (KPI)`, `Tăng ca`. (Spec ghi `component_code` → đổi sang `component_name` vì lý do này.)
- Mail ứng viên đi theo `HR_EMAIL_MODE` — **prod đang `live`**, nên mail nhắc có công tắc riêng `app_settings` key `hr_onboard_reminder_enabled` (mặc định **tắt**; thiếu key = tắt). Chỉ bật sau khi sếp OK bản test.
- Phiên bot chỉ sửa file trong repo landingpage: code Platform sửa qua GitHub API (`gh api -X PUT repos/tdgamesvn/tdgames-platform/contents/<path>`), không clone ra ngoài repo. Lệnh `gh`/`supabase`/mạng chạy ngoài sandbox.
- Migration landing có DROP CONSTRAINT → nhờ sếp chạy SQL editor (memory `prod-delete-via-app-api`).

## Review Focus

1. **Ứng viên đi làm thứ Hai** → mail nhắc gửi thứ Sáu, tiêu đề không được ghi "ngày mai" → test `subjectDayLabel` ở Task 1.
2. **Cron chạy 2 lần cùng lúc / HR gọi tay route remind** → đúng 1 mail cho mỗi (hồ sơ, ngày đi làm) → test đặt chỗ trùng 23505 ở Task 6.
3. **Thư mời ghi NET, hoặc thử việc 85%, hoặc phụ cấp tên lạ** → không gửi lương / bỏ khoản lạ, có cảnh báo → test `mapOfferSalary` ở Task 1.
4. **Bấm "Mời" 2 lần (double click / mạng chậm)** → 1 nhân sự trên Platform → kiểm `hiring_ref` unique + test E2E bấm 2 lần ở Task 7.
5. **Platform không trả lời lúc cron chạy** → mail nhắc vẫn đi với dòng chung, không crash vòng lặp → test `todoLines(null)` ở Task 1 + nhánh lỗi trong Task 6.

---

### Task 0: Kiểm quyền thao tác Platform (preflight)

Không code. Mục đích: biết trước có deploy được Platform không.

- [ ] **Step 1:** `gh api repos/tdgamesvn/tdgames-platform --jq .permissions.push` → `true`.
- [ ] **Step 2:** `supabase functions list --project-ref fifuhkupaqcfjwyouwpa` (ngoài sandbox). Lỗi token (`InvalidAccessTokenError` — đã gặp 01/12) → dừng, nhắn sếp: cần `SUPABASE_ACCESS_TOKEN` hợp lệ trên Mac cho project Platform, hoặc sếp tự chạy lệnh deploy/migration/secret em đưa (Task 2 Step 6–8). Ghi kết quả vào LOG.

### Task 1: Lib thuần landing `hr-platform-bridge.ts`

**Files:**
- Create: `src/lib/hr-platform-bridge.ts`
- Test: `src/lib/hr-platform-bridge.test.ts`

**Interfaces:**
- Consumes: `OfferLetterData` (`src/lib/offer-letter.ts`), `addWorkingDays`, `isValidDate`, `formatDateVi`; `prevWorkingDay` (`src/lib/hr-onboarding.ts`).
- Produces:
  - `type PlatformSalaryItem = { component_name: string; amount: number }`
  - `type PlatformSteps = { invited_at: string|null; work_email_at: string|null; password_set_at: string|null; profile_done_at: string|null; rules_done_at: string|null; discord_at: string|null; accounting_done_at: string|null }`
  - `type PlatformStatus = { hiring_ref: string; employee_id: string; status: string; onboarding_status: string|null; suggested_email: string|null; work_email: string|null; start_date: string|null; steps: PlatformSteps }`
  - `mapOfferSalary(d: OfferLetterData): { items: PlatformSalaryItem[]; skipped: string[]; blocked: null | "net" | "probation_pct" | "empty" }`
  - `probationEndFrom(start: string, probationNote: string, level: string): string`
  - `isPlatformReady(s: PlatformStatus): boolean` (= `steps.rules_done_at !== null`)
  - `todoLines(s: PlatformStatus | null, offerWorkEmailNote: string): string`
  - `subjectDayLabel(start: string, todayVn: string): string`
  - `hrAlertDate(start: string): string` (= 3 ngày làm việc trước `start`)

- [ ] **Step 1: Viết test thất bại** (`node:test`, `assert/strict`), các ca:
  - `mapOfferSalary`: thư gross CB 5.310.000 + phụ cấp `Xăng xe 500000, Điện thoại 500000, Ăn trưa 1000000, Trang phục 400000, KPI 1160000, Khác 690000` → 7 item đúng tên Global Constraints, `Khác`→`Tăng ca`, `skipped=[]`, `blocked=null`.
  - `salaryBasis:"net"` → `items=[]`, `blocked:"net"`.
  - `probationNote:"Thử việc 2 tháng (hưởng 85% lương)"` → `blocked:"probation_pct"`; `"(hưởng 100% lương)"` → không chặn.
  - Phụ cấp `"Phụ cấp xăng xe"` (có tiền tố, hoa thường) khớp `Phụ cấp xăng xe`; `"Gửi xe"` → `skipped:["Gửi xe"]`; amount `null`/`0` → bỏ, không vào skipped.
  - `baseSalary` null và không phụ cấp → `blocked:"empty"`.
  - `probationEndFrom("2026-12-03","Thử việc 2 tháng","")` → `"2027-02-03"`; note không số + level `"Intern"` → +3 tháng; không số + `"Junior"` → +2.
  - `subjectDayLabel("2026-12-07","2026-12-04")` → `"Thứ Hai 07/12"`; `("2026-12-03","2026-12-02")` → `"ngày mai (Thứ Năm 03/12)"`.
  - `hrAlertDate("2026-12-07")` → `"2026-12-02"` (bỏ T7/CN).
  - `todoLines(null, note)` chứa "Hoàn tất các bước trong mail mời của TD Games (nếu có)"; `onboarding_status:"awaiting_work_email"` + `suggested_email:"trungnq.tdgames@gmail.com"` + `invited_at` → chứa địa chỉ đó, ngày dd/mm, "trả lời mail này", **không** chứa `http`; `work_email` có + `rules_done_at` null → chứa work_email + "đặt mật khẩu"; `rules_done_at` có → "✅".
- [ ] **Step 2:** `node --test src/lib/hr-platform-bridge.test.ts` → FAIL (module chưa có).
- [ ] **Step 3:** Cài đặt. Chuẩn hoá tên: thường hoá, bỏ dấu (NFD + bỏ `\p{Diacritic}`, `đ→d`), bỏ tiền tố `phu cap `. Bảng khoá chuẩn hoá → tên Platform: `xang xe`, `dien thoai`, `an trua`, `trang phuc`, `kpi`|`nang suat (kpi)`|`nang suat`, `khac`|`tang ca`|`tang ca mac dinh` → `Tăng ca`. % thử việc: regex `/(\d{1,3})\s*%/` trên `probationNote`, ≠100 → chặn. Tháng: `/(\d{1,2})\s*tháng/i`.
- [ ] **Step 4:** chạy lại → PASS.
- [ ] **Step 5:** `git add src/lib/hr-platform-bridge*.ts && git commit -m "feat(hr): lib thuần nối Platform (lương, ngày, việc cần làm)"`

### Task 2: Platform — migration `hiring_ref` + 4 action trong edge `onboarding`

**Files (repo `tdgamesvn/tdgames-platform`, sửa qua GitHub API):**
- Create: `supabase/migrations/20261201100000_hr_employees_hiring_ref.sql`
- Modify: `supabase/functions/onboarding/index.ts`
- Modify: `.agent/meta/LOG.md` (Platform) — 1 entry

**Interfaces:**
- Produces (HTTP POST `${PLATFORM_FN_URL}/onboarding`, header `x-hiring-secret`, body `{ action, ... }`):
  - `hiring_departments` → `{ departments: [{ id, name }] }` (lọc `entity = 'TD GAMES'` nếu `hr_departments` có cột `entity`, không thì tất cả; bỏ phòng không active nếu có cờ).
  - `hiring_invite` `{ hiring_ref, full_name, personal_email, department_id, position, level, start_date, probation_end, salary: PlatformSalaryItem[] }` → `{ employee_id, onboarding_status, suggested_email, start_date, salary_written, salary_skipped }`
  - `hiring_status` `{ hiring_refs: string[] (≤50) }` → `{ items: PlatformStatus[] }` (Task 1 type)
  - `hiring_cancel` `{ hiring_ref }` → `{ ok: true }`
  - Lỗi: `{ error: string }` HTTP 400/401/404/409/500, câu tiếng Việt do bridge đặt.

- [ ] **Step 1: Migration** — `alter table public.hr_employees add column if not exists hiring_ref text; create unique index if not exists hr_employees_hiring_ref_key on public.hr_employees (hiring_ref) where hiring_ref is not null;` (không RLS mới — chỉ service role ghi).
- [ ] **Step 2: Xác thực** — đầu handler: nếu `action` bắt đầu bằng `hiring_` → bắt buộc `x-hiring-secret` === `Deno.env.get("HIRING_BRIDGE_SECRET")` (so sánh độ dài + XOR từng byte); thiếu secret env → 500 "Chưa cấu hình". Các action cũ giữ nguyên.
- [ ] **Step 3: `hiring_invite`**:
  1. Validate: `hiring_ref` uuid, email hợp lệ, `department_id` tồn tại, `start_date`/`probation_end` `YYYY-MM-DD`.
  2. Tìm `hr_employees` theo `hiring_ref`. Có → nếu `status <> 'active'` thì set `active` (mời lại sau huỷ); nếu `onboarding_status='awaiting_work_email'` và không có invite `used_at is null and revoked_at is null and expires_at > now()` → `createGmailInvite` (gửi lại); trả bản ghi. Không ghi lại lương.
  3. Chưa có → kiểm trùng như `checkEmailConflict` (`apps/hr/services/hrService.ts:15`: `work_email = email` hoặc `email = email`, mọi trạng thái) → 409 "Email cá nhân đã có hồ sơ nhân sự trên Platform — xử lý tay".
  4. Insert `hr_employees` với đúng các trường `QuickAddEmployee.tsx:101-127` dựng (type `fulltime`, status `active`, `work_email ''`, `onboarding_status 'awaiting_work_email'`, `email` = email cá nhân, các trường rỗng y hệt) + `entity 'TD GAMES'`, `position`, `level`, `start_date`, `probation_end`, `hiring_ref`. Không rate.
  5. Workforce: làm như `syncEmployeeToWorkforce` Case 2/3 (`hrService.ts:962`) với `workerEmail` = email cá nhân, `type 'inhouse'`, `is_active true`, `entity 'TD GAMES'`, rồi set `worker_id`.
  6. Lương (bỏ qua nếu `salary` rỗng): lấy `hr_salary_components` `id,name` where `is_active`; với mỗi item khớp **đúng tên** → insert `hr_employee_salary { employee_id, component_id, amount, note: 'Từ thư mời nhận việc (/hr)', effective_from: start_date }`; không khớp → `salary_skipped`. Lỗi insert lương → bỏ qua khoản đó (không fail cả lời mời), ghi log đã lược amount.
  7. `createGmailInvite(emp, personal_email, 'member', null)` → `suggested_email`.
  8. Insert lỗi unique `hiring_ref` (23505, bấm 2 lần) → đọc lại theo `hiring_ref` và trả như bước 2.
- [ ] **Step 4: `hiring_status`** — với mỗi `hiring_ref` có nhân sự: trả `PlatformStatus`. `steps` lấy cùng nguồn với `hr_onboarding_progress()` (migration `20261105210000:37-66`) nhưng không qua RPC: `invited_at` = max `hr_onboarding_invites.created_at`; `work_email_at` = `used_at` của invite đã dùng mới nhất (nhánh Gmail); `password_set_at` = `auth.users.raw_user_meta_data->>'password_set'` true → `last_sign_in_at`; `profile_done_at` = điều kiện profile_complete (dòng 52-56) đúng → `updated_at`; `rules_done_at` = `onboarding_completed_at`; `discord_at` = `discord_user_id <> ''` → `updated_at`; `accounting_done_at`. Đọc `auth.users` qua `db.auth.admin.getUserById(auth_user_id)`.
- [ ] **Step 5: `hiring_cancel`** — nhân sự theo `hiring_ref`; đã có `auth_user_id` và `password_set` → 409 "Bạn mới đã vào app — xử lý tay trên Platform"; ngược lại: `update hr_onboarding_invites set revoked_at = now() where employee_id = … and used_at is null and revoked_at is null`, `update hr_employees set status = 'inactive'`.
- [ ] **Step 6:** Đẩy 2 file qua GitHub API (lấy `sha` hiện tại cho file sửa), commit message `feat(onboarding): action hiring_* cho /hr landingpage (x-hiring-secret)`.
- [ ] **Step 7:** Sinh secret `openssl rand -hex 32` → `supabase secrets set HIRING_BRIDGE_SECRET=… --project-ref fifuhkupaqcfjwyouwpa`; áp migration (theo quy trình repo Platform: `supabase db push` từ bản checkout tạm trong `.tmp-plat/` (git-excluded) hoặc SQL editor do sếp chạy); deploy `supabase functions deploy onboarding --no-verify-jwt --use-api --project-ref fifuhkupaqcfjwyouwpa`.
- [ ] **Step 8: Smoke** (curl, secret): `hiring_departments` 200 có danh sách; sai secret → 401; `hiring_status {hiring_refs:[random uuid]}` → `items: []`.

### Task 3: Landing — migration, client Platform, store

**Files:**
- Create: `supabase/migrations/20261201100000_hr_platform_onboarding.sql`
- Create: `src/lib/platform-bridge-client.ts` (server-only)
- Modify: `src/lib/hr-onboarding-store.ts:111-123` (`toReminded`), `:187-196` (`markReminded`)
- Modify: `src/lib/hr-onboarding.ts` (kiểu `OnboardReminded`)
- Test: `src/lib/hr-onboarding.test.ts` (thêm ca)

**Interfaces:**
- Produces:
  - Cột `hr_onboarding.platform_employee_id text`, `platform_invited_at timestamptz`.
  - Bảng `hr_candidate_reminders (application_id uuid references applications on delete cascade, for_date date, email_id uuid null, created_at timestamptz default now(), primary key (application_id, for_date))`, RLS bật, không policy.
  - CHECK `candidate_emails_kind_check` + `hr_email_templates_kind_check` = danh sách 13 kind hiện tại (migration `20261118120000`) + `'onboard_reminder'`.
  - `OnboardReminded` thêm khoá tuỳ chọn `platform_invite?: { at: string; for_date: string }`; `toReminded` giữ khoá này; `markReminded(appId, key: OnboardStage | "platform_invite", forDate)`.
  - `platformBridge(action: "hiring_departments"|"hiring_invite"|"hiring_status"|"hiring_cancel", body: object): Promise<{ ok: true; data: any } | { ok: false; error: string; status: number }>` — env `PLATFORM_FN_URL` (vd `https://fifuhkupaqcfjwyouwpa.supabase.co/functions/v1`), `PLATFORM_HIRING_SECRET`; timeout 15s (`AbortSignal.timeout`); thiếu env → `{ ok:false, error:"Chưa cấu hình kết nối Platform", status:503 }`; không log body.
  - `setPlatformInvited(appId: string, employeeId: string): Promise<void>`; `loadPlatformLinks(appIds: string[]): Promise<Map<string, string>>` (appId → employeeId, theo lô 100).

- [ ] **Step 1:** Test thất bại: `toReminded` (export cho test, hoặc test qua hàm thuần mới `parseReminded` trong `hr-onboarding.ts`) giữ `platform_invite` và các mốc cũ, bỏ khoá rác.
- [ ] **Step 2:** `node --test src/lib/hr-onboarding.test.ts` → FAIL.
- [ ] **Step 3:** Chuyển phần parse sang `parseReminded(v: unknown): OnboardReminded` trong `hr-onboarding.ts` (thuần), store dùng lại; cập nhật `markReminded`.
- [ ] **Step 4:** PASS; `npx tsc --noEmit` sạch.
- [ ] **Step 5:** Viết migration + client. Migration có DROP CONSTRAINT → gửi sếp file SQL chạy ở SQL editor; kiểm lại bằng `select conname, pg_get_constraintdef(oid) from pg_constraint where conname like '%kind_check'` (MCP execute_sql, chỉ đọc).
- [ ] **Step 6:** Thêm env vào `.env.local` + VPS `/opt/tdgames-landingpage/.env.local` (backup `.env.local.bak-platform-bridge` trước khi sửa) — restart PM2 để ở Task 8 cùng deploy.
- [ ] **Step 7:** commit `feat(hr): migration + client nối Platform`.

### Task 4: API mời / huỷ / phòng ban / trạng thái

**Files:**
- Create: `src/app/api/hr/platform/departments/route.ts` (GET)
- Create: `src/app/api/hr/applications/[id]/platform/route.ts` (POST mời, DELETE huỷ)
- Modify: `src/app/api/hr/applications/[id]/onboarding/route.ts` (`buildPayload` + nhánh không eligible)

**Interfaces:**
- Consumes: Task 1 `mapOfferSalary`, `probationEndFrom`; Task 3 `platformBridge`, `setPlatformInvited`; `loadOfferLetterRow` (`src/lib/offer-letter-store.ts`), `effectiveStartDate`, `requireHrUser`, `loadScopedApplication`.
- Produces:
  - `GET /api/hr/platform/departments` → `{ departments: [{id,name}] }` (quyền `onboard.edit` hoặc boss).
  - `POST /api/hr/applications/[id]/platform` body `{ department_id, personal_email, position, level, start_date, probation_end }` → `{ employee_id, onboarding_status, suggested_email, salary: { sent: boolean, reason: string|null, skipped: string[] } }` — **không** số tiền. Điều kiện: `isOnboardingEligible`, quyền `onboard.edit`/boss, thư mời đã duyệt (nếu không có thư → mời không lương, `reason:"Chưa có thư mời đã duyệt"`).
  - `DELETE /api/hr/applications/[id]/platform` → `{ ok: true }`; chỉ khi hồ sơ có `platform_employee_id`. Thành công → xoá `platform_employee_id` (giữ `platform_invited_at` làm dấu vết).
  - GET onboarding payload thêm `platform: { employee_id: string|null; invited_at: string|null; status: PlatformStatus|null; error: string|null; start_mismatch: string|null; can_invite: boolean; offer_defaults: { position, level:"", probation_end, personal_email } }`. Không eligible nhưng có `platform_employee_id` → trả `{ eligible:false, platform: {employee_id, can_cancel:true} }`.
  - Khi `status.steps.work_email_at` có và mục `accounts` còn trong `items` chưa tích → tự tích (`done_by_user_id null`, `done_by_name "Platform"`) qua `updateOnboardingItems`.

- [ ] **Step 1:** Viết route; lương lấy từ `offer_letters.data` server-side, map, gửi; response chỉ cờ.
- [ ] **Step 2:** `npx tsc --noEmit` + `npm run lint` sạch.
- [ ] **Step 3:** Kiểm tay local (dev server, phiên Sếp): GET departments; POST với hồ sơ test (Task 7 tạo) → 200; POST lần 2 → cùng `employee_id`; người không quyền → 403; response không có chữ số lương (grep JSON).
- [ ] **Step 4:** commit `feat(hr): API mời vào Platform + trạng thái`.

### Task 5: UI khối Onboard

**Files:**
- Modify: `src/app/hr/_components/OnboardingSection.tsx`
- Create: `src/app/hr/_components/PlatformInviteDialog.tsx`

**Interfaces:**
- Consumes: payload `platform` (Task 4), `GET /api/hr/platform/departments`, `POST/DELETE /api/hr/applications/[id]/platform`.

- [ ] **Step 1:** Chưa mời + `can_invite` → nút "Mời vào Platform" → dialog: họ tên (chỉ đọc), email cá nhân, chức danh, phòng ban (select, bắt buộc), level (tuỳ chọn), ngày đi làm, hết thử việc (điền sẵn `offer_defaults`), loại email: "Tự tạo Gmail" (chọn sẵn) + "Workspace (sắp có)" disabled; dòng "Gửi kèm lương từ thư mời: có / không (lý do)" lấy từ response sau khi mời (trước khi mời ghi "nếu thư mời đã duyệt"). Nút bấm khoá khi đang gửi.
- [ ] **Step 2:** Đã mời → dải 6 bước (Đã mời · Có email · Mật khẩu · Hồ sơ · Nội quy · Discord) + "Kế toán xong" nhỏ; `error` → dòng đỏ + "Thử lại"; `start_mismatch` → cảnh báo vàng "Ngày bên Platform: …, sửa tay trên Platform"; kết quả mời có `salary.skipped` → liệt kê tên khoản bị bỏ.
- [ ] **Step 3:** `eligible:false` + `can_cancel` → 1 dòng "Đã mời vào Platform — [Huỷ trên Platform]" (confirm trước khi gọi DELETE); lỗi 409 hiện nguyên câu bridge.
- [ ] **Step 4:** Kiểm UI 1440px + 390px (Playwright MCP, phiên Sếp local), chụp màn gửi sếp.
- [ ] **Step 5:** commit `feat(hr): nút Mời vào Platform + tiến độ trong khối Onboard`.

### Task 6: Mail `onboard_reminder` + gửi từ cron

**Files:**
- Modify: `src/lib/hr-email-base.ts` (`CANDIDATE_EMAIL_KINDS`, `OFFER_FAMILY_KINDS`, danh sách kind chỉ hệ thống gửi), `src/lib/hr-email-templates.ts` (`KIND_LABEL`, `KIND_VARS`, `VAR_HELP`, `DEFAULT_TEMPLATES`, `SAMPLE_DRAFT_INPUT`), `src/lib/hr-email-send.ts` (`resolveCcForApplication`, `deliverCandidateEmail`) + 3 nơi gọi (`emails/route.ts`, `emails/draft/route.ts`, `jobs/[id]/close-out/route.ts`)
- Create: `src/lib/hr-onboard-reminder.ts`
- Test: `src/lib/hr-email-templates.test.ts` (thêm ca), `src/lib/hr-onboard-reminder.test.ts`

**Interfaces:**
- Consumes: Task 1 `todoLines`, `subjectDayLabel`; Task 3 `platformBridge`, bảng `hr_candidate_reminders`; `loadOfferLetterRow`, `formatStartVi`, `effectiveStartDate`.
- Produces:
  - `resolveCcForApplication(cfg, kind, sender: { id: string; email: string } | null, app)` (thay `ctx`; nơi gọi truyền `ctx.user`). `sender=null` + kind offer-family → `offerContactUser(null, staff)` (Kế toán).
  - `deliverCandidateEmail(cfg, by: { id: string | null; name: string }, m)` (thay `ctx`).
  - `KIND_VARS.onboard_reminder = [...COMMON_VARS, "thu_ngay", "ngay_bat_dau", "dia_diem", "viec_can_lam", "giay_to", "lich_ngay_dau", "nguoi_lien_he"]`; mẫu mặc định = spec §5.4, tiêu đề `[TD Games] Hẹn gặp bạn {thu_ngay} — {vi_tri}`.
  - `readOnboardReminderEnabled(): Promise<boolean>` (app_settings `hr_onboard_reminder_enabled`, `value === true`; lỗi/thiếu → false).
  - `sendOnboardReminder(appId: string, startDate: string, todayVn: string): Promise<{ sent: boolean; reason?: "duplicate" | "no_email" | "error" }>` trong `hr-onboard-reminder.ts`: đặt chỗ `insert hr_candidate_reminders(application_id, for_date)` (23505 → duplicate) → dựng biến (thư mời: `startTime`, `location`, `documents` + `documentsNote`, `schedule` → "HH:MM–HH:MM nội dung" mỗi dòng, `workEmail`; `status` từ `platformBridge("hiring_status")` nếu có `platform_employee_id`, lỗi → `null`) → người gửi = `sent_by_user_id` của mail `offer` mới nhất (`candidate_emails`), không có → `null` → `resolveCcForApplication` → `deliverCandidateEmail(cfg, { id: null, name: AUTO_ACK_SENT_BY }, …)` → lỗi gửi thì xoá dòng đặt chỗ; thành công ghi `email_id`.

- [ ] **Step 1:** Test thất bại: `validateTemplate("onboard_reminder", DEFAULT…subject, body)` → null; `renderTemplate` với biến mẫu không còn `{`; `isOfferFamilyKind("onboard_reminder")` true; kind nằm trong danh sách chỉ hệ thống gửi (HR không gửi tay).
- [ ] **Step 2:** FAIL → cài → PASS (`node --test src/lib/hr-email-templates.test.ts src/lib/hr-email.test.ts`).
- [ ] **Step 3:** Đổi chữ ký `resolveCcForApplication`/`deliverCandidateEmail`, sửa 3 nơi gọi; `npx tsc --noEmit` sạch.
- [ ] **Step 4:** `sendOnboardReminder` + test phần thuần dựng biến (tách `buildReminderVars(input)` thuần: thứ ngày, giấy tờ, lịch, todo) — ca: thư không có `schedule` → biến rỗng không vỡ mẫu; `documents` rỗng → "Không có".
- [ ] **Step 5:** commit `feat(hr): mail nhắc lịch đi làm cho ứng viên`.

### Task 7: Cron — gửi mail nhắc + nhắc HR chưa mời

**Files:**
- Modify: `src/app/api/hr/onboarding/remind/route.ts`
- Modify: `src/lib/hr-onboarding.ts` (hàm thuần quyết định)
- Test: `src/lib/hr-onboarding.test.ts`

**Interfaces:**
- Consumes: Task 1 `hrAlertDate`; Task 3 `loadPlatformLinks`, `markReminded(…, "platform_invite", …)`; Task 6 `sendOnboardReminder`.
- Produces: `candidateReminderDue(i: { startDate: string|null; todayVn: string; minutesVn: number }): boolean` (= có ngày, `minutesVn ≥ 480`, `prevWorkingDay(start) ≤ todayVn < start`); `platformInviteAlertDue(i: { startDate; todayVn; minutesVn; invited: boolean; reminded: OnboardReminded }): boolean` (= chưa mời, `minutesVn ≥ 480`, `hrAlertDate(start) ≤ todayVn < start`, `reminded.platform_invite?.for_date !== start`).

- [ ] **Step 1:** Test thất bại cho 2 hàm: đi làm T2 07/12 → mail nhắc đúng từ T6 04/12 08:00, không 07:59, không T2 07/12; ngày đặt muộn (hôm nay T3, đi làm T4) → true; nhắc HR: đi làm 07/12 → từ 02/12; đã mời → false; đã nhắc cho đúng ngày → false; đổi ngày → true.
- [ ] **Step 2:** FAIL → cài → PASS.
- [ ] **Step 3:** Route: bỏ lọc sớm `todayVn !== rd.before…` (dòng ~54) cho 2 việc mới (giữ cho nhắc cũ); đọc `readOnboardReminderEnabled()` 1 lần đầu request; mỗi hồ sơ: (a) công tắc bật + `candidateReminderDue` → `sendOnboardReminder`; (b) `platformInviteAlertDue` → `dispatchCandidateNotify` (Discord HR + push `onboard.view`, nội dung "Chưa mời {tên} vào Platform — đi làm {ngày}") → `markReminded(…,"platform_invite", start)`. Lỗi từng việc → `errors++`, không dừng vòng. Response thêm `candidate_sent`, `platform_alerts`.
- [ ] **Step 4:** `npx tsc --noEmit`, `npm run lint`, `npm run build` sạch.
- [ ] **Step 5:** commit `feat(hr): cron gửi mail nhắc ứng viên + nhắc HR chưa mời Platform`.

### Task 8: E2E, deploy, bàn giao

- [ ] **Step 1: Dữ liệu test** (ghi lại id để xoá): job tạm + hồ sơ "ZZ Test Onboard (tạm)" email cá nhân của sếp (hỏi sếp địa chỉ dùng thử) + thư mời gross đã duyệt (đủ 7 khoản) + `offer_status accepted` + ngày đi làm = ngày làm việc kế tiếp.
- [ ] **Step 2: Mời** từ UI local (env trỏ Platform thật): Platform có nhân sự `hiring_ref` đúng, `entity TD GAMES`, role member, 7 dòng lương đúng tên/số (kiểm bằng `hiring_status` + nhờ sếp/kế toán mở hồ sơ), mail "Chào mừng bạn đến TD Games — bước đầu tiên" tới email test. Bấm 2 lần → vẫn 1 nhân sự.
- [ ] **Step 3: Tiến độ:** điền form `#join` bằng Gmail test → /hr thấy "Có email", mục `accounts` tự tích "Platform".
- [ ] **Step 4: Mail nhắc** (local, `HR_EMAIL_MODE=test`, công tắc bật trên DB tạm thời rồi tắt lại): gọi `/api/hr/onboarding/remind` với `x-hr-cron-key` 2 lần song song → đúng 1 dòng `candidate_emails` kind `onboard_reminder`, nội dung đúng trạng thái, không có `http`/token, không số lương; nhắc HR "chưa mời" với hồ sơ thứ 2 chưa mời → 1 tin Discord.
- [ ] **Step 5: Huỷ:** chuyển offer Từ chối → dòng "Huỷ trên Platform" → huỷ → nhân sự `inactive`, invite revoked.
- [ ] **Step 6: Dọn:** xoá nhân sự test trên Platform (theo memory: xoá qua API/app, DROP/DELETE nhờ sếp nếu MCP chặn), hồ sơ/job/thư tạm bên landing; kiểm còn sót 0.
- [ ] **Step 7: Review** toàn nhánh (reviewer mới, tập trung Global Constraints + Review Focus) → sửa → `npx gitnexus detect-changes` → merge `main` → `git push origin main` (CI deploy) → env VPS + `pm2 restart tdgames-landingpage` → smoke prod: GET departments 200.
- [ ] **Step 8: Bàn giao:** LOG + TASKS (landing) + LOG Platform; gửi sếp ảnh mail nhắc mẫu (bản test) → sếp OK → upsert `app_settings` `hr_onboard_reminder_enabled = true` → ghi LOG.
