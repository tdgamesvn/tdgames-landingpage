// Dựng biến cho mail nhắc lịch đi làm `onboard_reminder` (thuần, không I/O). Phần gửi nằm ở
// hr-onboard-reminder-send.ts (cần Supabase/Resend, không chạy được dưới `node --test`).
import { OFFICE_ADDRESS } from "./company-location.ts";
import { formatStartVi, type OfferLetterData } from "./offer-letter.ts";
import { subjectDayLabel, todoLines, type PlatformStatus } from "./hr-platform-bridge.ts";
import type { DraftInput } from "./hr-email-base.ts";

export const ONBOARD_REMINDER_KEY = "hr_onboard_reminder_enabled";

/** Công tắc riêng của mail nhắc (app_settings.value là TEXT, mặc định tắt): chỉ "true" (trim, không phân biệt hoa thường) hoặc boolean true mới bật. */
export function isOnboardReminderEnabled(value: unknown): boolean {
  if (value === true) return true;
  return typeof value === "string" && value.trim().toLowerCase() === "true";
}

type OfferPart = Pick<OfferLetterData, "startTime" | "location" | "documents" | "documentsNote" | "schedule" | "workEmail">;

/**
 * Các chuỗi đã định dạng cho `DraftInput.reminder`. Thư mời thiếu (`offer` null / trường trống) → chuỗi rỗng,
 * mẫu vẫn render được. `status` null = chưa biết trạng thái Platform. Không có link, token hay lương.
 */
export function buildReminderVars(input: {
  startDate: string;
  todayVn: string;
  offer: OfferPart | null;
  status: PlatformStatus | null;
  contact: string;
}): NonNullable<DraftInput["reminder"]> {
  const o = input.offer;
  const docs = (o?.documents ?? []).map((d) => d.trim()).filter(Boolean).join(", ");
  const note = (o?.documentsNote ?? "").trim();
  const documents = [docs, note].filter(Boolean).join(". ") || "Không có";
  const schedule = (o?.schedule ?? [])
    .map((x) => [x.time.trim(), x.task.trim()].filter(Boolean).join(" "))
    .filter(Boolean)
    .map((line) => `- ${line}`)
    .join("\n");
  return {
    thuNgay: subjectDayLabel(input.startDate, input.todayVn),
    start: formatStartVi(input.startDate, o?.startTime ?? ""),
    location: o?.location?.trim() || OFFICE_ADDRESS,
    todo: todoLines(input.status, o?.workEmail ?? ""),
    documents,
    schedule,
    contact: input.contact,
  };
}
