// node --test src/lib/hr-bonus.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_HR_BONUS, bonusSteps, checkProposalSteps, parseProposal, parseProposalReview, proposeBlocked, rowsToApprove, skippedSteps, stepsAmount, csvCell, hrBonusRule, hrSourceOwner, isHrBeneficiary, isLeftUnconfirmed, isPendingHrCase, parseHrBonusAction, placementNotes,
  parseHrBonusConfig, parseHrJobRule, payoutCode, payoutKpis, payoutsCsv, readHrBonusConfig, refChangeTouchesHr, workStatesFrom, type CsvPayout,
} from "./hr-bonus.ts";
import {
  DEFAULT_RULES, HR_BOSS_ONLY_MSG, LEFT_BEFORE_DUE_MSG, PLATFORM_LEFT_MSG, addDays, checkPayoutAction, filterPayouts, milestoneLabel, parseReferrerInput, parseRule, planPayouts,
  rescheduleDueDates, resolveBeneficiary, ruleKey, type CommissionRule, type ReferrerLite, type StaffLite,
} from "./referral-commission.ts";
import { effectivePermissions } from "./hr-permissions.ts";

const staff: StaffLite[] = [
  { id: "p", role: "hr", display_name: "Phương", ref_codes: ["phuongntm", "minh-phuong"] },
  { id: "d", role: "hr", display_name: "Dung", ref_codes: ["dungntt"] },
  { id: "k", role: "accountant", display_name: "Thảo", ref_codes: ["thaodtx"] },
  { id: "b", role: "boss", display_name: "Toàn", ref_codes: ["toandt"] },
];
const ref = (o: Partial<ReferrerLite>): ReferrerLite => ({ id: "r", name: "R", kind: "internal", ref_codes: [], hr_user_id: null, active: true, rule: null, ...o });
const accepted = { offer_status: "accepted", work_type: "fulltime" };
const plan = (o: Partial<Parameters<typeof planPayouts>[0]>) =>
  planPayouts({ existing: [], rule: null, baseSalary: null, startDate: "2026-12-03", leftDate: null, replaceOpen: false, ...o });
const junior = (hrBonusRule(DEFAULT_HR_BONUS, null, "junior_mid") as { rule: CommissionRule }).rule;

test("mặc định: tắt, 500k/1tr/2tr, 15 ngày 50% + 60 ngày 50%; giới thiệu nội bộ vẫn 1 tháng / 2 tháng", () => {
  assert.equal(DEFAULT_HR_BONUS.enabled, false);
  assert.deepEqual(DEFAULT_HR_BONUS.levels, { intern: 500_000, junior_mid: 1_000_000, senior: 2_000_000 });
  assert.deepEqual(plan({ rule: junior }).inserts.map((x) => [x.amount, x.due_date]), [[500_000, "2026-12-18"], [500_000, "2027-02-01"]]);
  assert.deepEqual(DEFAULT_RULES.internal?.schedule, [{ months: 1, percent: 50 }, { months: 2, percent: 50 }]);
});

test("cấu hình: thiếu / hỏng → tắt; sai số tiền hoặc tổng % → lỗi", () => {
  for (const v of [undefined, null, "", "{", "{}", '{"enabled":true}']) assert.equal(readHrBonusConfig(v).enabled, false);
  const ok = { ...DEFAULT_HR_BONUS, enabled: true };
  assert.deepEqual(readHrBonusConfig(JSON.stringify(ok)), ok);
  assert.ok("error" in parseHrBonusConfig({ ...ok, levels: { ...ok.levels, senior: 0 } }));
  assert.ok("error" in parseHrBonusConfig({ ...ok, levels: { intern: 1, junior_mid: 1 } }));
  assert.ok("error" in parseHrBonusConfig({ ...ok, schedule: [{ months: 1, percent: 50 }] }));
});

