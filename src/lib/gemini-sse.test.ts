// node --test src/lib/gemini-sse.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";

import { geminiErrorMessage, geminiRetryDelayMs, textFromGeminiSse } from "./gemini-sse.ts";

const ev = (t: string) => `data: ${JSON.stringify({ candidates: [{ content: { parts: [{ text: t }] } }] })}\r\n\r\n`;

test("ghép text từ nhiều event SSE theo thứ tự", () => {
  assert.equal(textFromGeminiSse(ev("[00:01] Người phỏng vấn: Chào ") + ev("bạn.\n") + ev("[00:05] Ứng viên: Dạ")), "[00:01] Người phỏng vấn: Chào bạn.\n[00:05] Ứng viên: Dạ");
});

test("bỏ qua dòng rác, event không có text, [DONE]", () => {
  const raw = ": keep-alive\n\n" + ev("A") + `data: ${JSON.stringify({ usageMetadata: {} })}\n\n` + "data: [DONE]\n\n" + ev("B");
  assert.equal(textFromGeminiSse(raw), "AB");
});

test("lỗi trong stream → ném lỗi có message", () => {
  assert.throws(() => textFromGeminiSse(`data: ${JSON.stringify({ error: { code: 429, message: "quota" } })}\n\n`), /429.*quota/);
});

test("geminiRetryDelayMs: 429/500/503 thử lại tăng dần, lỗi khác hoặc hết lượt → null", () => {
  assert.equal(geminiRetryDelayMs(503, 1), 20_000);
  assert.equal(geminiRetryDelayMs(429, 2), 40_000);
  assert.equal(geminiRetryDelayMs(500, 3), 60_000);
  assert.equal(geminiRetryDelayMs(503, 4), null);
  assert.equal(geminiRetryDelayMs(400, 1), null);
  assert.equal(geminiRetryDelayMs(404, 1), null);
});

const gErr = (code: number, status: string, message: string) => JSON.stringify({ error: { code, status, message } });

test("geminiErrorMessage: kèm status + message của Google (ca 403 ngày 11/12 chỉ ghi 'lỗi 403')", () => {
  assert.equal(
    geminiErrorMessage("upload start", 403, gErr(403, "PERMISSION_DENIED", "Method doesn't allow unregistered callers.")),
    "Gemini upload start lỗi 403 PERMISSION_DENIED: Method doesn't allow unregistered callers.",
  );
});

test("geminiErrorMessage: hết credit prepay → câu dễ hiểu chỉ chỗ nạp", () => {
  const msg = geminiErrorMessage("upload start", 402, gErr(402, "RESOURCE_EXHAUSTED", "Your prepayment credits are depleted."));
  assert.match(msg, /hết tiền nạp/);
  assert.match(msg, /AI Studio/);
});

test("geminiErrorMessage: body không phải JSON → cắt 200 ký tự; rỗng → chỉ mã", () => {
  assert.equal(geminiErrorMessage("upload", 500, "<html>oops</html>"), "Gemini upload lỗi 500: <html>oops</html>");
  assert.equal(geminiErrorMessage("upload", 500, ""), "Gemini upload lỗi 500");
  assert.ok(geminiErrorMessage("upload", 500, "x".repeat(500)).length < 240);
});

test("geminiErrorMessage: không bao giờ lộ API key trong thông báo", () => {
  const msg = geminiErrorMessage("upload start", 400, gErr(400, "INVALID_ARGUMENT", "API key AIzaSyAbc_def-1234567890XYZ not valid"));
  assert.doesNotMatch(msg, /AIzaSy/);
});
