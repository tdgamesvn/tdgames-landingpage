// node --test src/lib/analytics.test.ts
import { afterEach, test } from "node:test";
import assert from "node:assert/strict";

import { trackEvent } from "./analytics.ts";

type Call = unknown[];
const g = globalThis as unknown as { window?: { gtag?: (...a: unknown[]) => void } };

function installGtag(opts: { fireCallbacks: boolean }) {
  const calls: Call[] = [];
  g.window = {
    gtag: (...args: unknown[]) => {
      calls.push(args);
      const p = args[2] as { event_callback?: () => void } | undefined;
      if (opts.fireCallbacks && args[0] === "event" && p?.event_callback) {
        setTimeout(p.event_callback, 5);
      }
    },
  };
  return calls;
}

afterEach(() => {
  delete g.window;
  delete process.env.NEXT_PUBLIC_GOOGLE_ADS_LEAD_CONVERSION;
});

test("không có window/gtag → resolve ngay", async () => {
  await trackEvent("generate_lead");
  g.window = {};
  await trackEvent("generate_lead");
});

test("lead + Ads: bắn event GA, set user_data rồi conversion; resolve khi cả 2 callback về", async () => {
  process.env.NEXT_PUBLIC_GOOGLE_ADS_LEAD_CONVERSION = "AW-1/abc";
  const calls = installGtag({ fireCallbacks: true });
  const t0 = Date.now();
  await trackEvent("generate_lead", { service: "art" }, { email: "  Foo@Bar.com " });
  assert.ok(Date.now() - t0 < 1000, "không phải chờ timeout");

  assert.equal(calls.length, 3);
  assert.equal(calls[0][1], "generate_lead");
  assert.equal((calls[0][2] as { service: string }).service, "art");
  assert.deepEqual(calls[1], ["set", "user_data", { email: "foo@bar.com" }]);
  assert.equal(calls[2][1], "conversion");
  assert.equal((calls[2][2] as { send_to: string }).send_to, "AW-1/abc");
});

test("không có mã conversion Ads → chỉ bắn event GA", async () => {
  const calls = installGtag({ fireCallbacks: true });
  await trackEvent("generate_lead", {}, { email: "a@b.c" });
  assert.equal(calls.length, 1);
});

test("gtag.js bị chặn (callback không bao giờ gọi) → vẫn resolve sau timeout", async () => {
  process.env.NEXT_PUBLIC_GOOGLE_ADS_LEAD_CONVERSION = "AW-1/abc";
  installGtag({ fireCallbacks: false });
  const t0 = Date.now();
  await trackEvent("generate_lead");
  const waited = Date.now() - t0;
  assert.ok(waited >= 1400 && waited < 2500, `waited ${waited}ms`);
});