test("mức: job ghi đè cấp bậc; không job thì bắt buộc cấp bậc; job chỉ nhận tiền cố định", () => {
  const job: CommissionRule = { amount: { type: "fixed", vnd: 3_000_000 }, schedule: [{ months: 2, percent: 100 }] };
  assert.deepEqual(hrBonusRule(DEFAULT_HR_BONUS, job, null), { rule: job, source: "job" });
  assert.ok("error" in hrBonusRule(DEFAULT_HR_BONUS, null, null));
  assert.equal(junior.amount.type === "fixed" && junior.amount.vnd, 1_000_000);
  assert.ok("error" in parseHrJobRule({ amount: { type: "salary_multiple", multiple: 1 }, schedule: job.schedule }));
});

test("hrSourceOwner: chỉ vai HR, nhận cả mã cũ; Sếp / Kế toán / người ngoài / HR gắn referrer → null", () => {
  assert.equal(hrSourceOwner("minh-phuong", staff, [])?.id, "p");
  for (const c of ["toandt", "thaodtx", "cat-tuong", null, ""]) assert.equal(hrSourceOwner(c, staff, []), null);
  assert.equal(hrSourceOwner("phuongntm", staff, [ref({ hr_user_id: "p" })]), null);
  assert.equal(hrSourceOwner("phuongntm", staff, [ref({ hr_user_id: "p", active: false })]), null);
});

test("HR không bao giờ tự sinh khoản qua luật hoa hồng cũ", () => {
  assert.equal(resolveBeneficiary("phuongntm", staff, []), null);
});

test("isPendingHrCase: đủ cả bốn điều kiện và chưa chốt", () => {
  const ok = { enabled: true, app: accepted, owner: staff[0], startDate: "2026-12-03", decision: null };
  assert.equal(isPendingHrCase(ok), true);
  assert.equal(isPendingHrCase({ ...ok, startDate: "2025-01-01" }), true, "không giới hạn người vào từ trước");
  assert.equal(isPendingHrCase({ ...ok, enabled: false }), false);
  assert.equal(isPendingHrCase({ ...ok, app: { ...accepted, offer_status: "pending" } }), false);
  assert.equal(isPendingHrCase({ ...ok, app: { ...accepted, work_type: "freelancer" } }), false);
  assert.equal(isPendingHrCase({ ...ok, owner: null }), false);
  assert.equal(isPendingHrCase({ ...ok, startDate: null }), false);
  assert.equal(isPendingHrCase({ ...ok, decision: "none" }), false, "ca Bảo Anh: đã trả nơi khác thì không quay lại");
  assert.equal(isPendingHrCase({ ...ok, decision: "bonus" }), false);
});

test("duyệt khoản của HR: chỉ Sếp, kể cả HR khác hay HR gắn referrer", () => {
  const hr = effectivePermissions("hr", []);
  const p = { status: "due" as const, due_date: "2027-01-03", amount: 500_000 };
  const go = (boss: boolean) => checkPayoutAction(boss ? effectivePermissions("boss", []) : hr, p, { action: "approve" }, "2027-01-03", true, { boss, self: false, hrBeneficiary: true, platformLeft: false, leftDate: null });
  assert.deepEqual(go(false), { code: "forbidden", message: HR_BOSS_ONLY_MSG });
  assert.equal(go(true), null);
  assert.equal(isHrBeneficiary({ beneficiary_kind: "hr", hr_user_id: null }, null, staff), true);
  assert.equal(isHrBeneficiary({ beneficiary_kind: "internal", hr_user_id: null }, "d", staff), true);
  assert.equal(isHrBeneficiary({ beneficiary_kind: "internal", hr_user_id: "k" }, null, staff), false);
  assert.equal(isHrBeneficiary({ beneficiary_kind: "external", hr_user_id: null }, null, staff), false);
});

test("Platform báo nghỉ mà chưa có ngày nghỉ: chặn duyệt và trả, kể cả Sếp; vẫn huỷ được", () => {
  const all = effectivePermissions("boss", []);
  const actor = { boss: true, self: false, hrBeneficiary: false, platformLeft: true, leftDate: null };
  const due = { status: "due" as const, due_date: "2027-01-03", amount: 1 };
  assert.equal(checkPayoutAction(all, due, { action: "approve" }, "2027-01-03", true, actor)?.message, PLATFORM_LEFT_MSG);
  assert.equal(checkPayoutAction(all, { ...due, status: "approved" }, { action: "pay", paid_date: "2027-01-03" }, "2027-01-03", true, actor)?.message, PLATFORM_LEFT_MSG);
  assert.equal(checkPayoutAction(all, due, { action: "cancel", reason: "nghỉ" }, "2027-01-03", true, actor), null);
});

