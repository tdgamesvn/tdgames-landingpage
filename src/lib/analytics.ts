// Gửi event lên GA4 / Google Ads. An toàn khi gtag chưa load (env chưa set, adblock).
type Gtag = (...args: unknown[]) => void;

// Chờ gtag báo đã gửi xong tối đa chừng này rồi thôi (gtag.js bị chặn → callback không bao giờ gọi).
const CALLBACK_TIMEOUT_MS = 1500;

/**
 * Promise resolve khi gtag gửi xong mọi hit của event (qua event_callback) hoặc hết CALLBACK_TIMEOUT_MS.
 * Cần await trước khi rời trang (vd chuyển sang /thank-you) để không mất conversion.
 */
export function trackEvent(
  name: string,
  params: Record<string, unknown> = {},
  userData?: { email?: string },
): Promise<void> {
  if (typeof window === "undefined") return Promise.resolve();
  const gtag = (window as unknown as { gtag?: Gtag }).gtag;
  if (!gtag) return Promise.resolve();

  // Google Ads conversion (vd "AW-123456789/AbCdEf") — chỉ bắn cho lead.
  const adsConversion = process.env.NEXT_PUBLIC_GOOGLE_ADS_LEAD_CONVERSION;
  const isAdsLead = name === "generate_lead" && Boolean(adsConversion);

  return new Promise((resolve) => {
    let pending = isAdsLead ? 2 : 1;
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve();
    };
    const timer = setTimeout(finish, CALLBACK_TIMEOUT_MS);
    const onSent = () => {
      pending -= 1;
      if (pending <= 0) finish();
    };

    gtag("event", name, { ...params, event_callback: onSent });

    if (isAdsLead) {
      // Enhanced conversions: email gửi dạng thô cho gtag, gtag tự chuẩn hoá + hash SHA-256 trong
      // trình duyệt trước khi gửi Google. Chỉ set ngay trước conversion của lead (đã ghi ở Privacy Policy).
      const email = userData?.email?.trim().toLowerCase();
      if (email) gtag("set", "user_data", { email });
      gtag("event", "conversion", { send_to: adsConversion, event_callback: onSent });
    }
  });
}
