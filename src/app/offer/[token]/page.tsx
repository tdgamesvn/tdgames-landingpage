import type { Metadata } from "next";
import OfferPageClient from "./_client";

export const dynamic = "force-dynamic";

// Trang riêng cho từng ứng viên — không cho index. Dữ liệu chỉ tải ở client (GET /api/offer/[token]),
// nên bot xem trước link (không chạy JS) không chạm tới dữ liệu.
export const metadata: Metadata = {
  title: "Thư mời nhận việc — TD Games",
  robots: { index: false, follow: false },
  // Không gửi URL (có mã) sang trang khác qua Referer.
  referrer: "no-referrer",
};

export default async function OfferPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return <OfferPageClient token={token} />;
}
