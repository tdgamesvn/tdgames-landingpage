import "server-only";

import { effectiveStartDate } from "./referral-store";
import { loadOfferLetterRow } from "./offer-letter-store";
import { loadPlatformLink } from "./hr-onboarding-store";
import { probationEndFrom } from "./hr-platform-bridge";
import { platformBridge } from "./platform-bridge-client";

/**
 * Ngày đi làm đổi ở /hr (khối Onboard, khối Hoa hồng, thư mời) sau khi đã mời vào Platform → sửa start_date
 * (+ hết thử việc) bên Platform, để tin chào Discord 08:45 ngày đi làm đúng ngày (sếp chốt 02/12).
 * Chiều ngược lại (Platform → /hr): platform-date-sync.ts.
 * Không throw: lỗi chỉ trả câu cảnh báo — /hr vẫn hiện "Ngày bên Platform: …" (start_mismatch) để sửa tay.
 */
export async function syncPlatformStartDate(appId: string): Promise<string | null> {
  try {
    const link = await loadPlatformLink(appId);
    if (!link?.employee_id) return null;
    const start = await effectiveStartDate(appId);
    if (!start.date) {
      console.warn(`[platform-start-sync] ${appId}: ngày đi làm đã xoá ở /hr — Platform vẫn giữ ngày cũ`);
      return "Đã xoá ngày đi làm ở /hr nhưng Platform vẫn giữ ngày cũ — sửa tay trên Platform";
    }
    const offer = await loadOfferLetterRow(appId).catch(() => null);
    const probationEnd = probationEndFrom(start.date, offer?.data.probationNote ?? "", "");
    const r = await platformBridge("hiring_update_start", { hiring_ref: appId, start_date: start.date, probation_end: probationEnd }, 8_000);
    if (r.ok) return null;
    console.error(`[platform-start-sync] ${appId}: ${r.status}`);
    return "Chưa cập nhật được ngày đi làm sang Platform — sửa tay trên Platform";
  } catch (e) {
    console.error(`[platform-start-sync] ${appId}:`, e instanceof Error ? e.message : e);
    return "Chưa cập nhật được ngày đi làm sang Platform — sửa tay trên Platform";
  }
}