test("nghỉ trước hạn của đợt: không ai duyệt / trả được, kể cả Sếp; nghỉ đúng ngày hạn vẫn trả; vẫn huỷ được", () => {
  const all = effectivePermissions("boss", []);
  const actor = { boss: true, self: false, hrBeneficiary: false, platformLeft: false, leftDate: "2027-01-02" };
  const approved = { status: "approved" as const, due_date: "2027-01-03", amount: 1 };
  const pay = { action: "pay" as const, paid_date: "2027-01-05" };
  assert.equal(checkPayoutAction(all, approved, pay, "2027-01-05", true, actor)?.message, LEFT_BEFORE_DUE_MSG);
  assert.equal(checkPayoutAction(all, { ...approved, status: "due" }, { action: "approve" }, "2027-01-05", true, actor)?.message, LEFT_BEFORE_DUE_MSG);
  assert.equal(checkPayoutAction(all, approved, pay, "2027-01-05", true, { ...actor, leftDate: "2027-01-03" }), null);
  assert.equal(checkPayoutAction(all, approved, { action: "cancel", reason: "nghỉ" }, "2027-01-05", true, actor), null);
  // Không lách được bằng cách sửa / xoá hạn rồi trả; ghi chú và gửi lại đúng hạn cũ thì được.
  const edit = (due_date: string | null) => checkPayoutAction(all, approved, { action: "edit", due_date }, "2027-01-05", true, actor);
  assert.equal(edit("2027-01-01")?.message, LEFT_BEFORE_DUE_MSG);
  assert.equal(edit(null)?.message, LEFT_BEFORE_DUE_MSG);
  assert.equal(edit("2027-01-03"), null);
  assert.equal(checkPayoutAction(all, approved, { action: "edit", note: "x" }, "2027-01-05", true, actor), null);
  assert.equal(checkPayoutAction(all, { ...approved, due_date: null }, pay, "2027-01-05", true, actor)?.message, LEFT_BEFORE_DUE_MSG);
  assert.equal(checkPayoutAction(all, approved, { action: "edit", due_date: "2027-02-01" }, "2027-01-05", true, { ...actor, leftDate: null }), null);
});

test("workStatesFrom: active / inactive / không nối / trạng thái lạ / Platform lỗi", () => {
  const m = workStatesFrom(["a", "b", "c", "d"], [{ hiring_ref: "a", status: "active" }, { hiring_ref: "b", status: "inactive" }, { hiring_ref: "d", status: "probation" }]);
  assert.deepEqual([...m.values()], ["active", "inactive", "not_linked", "unknown"]);
  assert.deepEqual([...workStatesFrom(["a"], null).values()], ["unknown"]);
  assert.equal(isLeftUnconfirmed("inactive", null, "2026-12-30"), true);
  assert.equal(isLeftUnconfirmed("inactive", "2026-12-20", "2026-12-30"), false);
  assert.equal(isLeftUnconfirmed("inactive", "2026-12-30", "2026-12-30"), false);
  assert.equal(isLeftUnconfirmed("inactive", "2027-02-01", "2026-12-30"), true); // ghi ngày nghỉ ở tương lai không mở khoá được
  for (const s of ["active", "not_linked", "unknown"] as const) assert.equal(isLeftUnconfirmed(s, null, "2026-12-30"), false);
});

test("nhận offer → rút → nhận lại sau khi đợt 1 đã trả: chốt lại chỉ sinh đợt 2; khác mức thì xử lý tay", () => {
  const key = ruleKey(junior);
  const existing = [
    { id: "1", milestone_months: 0, milestone_days: 15, status: "paid" as const, due_date: "2026-12-18", rule_key: key },
    { id: "2", milestone_months: 0, milestone_days: 60, status: "cancelled" as const, due_date: "2027-02-01", rule_key: key },
  ];
  assert.deepEqual(plan({ existing, rule: junior }).inserts.map((x) => x.milestone_days), [60]);
  const senior = (hrBonusRule(DEFAULT_HR_BONUS, null, "senior") as { rule: CommissionRule }).rule;
  assert.equal(plan({ existing, rule: senior }).needsManual, true);
});

