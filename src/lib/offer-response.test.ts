// node --test src/lib/offer-response.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";

import {
  MAX_REASON_CHARS,
  buildOfferView,
  buildResponseComment,
  escapeDiscordText,
  offerContactText,
  parseChoiceBody,
  vnTimeStamp,
} from "./offer-response.ts";

// 2026-12-02 01:05 UTC = 08:05 giờ VN cùng ngày.
const AT = new Date("2026-12-02T01:05:00Z");

test("vnTimeStamp: giờ VN, HH:MM dd/mm/yyyy, qua ngày khi UTC 17h+", () => {
  assert.equal(vnTimeStamp(AT), "08:05 02/12/2026");
  assert.equal(vnTimeStamp(new Date("2026-12-31T17:30:00Z")), "00:30 01/01/2027");
});

test("buildResponseComment: xác nhận nhận việc", () => {
  assert.equal(buildResponseComment("accepted", "", AT), "Ứng viên tự xác nhận nhận việc qua link lúc 08:05 02/12/2026");
  // Lý do bị bỏ qua khi nhận việc.
  assert.equal(buildResponseComment("accepted", "abc", AT), "Ứng viên tự xác nhận nhận việc qua link lúc 08:05 02/12/2026");
});

test("buildResponseComment: từ chối có / không ghi lý do", () => {
  assert.equal(
    buildResponseComment("declined", "Đã nhận việc nơi khác", AT),
    "Ứng viên từ chối offer qua link lúc 08:05 02/12/2026 — Lý do: Đã nhận việc nơi khác",
  );
  assert.equal(
    buildResponseComment("declined", "   ", AT),
    "Ứng viên từ chối offer qua link lúc 08:05 02/12/2026 — Lý do: (không ghi)",
  );
});

test("parseChoiceBody: choice hợp lệ, reason trim", () => {
  assert.deepEqual(parseChoiceBody({ choice: "accepted" }), { choice: "accepted", reason: "" });
  assert.deepEqual(parseChoiceBody({ choice: "declined", reason: "  bận  " }), { choice: "declined", reason: "bận" });
});

test("parseChoiceBody: choice sai / body sai → lỗi", () => {
  for (const b of [null, undefined, "accepted", [], {}, { choice: "pending" }, { choice: "ACCEPTED" }, { choice: 1 }]) {
    assert.ok("error" in parseChoiceBody(b), JSON.stringify(b));
  }
});

test("parseChoiceBody: reason không phải chuỗi → rỗng; cắt 1000 ký tự (theo code point)", () => {
  assert.deepEqual(parseChoiceBody({ choice: "declined", reason: 42 }), { choice: "declined", reason: "" });
  assert.equal(MAX_REASON_CHARS, 1000);
  const long = "ạ".repeat(1200);
  const r = parseChoiceBody({ choice: "declined", reason: long });
  assert.ok(!("error" in r));
  assert.equal(Array.from(r.reason).length, 1000);
  const emoji = "😀".repeat(1001);
  const r2 = parseChoiceBody({ choice: "declined", reason: emoji });
  assert.ok(!("error" in r2));
  assert.equal(Array.from(r2.reason).length, 1000);
});

const users = [
  { id: "a1", role: "accountant", display_name: "Kế Toán", email: "kt@tdgamestudio.com", phone: "0900000001", disabled: false, created_at: "2026-01-01" },
  { id: "h1", role: "hr", display_name: "Nhân Sự", email: "ns@tdgamestudio.com", phone: "0900000002", disabled: false, created_at: "2026-02-01" },
  { id: "b1", role: "boss", display_name: "Sếp", email: "boss@tdgamestudio.com", phone: null, disabled: false, created_at: "2026-01-01" },
];

test("offerContactText: chỉ tên + email công việc (không SĐT)", () => {
  assert.equal(offerContactText(users[1], users), "Nhân Sự · ns@tdgamestudio.com");
  // Sếp gửi → Kế toán đầu tiên.
  assert.equal(offerContactText(users[2], users), "Kế Toán · kt@tdgamestudio.com");
  assert.equal(offerContactText(null, users), "Kế Toán · kt@tdgamestudio.com");
  // Không có ai → Phòng Nhân sự.
  assert.equal(offerContactText(null, []), "Phòng Nhân sự · hiring@tdgamestudio.com");
});

test("buildOfferView: dùng thư mời trước, rơi về hồ sơ; không lộ lương/email/SĐT", () => {
  const link = { expires_on: "2026-12-05", revoked_at: null, used_at: null, choice: null };
  const v = buildOfferView({
    link,
    offerStatus: "pending",
    appStatus: "offer",
    todayVn: "2026-12-02",
    letter: { candidateName: "Nguyễn Văn A", jobTitle: "2D Artist", startDate: "2026-12-14", startTime: "08:45" },
    fullName: "Nguyen Van A",
    jobTitle: "Artist",
    contact: "Nhân Sự · ns@tdgamestudio.com",
  });
  assert.deepEqual(v, {
    state: "open",
    candidate_name: "Nguyễn Văn A",
    position: "2D Artist",
    start: "8:45, Thứ Hai 14/12/2026",
    confirm_by: "Thứ Bảy 05/12/2026",
    choice: null,
    answered_at: null,
    contact: "Nhân Sự · ns@tdgamestudio.com",
  });

  const v2 = buildOfferView({
    link: { ...link, used_at: "2026-12-03T02:00:00Z", choice: "declined" },
    offerStatus: "declined",
    appStatus: "offer",
    todayVn: "2026-12-03",
    letter: null,
    fullName: "Nguyen Van A",
    jobTitle: "Artist",
    contact: "x",
  });
  assert.equal(v2.state, "answered");
  assert.equal(v2.candidate_name, "Nguyen Van A");
  assert.equal(v2.position, "Artist");
  assert.equal(v2.start, "");
  assert.equal(v2.choice, "declined");
  assert.equal(v2.answered_at, "2026-12-03T02:00:00Z");
});

test("escapeDiscordText: gỡ markdown/link, xuống dòng → dấu cách", () => {
  assert.equal(escapeDiscordText("[bấm](http://x.y) **đậm** _nghiêng_"), "\\[bấm\\]\\(http://x.y\\) \\*\\*đậm\\*\\* \\_nghiêng\\_");
  assert.equal(escapeDiscordText("a\nb\r\n\nc"), "a b c");
  assert.equal(escapeDiscordText("# tiêu đề > trích `mã` ~~x~~ ||ẩn|| \\"), "\\# tiêu đề \\> trích \\`mã\\` \\~\\~x\\~\\~ \\|\\|ẩn\\|\\| \\\\");
  assert.equal(escapeDiscordText("Đã nhận việc nơi khác"), "Đã nhận việc nơi khác");
});
