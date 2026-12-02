import "server-only";

/**
 * Client HTTP gọi Edge Function `onboarding` của Platform (cầu nối tuyển dụng).
 * Env: PLATFORM_FN_URL, PLATFORM_HIRING_SECRET. Không log body (có thể chứa lương).
 */

export type PlatformAction = "hiring_departments" | "hiring_invite" | "hiring_status" | "hiring_cancel" | "hiring_update_start";

export type PlatformBridgeResult =
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  | { ok: true; data: any }
  | { ok: false; error: string; status: number };

export async function platformBridge(action: PlatformAction, body: object, timeoutMs = 15_000): Promise<PlatformBridgeResult> {
  const base = process.env.PLATFORM_FN_URL?.replace(/\/+$/, "");
  const secret = process.env.PLATFORM_HIRING_SECRET;
  if (!base || !secret) return { ok: false, error: "Chưa cấu hình kết nối Platform", status: 503 };
  try {
    const res = await fetch(`${base}/onboarding`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-hiring-secret": secret },
      body: JSON.stringify({ action, ...body }),
      signal: AbortSignal.timeout(timeoutMs),
    });
    const json = await res.json().catch(() => null);
    if (!res.ok) {
      const msg = json && typeof json.error === "string" ? json.error : "Platform trả lỗi";
      return { ok: false, error: msg, status: res.status };
    }
    return { ok: true, data: json };
  } catch {
    return { ok: false, error: "Không kết nối được Platform", status: 502 };
  }
}