test("nghỉ trước đợt 1 → không có đợt nào; nghỉ đúng ngày đủ 15 ngày hoặc giữa hai đợt → chỉ đợt 1", () => {
  const days = (leftDate: string) => plan({ rule: junior, leftDate }).inserts.map((x) => x.milestone_days);
  assert.deepEqual(days("2026-12-17"), []);
  assert.deepEqual(days("2026-12-18"), [15], "ca Hà My: đi làm 03/12, nghỉ 18/12");
  assert.deepEqual(days("2027-01-10"), [15]);
});

test("đổi mã ref sang hoặc khỏi mã HR → đụng tới HR", () => {
  assert.equal(refChangeTouchesHr("cat-tuong", "phuongntm", staff), true);
  assert.equal(refChangeTouchesHr("dungntt", "cat-tuong", staff), true);
  assert.equal(refChangeTouchesHr("dungntt", null, staff), true);
  assert.equal(refChangeTouchesHr("cat-tuong", "mai-ha", staff), false);
});

test("bật lại referrer gắn tài khoản /hr: chỉ Sếp", () => {
  const body = { name: "Phương", hr_user_id: "p", ref_codes: [], active: true };
  const ctx = { staff, referrers: [], selfId: "r", previous: { hr_user_id: "p", rule: null, active: false } };
  const denied = parseReferrerInput(body, { ...ctx, actorIsBoss: false });
  assert.ok("status" in denied && denied.status === 403);
  assert.ok(!("error" in parseReferrerInput(body, { ...ctx, actorIsBoss: true })));
  assert.ok(!("error" in parseReferrerInput({ ...body, active: false }, { ...ctx, actorIsBoss: false })));
});

test("placementNotes: ai đổi ngày đi làm / ngày nghỉ / mã; dòng lạ bỏ qua", () => {
  const at = "2026-12-30T18:00:00Z"; // 31/12 giờ Việt Nam
  assert.deepEqual(
    placementNotes([
      { at, by: "HR A", field: "left_date", old: null, new: "2026-12-20" },
      { at, by: "HR A", field: "referred_by", old: "a", new: null },
      { at, by: "HR A", field: "level", old: null, new: "junior_mid" },
      { at, by: "HR A", field: "khac", old: 1, new: 2 },
      null,
    ]),
    ["Ngày nghỉ đổi từ trống sang 20/12/2026 (HR A, 31/12/2026)", "Mã giới thiệu đổi từ a sang trống (HR A, 31/12/2026)", "Level đổi từ trống sang Junior / Mid (HR A, 31/12/2026)"],
  );
  assert.deepEqual(placementNotes(undefined), []);
});
test("parseHrBonusAction", () => {
  assert.deepEqual(parseHrBonusAction({ action: "bonus", level: "senior" }), { action: "bonus", level: "senior" });
  assert.deepEqual(parseHrBonusAction({ action: "bonus" }), { action: "bonus", level: null });
  assert.deepEqual(parseHrBonusAction({ action: "none", reason: " đã trả " }), { action: "none", reason: "đã trả" });
  assert.deepEqual(parseHrBonusAction({ action: "reset" }), { action: "reset" });
  assert.deepEqual(parseHrBonusAction({ action: "refill" }), { action: "refill" });
  for (const v of [null, {}, { action: "bonus", level: "ceo" }, { action: "none", reason: " " }]) assert.ok("error" in parseHrBonusAction(v));
});

