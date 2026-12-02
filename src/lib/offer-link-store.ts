import "server-only";

/**
 * Đọc/ghi mã link ứng viên tự xác nhận/từ chối offer (bảng offer_links).
 * DB chỉ giữ SHA-256 của mã; mã thô chỉ trả cho người gọi để chèn vào mail. Hàm throw khi lỗi DB.
 */

import { getSupabaseAdmin } from "./supabase-admin";
import { hashOfferToken, isValidOfferToken, newOfferToken, type OfferLinkRow } from "./offer-link";

/** Tạo mã mới (chỉ chèn); trả mã thô. Mã cũ chỉ bị huỷ sau khi mail gửi xong: revokeOtherOfferLinks. */
export async function createOfferLink(appId: string, expiresOn: string): Promise<string> {
  const token = newOfferToken();
  const { error } = await getSupabaseAdmin()
    .from("offer_links")
    .insert({ token_hash: await hashOfferToken(token), application_id: appId, expires_on: expiresOn });
  if (error) throw new Error(error.message);
  return token;
}

/** Sau khi gửi thành công: huỷ mọi mã chưa dùng khác của hồ sơ (giữ mã vừa gửi). */
export async function revokeOtherOfferLinks(appId: string, keepHash: string): Promise<void> {
  const { error } = await getSupabaseAdmin()
    .from("offer_links")
    .update({ revoked_at: new Date().toISOString() })
    .eq("application_id", appId)
    .neq("token_hash", keepHash)
    .is("used_at", null)
    .is("revoked_at", null);
  if (error) throw new Error(error.message);
}

export async function findOfferLink(
  token: string,
): Promise<(OfferLinkRow & { token_hash: string; application_id: string }) | null> {
  if (!isValidOfferToken(token)) return null;
  const { data, error } = await getSupabaseAdmin()
    .from("offer_links")
    .select("token_hash, application_id, expires_on, revoked_at, used_at, choice")
    .eq("token_hash", await hashOfferToken(token))
    .maybeSingle();
  if (error) throw new Error(error.message);
  return (data as (OfferLinkRow & { token_hash: string; application_id: string }) | null) ?? null;
}

/** Dùng khi gửi mail lỗi: mã chưa tới tay ứng viên. */
export async function revokeOfferLink(tokenHash: string): Promise<void> {
  const { error } = await getSupabaseAdmin()
    .from("offer_links")
    .update({ revoked_at: new Date().toISOString() })
    .eq("token_hash", tokenHash)
    .is("used_at", null);
  if (error) throw new Error(error.message);
}
