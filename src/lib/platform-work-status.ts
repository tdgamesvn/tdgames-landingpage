import "server-only";

import { platformBridge } from "./platform-bridge-client";
import { workStatesFrom, type WorkState } from "./hr-bonus.ts";

const CHUNK = 50; // giới hạn hiring_refs mỗi lần gọi của Platform

/** Hỏi Platform ai còn làm / đã nghỉ (chỉ đọc). Không throw: Platform lỗi → "unknown" (cảnh báo, không chặn). */
export async function loadWorkStates(appIds: string[], timeoutMs = 6_000): Promise<Map<string, WorkState>> {
  const ids = [...new Set(appIds)];
  const chunks = Array.from({ length: Math.ceil(ids.length / CHUNK) }, (_, i) => ids.slice(i * CHUNK, (i + 1) * CHUNK));
  const parts = await Promise.all(
    chunks.map(async (part) => {
      const r = await platformBridge("hiring_status", { hiring_refs: part }, timeoutMs);
      return workStatesFrom(part, r.ok && Array.isArray(r.data?.items) ? r.data.items : null);
    }),
  );
  return new Map(parts.flatMap((m) => [...m]));
}
