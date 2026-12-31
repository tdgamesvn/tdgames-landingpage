import "server-only";

// Đọc / ghi bảng hr_bonus_proposals. Điều kiện nghiệp vụ nằm ở hr-bonus-review.ts và hr-bonus-store.ts.

import { getSupabaseAdmin } from "./supabase-admin";
import type { HrBonusLevel, ProposalInput } from "./hr-bonus";

export type ProposalStatus = "pending" | "approved" | "rejected" | "withdrawn";
export type ProposalRow = {
  id: string;
  application_id: string;
  status: ProposalStatus;
  level: HrBonusLevel | null;
  steps: string[];
  note: string;
  proposed_by_id: string | null;
  proposed_by: string;
  created_at: string;
  decided_by: string | null;
  decided_at: string | null;
  reason: string;
};
const COLUMNS = "id, application_id, status, level, steps, note, proposed_by_id, proposed_by, created_at, decided_by, decided_at, reason";
const table = () => getSupabaseAdmin().from("hr_bonus_proposals");

export async function loadPendingProposal(appId: string): Promise<ProposalRow | null> {
  const { data, error } = await table().select(COLUMNS).eq("application_id", appId).eq("status", "pending").maybeSingle();
  if (error) throw new Error(`loadPendingProposal: ${error.message}`);
  return (data as ProposalRow | null) ?? null;
}

/** Đề xuất mới nhất của từng hồ sơ (bỏ qua đề xuất HR tự rút). appId = chỉ một hồ sơ. */
export async function loadLatestProposals(appId?: string): Promise<Map<string, ProposalRow>> {
  let q = table().select(COLUMNS).neq("status", "withdrawn").order("created_at", { ascending: true });
  if (appId) q = q.eq("application_id", appId);
  const { data, error } = await q;
  if (error) throw new Error(`loadLatestProposals: ${error.message}`);
  return new Map(((data ?? []) as ProposalRow[]).map((p) => [p.application_id, p])); // dòng sau (mới hơn) đè dòng trước
}

/** null = hồ sơ đang có đề xuất khác chờ duyệt (unique index chặn). */
export async function insertProposal(appId: string, p: ProposalInput, by: { id: string; name: string }): Promise<ProposalRow | null> {
  const { data, error } = await table()
    .insert({ application_id: appId, level: p.level, steps: p.steps, note: p.note, proposed_by_id: by.id, proposed_by: by.name })
    .select(COLUMNS)
    .single();
  if (error?.code === "23505") return null;
  if (error) throw new Error(`insertProposal: ${error.message}`);
  return data as ProposalRow;
}

/** Đóng đề xuất đang chờ bằng MỘT lệnh có điều kiện: hai người cùng xử lý thì chỉ một người được. null = không còn chờ. */
export async function closeProposal(
  where: { id: string } | { application_id: string },
  status: Exclude<ProposalStatus, "pending">,
  by: string,
  reason = "",
): Promise<ProposalRow | null> {
  const { data, error } = await table()
    .update({ status, decided_by: by, decided_at: new Date().toISOString(), reason })
    .match(where)
    .eq("status", "pending")
    .select(COLUMNS)
    .maybeSingle();
  if (error) throw new Error(`closeProposal: ${error.message}`);
  return (data as ProposalRow | null) ?? null;
}

/** Duyệt không thành → trả đề xuất về chờ duyệt. */
export async function reopenProposal(id: string): Promise<void> {
  const { error } = await table().update({ status: "pending", decided_by: null, decided_at: null, reason: "" }).eq("id", id).eq("status", "approved");
  if (error) throw new Error(`reopenProposal: ${error.message}`);
}
