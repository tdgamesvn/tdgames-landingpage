import "server-only";

import { getSupabaseAdmin } from "./supabase-admin";
import { applyStartDateChange, reapplyLeaveCancel, savePlacement } from "./referral-store";
import { isValidDate } from "./offer-letter";
import { platformDateChanges, type PlatformDateChanges, type PlatformStatus } from "./hr-platform-bridge";
import { platformBridge } from "./platform-bridge-client";

const CHUNK = 50; // giới hạn hiring_refs mỗi lần gọi của Platform
const BY = "Platform"; // tên người đổi trong lịch sử ngày

async function applyChanges(appId: string, oldLeft: string | null, c: PlatformDateChanges): Promise<void> {
  // Ngày nghỉ trước: bước áp lại huỷ mốc (trong applyStartDateChange) dùng ngày nghỉ mới.
  if (c.left_date !== undefined) {
    await savePlacement(appId, { left_date: c.left_date }, { at: new Date().toISOString(), by: BY, field: "left_date", old: oldLeft, new: c.left_date });
  }
  if (c.start_date) await applyStartDateChange(appId, c.start_date, BY, true);
  else if (c.left_date) await reapplyLeaveCancel(appId, true);
  // Ghi dấu sau cùng: bước trên lỗi thì lần sau làm lại.
  await savePlacement(appId, c.seen);
}

/**
 * Lấy ngày đi làm / ngày nghỉ sửa bên Platform về /hr (sếp chốt 30/12: Platform là chuẩn).
 * links: hồ sơ → mã nhân viên Platform, tối đa 50. Đợt hoa hồng đã duyệt / đã trả không bị tự đổi.
 * Platform lỗi → ok false; một hồ sơ ghi lỗi không chặn hồ sơ khác, chỉ tính vào `failed`.
 */
export async function pullPlatformDates(
  links: Map<string, string>,
  timeoutMs = 8_000,
): Promise<{ ok: true; items: PlatformStatus[]; changed: number; failed: number } | { ok: false; status: number }> {
  const ids = [...links.keys()];
  const db = getSupabaseAdmin();
  // Đọc /hr TRƯỚC khi hỏi Platform: ai sửa ngày ở /hr trong lúc chờ thì câu trả lời cũ không ghi đè lên.
  const [pl, offers] = await Promise.all([
    db.from("referral_placements").select("application_id, start_date, left_date, platform_start_date, platform_left_date").in("application_id", ids),
    db.from("offer_letters").select("application_id, start:data->>startDate").in("application_id", ids), // chỉ ngày, không đọc lương
  ]);
  if (pl.error) throw new Error(`pullPlatformDates.placements: ${pl.error.message}`);
  if (offers.error) throw new Error(`pullPlatformDates.offers: ${offers.error.message}`);
  const placements = new Map((pl.data ?? []).map((x) => [x.application_id as string, x]));
  const offerStart = new Map((offers.data ?? []).map((x) => [x.application_id as string, x.start as string | null]));

  const r = await platformBridge("hiring_status", { hiring_refs: ids }, timeoutMs);
  if (!r.ok) return { ok: false, status: r.status };
  const items: PlatformStatus[] = Array.isArray(r.data?.items) ? r.data.items : [];
  let changed = 0;
  let failed = 0;
  for (const s of items) {
    if (links.get(s.hiring_ref) !== s.employee_id) continue; // lời mời cũ đã huỷ của cùng hồ sơ
    const p = placements.get(s.hiring_ref);
    const fromOffer = offerStart.get(s.hiring_ref);
    const left = p?.left_date ?? null;
    const c = platformDateChanges(
      {
        start: p?.start_date ?? (fromOffer && isValidDate(fromOffer) ? fromOffer : null),
        left,
        platform_start: p?.platform_start_date ?? null,
        platform_left: p?.platform_left_date ?? null,
      },
      s,
    );
    if (!c) continue;
    try {
      await applyChanges(s.hiring_ref, left, c);
      if (c.start_date || c.left_date !== undefined) changed++;
    } catch (e) {
      failed++;
      console.error(`[platform-date-sync] ${s.hiring_ref}:`, e instanceof Error ? e.message : e);
    }
  }
  return { ok: true, items, changed, failed };
}

/** Mọi hồ sơ đã mời vào Platform (cron). Trả số hồ sơ được đổi ngày; Platform lỗi hoặc có hồ sơ ghi lỗi → throw. */
export async function pullAllPlatformDates(): Promise<number> {
  const { data, error } = await getSupabaseAdmin()
    .from("hr_onboarding")
    .select("application_id, platform_employee_id")
    .not("platform_employee_id", "is", null);
  if (error) throw new Error(`pullAllPlatformDates: ${error.message}`);
  const links = (data ?? []).map((d): [string, string] => [String(d.application_id), String(d.platform_employee_id)]);
  const parts = Array.from({ length: Math.ceil(links.length / CHUNK) }, (_, i) => new Map(links.slice(i * CHUNK, (i + 1) * CHUNK)));
  const results = await Promise.all(parts.map((m) => pullPlatformDates(m)));
  const bad = results.filter((r) => !r.ok || r.failed > 0).length;
  if (bad) throw new Error(`pullAllPlatformDates: ${bad}/${results.length} lô lỗi`);
  return results.reduce((n, r) => n + (r.ok ? r.changed : 0), 0);
}
