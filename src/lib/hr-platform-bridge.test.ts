import test from "node:test";
import assert from "node:assert/strict";
import {
  mapOfferSalary,
  probationEndFrom,
  isPlatformReady,
  todoLines,
  subjectDayLabel,
  hrAlertDate,
  type PlatformStatus,
} from "./hr-platform-bridge.ts";
import type { OfferLetterData } from "./offer-letter.ts";

const offer = (p: Partial<OfferLetterData>): OfferLetterData =>
  ({ baseSalary: 5310000, salaryBasis: "gross", probationNote: "", allowances: [], ...p }) as OfferLetterData;

const st = (o: Partial<PlatformStatus> = {}, steps: Partial<PlatformStatus["steps"]> = {}): PlatformStatus => ({
  hiring_ref: "h",
  employee_id: "e",
  status: "active",
  onboarding_status: null,
  suggested_email: null,
  work_email: null,
  start_date: null,
  ...o,
  steps: {
    invited_at: null,
    work_email_at: null,
    password_set_at: null,
    profile_done_at: null,
    rules_done_at: null,
    discord_at: null,
    accounting_done_at: null,
    ...steps,
  },
});

test("mapOfferSalary: 7 khoản", () => {
  const r = mapOfferSalary(
    offer({
      allowances: [
        { name: "Xăng xe", amount: 500000 },
        { name: "Điện thoại", amount: 500000 },
        { name: "Ăn trưa", amount: 1000000 },
        { name: "Trang phục", amount: 400000 },
        { name: "KPI", amount: 1160000 },
        { name: "Khác", amount: 690000 },
      ],
    }),
  );
  assert.equal(r.blocked, null);
  assert.deepEqual(r.skipped, []);
  assert.deepEqual(
    r.items.map((i) => i.component_name),
    ["Lương cơ bản", "Phụ cấp xăng xe", "Phụ cấp điện thoại", "Phụ cấp ăn trưa", "Phụ cấp trang phục", "Phụ cấp năng suất (KPI)", "Tăng ca"],
  );
  assert.equal(r.items[6].amount, 690000);
});

test("mapOfferSalary: chặn net / % thử việc / rỗng", () => {
  assert.deepEqual(mapOfferSalary(offer({ salaryBasis: "net" })), { items: [], skipped: [], blocked: "net" });
  assert.equal(mapOfferSalary(offer({ probationNote: "Thử việc 2 tháng (hưởng 85% lương)" })).blocked, "probation_pct");
  assert.equal(mapOfferSalary(offer({ probationNote: "(hưởng 100% lương)" })).blocked, null);
  assert.equal(mapOfferSalary(offer({ baseSalary: null })).blocked, "empty");
});

test("mapOfferSalary: tiền tố, skipped, amount 0/null", () => {
  const r = mapOfferSalary(
    offer({
      allowances: [
        { name: "PHỤ CẤP XĂNG XE", amount: 100 },
        { name: "Gửi xe", amount: 50 },
        { name: "Ăn trưa", amount: null },
        { name: "Điện thoại", amount: 0 },
      ],
    }),
  );
  assert.deepEqual(r.skipped, ["Gửi xe"]);
  assert.deepEqual(r.items.map((i) => i.component_name), ["Lương cơ bản", "Phụ cấp xăng xe"]);
});

test("probationEndFrom", () => {
  assert.equal(probationEndFrom("2026-12-03", "Thử việc 2 tháng", ""), "2027-02-03");
  assert.equal(probationEndFrom("2026-12-03", "", "Intern"), "2027-03-03");
  assert.equal(probationEndFrom("2026-12-03", "", "Junior"), "2027-02-03");
  assert.equal(probationEndFrom("2026-11-30", "3 tháng", ""), "2027-02-28");
});

test("subjectDayLabel / hrAlertDate", () => {
  assert.equal(subjectDayLabel("2026-12-07", "2026-12-04"), "Thứ Hai 07/12");
  assert.equal(subjectDayLabel("2026-12-03", "2026-12-02"), "ngày mai (Thứ Năm 03/12)");
  assert.equal(hrAlertDate("2026-12-07"), "2026-12-02");
});

test("todoLines", () => {
  const g = todoLines(null, "");
  assert.ok(g.includes("Hoàn tất các bước trong mail mời của TD Games (nếu có)"));
  assert.ok(todoLines(null, "ten@x.com").includes("Email công việc: ten@x.com"));
  const a = todoLines(
    st({ onboarding_status: "awaiting_work_email", suggested_email: "trungnq.tdgames@gmail.com" }, { invited_at: "2026-11-30T20:00:00Z" }),
    "",
  );
  assert.ok(a.includes("trungnq.tdgames@gmail.com") && a.includes("01/12") && a.includes("trả lời mail này"));
  assert.ok(!a.includes("http"));
  assert.equal(
    a,
    '- Tạo Gmail trungnq.tdgames@gmail.com rồi bấm nút "Điền email công việc" trong mail "Chào mừng bạn đến TD Games — bước đầu tiên" đã gửi tới email cá nhân của bạn ngày 01/12. Không thấy mail (kể cả mục Spam/Quảng cáo) thì trả lời mail này để HR gửi lại.',
  );
  assert.ok(a.startsWith("- "));
  const w = todoLines(st({ work_email: "a@tdgamestudio.com" }, { invited_at: "2026-12-01T00:00:00Z" }), "");
  assert.equal(
    w,
    "- Mở mail mời vào TD Games Platform trong hộp a@tdgamestudio.com: đặt mật khẩu, điền hồ sơ, đọc nội quy, kết nối Discord. Link hết hạn thì trả lời mail này để HR gửi lại.",
  );
  assert.ok(!w.includes("http"));
  const done = st({ work_email: "a@b.c" }, { rules_done_at: "2026-12-02T00:00:00Z" });
  assert.ok(todoLines(done, "").includes("✅"));
  assert.equal(isPlatformReady(done), true);
  assert.equal(isPlatformReady(st()), false);
});

test("mapOfferSalary: 'Ăn ca' (thư Chu Hà My) = Phụ cấp ăn trưa, không bị bỏ qua", () => {
  const r = mapOfferSalary(offer({ baseSalary: 5310000, allowances: [{ name: "Ăn ca", amount: 1000000 }] }));
  assert.deepEqual(r.skipped, []);
  assert.ok(r.items.some((i) => i.component_name === "Phụ cấp ăn trưa" && i.amount === 1000000));
});
