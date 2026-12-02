// node --test src/lib/offer-link.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";

import {
  OFFER_LINK_PLACEHOLDER,
  hashOfferToken,
  injectOfferLink,
  isValidOfferToken,
  newOfferToken,
  offerLinkState,
  offerLinkUrl,
  type OfferLinkRow,
} from "./offer-link.ts";

test("newOfferToken: base64url 32 byte, mỗi lần khác nhau", () => {
  const a = newOfferToken();
  const b = newOfferToken();
  assert.match(a, /^[A-Za-z0-9_-]{40,64}$/);
  assert.ok(!a.includes("="));
  assert.notEqual(a, b);
  assert.ok(isValidOfferToken(a));
});

test("hashOfferToken: SHA-256 hex ổn định", async () => {
  const h = await hashOfferToken("abc");
  assert.match(h, /^[0-9a-f]{64}$/);
  assert.equal(h, await hashOfferToken("abc"));
  assert.equal(h, "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
});

test("isValidOfferToken", () => {
  assert.equal(isValidOfferToken("abc"), false);
  assert.equal(isValidOfferToken("a".repeat(43)), true);
  assert.equal(isValidOfferToken("a".repeat(39)), false);
  assert.equal(isValidOfferToken("a".repeat(65)), false);
  assert.equal(isValidOfferToken("a".repeat(42) + "="), false);
});

test("offerLinkUrl + injectOfferLink", () => {
  assert.equal(offerLinkUrl("xyz"), "https://tdgamestudio.com/offer/xyz");
  assert.equal(OFFER_LINK_PLACEHOLDER, "https://tdgamestudio.com/offer/…");
  const r = injectOfferLink(`A ${OFFER_LINK_PLACEHOLDER} B ${OFFER_LINK_PLACEHOLDER}`, "tok");
  assert.deepEqual(r, { text: "A https://tdgamestudio.com/offer/tok B https://tdgamestudio.com/offer/tok", injected: true });
  assert.deepEqual(injectOfferLink("không có link", "tok"), { text: "không có link", injected: false });
});

test("offerLinkState", () => {
  const base: OfferLinkRow = { expires_on: "2026-12-02", revoked_at: null, used_at: null, choice: null };
  assert.equal(offerLinkState(base, "pending", "2026-12-02", "offer"), "open");
  assert.equal(offerLinkState(base, "pending", "2026-12-03", "offer"), "closed");
  assert.equal(offerLinkState({ ...base, used_at: "2026-12-01T00:00:00Z", choice: "accepted" }, "accepted", "2026-12-09", "offer"), "answered");
  assert.equal(offerLinkState(base, "accepted", "2026-12-01", "offer"), "closed");
  assert.equal(offerLinkState(base, null, "2026-12-01", "offer"), "closed");
  assert.equal(offerLinkState({ ...base, revoked_at: "2026-12-01T00:00:00Z" }, "pending", "2026-12-01", "offer"), "closed");
  // I2: hồ sơ ra khỏi cột Offer → đóng; đã trả lời thì vẫn answered.
  assert.equal(offerLinkState(base, "pending", "2026-12-01", "rejected"), "closed");
  assert.equal(offerLinkState(base, "pending", "2026-12-01", null), "closed");
  assert.equal(offerLinkState({ ...base, used_at: "2026-12-01T00:00:00Z", choice: "declined" }, "declined", "2026-12-01", "rejected"), "answered");
});

import { maskOfferLinks } from "./offer-link.ts";

test("maskOfferLinks: che mã trong link thật, giữ chỗ giữ link", () => {
  const t = newOfferToken();
  const masked = maskOfferLinks(`Tại: ${offerLinkUrl(t)} và ${OFFER_LINK_PLACEHOLDER}`);
  assert.ok(!masked.includes(t));
  assert.equal(masked, `Tại: https://tdgamestudio.com/offer/•••••• và ${OFFER_LINK_PLACEHOLDER}`);
});

test("OFFER_LINK_FALLBACK_TEXT là câu thường, không chứa link", async () => {
  const { OFFER_LINK_FALLBACK_TEXT } = await import("./offer-link.ts");
  assert.equal(OFFER_LINK_FALLBACK_TEXT, "(liên hệ HR để xác nhận)");
});
