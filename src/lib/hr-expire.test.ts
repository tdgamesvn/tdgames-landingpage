// node --test src/lib/hr-expire.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";

import {
  AUTO_EXPIRE_KEY,
  EXPIRE_MAX,
  RESPONSE_WORKING_DAYS,
  UNREVIEWED_STATUS,
  classifyExpire,
  expireMailAction,
  expireSummary,
  expireTarget,
  isAutoExpireEnabled,
  responseDue,
  tomorrowSummary,
  type ExpireApp,
} from "./hr-expire.ts";

const app = (over: Partial<ExpireApp> = {}): ExpireApp => ({
  id: "a1",
  status: "new",
  work_type: "fulltime",
  created_at: "2026-11-27T03:00:00Z",
  ...over,
});
const ack = { kind: "application_received", created_at: "2026-11-27T03:01:00Z" };

test("hằng số", () => {
  assert.equal(RESPONSE_WORKING_DAYS, 5);
  assert.equal(UNREVIEWED_STATUS, "unreviewed_expired");
  assert.equal(AUTO_EXPIRE_KEY, "hr_auto_expire");
  assert.equal(EXPIRE_MAX, 15);
});

test("responseDue: nộp T6 27/11 → T6 04/12; T7 28/11 → T6 04/12; 01:00 VN 27/11 tính theo giờ VN", () => {
  assert.equal(responseDue(app(), [ack]), "2026-12-04");
  assert.equal(responseDue(app({ created_at: "2026-11-28T03:00:00Z" }), []), "2026-12-04");
  assert.equal(responseDue(app({ created_at: "2026-11-26T18:00:00Z" }), []), "2026-12-04");
});

test("responseDue: on_hold gia hạn = ngày gửi + 5 ngày làm việc", () => {
  const a = app({ created_at: "2026-11-20T03:00:00Z" });
  assert.equal(responseDue(a, [{ kind: "on_hold", created_at: "2026-12-01T02:00:00Z" }]), "2026-12-08");
});

test("responseDue: HR đã gửi mail tay → null; chỉ mail tự động → vẫn tính; ngoài diện → null", () => {
  assert.equal(responseDue(app(), [ack, { kind: "interview_invite", created_at: "2026-11-30T03:00:00Z" }]), null);
  assert.equal(responseDue(app(), [{ kind: "duplicate_rejection", created_at: "2026-11-27T03:00:00Z" }]), "2026-12-04");
  assert.equal(responseDue(app({ status: "test" }), []), null);
  assert.equal(responseDue(app({ status: "talent_pool" }), []), null);
  assert.equal(responseDue(app({ work_type: "freelancer" }), []), null);
});

test("expireTarget: new → unreviewed_expired, reviewing → talent_pool, khác → null", () => {
  assert.equal(expireTarget("new"), "unreviewed_expired");
  assert.equal(expireTarget("reviewing"), "talent_pool");
  assert.equal(expireTarget("interview"), null);
});

test("classifyExpire: đến hạn / mai đến hạn / chưa", () => {
  assert.deepEqual(classifyExpire(app(), [ack], "2026-12-04"), { state: "due", due: "2026-12-04", target: "unreviewed_expired" });
  assert.deepEqual(classifyExpire(app({ status: "reviewing" }), [], "2026-12-07"), {
    state: "due",
    due: "2026-12-04",
    target: "talent_pool",
  });
  assert.deepEqual(classifyExpire(app(), [], "2026-12-03"), { state: "tomorrow", due: "2026-12-04", target: "unreviewed_expired" });
  assert.equal(classifyExpire(app(), [], "2026-12-02"), null);
  // T6 04/12, hạn T2 07/12 → "mai" (ngày làm việc kế tiếp)
  assert.equal(classifyExpire(app({ created_at: "2026-11-30T03:00:00Z" }), [], "2026-12-04")?.state, "tomorrow");
  assert.equal(classifyExpire(app({ status: "offer" }), [], "2026-12-10"), null);
});

test("isAutoExpireEnabled: chỉ 'off' là tắt", () => {
  assert.equal(isAutoExpireEnabled(undefined), true);
  assert.equal(isAutoExpireEnabled(null), true);
  assert.equal(isAutoExpireEnabled("on"), true);
  assert.equal(isAutoExpireEnabled("off"), false);
});

test("expireMailAction", () => {
  assert.equal(expireMailAction({ email: "a@b.co", alreadyMailed: true }), "already_mailed");
  assert.equal(expireMailAction({ email: "x", alreadyMailed: false }), "no_email");
  assert.equal(expireMailAction({ email: null, alreadyMailed: false }), "no_email");
  assert.equal(expireMailAction({ email: "a@b.co", alreadyMailed: false }), "send");
});

test("expireSummary / tomorrowSummary", () => {
  const s = expireSummary({
    moved: [
      { name: "An", job: "2D Artist", target: "unreviewed_expired" },
      { name: "Bình", job: "PA", target: "talent_pool" },
    ],
    mailed: 2,
    failed: 1,
  });
  assert.match(s, /2 hồ sơ/);
  assert.match(s, /Chưa xem – hết hạn: 1/);
  assert.match(s, /Lưu hồ sơ: 1/);
  assert.match(s, /lỗi 1/);
  assert.match(s, /An → 2D Artist/);
  assert.equal(tomorrowSummary([]), "");
  assert.match(tomorrowSummary([{ name: "Chi", job: "PA", status: "reviewing" }]), /Mai tự đóng 1 hồ sơ[\s\S]*Chi → PA \(Reviewing\)/);
});

// ── Fix sau review cuối (2026-12-04) ──
test("responseDue: đã có response_expired, HR mở lại hồ sơ sau mail → null (không đóng lại lần 2)", () => {
  const mails = [ack, { kind: "response_expired", created_at: "2026-12-04T02:00:00Z" }];
  assert.equal(responseDue(app({ status: "reviewing", status_changed_at: "2026-12-05T03:00:00Z" }), mails), null);
});

test("responseDue: đã gửi response_expired nhưng chưa chuyển được cột (status không đổi sau mail) → vẫn đến hạn để thử chuyển lại", () => {
  const mails = [ack, { kind: "response_expired", created_at: "2026-12-04T02:00:00Z" }];
  assert.equal(responseDue(app({ status_changed_at: "2026-11-27T03:00:00Z" }), mails), "2026-12-04");
  assert.equal(responseDue(app({ status_changed_at: null }), mails), "2026-12-04");
});

test("EXPIRE_MAX nhỏ để 1 request không chạm timeout proxy (~100s)", () => {
  assert.ok(EXPIRE_MAX <= 15);
});