test("mốc theo ngày: tính hạn qua tháng/năm, trộn với tháng, rule_key cũ không đổi", () => {
  assert.equal(addDays("2026-12-20", 15), "2027-01-04");
  assert.equal(addDays("2028-02-20", 15), "2028-03-06");
  assert.equal(addDays("2026-02-30", 1), null);
  const r = parseRule({ amount: { type: "fixed", vnd: 100 }, schedule: [{ months: 2, percent: 50 }, { days: 15, percent: 50 }] }) as CommissionRule;
  assert.deepEqual(r.schedule, [{ months: 0, percent: 50, days: 15 }, { months: 2, percent: 50 }]);
  const drafts = plan({ rule: r }).inserts;
  assert.deepEqual(drafts.map((x) => [x.milestone_days ?? null, x.milestone_months, x.due_date]), [[15, 0, "2026-12-18"], [null, 2, "2027-02-03"]]);
  assert.equal(ruleKey({ amount: { type: "fixed", vnd: 1 }, schedule: [{ months: 1, percent: 100 }] }), '{"amount":{"type":"fixed","vnd":1},"schedule":[{"months":1,"percent":100}]}');
  assert.deepEqual(rescheduleDueDates([{ id: "x", milestone_months: 0, milestone_days: 15, status: "upcoming", due_date: "2026-12-18" }], "2026-12-07"), [{ id: "x", due_date: "2026-12-22" }]);
  assert.equal(milestoneLabel(0, 15), "Đủ 15 ngày");
  const two = { amount: { type: "fixed", vnd: 100 }, schedule: [{ days: 15, percent: 50 }, { days: 15, percent: 50 }] };
  assert.ok("error" in parseRule(two));
  assert.ok("error" in parseRule({ ...two, schedule: [{ days: 0, percent: 100 }] }));
  // hai mốc ngày khác nhau cùng months = 0 không bị coi là trùng
  const both = parseRule({ ...two, schedule: [{ days: 15, percent: 50 }, { days: 60, percent: 50 }] }) as CommissionRule;
  assert.equal(plan({ rule: both, existing: [{ id: "a", milestone_months: 0, milestone_days: 15, status: "due", due_date: null }] }).inserts.length, 1);
});

test("payoutKpis: chờ duyệt mọi tháng; đã duyệt theo ngày duyệt gồm khoản đã trả; đã trả theo ngày trả", () => {
  const rows = [
    { status: "due" as const, amount: 5, approved_date: null, paid_date: null },
    { status: "due" as const, amount: null, approved_date: null, paid_date: null },
    { status: "approved" as const, amount: 10, approved_date: "2027-01-31", paid_date: null },
    { status: "paid" as const, amount: 20, approved_date: "2027-01-05", paid_date: "2027-02-01" },
    { status: "cancelled" as const, amount: 99, approved_date: "2027-01-05", paid_date: null },
  ];
  assert.deepEqual(payoutKpis(rows, "2027-01"), { waiting: 1, noRule: 1, approvedCount: 2, approvedTotal: 30, paidTotal: 0 });
  assert.deepEqual(payoutKpis(rows, "2027-02"), { waiting: 1, noRule: 1, approvedCount: 0, approvedTotal: 0, paidTotal: 20 });
});

