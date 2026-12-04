// node --test src/lib/chat-lead-ack.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";

import {
  CHAT_ACK_AFTER_MIN,
  CHAT_ACK_MAX_PER_RUN,
  CHAT_ACK_SYSTEM_PROMPT,
  buildChatAckUserMessage,
  chatLeadMessage,
  guardChatAckDraft,
  pickChatAcks,
  type ChatAckThread,
} from "./chat-lead-ack.ts";

const NOW = new Date("2026-12-04T03:00:00Z");
const ago = (min: number) => new Date(NOW.getTime() - min * 60_000).toISOString();
const t = (over: Partial<ChatAckThread> = {}): ChatAckThread => ({
  id: "t1",
  audience: "client",
  status: "open",
  needs_human: true,
  merged_into: null,
  email: "jovin@x.co",
  lead_id: null,
  lead_ack_status: null,
  last_message_at: ago(40),
  ...over,
});

test("hằng số: chờ 30 phút, tối đa 3 luồng / lần chạy", () => {
  assert.equal(CHAT_ACK_AFTER_MIN, 30);
  assert.equal(CHAT_ACK_MAX_PER_RUN, 3);
});

test("pickChatAcks: chỉ khách, đang chờ người ≥30 phút, có email, chưa có lead, chưa xử lý", () => {
  const r = pickChatAcks(
    [
      t({ id: "ok" }),
      t({ id: "cand", audience: "candidate" }),
      t({ id: "fresh", last_message_at: ago(10) }),
      t({ id: "noemail", email: null }),
      t({ id: "lead", lead_id: "L1" }),
      t({ id: "done", lead_ack_status: "sent" }),
      t({ id: "old", lead_ack_status: "old" }),
      t({ id: "answered", status: "answered", needs_human: false }),
      t({ id: "merged", merged_into: "ok" }),
    ],
    NOW,
  );
  assert.deepEqual(r.map((x) => x.id), ["ok"]);
});

test("pickChatAcks: cũ nhất trước, tối đa 3", () => {
  const r = pickChatAcks([1, 2, 3, 4, 5].map((i) => t({ id: `t${i}`, last_message_at: ago(30 + i) })), NOW);
  assert.deepEqual(r.map((x) => x.id), ["t5", "t4", "t3"]);
});

const MSGS = [
  { sender: "visitor", kind: "text", body: "Hey are you available ?" },
  { sender: "visitor", kind: "text", body: "i need a constant vendor for Character Animations and graphics :)" },
  { sender: "system", kind: "contact_form", body: "Jovin · jovin@x.co" },
  { sender: "ai", kind: "text", body: "Yes, we're open for new projects." },
  { sender: "visitor", kind: "quick_reply", body: "💰 How much does it cost?" },
  { sender: "system", kind: "canned_answer", body: "Typical projects start from around USD 1,000." },
  { sender: "visitor", kind: "text", body: "I'd like to talk to a person." },
];

test("buildChatAckUserMessage: JSON tên + hội thoại (khách / studio), bỏ dòng form liên hệ", () => {
  const j = JSON.parse(buildChatAckUserMessage("Jovin", MSGS));
  assert.equal(j.name, "Jovin");
  assert.deepEqual(j.conversation[0], { from: "visitor", text: "Hey are you available ?" });
  assert.deepEqual(j.conversation[2], { from: "studio", text: "Yes, we're open for new projects." });
  assert.ok(!JSON.stringify(j).includes("jovin@x.co"));
  assert.equal(j.conversation.length, 6);
});

test("buildChatAckUserMessage: hội thoại dài → giữ phần cuối, tổng ≤ ~4000 ký tự", () => {
  const long = Array.from({ length: 50 }, (_, i) => ({ sender: "visitor", kind: "text", body: `msg ${i} ` + "x".repeat(200) }));
  const s = buildChatAckUserMessage("A", long);
  assert.ok(s.length < 4600);
  assert.match(s, /msg 49/);
  assert.doesNotMatch(s, /"msg 0 /);
});

test("chatLeadMessage: chỉ lời khách, mỗi dòng 1 tin, ≤2000 ký tự", () => {
  const m = chatLeadMessage(MSGS);
  assert.equal(m.split("\n").length, 4);
  assert.match(m, /constant vendor/);
  assert.doesNotMatch(m, /USD 1,000/);
});

test("guardChatAckDraft: AI báo bỏ qua (người xin việc / spam) → skip kèm lý do", () => {
  assert.deepEqual(guardChatAckDraft('{"skip": true, "reason": "job seeker"}'), { skip: "job seeker" });
  assert.deepEqual(guardChatAckDraft('{"skip": true}'), { skip: "không phải khách" });
});

test("guardChatAckDraft: nháp hợp lệ đi qua cùng kiểm tra như mail form (không giá, không link)", () => {
  const body =
    "Hi Jovin,\n\nThanks for chatting with us about ongoing character animation and graphics work. To prepare a proposal, could you share:\n- A few style references\n- Rough monthly volume\n\nWe'll get back to you within 1 business day.\n\nTalk soon,";
  const ok = guardChatAckDraft(JSON.stringify({ lang: "en", subject: "Your character animation request", body }));
  assert.ok("draft" in ok);
  const bad = guardChatAckDraft(JSON.stringify({ lang: "en", subject: "Quote", body: body + "\nPrices start at $500." }));
  assert.ok("reject" in bad);
});

test("CHAT_ACK_SYSTEM_PROMPT: nói rõ nguồn là chat, cho phép skip, cấm giá", () => {
  assert.match(CHAT_ACK_SYSTEM_PROMPT, /website chat/i);
  assert.match(CHAT_ACK_SYSTEM_PROMPT, /"skip"/);
  assert.match(CHAT_ACK_SYSTEM_PROMPT, /NEVER mention prices/);
});
