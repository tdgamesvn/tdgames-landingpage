// Cấp bậc ứng viên lúc nhận việc — dùng chung cho thưởng HR (hr-bonus.ts) và hoa hồng giới thiệu nội bộ (referral-commission.ts).

export const HR_BONUS_LEVELS = ["intern", "junior_mid", "senior"] as const;
export type HrBonusLevel = (typeof HR_BONUS_LEVELS)[number];
export const HR_LEVEL_LABEL: Record<HrBonusLevel, string> = {
  intern: "Intern",
  junior_mid: "Junior / Mid",
  senior: "Senior / Lead / Manager",
};
export const isHrBonusLevel = (v: unknown): v is HrBonusLevel => (HR_BONUS_LEVELS as readonly unknown[]).includes(v);
