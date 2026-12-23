"use client";

/**
 * Hộp thoại "Báo đã tuyển đủ" cho 1 job: chọn ứng viên đang mở → (tuỳ chọn) gửi mail "Vị trí đã tuyển đủ"
 * → chuyển sang "Lưu hồ sơ". `reason="paused"`: "Tạm dừng tuyển" (chưa tuyển được), mail riêng. Mở từ JobsView (nút "Đã tuyển đủ") hoặc gợi ý khi offer "Đã nhận".
 * Server: GET/POST /api/hr/jobs/[id]/close-out.
 */

import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { CircleAlert, CircleCheck, Send, X } from "lucide-react";
import { hrFetch, useHrSession } from "./HrSession";
import { KIND_LABEL } from "@/lib/hr-email";
import { CLOSE_OUT_CHUNK, CLOSE_OUT_MAIL_KIND, TALENT_POOL_STATUS, type CloseOutReason } from "@/lib/hr-close-out";
import { formatInterviewTime } from "@/lib/interview-schedule";
import type { Job } from "@/app/admin/_lib/types";

type Candidate = { id: string; name: string; status: string; created_at: string; has_email: boolean };
type Info = {
  job: { id: string; title: string };
  candidates: Candidate[];
  preview: { subject: string; text: string };
  mode: "test" | "live";
  test_to: string;
};
type Result = { id: string; name: string; mailed: boolean; moved: boolean; error?: string };

/** Số ứng viên đang mở của job (để hiện gợi ý); lỗi / không có quyền → 0. */
export async function countOpenCandidates(jobId: string, excludeId?: string): Promise<number> {
  const q = excludeId ? `?exclude=${encodeURIComponent(excludeId)}` : "";
  const res = await hrFetch(`/api/hr/jobs/${jobId}/close-out${q}`).catch(() => null);
  if (!res?.ok) return 0;
  const j = (await res.json().catch(() => ({}))) as Partial<Info>;
  return j.candidates?.length ?? 0;
}

const COPY = {
  filled: { title: "Báo đã tuyển đủ", mark: "Đánh dấu job đã tuyển đủ", done: "Đã đánh dấu job đã tuyển đủ.", only: "Đánh dấu đã tuyển đủ" },
  paused: { title: "Tạm dừng tuyển", mark: "Tạm dừng tuyển job", done: "Đã tạm dừng tuyển job.", only: "Tạm dừng, giữ nguyên ứng viên" },
} as const;