test("CSV: BOM, dấu tiếng Việt, chặn công thức, thoát dấu phẩy và nháy", () => {
  assert.equal(csvCell("=HYPERLINK(1)"), "'=HYPERLINK(1)");
  for (const s of ["+84", "-1", "@x", " =1", "\t=1"]) assert.ok(csvCell(s).replace(/^"/, "").startsWith("'"), JSON.stringify(s));
  assert.equal(csvCell('A, "B"'), '"A, ""B"""');
  assert.equal(csvCell(1000000), "1000000");
  const row: CsvPayout = {
    code_no: 7, beneficiary_name: "Phương", beneficiary_kind: "hr", candidate_name: "=cmd", job_title: "2D, Artist", milestone_months: 1, milestone_days: null,
    percent: 50, start_date: "2026-12-03", due_date: "2027-01-03", amount: 500_000, status: "due", approved_by: null, approved_date: null, paid_date: null, note: "", cancel_reason: null,
  };
  const csv = payoutsCsv([row], { kind: () => "HR", status: { upcoming: "", due: "Đến hạn", approved: "", paid: "", cancelled: "" } });
  assert.ok(csv.startsWith("\uFEFFMã phiếu,"));
  assert.equal(csv.split("\r\n")[1], 'TDG-0007,Phương,HR,\'=cmd,"2D, Artist",Đủ 1 tháng,50,03/12/2026,03/01/2027,500000,Đến hạn,,,,,');
  assert.equal(payoutCode(null), "—");
});

test("filterPayouts lọc theo loại, kể cả chưa phân loại", () => {
  const base = { status: "due" as const, amount: 1, due_date: null, job_id: null, referrer_id: null, hr_user_id: "p" };
  const rows = [{ ...base, beneficiary_kind: "hr" as const }, { ...base, beneficiary_kind: null }];
  const f = { statuses: [], beneficiaryKey: null, jobId: null, month: null };
  assert.equal(filterPayouts(rows, { ...f, kind: "hr" }).rows.length, 1);
  assert.equal(filterPayouts(rows, { ...f, kind: "none" }).rows[0].beneficiary_kind, null);
  assert.equal(filterPayouts(rows, f).rows.length, 2);
});

// ── HR đề xuất, Sếp duyệt ──
const stepsAt = (today: string, left: string | null = null, taken: string[] = []) =>
  bonusSteps({ schedule: DEFAULT_HR_BONUS.schedule, start: "2026-12-03", left, today, taken: new Set(taken) });
const states = (x: ReturnType<typeof stepsAt>) => x.map((s) => s.state);

test("bonusSteps: chưa đủ ngày / đủ ngày / nghỉ trước hạn / đã có khoản", () => {
  assert.deepEqual(stepsAt("2026-12-17").map((s) => [s.key, s.due_date, s.state]), [["d15", "2026-12-18", "early"], ["d60", "2027-02-01", "early"]]);
  assert.deepEqual(states(stepsAt("2026-12-18")), ["due", "early"]);
  assert.deepEqual(states(stepsAt("2026-12-31", "2026-12-18")), ["due", "left"], "ca Hà My");
  assert.deepEqual(states(stepsAt("2026-12-31", "2026-12-17")), ["left", "left"]);
  assert.deepEqual(states(stepsAt("2027-02-01", null, ["d15"])), ["taken", "due"]);
});

test("proposeBlocked: nói rõ thiếu gì; đủ thì null", () => {
  const ok = { enabled: true, decision: null, hasOwner: true, app: accepted, hasReferralPayout: false, platformLeft: false, steps: stepsAt("2026-12-31") };
  assert.equal(proposeBlocked(ok), null);
  assert.equal(proposeBlocked({ ...ok, decision: "none" }), null, "đã chốt Không thưởng vẫn đề xuất lại được");
  assert.match(proposeBlocked({ ...ok, decision: "bonus" })!, /đã chốt/);
  assert.match(proposeBlocked({ ...ok, enabled: false })!, /tắt/);
  assert.match(proposeBlocked({ ...ok, hasOwner: false })!, /link/);
  assert.match(proposeBlocked({ ...ok, app: { ...accepted, offer_status: "pending" } })!, /Đã nhận/);
  assert.match(proposeBlocked({ ...ok, app: { ...accepted, work_type: "freelancer" } })!, /Freelancer/);
  assert.match(proposeBlocked({ ...ok, steps: null })!, /ngày đi làm/);
  assert.match(proposeBlocked({ ...ok, hasReferralPayout: true })!, /giới thiệu/);
  assert.match(proposeBlocked({ ...ok, platformLeft: true })!, /Ngày nghỉ việc/);
  assert.equal(proposeBlocked({ ...ok, steps: stepsAt("2026-12-10") }), "Chưa tới đợt nào. Đợt gần nhất: đủ 15 ngày, 18/12/2026");
  assert.match(proposeBlocked({ ...ok, steps: stepsAt("2026-12-31", "2026-12-10") })!, /nghỉ trước/);
  assert.match(proposeBlocked({ ...ok, steps: stepsAt("2027-03-01", null, ["d15", "d60"]) })!, /đã có khoản/);
});

test("checkProposalSteps: chỉ đợt đủ ngày; bỏ đợt đủ ngày thì phải ghi chú (ca Bảo Anh)", () => {
  const now = stepsAt("2026-12-31");
  assert.equal(checkProposalSteps(["d15"], now, ""), null);
  assert.match(checkProposalSteps(["d60"], now, "x")!, /01\/02\/2027/);
  assert.match(checkProposalSteps(["d15", "d60"], stepsAt("2027-03-01", "2027-01-10"), "")!, /nghỉ trước/);
  assert.match(checkProposalSteps(["m1"], now, "")!, /Lịch trả/);
  assert.match(checkProposalSteps(["d15"], stepsAt("2026-12-31", null, ["d15"]), "")!, /đã có khoản/);
  const late = stepsAt("2027-02-10");
  assert.match(checkProposalSteps(["d60"], late, "")!, /đủ 15 ngày/);
  assert.equal(checkProposalSteps(["d60"], late, "Đợt 1 đã trả ở TTD-0002"), null);
  assert.equal(checkProposalSteps(["d60"], late), null, "lúc duyệt không đòi ghi chú");
  assert.deepEqual(skippedSteps(["d60"], late).map((s) => s.key), ["d15"]);
  assert.deepEqual(skippedSteps(["d15"], now), [], "đợt chưa tới hạn không phải là bỏ qua");
});

test("stepsAmount: khớp số tiền lúc sinh khoản, kể cả số lẻ", () => {
  assert.equal(stepsAmount(junior, ["d15"]), 500_000);
  assert.equal(stepsAmount(junior, ["d15", "d60"]), 1_000_000);
  assert.equal(stepsAmount(junior, []), 0);
  const odd: CommissionRule = { ...junior, amount: { type: "fixed", vnd: 333_333 } };
  assert.deepEqual([stepsAmount(odd, ["d15"]), stepsAmount(odd, ["d60"])], plan({ rule: odd }).inserts.map((x) => x.amount));
});

test("parseProposal / parseProposalReview", () => {
  assert.deepEqual(parseProposal({ level: "intern", steps: ["d15", "d15"], note: " a " }), { level: "intern", steps: ["d15"], note: "a" });
  assert.deepEqual(parseProposal({ steps: ["m2"] }), { level: null, steps: ["m2"], note: "" });
  for (const v of [null, {}, { steps: [] }, { steps: ["x"] }, { steps: [1] }, { level: "ceo", steps: ["d15"] }, { steps: ["d15"], note: "a".repeat(501) }, { steps: ["d15"], note: 1 }]) {
    assert.ok("error" in parseProposal(v), JSON.stringify(v));
  }
  const id = "f9a86272-e43f-4900-b329-7ba6fc674ebb";
  assert.deepEqual(parseProposalReview({ action: "approve", proposal_id: id, level: "senior", amount: 5 }), { action: "approve", proposal_id: id, level: "senior", amount: 5 });
  assert.deepEqual(parseProposalReview({ action: "reject", proposal_id: id, reason: " chưa đủ " }), { action: "reject", proposal_id: id, reason: "chưa đủ" });
  for (const v of [{ action: "approve", proposal_id: id }, { action: "approve", proposal_id: "1", amount: 5 }, { action: "reject", proposal_id: id, reason: " " }, { action: "x", proposal_id: id }]) {
    assert.ok("error" in parseProposalReview(v), JSON.stringify(v));
  }
});

test("rowsToApprove: chỉ đợt trong đề xuất, đã tới hạn; ai sửa tiền xen giữa thì không duyệt khoản nào", () => {
  const row = { beneficiary_kind: "hr" as const, status: "upcoming" as const, amount: 500_000, due_date: "2026-12-18", milestone_months: 0, milestone_days: 15 };
  const second = { ...row, due_date: "2027-02-01", milestone_days: 60 };
  assert.deepEqual(rowsToApprove([row, second], ["d15"], "2026-12-31", 500_000), [row]);
  assert.deepEqual(rowsToApprove([{ ...row, amount: 5_000_000 }, second], ["d15"], "2026-12-31", 500_000), []);
  assert.deepEqual(rowsToApprove([{ ...row, amount: null }], ["d15"], "2026-12-31", 500_000), []);
  assert.deepEqual(rowsToApprove([row, second], ["d15", "d60"], "2026-12-31", 1_000_000), [], "đợt 2 chưa tới hạn");
  assert.deepEqual(rowsToApprove([{ ...row, status: "approved" as const }], ["d15"], "2026-12-31", 500_000), []);
  assert.deepEqual(rowsToApprove([{ ...row, beneficiary_kind: "internal" as const }], ["d15"], "2026-12-31", 500_000), []);
});
