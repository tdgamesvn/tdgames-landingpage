// Hệ quả của việc đổi kết quả offer (dùng chung PATCH /api/hr/applications/[id] và link ứng viên tự trả lời).
// Hoa hồng giới thiệu: nhận offer → sinh khoản; offer không còn "Đã nhận" → huỷ khoản chưa trả.
// Lỗi chỉ ghi log — không làm hỏng việc đổi kết quả offer.
import { autoCancelIds, offerTransition } from "@/lib/referral-commission";
import { clearHrBonusDecision } from "@/lib/hr-bonus-store";
import { loadPayouts, setPayoutStatus, syncApplicationPayouts } from "@/lib/referral-store";

export async function applyOfferSideEffects(appId: string, oldStatus: string | null, newStatus: string | null): Promise<void> {
  try {
    const transition = offerTransition(oldStatus, newStatus);
    if (transition === "generate") {
      const r = await syncApplicationPayouts(appId, { replaceOpen: false });
      if (r.needsManual) console.error(`[referral] hồ sơ ${appId}: cần Sếp/Kế toán xử lý tay khoản hoa hồng đã duyệt/đã trả`);
    } else if (transition === "cancel") {
      const ids = autoCancelIds(await loadPayouts(appId));
      await setPayoutStatus(ids, "cancelled", "Offer không còn ở Đã nhận");
      // Nhận lại offer thì Sếp chốt lại, không tự sinh lại thưởng HR.
      await clearHrBonusDecision(appId, "Offer không còn ở Đã nhận", "Hệ thống");
    }
  } catch (e) {
    console.error("[referral] không cập nhật được khoản hoa hồng", appId, e);
  }
}