export default function CloseOutDialog({
  jobId,
  reason = "filled",
  excludeId,
  statusLabel,
  onClose,
  onMoved,
  onFilled,
}: {
  jobId: string;
  reason?: CloseOutReason;
  /** Bỏ khỏi danh sách (ứng viên vừa nhận offer). */
  excludeId?: string;
  statusLabel: (key: string) => string;
  onClose: () => void;
  /** Hồ sơ đã chuyển sang Lưu hồ sơ — cập nhật danh sách tại chỗ. */
  onMoved: (ids: string[], status: string) => void;
  /** Job vừa được đánh dấu "Đã tuyển đủ" / "Tạm dừng" — cập nhật thẻ job tại chỗ. */
  onFilled?: (job: Job) => void;
}) {
  const { can } = useHrSession();
  const canMail = can("emails.send");
  const copy = COPY[reason];
  const mailLabel = KIND_LABEL[CLOSE_OUT_MAIL_KIND[reason]];
  const [info, setInfo] = useState<Info | null>(null);
  const [loadError, setLoadError] = useState("");
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [sendMail, setSendMail] = useState(canMail);
  const [running, setRunning] = useState(false);
  const [runError, setRunError] = useState("");
  const [results, setResults] = useState<Result[] | null>(null);
  // Tiến độ khi chạy theo lô: số hồ sơ đã xử lý / tổng.
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  // Đã bật cờ "Đã tuyển đủ" / "Tạm dừng" cho job (job vẫn nhận đơn; đơn mới → Lưu hồ sơ + mail báo).
  const [filled, setFilled] = useState(false);

  useEffect(() => {
    let alive = true;
    const q = `?reason=${reason}${excludeId ? `&exclude=${encodeURIComponent(excludeId)}` : ""}`;
    hrFetch(`/api/hr/jobs/${jobId}/close-out${q}`)
      .then(async (r) => {
        const j = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(j.error ?? `HTTP ${r.status}`);
        return j as Info;
      })
      .then((j) => {
        if (!alive) return;
        setInfo(j);
        setPicked(new Set(j.candidates.map((c) => c.id)));
      })
      .catch((e) => alive && setLoadError(e instanceof Error ? e.message : "Không tải được danh sách"));
    return () => {
      alive = false;
    };
  }, [jobId, excludeId, reason]);

  // Esc chỉ đóng hộp thoại này (bắt ở pha capture để hồ sơ phía sau không đóng theo).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopImmediatePropagation();
      if (!running) onClose();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onClose, running]);

  const chosen = useMemo(() => (info?.candidates ?? []).filter((c) => picked.has(c.id)), [info, picked]);
  const mailing = sendMail && canMail;
  const mailCount = mailing ? chosen.filter((c) => c.has_email).length : 0;
  const all = info ? info.candidates.length > 0 && chosen.length === info.candidates.length : false;

  function toggle(id: string) {
    setPicked((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  }

  /** Bật cờ "Đã tuyển đủ" / "Tạm dừng" của job (lỗi → throw). */
  async function markFilled() {
    const res = await hrFetch(`/api/hr/jobs/${jobId}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(reason === "paused" ? { is_paused: true } : { is_filled: true }),
    });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(`Không đổi được trạng thái job: ${j.error ?? `HTTP ${res.status}`}`);
    setFilled(true);
    if (j.job) onFilled?.(j.job as Job);
  }

  async function markOnly() {
    setRunning(true);
    setRunError("");
    try {
      await markFilled();
    } catch (e) {
      setRunError(e instanceof Error ? e.message : "Không thực hiện được");
    } finally {
      setRunning(false);
    }
  }

  async function run() {
    if (!info || chosen.length === 0) return;
    const ask = mailCount > 0
      ? `${copy.mark}, gửi mail “${mailLabel}” tới ${mailCount} ứng viên${info.mode === "live" ? " (GỬI THẬT)" : ""} và chuyển ${chosen.length} hồ sơ sang Lưu hồ sơ?`
      : `${copy.mark} và chuyển ${chosen.length} hồ sơ sang Lưu hồ sơ (không gửi mail)?`;
    if (!confirm(ask)) return;
    setRunning(true);
    setRunError("");
    const ids = chosen.map((c) => c.id);
    const acc: Result[] = [];
    // Lô nhỏ, lần lượt: mỗi request ngắn (không chạm timeout proxy). Lô lỗi → dừng, giữ kết quả các lô trước.
    try {
      await markFilled();
      setProgress({ done: 0, total: ids.length });
      for (let i = 0; i < ids.length; i += CLOSE_OUT_CHUNK) {
        const res = await hrFetch(`/api/hr/jobs/${jobId}/close-out`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ application_ids: ids.slice(i, i + CLOSE_OUT_CHUNK), send_mail: mailing, reason }),
        });
        const j = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(j.error ?? `HTTP ${res.status}`);
        const r = (j.results ?? []) as Result[];
        acc.push(...r);
        setResults([...acc]);
        setProgress({ done: Math.min(i + CLOSE_OUT_CHUNK, ids.length), total: ids.length });
        const moved = r.filter((x) => x.moved).map((x) => x.id);
        if (moved.length) onMoved(moved, TALENT_POOL_STATUS);
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Không thực hiện được";
      setRunError(`Dừng giữa chừng (${acc.length}/${ids.length} hồ sơ đã xử lý): ${msg}`);
      setResults([...acc]);
    } finally {
      setRunning(false);
    }
  }

  const runLabel = mailCount > 0
    ? `Gửi ${mailCount} mail & chuyển sang Lưu hồ sơ`
    : `Chuyển ${chosen.length} hồ sơ sang Lưu hồ sơ`;

  return createPortal(
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 backdrop-blur-sm px-4" onClick={() => !running && onClose()}>
      <div
        role="dialog"
        aria-label={copy.title}
        className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-2xl border border-white/15 hr-sheet p-6 shadow-2xl space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="text-base font-bold text-white">{copy.title}</h3>
            <p className="mt-1 text-xs text-white/50">
              {info ? <>Job <span className="font-semibold text-white/70">{info.job.title}</span> — ứng viên đang mở</> : "Đang tải…"}
            </p>
          </div>
          <button onClick={onClose} disabled={running} className="text-white/40 hover:text-white/70" aria-label="Đóng">
            <X className="hr-ico" />
          </button>
        </div>

        {loadError && (
          <div role="alert" className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-300">{loadError}</div>
        )}

        {info && !results && (
          <>
            <p className="text-[12px] text-white/50">
              Job vẫn hiện trên website và vẫn nhận đơn; ai nộp thêm sẽ vào Lưu hồ sơ và nhận mail “{mailLabel}”. Mở lại bằng nút “Tuyển lại” ở tab Jobs.
            </p>
            {info.candidates.length === 0 || filled ? (
              filled ? (
                <p role="status" className="text-[13px] text-white/80">
                  <CircleCheck className="hr-ico" /> {copy.done}
                </p>
              ) : (
                <p className="text-[13px] text-white/60">Job này không còn ứng viên nào đang mở.</p>
              )
            ) : (
              <div className="space-y-1.5">
                <label className="flex items-center gap-2 text-xs text-white/60">
                  <input
                    type="checkbox"
                    checked={all}
                    onChange={() => setPicked(all ? new Set() : new Set(info.candidates.map((c) => c.id)))}
                  />
                  Chọn tất cả ({chosen.length}/{info.candidates.length})
                </label>
                <ul className="max-h-64 space-y-1 overflow-y-auto rounded-lg border border-white/10 p-2">
                  {info.candidates.map((c) => (
                    <li key={c.id}>
                      <label className="flex items-center gap-2 text-[13px] text-white/80">
                        <input type="checkbox" checked={picked.has(c.id)} onChange={() => toggle(c.id)} />
                        <span className="font-semibold">{c.name || "(chưa có tên)"}</span>
                        <span className="text-[12px] text-white/50">
                          {statusLabel(c.status)} · nộp {formatInterviewTime(c.created_at)}
                        </span>
                        {!c.has_email && <span className="text-[12px] text-amber-300">· không có email</span>}
                      </label>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {canMail && !filled && info.candidates.length > 0 && (
              <label className="flex items-center gap-2 text-[13px] text-white/80">
                <input type="checkbox" checked={sendMail} onChange={(e) => setSendMail(e.target.checked)} />
                Gửi mail “{mailLabel}”
              </label>
            )}

            {mailing && !filled && info.candidates.length > 0 && (
              <>
                {info.mode === "live" ? (
                  <div className="rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs font-semibold text-red-300">
                    <CircleAlert className="hr-ico" /> Mail sẽ gửi thật tới {mailCount} ứng viên
                  </div>
                ) : (
                  <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs font-semibold text-amber-300">
                    Chế độ thử — mail về {info.test_to}
                  </div>
                )}
                <div className="rounded-lg border border-white/10 bg-white/[0.03] p-3">
                  <p className="text-[12px] font-semibold text-white/70">{info.preview.subject}</p>
                  <pre className="mt-1 whitespace-pre-wrap font-sans text-[12px] text-white/60">{info.preview.text}</pre>
                  <p className="mt-2 text-[11px] text-white/40">
                    Xem trước (tên ứng viên = “bạn”; mỗi mail dùng tên + chữ ký người support của hồ sơ). Sửa mẫu ở tab Mẫu mail.
                  </p>
                </div>
              </>
            )}
          </>
        )}

        {progress && (
          <p role="status" className="text-[13px] text-white/70">
            {running ? "Đang xử lý… " : ""}Đã xử lý {progress.done}/{progress.total}
          </p>
        )}

        {results && (
          <ul className="space-y-1 text-[13px]">
            {results.map((r) => (
              <li key={r.id} className={r.moved ? "text-white/80" : "text-red-300"}>
                {r.moved ? <CircleCheck className="hr-ico" /> : <CircleAlert className="hr-ico" />}
                <span className="font-semibold">{r.name || "(chưa có tên)"}</span>
                <span className="text-white/50">
                  {" "}· {r.mailed ? "đã gửi mail" : "không gửi mail"} · {r.moved ? "đã chuyển Lưu hồ sơ" : "chưa chuyển"}
                </span>
                {r.error && <span className="block pl-5 text-[12px] text-amber-300">{r.error}</span>}
              </li>
            ))}
          </ul>
        )}

        {runError && (
          <div role="alert" className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-300">{runError}</div>
        )}

        <div className="flex items-center justify-end gap-2 pt-1">
          <button onClick={onClose} disabled={running} className="hr-secondary-btn">
            {results || filled ? "Đóng" : "Huỷ"}
          </button>
          {info && !results && !running && !filled && (info.candidates.length === 0 || (reason === "paused" && chosen.length === 0)) && (
            <button
              onClick={() => void markOnly()}
              disabled={running}
              className="hr-primary-btn inline-flex items-center gap-1.5 px-5 py-2"
            >
              <CircleCheck className="hr-ico" />
              {copy.only}
            </button>
          )}
          {info && !results && (!filled || running) && info.candidates.length > 0 && !(reason === "paused" && chosen.length === 0) && (
            <button
              onClick={() => void run()}
              disabled={running || chosen.length === 0}
              className="hr-primary-btn inline-flex items-center gap-1.5 px-5 py-2"
            >
              <Send className="hr-ico" />
              {running ? "Đang xử lý…" : runLabel}
            </button>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}
