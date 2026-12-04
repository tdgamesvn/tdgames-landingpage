// node --test src/lib/chat-remind.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";

import {
  CHAT_REMIND_AFTER_MIN,
  CHAT_REMIND_GAP_MIN,
  chatNeedMessage,
  chatRemindMessage,
  pickChatReminders,
  waitLabel,
  type RemindThread,
} from "./chat-remind.ts";

// 10:00 giờ VN ngày 04/12/2026 (trong giờ trực 8:00–22:00).
const NOW = new Date("2026-12-04T03:00:00Z");
const ago = (min: number) => new Date(NOW.getTime() - min * 60_000).toISOString();
const t = (over: Partial<RemindThread> = {}): RemindThread => ({
  id: "11111111-2222-3333-4444-555555555555",
  audience: "client",
  status: "open",
  needs_human: true,
  merged_into: null,
  last_message_at: ago(60),
  last_remind_at: null,
  name: "Jovin",
  email: "j@x.co",
  country: "US",
  last_preview: "I'd like to talk to a person.",
  ...over,
});

test("hằng số: nhắc sau 30 phút chờ, lặp lại mỗi 2 giờ", () => {
  assert.equal(CHAT_REMIND_AFTER_MIN, 30);
  assert.equal(CHAT_REMIND_GAP_MIN, 120);
});

test("pickChatReminders: chỉ luồng mở + cần người + chưa gộp + chờ ≥30 phút", () => {
  const r = pickChatReminders(
    [
      t({ id: "a" }),
      t({ id: "b", last_message_at: ago(10) }), // mới 10 phút
      t({ id: "c", needs_human: false }),
      t({ id: "d", status: "answered" }),
      t({ id: "e", status: "closed" }),
      t({ id: "f", merged_into: "a" }),
    ],
    NOW,
  );
  assert.deepEqual(r.client.map((x) => x.id), ["a"]);
  assert.deepEqual(r.candidate, []);
});

test("pickChatReminders: đã nhắc <2 giờ → không nhắc; ≥2 giờ → nhắc lại; có luồng mới chưa nhắc → nhắc cả nhóm", () => {
  assert.deepEqual(pickChatReminders([t({ last_remind_at: ago(60) })], NOW).client, []);
  assert.equal(pickChatReminders([t({ last_remind_at: ago(120) })], NOW).client.length, 1);
  const r = pickChatReminders([t({ id: "old", last_remind_at: ago(30), last_message_at: ago(600) }), t({ id: "new" })], NOW);
  assert.deepEqual(r.client.map((x) => x.id), ["old", "new"], "cũ nhất trước");
});

test("pickChatReminders: ngoài giờ trực (đêm) → không nhắc; sáng 8:00 → nhắc luồng nhắn đêm", () => {
  const night = new Date("2026-12-03T21:50:00Z"); // 04:50 VN
  assert.deepEqual(pickChatReminders([t({ last_message_at: "2026-12-03T20:00:00Z" })], night).client, []);
  const morning = new Date("2026-12-04T01:00:00Z"); // 08:00 VN
  assert.equal(pickChatReminders([t({ last_message_at: "2026-12-03T21:50:00Z" })], morning).client.length, 1);
});

test("pickChatReminders: tách khách / ứng viên", () => {
  const r = pickChatReminders([t({ id: "k" }), t({ id: "u", audience: "candidate" })], NOW);
  assert.deepEqual(r.client.map((x) => x.id), ["k"]);
  assert.deepEqual(r.candidate.map((x) => x.id), ["u"]);
});

test("waitLabel: phút / giờ / ngày", () => {
  assert.equal(waitLabel(ago(35), NOW), "35 phút");
  assert.equal(waitLabel(ago(185), NOW), "3 giờ");
  assert.equal(waitLabel(ago(8 * 1440 + 30), NOW), "8 ngày");
});

test("chatRemindMessage: tiêu đề số luồng, từng dòng có tên, thời gian chờ, link mở luồng; tối đa 10 dòng", () => {
  const m = chatRemindMessage("client", [t({ last_message_at: ago(8 * 1440) })], NOW, "https://tdgamestudio.com");
  assert.match(m, /1 khách đang chờ người trả lời chat/);
  assert.match(m, /Jovin/);
  assert.match(m, /chờ 8 ngày/);
  assert.match(m, /I'd like to talk to a person\./);
  assert.ok(m.includes("https://tdgamestudio.com/hr?view=chat&thread=11111111-2222-3333-4444-555555555555"));
  const many = Array.from({ length: 13 }, (_, i) => t({ id: `id-${i}` }));
  const mm = chatRemindMessage("candidate", many, NOW, "https://x.co");
  assert.match(mm, /13 ứng viên đang chờ/);
  assert.match(mm, /… và 3 luồng khác/);
  assert.ok(mm.length < 1900);
});

test("chatRemindMessage / chatNeedMessage: không để tin khách tạo @mention hay link giả", () => {
  const evil = t({ name: "@everyone", last_preview: "[click](https://evil.example) @here " + "x".repeat(500) });
  for (const m of [chatRemindMessage("client", [evil], NOW, "https://x.co"), chatNeedMessage(evil, "https://x.co")]) {
    assert.doesNotMatch(m, /(^|[^`])@everyone/);
    assert.doesNotMatch(m, /\]\(https:\/\/evil/);
    assert.ok(m.length < 600);
  }
});

test("chatNeedMessage: báo ngay khi khách cần người", () => {
  const m = chatNeedMessage(t(), "https://tdgamestudio.com");
  assert.match(m, /Khách cần người trả lời chat/);
  assert.match(m, /Jovin/);
  assert.match(m, /🇺🇸/);
  assert.ok(m.includes("/hr?view=chat&thread="));
});
