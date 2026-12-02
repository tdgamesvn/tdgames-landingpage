"use client";

import { useEffect, useRef, useState } from "react";
import { Nunito_Sans } from "next/font/google";

// Changa One / Rajdhani không có subset vietnamese → tiêu đề tiếng Việt dùng Nunito Sans đậm
// (như /careers/[slug]); giữ hệ 2 tầng cam/trắng + dòng phụ cam.
const nunitoVi = Nunito_Sans({ weight: ["400", "600", "700", "800", "900"], subsets: ["latin", "vietnamese"] });

type Choice = "accepted" | "declined";

type View = {
  state: "open" | "answered" | "closed";
  candidate_name: string;
  position: string;
  start: string;
  confirm_by: string;
  choice: Choice | null;
  answered_at: string | null;
  contact: string;
};

const MAX_REASON = 1000;
const LINK_INVALID = "Link không hợp lệ.";

function fmtAnswered(iso: string | null) {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleString("vi-VN", {
    timeZone: "Asia/Ho_Chi_Minh",
    hour: "2-digit",
    minute: "2-digit",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <main lang="vi" className={`flex min-h-screen items-center justify-center bg-[#090a10] px-4 py-12 text-white ${nunitoVi.className}`}>
      <div className="w-full max-w-xl">{children}</div>
    </main>
  );
}

function Heading() {
  return (
    <header className="mb-6">
      <p className="text-xs font-bold uppercase tracking-[0.3em] text-[#ff9f1a]">TD Games Studio</p>
      <h1 className="mt-3 text-4xl font-black leading-[1.05] tracking-tight sm:text-5xl">
        <span className="text-[#f59e0b]">Thư mời</span> <span className="text-white">nhận việc</span>
      </h1>
    </header>
  );
}

const HR_CONTACT = "hiring@tdgamestudio.com";

function Notice({ children }: { children: React.ReactNode }) {
  return <p className="rounded-xl border border-white/10 bg-white/[0.03] p-5 text-sm leading-relaxed text-white/80">{children}</p>;
}

export default function OfferPageClient({ token }: { token: string }) {
  const [view, setView] = useState<View | null>(null);
  const [loadError, setLoadError] = useState("");
  const [dialog, setDialog] = useState<Choice | null>(null);
  const [reason, setReason] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [doneChoice, setDoneChoice] = useState<Choice | null>(null);
  const sendingRef = useRef(false);

  useEffect(() => {
    let alive = true;
    fetch(`/api/offer/${encodeURIComponent(token)}`, { cache: "no-store" })
      .then(async (res) => {
        if (!alive) return;
        if (res.status === 404) return setLoadError(LINK_INVALID);
        if (res.status === 429) return setLoadError("Bạn thao tác quá nhanh, vui lòng thử lại sau ít phút.");
        if (!res.ok) return setLoadError("Không tải được thông tin, vui lòng thử lại.");
        const v: View = await res.json();
        setView(v);
        if (v.state === "open") {
          const c = new URLSearchParams(window.location.search).get("c");
          if (c === "accept") setDialog("accepted");
          else if (c === "decline") setDialog("declined");
        }
      })
      .catch(() => alive && setLoadError("Không tải được thông tin, vui lòng thử lại."));
    return () => {
      alive = false;
    };
  }, [token]);

  // Esc đóng hộp hỏi lại — chỉ khi không đang gửi.
  useEffect(() => {
    if (!dialog) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !sendingRef.current) setDialog(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [dialog]);

  function closeDialog() {
    if (sendingRef.current) return;
    setDialog(null);
    setError("");
  }

  async function send(choice: Choice) {
    if (sendingRef.current) return;
    sendingRef.current = true;
    setSending(true);
    setError("");
    try {
      const res = await fetch(`/api/offer/${encodeURIComponent(token)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(choice === "declined" ? { choice, reason: reason.trim() } : { choice }),
      });
      const json = await res.json().catch(() => ({}));
      if (res.ok) {
        setDoneChoice(choice);
        setDialog(null);
        return;
      }
      if (res.status === 409) {
        // Đã có người chọn / hết hiệu lực: hiện đúng trạng thái.
        setDialog(null);
        setView((v) => (v ? { ...v, state: json.state === "answered" ? "answered" : "closed" } : v));
        // Lấy lại thông tin (lựa chọn + giờ) nếu đã trả lời.
        if (json.state === "answered") {
          fetch(`/api/offer/${encodeURIComponent(token)}`, { cache: "no-store" })
            .then((r) => (r.ok ? r.json() : null))
            .then((j) => j && setView(j))
            .catch(() => {});
        }
        return;
      }
      if (res.status === 429) setError("Bạn thao tác quá nhanh, vui lòng thử lại sau ít phút.");
      else setError(typeof json.error === "string" && res.status === 400 ? json.error : "Không gửi được, vui lòng thử lại.");
    } catch {
      setError("Không gửi được, vui lòng thử lại.");
    } finally {
      sendingRef.current = false;
      setSending(false);
    }
  }

  if (loadError) {
    return (
      <Shell>
        <Heading />
        <Notice>
          {loadError}
          {loadError === LINK_INVALID && (
            <>
              {" "}Link có thể đã cũ hoặc bị thay bằng mail mới. Vui lòng mở mail thư mời mới nhất, hoặc liên hệ{" "}
              <a href={`mailto:${HR_CONTACT}`} className="font-semibold text-[#f59e0b] underline">
                {HR_CONTACT}
              </a>
              .
            </>
          )}
        </Notice>
      </Shell>
    );
  }
  if (!view) return <main className="min-h-screen bg-[#090a10]" />;

  const done = doneChoice !== null;

  let body: React.ReactNode;
  if (done) {
    body = (
      <Notice>
        {doneChoice === "accepted"
          ? `Cảm ơn bạn! TD Games đã nhận xác nhận của bạn.${view.start ? ` Hẹn gặp bạn vào ${view.start}.` : ""}`
          : "Cảm ơn bạn đã phản hồi. Chúc bạn nhiều thành công!"}
      </Notice>
    );
  } else if (view.state === "answered") {
    body = (
      <Notice>
        Bạn đã {view.choice === "declined" ? "từ chối lời mời" : "xác nhận nhận việc"}
        {view.answered_at ? ` lúc ${fmtAnswered(view.answered_at)}` : ""}. Muốn thay đổi, vui lòng liên hệ {view.contact}.
      </Notice>
    );
  } else if (view.state === "closed") {
    body = <Notice>Link không còn hiệu lực. Vui lòng liên hệ {view.contact}.</Notice>;
  } else {
    body = (
      <>
        <p className="text-base text-white/80">Chào {view.candidate_name},</p>
        <dl className="mt-5 divide-y divide-white/10 rounded-xl border border-white/10 bg-white/[0.03]">
          {[
            ["Vị trí", view.position],
            ["Ngày bắt đầu", view.start],
            ["Hạn xác nhận", view.confirm_by],
          ].map(([k, v]) => (
            <div key={k} className="flex flex-col gap-1 px-5 py-3 sm:flex-row sm:items-baseline sm:gap-6">
              <dt className="text-xs font-bold uppercase tracking-wider text-white/50 sm:w-36 sm:shrink-0">{k}</dt>
              <dd className="font-semibold text-white">{v || "—"}</dd>
            </div>
          ))}
        </dl>
        <div className="mt-6 flex flex-col gap-3 sm:flex-row">
          <button
            type="button"
            disabled={sending}
            onClick={() => {
              setError("");
              setDialog("accepted");
            }}
            className="rounded-xl border-2 border-[#f59e0b] bg-[#f59e0b] px-6 py-3 text-sm font-black text-black transition-colors hover:bg-[#ffb04a] disabled:opacity-50"
          >
            ✓ Xác nhận nhận việc
          </button>
          <button
            type="button"
            disabled={sending}
            onClick={() => {
              setError("");
              setDialog("declined");
            }}
            className="rounded-xl border-2 border-white/20 px-6 py-3 text-sm font-bold text-white/80 transition-colors hover:border-white/50 hover:text-white disabled:opacity-50"
          >
            Từ chối
          </button>
        </div>
      </>
    );
  }

  return (
    <Shell>
      <Heading />
      {body}

      {dialog && !done && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 px-4"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) closeDialog();
          }}
        >
          <div role="dialog" aria-modal="true" className="w-full max-w-md rounded-2xl border border-white/15 bg-[#14151f] p-6">
            <p className="text-base font-semibold leading-relaxed text-white">
              {dialog === "accepted"
                ? `Bạn xác nhận NHẬN lời mời làm việc vị trí ${view.position}?`
                : `Bạn chắc chắn TỪ CHỐI lời mời vị trí ${view.position}?`}
            </p>
            {dialog === "declined" && (
              <textarea
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                maxLength={MAX_REASON}
                rows={3}
                disabled={sending}
                placeholder="Lý do (không bắt buộc)"
                className="mt-4 w-full rounded-lg border border-white/15 bg-white/5 px-3 py-2 text-sm text-white placeholder:text-white/30 focus:border-[#f59e0b]/60 focus:outline-none disabled:opacity-60"
              />
            )}
            {error && <p className="mt-3 text-sm text-red-400">{error}</p>}
            <div className="mt-5 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
              <button
                type="button"
                disabled={sending}
                onClick={closeDialog}
                className="rounded-lg border border-white/20 px-5 py-2.5 text-sm font-bold text-white/80 hover:border-white/50 disabled:opacity-50"
              >
                Quay lại
              </button>
              <button
                type="button"
                disabled={sending}
                onClick={() => send(dialog)}
                className={`rounded-lg px-5 py-2.5 text-sm font-black disabled:opacity-50 ${
                  dialog === "accepted" ? "bg-[#f59e0b] text-black hover:bg-[#ffb04a]" : "bg-red-500 text-white hover:bg-red-400"
                }`}
              >
                {dialog === "accepted" ? "Xác nhận" : "Từ chối"}
              </button>
            </div>
          </div>
        </div>
      )}
    </Shell>
  );
}
