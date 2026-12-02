// node --test src/lib/hr-onboard-reminder.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";

import { buildReminderVars, isOnboardReminderEnabled } from "./hr-onboard-reminder.ts";
import { buildDraft } from "./hr-email.ts";
import type { PlatformStatus } from "./hr-platform-bridge.ts";

const offer = {
  startTime: "08:45",
  location: "VP TD Games",
  documents: ["CCCD bản photo", " ", "Giấy khám sức khoẻ"],
  documentsNote: "Nộp trong tuần đầu",
  schedule: [
    { time: "8:45 – 9:00", task: "Ổn định vị trí" },
    { time: "", task: "" },
    { time: "13:00 – 17:00", task: "Làm việc" },
  ],
  workEmail: "ten@tdgamestudio.com",
};

test("buildReminderVars: thứ ngày, giờ bắt đầu, giấy tờ, lịch", () => {
  const v = buildReminderVars({ startDate: "2026-12-07", todayVn: "2026-12-04", offer, status: null, contact: "Ms. Thảo" });
  assert.equal(v.thuNgay, "Thứ Hai 07/12");
  assert.equal(v.start, "8:45, Thứ Hai 07/12/2026");
  assert.equal(v.location, "VP TD Games");
  assert.equal(v.documents, "CCCD bản photo, Giấy khám sức khoẻ. Nộp trong tuần đầu");
  assert.equal(v.schedule, "- 8:45 – 9:00 Ổn định vị trí\n- 13:00 – 17:00 Làm việc");
  assert.match(v.todo, /Hoàn tất các bước trong mail mời/);
  assert.match(v.todo, /ten@tdgamestudio\.com/);
  const tmr = buildReminderVars({ startDate: "2026-12-02", todayVn: "2026-12-01", offer, status: null, contact: "" });
  assert.equal(tmr.thuNgay, "ngày mai (Thứ Tư 02/12)");
});

test("buildReminderVars: không có thư mời / schedule / giấy tờ → không vỡ mẫu", () => {
  const v = buildReminderVars({ startDate: "2026-12-07", todayVn: "2026-12-04", offer: null, status: null, contact: "" });
  assert.equal(v.documents, "Không có");
  assert.equal(v.schedule, "");
  const v2 = buildReminderVars({
    startDate: "2026-12-07",
    todayVn: "2026-12-04",
    offer: { ...offer, documents: [], documentsNote: "", schedule: [] },
    status: null,
    contact: "X",
  });
  assert.equal(v2.documents, "Không có");
  assert.equal(v2.schedule, "");
  const d = buildDraft({ kind: "onboard_reminder", candidateName: "An", jobTitle: "Artist", reminder: v2 });
  assert.ok(!/[{}]/.test(d.subject + d.text));
  assert.doesNotMatch(d.text, /undefined|null/);
});

test("buildReminderVars: todo theo trạng thái Platform, không có link", () => {
  const status: PlatformStatus = {
    hiring_ref: "a",
    employee_id: "e",
    status: "active",
    onboarding_status: "invited",
    suggested_email: null,
    work_email: "an@tdgamestudio.com",
    start_date: "2026-12-07",
    steps: {
      invited_at: "2026-12-01T03:00:00Z",
      work_email_at: "2026-12-02T03:00:00Z",
      password_set_at: null,
      profile_done_at: null,
      rules_done_at: null,
      discord_at: null,
      accounting_done_at: null,
    },
  };
  const v = buildReminderVars({ startDate: "2026-12-07", todayVn: "2026-12-04", offer, status, contact: "" });
  assert.match(v.todo, /an@tdgamestudio\.com/);
  const d = buildDraft({ kind: "onboard_reminder", candidateName: "An", jobTitle: "Artist", reminder: v });
  assert.doesNotMatch(d.text, /#join|https?:\/\/(?!tdgamestudio\.com|clickup\.com\/)/);
});

test("isOnboardReminderEnabled: chỉ true mới bật", () => {
  assert.equal(isOnboardReminderEnabled(true), true);
  assert.equal(isOnboardReminderEnabled(false), false);
  assert.equal(isOnboardReminderEnabled(undefined), false);
  assert.equal(isOnboardReminderEnabled(null), false);
  assert.equal(isOnboardReminderEnabled("yes"), false);
  assert.equal(isOnboardReminderEnabled("true"), true);
  assert.equal(isOnboardReminderEnabled(" TRUE "), true);
  assert.equal(isOnboardReminderEnabled("false"), false);
  assert.equal(isOnboardReminderEnabled("off"), false);
  assert.equal(isOnboardReminderEnabled(""), false);
});
