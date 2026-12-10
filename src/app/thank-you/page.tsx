import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";

import { AccentHighlight } from "@/components/accent-highlight";
import SiteFooter from "@/components/site-footer";
import SiteHeader from "@/components/site-header";

// Trang đích sau khi gửi form báo giá (ContactShowcaseSection → window.location.assign).
// URL riêng để Google Ads/GA4 đặt chuyển đổi theo URL. Không index, không đưa vào sitemap.
export const metadata: Metadata = {
  title: "Request received",
  description: "Thanks for contacting TD Games — our team will reply within 24 hours.",
  robots: { index: false, follow: true },
};

const BG_SRC = "https://cdn.tdgamestudio.com/landing/images/bgcontact.png";

const NEXT_STEPS = [
  {
    title: "We review your brief",
    body: "A producer reads your request and matches it with the right art, animation, or VFX team.",
  },
  {
    title: "You hear back within 24 hours",
    body: "Expect a reply with follow-up questions or a scoped quote. Check your spam folder if you don't see it.",
  },
  {
    title: "Start with a paid trial batch",
    body: "Most clients begin small to calibrate style and pipeline. Need an NDA first? We sign it the same day.",
  },
];

export default function ThankYouPage() {
  return (
    <>
      <SiteHeader />
      <main className="bg-[#050508] pt-[76px] md:pt-[84px]">
        <section className="relative flex min-h-[calc(100svh-4.75rem)] flex-col overflow-hidden border-t border-[#ff8c3a]/15 bg-black text-white md:min-h-[calc(100svh-5rem)]">
          <div className="pointer-events-none absolute inset-0" aria-hidden>
            <Image src={BG_SRC} alt="" fill className="object-cover object-left" sizes="100vw" />
          </div>

          <div
            className="relative z-10 mx-auto flex w-full flex-1 flex-col justify-center py-14 md:py-16"
            style={{ width: "var(--layout-width, 75%)" }}
          >
            <div className="w-full max-w-3xl lg:max-w-[46rem] xl:max-w-[52rem]">
              <div className="mb-7 flex items-center gap-4 md:mb-8">
                <span className="text-base font-black italic tracking-tighter text-[#ffb04a] md:text-lg">
                  {"// ✓"}
                </span>
                <div className="h-px w-12 shrink-0 bg-linear-to-r from-[#ff8c3a]/55 to-white/12 md:w-14" />
                <span className="text-xs font-bold uppercase tracking-[0.32em] text-[#ffcc8e]/85 md:text-sm">
                  Request received
                </span>
              </div>

              <h1
                className="text-4xl font-black uppercase leading-[1.06] tracking-tight text-white drop-shadow-[0_2px_12px_rgba(0,0,0,0.85)] sm:text-5xl md:text-[2.75rem] lg:text-6xl lg:leading-[1.05] xl:text-[3.35rem]"
                style={{ fontFamily: "var(--font-rajdhani)" }}
              >
                Thank you! <AccentHighlight>We&apos;ve got your request.</AccentHighlight>
              </h1>
              <p
                className="mt-5 max-w-2xl text-base leading-relaxed text-white/80 drop-shadow-[0_1px_8px_rgba(0,0,0,0.8)] md:mt-6 md:text-lg lg:text-xl"
                style={{ fontFamily: "var(--font-geist-sans), sans-serif" }}
              >
                Your message was submitted successfully. Our team will get back to you within 24
                hours.
              </p>

              <ol className="mt-9 grid gap-4 md:mt-10 md:grid-cols-3">
                {NEXT_STEPS.map((step, i) => (
                  <li
                    key={step.title}
                    className="rounded-xl border border-white/14 bg-[#12131c]/90 p-5 backdrop-blur-sm"
                  >
                    <span className="text-sm font-black italic tracking-tighter text-[#ffb04a]">
                      {`0${i + 1}`}
                    </span>
                    <h2
                      className="mt-2 text-lg font-black uppercase leading-tight tracking-wide text-white"
                      style={{ fontFamily: "var(--font-rajdhani)" }}
                    >
                      {step.title}
                    </h2>
                    <p
                      className="mt-2 text-sm leading-relaxed text-white/70"
                      style={{ fontFamily: "var(--font-nunito-sans), sans-serif" }}
                    >
                      {step.body}
                    </p>
                  </li>
                ))}
              </ol>

              <div
                className="mt-9 flex flex-col gap-4 sm:flex-row md:mt-10"
                style={{ fontFamily: "var(--font-nunito-sans), sans-serif" }}
              >
                <Link
                  href="/portfolio"
                  className="flex items-center justify-center rounded-xl bg-[#f59e0b] px-7 py-4 text-base font-black uppercase tracking-[0.12em] text-black shadow-[0_0_28px_rgba(245,158,11,0.35)] transition-[box-shadow,background-color] hover:bg-[#fbbf24] hover:shadow-[0_0_36px_rgba(251,191,36,0.45)]"
                >
                  View our portfolio
                </Link>
                <Link
                  href="/"
                  className="flex items-center justify-center rounded-xl border border-white/20 bg-black/40 px-7 py-4 text-base font-black uppercase tracking-[0.12em] text-white transition-colors hover:border-[#ff8c3a]/60 hover:text-[#ffcc8e]"
                >
                  Back to home
                </Link>
              </div>
            </div>
          </div>
        </section>
        <SiteFooter />
      </main>
    </>
  );
}
