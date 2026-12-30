"use client";

import { formatRateVnd, isFreelanceApp } from "@/lib/hr-freelance";
import FreelancerView, { FreelanceControls } from "./FreelancerView";
import ChatView from "./ChatView";
import { Fragment, createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { Application, ApplicationStatus, Job, JobType, StatusDef } from "@/app/admin/_lib/types";
import InterviewPanel from "./InterviewPanel";
import { UnsavedRecordingsBadge } from "./InterviewRecorder";
import { resetQueueUser, unsavedCount } from "./recorder-queue";
import { isRecordingActive, stopActiveRecording } from "./useInterviewRecorder";
import { JobTestsPanel, SubmissionsPanel } from "./TestsPanel";
import StatusManager from "./StatusManager";
import AccountsPanel from "./AccountsPanel";
import EmailTemplatesPanel from "./EmailTemplatesPanel";
import CommissionPanel, { ReferralOfferBlock } from "./CommissionPanel";
import { JobRulesFields } from "./CommissionJobRules";
import CommentThread from "./CommentThread";
import RankingPanel from "./RankingPanel";
import CandidateSearch from "./CandidateSearch";
import { CandidateMailProvider, CandidateMailSection, NoCandidateMail, useCandidateMail } from "./CandidateMailDialog";
import CloseOutDialog, { countOpenCandidates } from "./CloseOutDialog";
import ThemeToggle, { useHrTheme, type HrThemePref } from "./ThemeToggle";
import { HrSessionProvider, hrFetch, useHrSession } from "./HrSession";
import HrAuthCard, { AUTH_INPUT, AUTH_LINK } from "./HrAuthCard";
import { accountantStatusKeys } from "@/lib/hr-scope";
import type { PermissionKey } from "@/lib/hr-permissions";
import PushToggle from "./PushToggle";
import { STATUS_PALETTE } from "./status-palette";
import { avatarColorIndex } from "@/lib/hr-comment-mentions";
import { formatInterviewTime } from "@/lib/interview-schedule";
import { fetchPdfBlob, openPdfInNewTab } from "./OfferLetterFields";
import OnboardingSection from "./OnboardingSection";
import { reminderDates, shortDateVi } from "@/lib/hr-onboarding";
import { vnDateString } from "@/lib/offer-letter";
import { previousReviewNote } from "@/lib/offer-letter-approval";
import { leaveAcceptedWarning } from "@/lib/offer-fallback";
import { normalizeRefCode } from "@/lib/hr-ref-codes";
import { cvViewerUrl, safeExternalUrl } from "@/lib/cv-viewer";
import { ArrowLeftRight, ArrowUpRight, CalendarDays, Check, ChevronDown, ChevronsLeft, CircleAlert, CircleCheck, CirclePause, ClipboardCheck, Copy, Ellipsis, FileText, ImageIcon, Link2, MessageSquare, RefreshCw, RotateCcw, Sparkles, Trash2, Trophy, X } from "lucide-react";

// ── Constants ─────────────────────────────────────────────────────────────────

// Status giờ nằm ở bảng application_statuses (HR tự thêm/bớt) → phát qua context.
// Màu lưu dạng key palette để Tailwind vẫn thấy class tĩnh.

/** Fallback khi API statuses chưa tải xong / lỗi — khớp seed của migration 20260925. */
const DEFAULT_STATUSES: StatusDef[] = [
  { key: "new", label: "New", color: "blue", position: 10, kind: "open", remind_days: 2, is_system: true },
  { key: "reviewing", label: "Reviewing", color: "yellow", position: 20, kind: "open", remind_days: 7, is_system: false },
  { key: "phone_screening", label: "Phone Screening", color: "orange", position: 30, kind: "open", remind_days: 7, is_system: false },
  { key: "test", label: "Test", color: "cyan", position: 40, kind: "open", remind_days: null, is_system: false },
  { key: "interview", label: "Interview", color: "purple", position: 50, kind: "open", remind_days: 14, is_system: false },
  { key: "offer", label: "Offer", color: "green", position: 60, kind: "won", remind_days: null, is_system: false },
  { key: "rejected", label: "Rejected", color: "red", position: 70, kind: "lost", remind_days: null, is_system: true },
];

type StatusApi = {
  list: StatusDef[];
  keys: ApplicationStatus[];
  label: (key: ApplicationStatus) => string;
  color: (key: ApplicationStatus) => string;
  /** Bước kế tiếp: status liền sau nếu hiện tại là "open" và cột sau không phải "lost". */
  next: (key: ApplicationStatus) => ApplicationStatus | undefined;
};

function buildStatusApi(list: StatusDef[]): StatusApi {
  const sorted = [...list].sort((a, b) => a.position - b.position);
  const byKey = new Map(sorted.map((s) => [s.key, s]));
  return {
    list: sorted,
    keys: sorted.map((s) => s.key),
    label: (k) => byKey.get(k)?.label ?? k,
    color: (k) => STATUS_PALETTE[byKey.get(k)?.color ?? "slate"] ?? STATUS_PALETTE.slate,
    next: (k) => {
      const i = sorted.findIndex((s) => s.key === k);
      if (i < 0 || sorted[i].kind !== "open") return undefined;
      const n = sorted[i + 1];
      return n && n.kind !== "lost" ? n.key : undefined;
    },
  };
}

const StatusContext = createContext<StatusApi>(buildStatusApi(DEFAULT_STATUSES));
const useStatuses = () => useContext(StatusContext);

/** Tên tài khoản chưa khoá (id → tên) — để hiện người phụ trách trên card / hồ sơ. */
const StaffContext = createContext<Map<string, string>>(new Map());
const useStaffNames = () => useContext(StaffContext);

/** Đổi status nhiều hồ sơ tại chỗ (sau "Báo đã tuyển đủ" — kể cả khi mở từ hồ sơ khác). */
const AppsMovedContext = createContext<(ids: string[], status: ApplicationStatus) => void>(() => {});
/** Mở popup 1 hồ sơ theo id (mục "Hồ sơ khác của người này"). */
const OpenAppContext = createContext<(id: string) => void>(() => {});

const DUPLICATE_BADGE: Record<NonNullable<Application["duplicate_kind"]>, { label: string; cls: string; title: string }> = {
  auto_rejected: {
    label: "Tự động từ chối",
    cls: "border-red-500/40 bg-red-500/10 text-red-300",
    title: "Nộp lại đúng vị trí trong 6 tháng sau khi bị reject — hệ thống đã từ chối và gửi mail",
  },
  open_duplicate: {
    label: "Nộp trùng",
    cls: "border-orange-500/40 bg-orange-500/10 text-orange-300",
    title: "Người này đang có hồ sơ khác cùng vị trí chưa xử lý xong",
  },
  returning: {
    label: "Ứng viên cũ",
    cls: "border-sky-500/40 bg-sky-500/10 text-sky-300",
    title: "Người này đã từng ứng tuyển — xem mục Hồ sơ khác",
  },
};

/** Badge onboard trên card — chỉ có tóm tắt (ngày + số mục) nên tự tính trạng thái từ đó. */
function OnboardingBadge({ o }: { o: NonNullable<Application["onboarding"]> }) {
  const done = o.total > 0 && o.done === o.total;
  const overdue = !done && !!o.start_date && vnDateString(new Date()) > reminderDates(o.start_date).week1;
  const cls = done
    ? "border-green-500/40 bg-green-500/10 text-green-300"
    : overdue
      ? "border-red-500/40 bg-red-500/10 text-[var(--hr-danger-ink)]"
      : "border-teal-500/40 bg-teal-500/10 text-teal-300";
  const text = done
    ? "✅ Đã onboard"
    : o.start_date
      ? `🗓 Đi làm ${shortDateVi(o.start_date)} · ${o.done}/${o.total}`
      : "🗓 Chưa có ngày đi làm";
  const title = [
    o.start_date && !o.confirmed ? "dự kiến từ thư mời" : null,
    overdue ? "Đã hết tuần đầu mà checklist onboard chưa xong" : null,
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <span className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${cls}`} title={title || undefined}>
      {text}
    </span>
  );
}

/** Đơn trùng mà người giới thiệu mới chưa được báo (quyền giới thiệu thuộc người trước). */
function needsReferrerNotice(a: Application): boolean {
  return !!a.referred_by_submitted && !a.referrer_notified_at;
}

function DuplicateBadges({ app }: { app: Application }) {
  const b = app.duplicate_kind ? DUPLICATE_BADGE[app.duplicate_kind] : null;
  return (
    <>
      {b && (
        <span className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${b.cls}`} title={b.title}>
          {b.label}
        </span>
      )}
      {needsReferrerNotice(app) && (
        <span
          className="rounded-full border border-yellow-500/40 bg-yellow-500/10 px-2 py-0.5 text-[10px] font-bold text-yellow-300"
          title={`Cần báo người giới thiệu ${app.referred_by_submitted}`}
        >
          Cần báo người giới thiệu
        </span>
      )}
    </>
  );
}

type RelatedApp = { id: string; job_title: string | null; status: string; created_at: string; ai_score: number | null; duplicate_kind: string | null };

/** Mục "Hồ sơ khác của người này" + dòng nhắc báo người giới thiệu trong popup hồ sơ. */
function DuplicateSection({ app, onPatch }: { app: Application; onPatch: (patch: Partial<Application>) => void }) {
  const S = useStatuses();
  const openApp = useContext(OpenAppContext);
  const [data, setData] = useState<{ related: RelatedApp[]; hidden: number } | null>(null);
  const [marking, setMarking] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    hrFetch(`/api/hr/applications/${app.id}/related`)
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        if (alive && j) setData({ related: j.related ?? [], hidden: Number(j.hidden ?? 0) });
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [app.id]);

  async function markNotified(v: boolean) {
    setMarking(true);
    setErr(null);
    try {
      const res = await hrFetch(`/api/hr/applications/${app.id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ referrer_notified: v }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error || "Không lưu được");
      onPatch({ referrer_notified_at: j.application?.referrer_notified_at ?? null, referrer_notified_by: j.application?.referrer_notified_by ?? null });
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Không lưu được");
    } finally {
      setMarking(false);
    }
  }

  const list = data?.related ?? [];
  const hidden = data?.hidden ?? 0;
  if (!app.referred_by_submitted && list.length === 0 && hidden === 0) return null;

  return (
    <section className="space-y-2">
      <h4 className="hr-section-title px-1">Hồ sơ khác của người này</h4>
      {app.referred_by_submitted && (
        <div className="hr-group flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-[13px]">
          <p className="min-w-0 text-white/80">
            Người giới thiệu lần này: <span className="font-semibold text-amber-300">{app.referred_by_submitted}</span>
            {app.referred_by && app.referred_by !== app.referred_by_submitted
              ? ` — quyền giới thiệu thuộc người trước (${app.referred_by}).`
              : " — ứng viên đã ứng tuyển vị trí này trước đó."}
            {app.referrer_notified_at ? (
              <span className="block text-[12px] text-white/50">
                Đã báo bởi {app.referrer_notified_by ?? "?"} lúc {new Date(app.referrer_notified_at).toLocaleString("vi-VN")}
              </span>
            ) : (
              <span className="block text-[12px] text-yellow-300">Cần báo lại người giới thiệu (không có tài khoản /hr thì báo tay).</span>
            )}
          </p>
          <button onClick={() => void markNotified(!app.referrer_notified_at)} disabled={marking} className="hr-secondary-btn hr-secondary-btn--sm">
            {marking ? "Đang lưu…" : app.referrer_notified_at ? "Bỏ đánh dấu" : "Đã báo"}
          </button>
          {err && <p className="w-full text-[12px] text-red-400">{err}</p>}
        </div>
      )}
      {(list.length > 0 || hidden > 0) && (
        <div className="hr-group hr-rows">
          {list.map((r) => (
            <button key={r.id} onClick={() => openApp(r.id)} className="hr-row w-full text-left hover:bg-white/[0.04]">
              <span className="hr-row-label">{new Date(r.created_at).toLocaleDateString("vi-VN")}</span>
              <span className="min-w-0 flex-1 break-words">
                {r.job_title ?? "?"} · <span className="font-semibold">{S.label(r.status)}</span>
                {r.ai_score != null && <span className="text-white/50"> · AI {r.ai_score}</span>}
                {r.duplicate_kind === "auto_rejected" && <span className="text-red-300"> · tự động từ chối</span>}
              </span>
            </button>
          ))}
          {hidden > 0 && <p className="hr-row text-[12px] text-white/50">+{hidden} hồ sơ bạn không có quyền xem</p>}
        </div>
      )}
    </section>
  );
}

const AVATAR_COLORS = ["#b45309", "#0f766e", "#4f46e5", "#be185d", "#15803d", "#7c3aed", "#0369a1", "#a16207"];

/** Avatar chữ cái nhỏ của người support; chưa giao → chữ "chưa giao" nhạt. */
function AssigneeBadge({ id }: { id: string | null | undefined }) {
  const names = useStaffNames();
  if (!id) {
    return <span className="shrink-0 text-[10px] text-white/30" title="Hồ sơ chưa có người support">chưa giao</span>;
  }
  const name = names.get(id);
  return (
    <span
      title={name ? `Support: ${name}` : "Người support (tài khoản đã khoá)"}
      aria-label={name ? `Support: ${name}` : "Người support"}
      className="flex h-5 w-5 shrink-0 select-none items-center justify-center rounded-full text-[10px] font-semibold text-white"
      style={{ backgroundColor: name ? AVATAR_COLORS[avatarColorIndex(id, AVATAR_COLORS.length)] : "#8e8e93" }}
    >
      {name ? initials(name).slice(-1) || "?" : "?"}
    </span>
  );
}

/** Status cố định của mọi hồ sơ freelancer (kho freelancer) — không hiện ở bảng fulltime. */
const FREELANCER_STATUS = "freelancer";
const COLLAPSED_KEY = "hr.pipeline.collapsed";
const CV_OPEN_KEY = "hr.modal.cvOpen";
const WIDE_MQ = "(min-width: 1024px)";

// ── Helpers ───────────────────────────────────────────────────────────────────

/**
 * Field server tự đặt khi đổi status (vd. sang Offer → offer_status = "pending") — gộp vào state local
 * để khối Offer hiện ngay, không cần tải lại.
 */
async function serverSideFields(res: Response): Promise<Partial<Application>> {
  const j = await res.json().catch(() => null);
  const a = j?.application as Partial<Application> | undefined;
  if (!a) return {};
  const out: Partial<Application> = {};
  if ("offer_status" in a) out.offer_status = a.offer_status;
  return out;
}

/** PATCH status tự do sang bất kỳ cột nào (không ép thứ tự). Trả về field server đặt thêm nếu OK, null nếu lỗi. */
async function patchStatus(
  id: string,
  status: ApplicationStatus,
  rejection_reason?: string,
  /** Có apps.edit — người chỉ có apps.offer không được gửi rejection_reason (server 403). */
  canEdit = true,
): Promise<Partial<Application> | null> {
  const body: Record<string, unknown> = { status };
  // Rời Rejected thì xoá lý do; vào Rejected thì ghi lý do.
  if (canEdit) body.rejection_reason = status === "rejected" ? (rejection_reason ?? null) : null;
  const res = await hrFetch(`/api/hr/applications/${id}`, {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  return res.ok ? serverSideFields(res) : null;
}

type Can = (p: PermissionKey) => boolean;

/** Được chuyển hồ sơ from → to không: apps.edit thì mọi hướng; apps.offer chỉ Interview → Offer (khớp checkAppPatch ở server). */
function canMove(can: Can, from: ApplicationStatus, to: ApplicationStatus): boolean {
  if (from === to) return false;
  if (can("apps.edit")) return true;
  return can("apps.offer") && from === "interview" && to === "offer";
}

const MOVE_DENIED = "Bạn chỉ được chuyển hồ sơ từ Interview sang Offer";

/** Sau khi đổi status thành công: Test → hỏi gửi bài test, Rejected → hỏi gửi mail báo kết quả. */
function promptMailForStatus(
  prompt: ReturnType<typeof useCandidateMail>["prompt"],
  app: Pick<Application, "id" | "full_name">,
  status: ApplicationStatus,
) {
  const kind = status === "test" ? "test_assignment" : status === "rejected" ? "rejection" : null;
  if (kind) prompt({ appId: app.id, candidateName: app.full_name, kind });
}

const DRAG_MIME = "application/x-tdg-app-id";

function timeAgo(d: string) {
  const days = Math.floor((Date.now() - new Date(d).getTime()) / 86_400_000);
  if (days === 0) return "Today";
  if (days === 1) return "1d ago";
  if (days < 7) return `${days}d ago`;
  return `${Math.floor(days / 7)}w ago`;
}

function scoreColor(s: number) {
  if (s >= 75) return "hr-tag hr-tag--status [--tag:var(--color-green-500)]";
  if (s >= 50) return "hr-tag hr-tag--status [--tag:var(--color-yellow-500)]";
  return "hr-tag hr-tag--status [--tag:var(--color-red-500)]";
}

const VERDICT_LABEL: Record<string, string> = {
  strong_yes: "Strong Yes",
  yes: "Yes",
  maybe: "Maybe",
  no: "No",
};

// ── Reject Modal ─────────────────────────────────────────────────────────────

function RejectModal({
  appName,
  onConfirm,
  onCancel,
}: {
  appName: string;
  onConfirm: (reason: string) => void;
  onCancel: () => void;
}) {
  const [reason, setReason] = useState("");
  const presets = [
    "Portfolio quality does not meet requirements",
    "Insufficient experience for this role",
    "Skills mismatch",
    "Position already filled",
    "Salary expectations too high",
    "No response after follow-up",
  ];

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm px-4" onClick={onCancel}>
      <div className="w-full max-w-md rounded-2xl border border-white/15 hr-sheet p-6 shadow-2xl space-y-4" onClick={(e) => e.stopPropagation()}>
        <div>
          <h3 className="text-base font-bold text-white">Reject Application</h3>
          <p className="mt-1 text-xs text-white/50">Rejecting <span className="font-semibold text-white/70">{appName}</span></p>
        </div>

        {/* Preset reasons */}
        <div className="flex flex-wrap gap-1.5">
          {presets.map((p) => (
            <button
              key={p}
              onClick={() => setReason(p)}
              className={`rounded-full border px-2.5 py-1 text-[10px] transition-colors ${
                reason === p
                  ? "border-red-500/50 bg-red-500/15 text-red-300"
                  : "border-white/10 text-white/50 hover:border-white/25 hover:text-white/70"
              }`}
            >
              {p}
            </button>
          ))}
        </div>

        {/* Custom reason */}
        <div>
          <label className="text-[10px] font-bold uppercase tracking-wider text-white/40">Reason</label>
          <textarea
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            rows={3}
            autoFocus
            className="mt-1 w-full rounded-lg border border-white/15 bg-white/5 px-3 py-2 text-sm text-white placeholder:text-white/30 focus:border-red-500/50 focus:outline-none"
            placeholder="Enter rejection reason…"
          />
        </div>

        {/* Actions */}
        <div className="flex items-center justify-end gap-2 pt-1">
          <button
            onClick={onCancel}
            className="rounded-lg border border-white/15 px-4 py-2 text-xs text-white/60 hover:bg-white/5 transition-colors"
          >
            Cancel
          </button>
          <button
            onClick={() => onConfirm(reason)}
            className="rounded-lg bg-red-600 px-4 py-2 text-xs font-bold text-white hover:bg-red-500 transition-colors"
          >
            Reject
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

/** Đổi vị trí ứng tuyển (vd. apply 2D Game Artist → chuyển sang Graphic Designer). */
function MoveJobDialog({
  app,
  onDone,
  onCancel,
}: {
  app: Application;
  onDone: (updated: Partial<Application>) => void;
  onCancel: () => void;
}) {
  const [jobs, setJobs] = useState<Job[] | null>(null);
  const [target, setTarget] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    hrFetch("/api/hr/jobs")
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then((d) => alive && setJobs(((d.jobs ?? []) as Job[]).filter((j) => j.id !== app.job_id)))
      .catch(() => alive && setError("Không tải được danh sách vị trí"));
    return () => {
      alive = false;
    };
  }, [app.job_id]);

  async function confirmMove() {
    if (!target) return;
    setBusy(true);
    setError(null);
    try {
      const res = await hrFetch(`/api/hr/applications/${app.id}/move-job`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ job_id: target }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`);
      onDone(data.application);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Không đổi được vị trí");
    } finally {
      setBusy(false);
    }
  }

  // Job đang mở lên trước; job đã đóng vẫn chọn được (chuyển sang vị trí nội bộ chưa đăng tuyển).
  const sorted = (jobs ?? []).slice().sort((a, b) => Number(b.is_active) - Number(a.is_active) || a.title.localeCompare(b.title));

  return createPortal(
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 backdrop-blur-sm px-4" onClick={onCancel}>
      <div className="w-full max-w-md rounded-2xl border border-white/15 hr-sheet p-6 shadow-2xl space-y-4" onClick={(e) => e.stopPropagation()}>
        <div>
          <h3 className="text-base font-bold text-white">Đổi vị trí ứng tuyển</h3>
          <p className="mt-1 text-xs text-white/50">
            <span className="font-semibold text-white/70">{app.full_name}</span> đang ở{" "}
            <span className="font-semibold text-white/70">{app.jobs?.title ?? "vị trí hiện tại"}</span>
          </p>
        </div>

        <label className="block">
          <span className="text-[10px] font-bold uppercase tracking-wider text-white/40">Chuyển sang</span>
          <select
            value={target}
            onChange={(e) => setTarget(e.target.value)}
            disabled={!jobs || busy}
            className="mt-1 w-full rounded-lg border border-white/15 bg-white/5 px-3 py-2 text-sm text-white focus:outline-none"
          >
            <option value="">{jobs ? "— Chọn vị trí —" : "Đang tải…"}</option>
            {sorted.map((j) => (
              <option key={j.id} value={j.id}>
                {j.title}{j.is_active ? "" : " (đã đóng)"}
              </option>
            ))}
          </select>
        </label>

        <ul className="list-disc space-y-1 pl-4 text-[12px] leading-relaxed text-white/55">
          <li>Link test sẽ mở đề của vị trí mới; bài đã nộp vẫn giữ.</li>
          <li>Điểm AI cũ bị xoá — bấm &ldquo;Chấm bằng AI&rdquo; để chấm theo JD mới.</li>
          <li>Trạng thái, bình luận, lịch PV, mail đã gửi giữ nguyên. Không gửi mail cho ứng viên.</li>
        </ul>

        {error && <p className="text-xs text-red-400">{error}</p>}

        <div className="flex items-center justify-end gap-2 pt-1">
          <button onClick={onCancel} className="rounded-lg border border-white/15 px-4 py-2 text-xs text-white/60 hover:bg-white/5 transition-colors">
            Huỷ
          </button>
          <button onClick={() => void confirmMove()} disabled={!target || busy} className="hr-primary-btn hr-primary-btn--sm disabled:opacity-50">
            {busy ? "Đang chuyển…" : "Đổi vị trí"}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

// ── Sub-components ────────────────────────────────────────────────────────────

function DetailRow({ label, value, href }: { label: string; value?: string | number | null; href?: string }) {
  if (!value) return null;
  return (
    <div className="flex items-start gap-2 text-xs">
      <span className="shrink-0 w-28 text-white/35 uppercase text-[10px] font-bold tracking-wider pt-0.5">{label}</span>
      {href ? (
        <a href={href} target="_blank" rel="noopener noreferrer" className="text-amber-400/80 hover:text-amber-300 break-all">
          {String(value)} ↗
        </a>
      ) : (
        <span className="text-white/70 break-all">{String(value)}</span>
      )}
    </div>
  );
}

/** MBTI do HR nhập (loại + link kết quả). AI đọc khi chấm hồ sơ — chỉ tham khảo, không cộng/trừ điểm. */
function MbtiField({
  app,
  onPatch,
}: {
  app: Application;
  onPatch: (patch: Partial<Application>) => void;
}) {
  const canEdit = useHrSession().can("apps.edit");
  const [editing, setEditing] = useState(false);
  const [type, setType] = useState(app.mbti_type ?? "");
  const [url, setUrl] = useState(app.mbti_url ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    setBusy(true);
    setError(null);
    try {
      const res = await hrFetch(`/api/hr/applications/${app.id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ mbti_type: type, mbti_url: url }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error ?? `HTTP ${res.status}`);
      onPatch({ mbti_type: j.application.mbti_type, mbti_url: j.application.mbti_url });
      setEditing(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Lưu thất bại");
    } finally {
      setBusy(false);
    }
  }

  if (!editing) {
    return (
      <div className="hr-row">
        <span className="hr-row-label">MBTI</span>
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          {app.mbti_type && (
            <span className="rounded-full border border-purple-500/40 bg-purple-500/10 px-2 py-0.5 text-[10px] font-bold text-purple-300">
              {app.mbti_type}
            </span>
          )}
          {app.mbti_url && (
            <a href={app.mbti_url} target="_blank" rel="noopener noreferrer" className="text-amber-400/80 hover:text-amber-300 break-all">
              {app.mbti_url} ↗
            </a>
          )}
          {!app.mbti_type && !app.mbti_url && <span className="text-white/30">Chưa có</span>}
          {canEdit && (
          <button
            onClick={() => {
              setType(app.mbti_type ?? "");
              setUrl(app.mbti_url ?? "");
              setError(null);
              setEditing(true);
            }}
            className="rounded border border-white/20 px-2 py-0.5 text-[10px] text-white/60 hover:bg-white/10 transition-colors"
          >
            {app.mbti_type || app.mbti_url ? "Sửa" : "+ Thêm"}
          </button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="hr-row">
      <span className="hr-row-label pt-1">MBTI</span>
      <div className="min-w-0 flex-1 space-y-1.5">
        {error && <p className="text-[11px] text-red-400">{error}</p>}
        <div className="flex gap-1.5">
          <input
            value={type}
            onChange={(e) => setType(e.target.value)}
            placeholder="INFJ-T"
            maxLength={10}
            className="w-24 rounded border border-white/15 bg-white/5 px-2 py-1 text-xs uppercase text-white placeholder:normal-case placeholder:text-white/30 focus:outline-none"
          />
          <input
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="Link kết quả test (16personalities…)"
            className="min-w-0 flex-1 rounded border border-white/15 bg-white/5 px-2 py-1 text-xs text-white placeholder:text-white/30 focus:outline-none"
          />
        </div>
        <div className="flex gap-1.5">
          <button
            onClick={() => void save()}
            disabled={busy}
            className="rounded border border-amber-500/30 px-2.5 py-1 text-[11px] font-bold text-amber-300 hover:bg-amber-500/10 disabled:opacity-40 transition-colors"
          >
            {busy ? "Đang lưu…" : "Lưu"}
          </button>
          <button
            onClick={() => setEditing(false)}
            disabled={busy}
            className="rounded border border-white/20 px-2.5 py-1 text-[11px] text-white/60 hover:bg-white/10 transition-colors"
          >
            Thôi
          </button>
        </div>
      </div>
    </div>
  );
}

function AppDetail({ app, comments = true }: { app: Application; comments?: boolean }) {
  return (
    <div className="space-y-2 border-t border-white/10 pt-3 mt-2">
      <DetailRow label="Email" value={app.email} href={`mailto:${app.email}`} />
      <DetailRow label="Phone" value={app.phone} href={app.phone ? `tel:${app.phone}` : undefined} />
      <DetailRow label="Type" value={app.work_type} />
      <DetailRow label="Experience" value={app.years_experience ? `${app.years_experience} year(s)` : null} />
      <DetailRow label="Salary" value={app.expected_salary} />
      <DetailRow label="Rate/hr" value={app.rate_per_hour} />
      <DetailRow label="Hours/week" value={app.available_hours_per_week} />
      <DetailRow label="Available" value={app.available_from} />
      <DetailRow label="Portfolio" value={app.portfolio_url} href={app.portfolio_url ?? undefined} />
      <DetailRow label="CV" value={app.cv_url ? "Download" : null} href={app.cv_url ?? undefined} />
      <DetailRow label="LinkedIn" value={app.linkedin_url} href={app.linkedin_url ?? undefined} />
      <DetailRow label="Source" value={app.source} />
      <DetailRow label="Referred by" value={app.referred_by} />
      {app.message && (
        <div className="pt-1">
          <p className="text-[10px] font-bold uppercase tracking-wider text-white/35 mb-1">Message</p>
          <p className="text-xs text-white/60 whitespace-pre-wrap bg-white/[0.03] rounded-lg p-2 border border-white/5">
            {app.message}
          </p>
        </div>
      )}
      {app.rejection_reason && (
        <div className="pt-1">
          <p className="text-[10px] font-bold uppercase tracking-wider text-red-400/60 mb-1">Rejection Reason</p>
          <p className="text-xs text-red-300/80 whitespace-pre-wrap bg-red-500/[0.06] rounded-lg p-2 border border-red-500/15">
            {app.rejection_reason}
          </p>
        </div>
      )}
      <DetailRow label="Applied" value={new Date(app.created_at).toLocaleDateString("vi-VN", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" })} />

      {/* Comment thread */}
      {comments && (
        <div className="pt-3 mt-2 border-t border-white/8">
          <CommentThread appId={app.id} />
        </div>
      )}
    </div>
  );
}

/**
 * Ô "Người support" (assignee) trong hồ sơ, cạnh "Người giới thiệu" (mã ref — tính hoa hồng, không đổi khi giao). Có apps.edit: dropdown tài khoản chưa khoá xem được hồ sơ (+ "Chưa giao"),
 * đổi là lưu ngay (server báo người mới nhận). Không có quyền: chỉ hiện tên.
 */
function AssigneeField({ app, onPatch }: { app: Application; onPatch: (patch: Partial<Application>) => void }) {
  const { can } = useHrSession();
  const names = useStaffNames();
  const canEdit = can("apps.edit");
  const current = app.assignee_user_id ?? null;
  const [members, setMembers] = useState<{ id: string; display_name: string; roleLabel: string }[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!canEdit) return;
    let alive = true;
    hrFetch(`/api/hr/applications/${app.id}/assignable`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then((j) => alive && setMembers(j.members ?? []))
      .catch(() => alive && setError("Không tải được danh sách tài khoản"));
    return () => {
      alive = false;
    };
    // Đổi trạng thái (vd. sang Interview → Kế toán vào phạm vi) → tải lại danh sách.
  }, [app.id, app.status, app.offer_status, canEdit]);

  async function change(next: string) {
    const value = next || null;
    if (value === current) return;
    setBusy(true);
    setError("");
    try {
      const res = await hrFetch(`/api/hr/applications/${app.id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ assignee_user_id: value }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error ?? `HTTP ${res.status}`);
      onPatch({ assignee_user_id: value });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Không lưu được");
    } finally {
      setBusy(false);
    }
  }

  const currentName = current ? (names.get(current) ?? members?.find((m) => m.id === current)?.display_name ?? null) : null;
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
      <span className="text-[13px] text-white/50" title="Mã ref — dùng tính hoa hồng, không đổi khi giao người support">
        Người giới thiệu:{" "}
        <span className={`font-semibold ${app.referred_by ? "text-amber-400" : "text-white/40"}`}>
          {app.referred_by || "không có"}
        </span>
      </span>
      <span className="flex flex-wrap items-center gap-2">
      <span className="text-[13px] text-white/50">Người support</span>
      {canEdit ? (
        <select
          aria-label="Người support"
          value={current ?? ""}
          disabled={busy || members === null}
          onChange={(e) => void change(e.target.value)}
          className="hr-status-trigger cursor-pointer text-white disabled:opacity-50"
        >
          <option value="">Chưa giao</option>
          {/* Người đang phụ trách không còn trong danh sách (khoá / hết phạm vi) vẫn hiện để không mất giá trị. */}
          {current && members && !members.some((m) => m.id === current) && (
            <option value={current}>{currentName ?? "Tài khoản đã khoá"}</option>
          )}
          {(members ?? []).map((m) => (
            <option key={m.id} value={m.id}>
              {m.display_name} · {m.roleLabel}
            </option>
          ))}
        </select>
      ) : (
        <span className={`text-[13px] font-semibold ${current ? "text-white/85" : "text-white/40"}`}>
          {current ? (currentName ?? "Tài khoản đã khoá") : "Chưa giao"}
        </span>
      )}
      {error && <span role="alert" className="text-[12px] text-red-400">{error}</span>}
      </span>
    </div>
  );
}

// ── Candidate Modal (ClickUp-style: info left, comments right) ───────────────

function CandidateModal({
  app,
  saving,
  onMove,
  onDeleteApp,
  onSaveNote,
  onPatch,
  onClose: onCloseProp,
}: {
  app: Application;
  saving: boolean;
  onMove: (status: ApplicationStatus, reason?: string) => void;
  onDeleteApp: () => void;
  onSaveNote: (note: string) => void;
  onPatch: (patch: Partial<Application>) => void;
  onClose: () => void;
}) {
  // Đang ghi âm PV → hỏi trước khi đóng hồ sơ (mọi đường đóng: ×, Esc, bấm nền).
  const onClose = useCallback(async () => {
    if (isRecordingActive()) {
      if (!confirm("Đang ghi âm — dừng và lưu?")) return;
      await stopActiveRecording();
    }
    onCloseProp();
  }, [onCloseProp]);
  const S = useStatuses();
  const { can, me } = useHrSession();
  const canEdit = can("apps.edit");
  const canComment = can("apps.comment");
  // Đổi vị trí ứng tuyển: chỉ Sếp/HR (Leader đổi đi là mất quyền xem hồ sơ) — server kiểm lại.
  const canMoveJob = canEdit && (me?.role === "boss" || me?.role === "hr");
  const [showMoveJob, setShowMoveJob] = useState(false);
  const [showRejectModal, setShowRejectModal] = useState(false);
  // Xem CV cạnh hồ sơ (màn ≥1024px). Nhớ lựa chọn để mở ứng viên khác vẫn giữ.
  const cvEmbed = cvViewerUrl(app.cv_url);
  const [cvOpenPref, setCvOpenPref] = useState(() => localStorage.getItem(CV_OPEN_KEY) === "1");
  const [wide, setWide] = useState(() => window.matchMedia(WIDE_MQ).matches);
  useEffect(() => {
    const mq = window.matchMedia(WIDE_MQ);
    const on = () => setWide(mq.matches);
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  // Màn hẹp không render iframe (khỏi tải PDF bằng 4G khi đang ẩn).
  const showCv = cvOpenPref && Boolean(cvEmbed) && wide;
  const cvLink = safeExternalUrl(app.cv_url);
  function toggleCv() {
    // Điện thoại/màn hẹp (hoặc file không nhúng được): mở tab mới — chỉ link http(s).
    if (!cvEmbed || !wide) {
      if (cvLink) window.open(cvLink, "_blank", "noopener,noreferrer");
      return;
    }
    const next = !cvOpenPref;
    setCvOpenPref(next);
    localStorage.setItem(CV_OPEN_KEY, next ? "1" : "0");
  }
  const [note, setNote] = useState(app.admin_notes ?? "");
  const noteRef = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const el = noteRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight + 2}px`;
  }, [note]);
  const [evaluating, setEvaluating] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const freelance = isFreelanceApp(app);
  // Freelancer: đặt / đổi / huỷ lịch không mời gửi mail (chỉ 2 mail tự động lúc nộp đơn).
  const MailScope = freelance ? NoCandidateMail : Fragment;
  const [converting, setConverting] = useState(false);
  // Đổi hình thức fulltime ↔ freelancer (thay cho kéo vào cột Freelancer). Không gửi mail.
  async function convertWorkType() {
    const to = freelance ? "fulltime" : "freelancer";
    if (!confirm(`Chuyển hồ sơ ${app.full_name} sang ${to}? Không gửi mail cho ứng viên.`)) return;
    setConverting(true);
    try {
      const res = await hrFetch(`/api/hr/applications/${app.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ convert_work_type: to }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`);
      onPatch(data.application);
    } catch (e) {
      alert(e instanceof Error ? e.message : "Không đổi được hình thức");
    } finally {
      setConverting(false);
    }
  }

  async function evaluate() {
    setEvaluating(true);
    setAiError(null);
    try {
      const res = await hrFetch(`/api/hr/applications/${app.id}/evaluate`, {
        method: "POST",
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`);
      onPatch({
        ai_score: data.application.ai_score,
        ai_evaluation: data.application.ai_evaluation,
      });
    } catch (e) {
      setAiError(e instanceof Error ? e.message : "Evaluation failed");
    } finally {
      setEvaluating(false);
    }
  }

  const { dialogOpen: mailDialogOpen } = useCandidateMail();
  useEffect(() => {
    // Hộp thoại mail đang mở thì Esc chỉ đóng hộp thoại đó, không đóng luôn hồ sơ.
    if (mailDialogOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") void onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, mailDialogOpen]);

  // Portal ra body: modal được render bên trong card kanban — để tại chỗ thì
  // `fixed` bị khung cha giữ lại (mobile bị cắt mép, cuộn trong ô ~400px).
  // Bố cục theo "Inspector" của styleguide TD Games Work: header trắng (danh tính + trạng thái
  // + hành động), thân nền canvas chia nhóm thẻ trắng, cột phải là bình luận.
  const ev = app.ai_evaluation;
  const nextRaw = app.status !== "rejected" ? S.next(app.status) : undefined;
  // Không có apps.edit: chỉ còn nút Interview → Offer (nếu có apps.offer).
  const next = nextRaw && canMove(can, app.status, nextRaw) ? nextRaw : undefined;
  const facts = ([
    ["Kinh nghiệm", app.years_experience ? `${app.years_experience} năm` : null],
    ["Lương mong muốn", app.expected_salary],
    ["Hình thức", app.work_type],
    ["Có thể bắt đầu", app.available_from],
    ["Rate / giờ", app.rate_vnd_per_hour != null ? formatRateVnd(app.rate_vnd_per_hour) : app.rate_per_hour],
    ["Ghi chú về giá", app.rate_vnd_per_hour != null ? app.rate_per_hour : null],
    ["Giờ / tuần", app.available_hours_per_week],
  ] as [string, string | null][]).filter((f): f is [string, string] => !!f[1]);
  const appliedAt = new Date(app.created_at).toLocaleString("vi-VN", {
    day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit",
  });

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-stretch justify-center bg-black/60 backdrop-blur-sm md:items-center md:px-4 md:py-6"
      onClick={onClose}
    >
      <div
        className={`flex h-[100dvh] w-full ${showCv ? "max-w-5xl lg:h-[94vh] lg:max-w-[min(1800px,97vw)]" : "max-w-5xl"} flex-col hr-sheet overflow-hidden shadow-2xl md:h-[90vh] md:rounded-2xl md:border md:border-white/15`}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header: danh tính + trạng thái + hành động chính */}
        <div className="border-b border-white/10 px-4 pb-3 pt-4 md:px-6 md:pt-5">
          <div className="flex items-start gap-3">
            <span className="hr-avatar" aria-hidden>{initials(app.full_name)}</span>
            <div className="min-w-0 flex-1">
              <h3 className="text-[21px] font-bold leading-tight tracking-tight text-white">{app.full_name}</h3>
              <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[13px] text-white/50">
                {app.jobs && (canMoveJob ? (
                  // Bấm thẳng vào tên vị trí để đổi — chỗ người dùng nhìn thấy vị trí là chỗ sửa nó.
                  <button
                    type="button"
                    onClick={() => setShowMoveJob(true)}
                    title="Đổi vị trí ứng tuyển"
                    className="inline-flex items-center gap-1 rounded-md border border-dashed border-white/25 px-1.5 py-0.5 text-white/80 transition-colors hover:border-[var(--hr-orange)] hover:text-[var(--hr-orange)]"
                  >
                    {app.jobs.title}
                    <span className="inline-flex items-center gap-0.5 font-semibold text-[var(--hr-orange)]">
                      <ArrowLeftRight className="h-3 w-3" aria-hidden />Đổi
                    </span>
                    <span className="sr-only">vị trí ứng tuyển</span>
                  </button>
                ) : (
                  <span className="text-white/80">{app.jobs.title}</span>
                ))}
                <span>Nộp ngày {new Date(app.created_at).toLocaleDateString("vi-VN", { day: "2-digit", month: "2-digit" })}</span>
                {app.referred_by && <span className="font-semibold text-amber-400">via {app.referred_by}</span>}
              </p>
            </div>
            <button onClick={onClose} aria-label="Đóng" className="hr-icon-btn shrink-0">
              <X className="hr-ico-solo" />
            </button>
          </div>

          <div className="mt-3.5 flex flex-wrap items-center gap-2 md:pl-[52px]">
            {freelance ? (
              <FreelanceControls app={app} onPatch={onPatch} />
            ) : canEdit ? (
              <StatusMenu
                status={app.status}
                saving={saving}
                onMove={onMove}
                onReject={() => setShowRejectModal(true)}
              />
            ) : (
              <span className="hr-status-trigger cursor-default" title="Trạng thái">
                <span className="text-white/50">Trạng thái</span>
                <span className={S.color(app.status)}>{S.label(app.status)}</span>
              </span>
            )}
            {!freelance && next && (
              <button onClick={() => onMove(next)} disabled={saving} className="hr-primary-btn hr-primary-btn--sm">
                Chuyển sang {S.label(next)}
              </button>
            )}
            {canEdit && !freelance && (app.status !== "rejected" ? (
              <button onClick={() => setShowRejectModal(true)} disabled={saving} className="hr-secondary-btn text-red-400">
                <X className="hr-ico" />Reject
              </button>
            ) : (
              <button onClick={() => onMove("new")} disabled={saving} className="hr-secondary-btn">
                <RotateCcw className="hr-ico" />Mở lại hồ sơ
              </button>
            ))}
            {cvLink && (
              <button
                onClick={toggleCv}
                aria-pressed={showCv}
                title={cvEmbed ? "Xem CV ngay cạnh hồ sơ" : "Mở CV ở tab mới"}
                className={`hr-secondary-btn ${showCv ? "text-[var(--hr-orange)]" : ""}`}
              >
                <FileText className="hr-ico" />
                <span className="lg:hidden">Xem CV</span>
                <span className="hidden lg:inline">{showCv ? "Ẩn CV" : "Xem CV"}</span>
              </button>
            )}
            {(can("apps.delete") || canEdit) && (
              <MoreMenu>
                {canEdit && (
                  <button role="menuitem" onClick={() => void convertWorkType()} disabled={saving || converting} className="hr-menu-item">
                    <RefreshCw className="hr-ico" />{freelance ? "Chuyển sang fulltime" : "Chuyển sang freelancer"}
                  </button>
                )}
                {canMoveJob && (
                  <button role="menuitem" onClick={() => setShowMoveJob(true)} disabled={saving} className="hr-menu-item">
                    <ArrowLeftRight className="hr-ico" />Đổi vị trí ứng tuyển
                  </button>
                )}
                {can("apps.delete") && (
                  <button role="menuitem" onClick={onDeleteApp} disabled={saving} className="hr-menu-item text-red-400">
                    <Trash2 className="hr-ico" />Xoá hồ sơ
                  </button>
                )}
              </MoreMenu>
            )}
          </div>
          <div className="mt-2.5 md:pl-[52px]">
            <AssigneeField app={app} onPatch={onPatch} />
          </div>
        </div>

        {/* Body */}
        {/* Mobile: 1 cột, cả thân modal cuộn chung. Desktop: 2 cột cuộn riêng. */}
        <div
          className={`grid min-h-0 flex-1 grid-cols-1 overflow-y-auto overscroll-contain md:overflow-hidden ${
            canComment ? "md:grid-cols-[1fr_360px]" : ""
          } ${
            showCv ? (canComment ? "lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)_340px]" : "lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]") : ""
          }`}
        >
          {/* CV ứng viên — chỉ màn rộng; màn hẹp nút "Xem CV" mở tab mới */}
          {showCv && cvEmbed && (
            <div className="hidden min-h-0 flex-col border-r border-white/10 lg:flex">
              <iframe key={cvEmbed} src={cvEmbed} title={`CV ${app.full_name}`} className="h-full w-full flex-1 bg-white" />
              <div className="flex justify-end border-t border-white/10 px-3 py-1.5">
                <a href={cvLink!} target="_blank" rel="noopener noreferrer" className="text-[12px] text-white/50 hover:text-white/80">
                  Mở tab mới <ArrowUpRight className="hr-ico" />
                </a>
              </div>
            </div>
          )}
          <div className="hr-sheet-body min-w-0 space-y-4 px-4 py-4 md:overflow-y-auto md:px-6 md:py-5">
            {/* Số liệu chính — nhìn lướt là biết */}
            {facts.length > 0 && (
              <div className="hr-group hr-facts flex flex-wrap gap-px overflow-hidden">
                {facts.map(([label, value]) => (
                  <div key={label} className="hr-fact">
                    <p className="text-[12px] text-white/50">{label}</p>
                    <p className="mt-0.5 break-words text-[15px] font-semibold text-white">{value}</p>
                  </div>
                ))}
              </div>
            )}

            {app.rejection_reason && (
              <section className="hr-group px-4 py-3">
                <p className="hr-tag hr-tag--status [--tag:var(--color-red-500)] text-[13px]">Lý do reject</p>
                <p className="mt-1.5 whitespace-pre-wrap text-[13px] leading-relaxed text-white/80">{app.rejection_reason}</p>
              </section>
            )}

            {/* Đánh giá AI */}
            {can("apps.view_ai") && (
            <section className="space-y-2">
              <div className="flex items-center justify-between gap-2 px-1">
                <h4 className="hr-section-title">Đánh giá AI</h4>
                {can("ai.run") && (
                  <button onClick={() => void evaluate()} disabled={evaluating} className="hr-secondary-btn hr-secondary-btn--sm">
                    {evaluating ? "Đang chấm…" : ev ? <><RefreshCw className="hr-ico" />Chấm lại</> : <><Sparkles className="hr-ico" />Chấm bằng AI</>}
                  </button>
                )}
              </div>
              {aiError && <p className="px-1 text-[12px] text-red-400">{aiError}</p>}
              {ev ? (
                <div className="hr-group px-4 py-3.5">
                  <div className="flex items-baseline gap-2.5">
                    <span className={`${scoreColor(ev.score)} text-[26px] font-bold tracking-tight`}>{ev.score}</span>
                    <span className="text-[15px] font-semibold text-white/80">{VERDICT_LABEL[ev.verdict] ?? ev.verdict}</span>
                  </div>
                  {ev.strengths.length > 0 && (
                    <ul className="mt-3 space-y-1.5">
                      {ev.strengths.map((s, i) => (
                        <li key={i} className="flex gap-2 text-[13px] leading-relaxed text-white/85">
                          <CircleCheck className="hr-ico-solo mt-[3px] text-green-400" />
                          <span>{s}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                  {ev.concerns.length > 0 && (
                    <ul className="mt-3 space-y-1.5">
                      {ev.concerns.map((c, i) => (
                        <li key={i} className="flex gap-2 text-[13px] leading-relaxed text-white/85">
                          <CircleAlert className="hr-ico-solo mt-[3px] text-red-400" />
                          <span>{c}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                  {(ev.portfolio_note || ev.portfolio_links?.length) && (
                    <div className="mt-3 space-y-1 border-t border-white/10 pt-3">
                      {ev.portfolio_note && (
                        <p className="flex gap-2 text-[13px] leading-relaxed text-white/75">
                          <ImageIcon className="hr-ico-solo mt-[3px] text-white/50" />
                          <span>{ev.portfolio_note}</span>
                        </p>
                      )}
                      <p className="pl-[26px] text-[12px] text-white/50">
                        {ev.portfolio_links
                          ?.map((l) => {
                            const host = l.url.replace(/^https?:\/\/(www\.)?/, "").split("/")[0];
                            return l.status === "ok"
                              ? `${host}: xem ${l.images_seen} ảnh${l.videos_found ? `, ${l.videos_found} video (không xem)` : ""}`
                              : `${host}: chưa xem — ${l.reason ?? l.status}`;
                          })
                          .join(" · ")}
                      </p>
                    </div>
                  )}
                </div>
              ) : (
                <p className="hr-group px-4 py-3 text-[13px] text-white/50">
                  {can("ai.run") ? "Chưa chấm. Bấm “Chấm bằng AI” để AI đọc CV và portfolio." : "Chưa chấm."}
                </p>
              )}
            </section>
            )}

            {/* Ghi chú nội bộ */}
            {can("apps.view_notes") && (
            <section className="space-y-2">
              <h4 className="hr-section-title px-1">Ghi chú</h4>
              <div className="hr-group px-4 py-3">
                {/* Tự giãn theo nội dung (tối đa 60vh rồi mới cuộn) — note dài bị bó 2 dòng rất khó đọc. */}
                <textarea
                  ref={noteRef}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  rows={2}
                  className="hr-bare-input w-full resize-none text-[14px] leading-relaxed text-white placeholder:text-white/30"
                  style={{ maxHeight: "60vh" }}
                  readOnly={!canEdit}
                  placeholder={canEdit ? "Ghi chú cho team về ứng viên này…" : "Chưa có ghi chú."}
                />
                {canEdit && note !== (app.admin_notes ?? "") && (
                  <div className="mt-2 flex justify-end gap-2">
                    <button onClick={() => setNote(app.admin_notes ?? "")} disabled={saving} className="hr-secondary-btn">
                      Huỷ
                    </button>
                    <button onClick={() => onSaveNote(note)} disabled={saving} className="hr-primary-btn hr-primary-btn--sm">
                      Lưu ghi chú
                    </button>
                  </div>
                )}
              </div>
            </section>
            )}

            <SubmissionsPanel
              key={app.job_id /* đổi vị trí → tải lại đề test của job mới */}
              appId={app.id}
              review={app.test_review}
              onReview={(test_review) => onPatch({ test_review })}
            />

            <MailScope>
              <InterviewPanel
                appId={app.id}
                candidateName={app.full_name}
                onSessionsChange={(list) =>
                  onPatch({
                    interview_sessions: list.map(({ id, round, title, scheduled_at, mode, meet_url }) => ({
                      id, round, title, scheduled_at, mode, meet_url,
                    })),
                  })
                }
              />
            </MailScope>

            <OfferSection app={app} onPatch={onPatch} />

            <OnboardingSection key={app.id} app={app} onProgress={(onboarding) => onPatch({ onboarding })} />

            <CandidateMailSection
              appId={app.id}
              candidateName={app.full_name}
              rounds={app.interview_sessions ?? []}
              freelance={freelance}
            />

            {/* Liên hệ & hồ sơ */}
            <section className="space-y-2">
              <h4 className="hr-section-title px-1">Liên hệ & hồ sơ</h4>
              <div className="hr-group hr-rows">
                {app.email && <InfoRow label="Email"><InfoLink href={`mailto:${app.email}`}>{app.email}</InfoLink></InfoRow>}
                {app.phone && <InfoRow label="Điện thoại"><InfoLink href={`tel:${app.phone}`}>{app.phone}</InfoLink></InfoRow>}
                {app.cv_url && <InfoRow label="CV"><InfoLink href={app.cv_url}>Mở CV</InfoLink></InfoRow>}
                {app.portfolio_url && <InfoRow label="Portfolio"><InfoLink href={app.portfolio_url}>{app.portfolio_url}</InfoLink></InfoRow>}
                {app.linkedin_url && <InfoRow label="LinkedIn"><InfoLink href={app.linkedin_url}>{app.linkedin_url}</InfoLink></InfoRow>}
                {app.website_url && <InfoRow label="Website"><InfoLink href={app.website_url}>{app.website_url}</InfoLink></InfoRow>}
                {can("apps.view_ai") && <MbtiField app={app} onPatch={onPatch} />}
                {app.source && <InfoRow label="Nguồn">{app.source}</InfoRow>}
                {app.referred_by && <InfoRow label="Người giới thiệu">{app.referred_by}</InfoRow>}
                <InfoRow label="Ngày nộp">{appliedAt}</InfoRow>
              </div>
            </section>

            <DuplicateSection app={app} onPatch={onPatch} />

            {app.message && (
              <section className="space-y-2">
                <h4 className="hr-section-title px-1">Lời nhắn của ứng viên</h4>
                <p className="hr-group whitespace-pre-wrap px-4 py-3 text-[13px] leading-relaxed text-white/80">{app.message}</p>
              </section>
            )}
          </div>

          {/* Right: comments */}
          {canComment && (
            <div className="flex min-w-0 flex-col border-t border-white/10 px-4 py-4 md:overflow-hidden md:border-l md:border-t-0 md:px-5">
              <CommentThread key={app.job_id /* hiện bình luận "Đã chuyển vị trí" */} appId={app.id} listMaxH="max-h-[52vh] md:max-h-none md:flex-1" />
            </div>
          )}
        </div>

        {showMoveJob && (
          <MoveJobDialog
            app={app}
            onDone={(updated) => {
              setShowMoveJob(false);
              onPatch(updated);
            }}
            onCancel={() => setShowMoveJob(false)}
          />
        )}

        {/* Reject modal (inside stopPropagation container) */}
        {showRejectModal && (
          <RejectModal
            appName={app.full_name}
            onConfirm={(reason) => {
              setShowRejectModal(false);
              onMove("rejected", reason);
            }}
            onCancel={() => setShowRejectModal(false)}
          />
        )}
      </div>
    </div>,
    document.body,
  );
}

/** Chữ cái đầu cho avatar: tên tiếng Việt → 2 chữ cuối ("Nguyễn Phương Thảo" → "PT"). */
function initials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return parts.slice(-2).map((p) => p[0]).join("").toUpperCase();
}

function InfoRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="hr-row">
      <span className="hr-row-label">{label}</span>
      <div className="min-w-0 flex-1 break-words">{children}</div>
    </div>
  );
}

function InfoLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className="break-all text-amber-400 hover:underline">
      {children}
      <ArrowUpRight className="hr-ico-solo ml-0.5" />
    </a>
  );
}

/** Đóng popover khi bấm ra ngoài. */
function useDismiss(open: boolean, close: () => void) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) close();
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open, close]);
  return ref;
}

/** Dropdown trạng thái. Nút có nhãn "Trạng thái" + mũi tên để HR thấy rõ là bấm được
 *  (dropdown cũ từng bị tưởng là nhãn tĩnh). */
function StatusMenu({
  status,
  saving,
  onMove,
  onReject,
}: {
  status: ApplicationStatus;
  saving: boolean;
  onMove: (status: ApplicationStatus) => void;
  onReject: () => void;
}) {
  const S = useStatuses();
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  const ref = useDismiss(open, close);

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        disabled={saving}
        onClick={() => setOpen((v) => !v)}
        className="hr-status-trigger"
        title="Đổi trạng thái"
      >
        <span className="text-white/50">Trạng thái</span>
        <span className={S.color(status)}>{S.label(status)}</span>
        <ChevronDown className={`hr-ico-solo transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      {open && (
        <div role="menu" className="hr-menu left-0">
          {S.keys.filter((s) => s !== "rejected" && s !== FREELANCER_STATUS).map((s) => (
            <button
              key={s}
              role="menuitemradio"
              aria-checked={s === status}
              onClick={() => {
                setOpen(false);
                if (s !== status) onMove(s);
              }}
              className="hr-menu-item"
            >
              <span className={S.color(s)}>{S.label(s)}</span>
              {s === status && <Check className="hr-ico-solo ml-auto text-amber-400" />}
            </button>
          ))}
          <div className="hr-menu-sep" />
          {status === "rejected" ? (
            <button role="menuitem" onClick={() => { setOpen(false); onMove("new"); }} className="hr-menu-item">
              <RotateCcw className="hr-ico" />Mở lại hồ sơ
            </button>
          ) : (
            <button role="menuitem" onClick={() => { setOpen(false); onReject(); }} className="hr-menu-item text-red-400">
              <X className="hr-ico" />Reject…
            </button>
          )}
        </div>
      )}
    </div>
  );
}

/** Nút ⋯ chứa hành động ít dùng / nguy hiểm (xoá). */
function MoreMenu({ children }: { children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  const ref = useDismiss(open, close);
  return (
    <div ref={ref} className="relative ml-auto">
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label="Thêm"
        onClick={() => setOpen((v) => !v)}
        className="hr-icon-btn"
      >
        <Ellipsis className="hr-ico-solo" />
      </button>
      {open && (
        <div role="menu" className="hr-menu right-0" onClick={() => setOpen(false)}>
          {children}
        </div>
      )}
    </div>
  );
}

function AppCard({
  app,
  onUpdate,
  onDelete,
}: {
  app: Application;
  onUpdate: (id: string, patch: Partial<Application>) => void;
  onDelete: (id: string) => void;
}) {
  const S = useStatuses();
  const mail = useCandidateMail();
  const { can } = useHrSession();
  const canEdit = can("apps.edit");
  const [saving, setSaving] = useState(false);
  const [showNote, setShowNote] = useState(false);
  const [showModal, setShowModal] = useState(false);
  const [showRejectModal, setShowRejectModal] = useState(false);
  const [note, setNote] = useState(app.admin_notes ?? "");

  async function move(status: ApplicationStatus, rejection_reason?: string) {
    if (status === app.status) return;
    setSaving(true);
    try {
      const extra = await patchStatus(app.id, status, rejection_reason, can("apps.edit"));
      if (extra) {
        onUpdate(app.id, { status, rejection_reason: status === "rejected" ? (rejection_reason ?? null) : null, ...extra } as Partial<Application>);
        promptMailForStatus(mail.prompt, app, status);
      }
    } finally {
      setSaving(false);
    }
  }

  async function deleteApp() {
    if (!confirm(`Delete application from "${app.full_name}"? This cannot be undone.`)) return;
    setSaving(true);
    try {
      const res = await hrFetch(`/api/hr/applications/${app.id}`, {
        method: "DELETE",
      });
      if (res.ok) onDelete(app.id);
    } finally {
      setSaving(false);
    }
  }

  async function saveNote(newNote: string) {
    setSaving(true);
    try {
      await hrFetch(`/api/hr/applications/${app.id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ admin_notes: newNote }),
      });
      onUpdate(app.id, { admin_notes: newNote });
      setShowNote(false);
    } finally {
      setSaving(false);
    }
  }

  const nextRaw = S.next(app.status);
  const nextStatus = nextRaw && canMove(can, app.status, nextRaw) ? nextRaw : undefined;
  // Vòng PV sắp tới gần nhất (giữ hiển thị tới 2 tiếng sau giờ hẹn — đang PV dở).
  const [now] = useState(() => Date.now());
  const nextInterview = (app.interview_sessions ?? [])
    .filter((s) => s.scheduled_at && new Date(s.scheduled_at).getTime() > now - 2 * 3_600_000)
    .sort((a, b) => a.scheduled_at!.localeCompare(b.scheduled_at!))[0];
  const [dragging, setDragging] = useState(false);
  // Modal/note editor là DOM con của card — tắt draggable khi chúng mở, kẻo
  // bôi đen text trong textarea bị trình duyệt hiểu thành kéo cả card.
  // Không có apps.edit: chỉ kéo được thẻ Interview (sang Offer) nếu có apps.offer.
  const mayMove = canEdit || (can("apps.offer") && app.status === "interview");
  const canDrag = mayMove && !saving && !showNote && !showModal && !showRejectModal;

  return (
    <div
      draggable={canDrag}
      onDragStart={(e) => {
        e.dataTransfer.setData(DRAG_MIME, app.id);
        e.dataTransfer.effectAllowed = "move";
        setDragging(true);
      }}
      onDragEnd={() => setDragging(false)}
      className={`hr-card rounded-lg border border-white/10 bg-white/[0.04] p-3 space-y-2 hover:border-white/20 transition-colors ${
        canDrag ? "cursor-grab active:cursor-grabbing" : ""
      } ${dragging ? "opacity-40" : ""} ${saving ? "opacity-60" : ""}`}
    >
      {/* Name + date */}
      <div className="flex items-start justify-between gap-2">
        <button
          onClick={() => setShowModal(true)}
          className="text-left text-sm font-semibold text-white leading-tight hover:text-amber-300 transition-colors"
        >
          {app.full_name}
        </button>
        <div className="flex shrink-0 items-center gap-1.5">
          <span className="text-[10px] text-white/40">{timeAgo(app.created_at)}</span>
          <AssigneeBadge id={app.assignee_user_id} />
        </div>
      </div>

      {/* Job title */}
      {app.jobs && (
        <p className="text-xs text-white/55 truncate">{app.jobs.title}</p>
      )}

      {/* Tags row */}
      <div className="flex flex-wrap gap-1.5">
        {app.test_review ? (
          <span
            className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${
              app.test_review.verdict === "pass"
                ? "border-green-500/40 bg-green-500/10 text-green-300"
                : app.test_review.verdict === "fail"
                  ? "border-red-500/40 bg-red-500/10 text-red-300"
                  : "border-yellow-500/40 bg-yellow-500/10 text-yellow-300"
            }`}
            title={app.test_review.reviewer ? `Leader: ${app.test_review.reviewer}` : undefined}
          >
            <ClipboardCheck className="hr-ico" />Test {app.test_review.score}/10
          </span>
        ) : (app.test_submissions?.[0]?.count ?? 0) > 0 ? (
          <span className="rounded-full border border-orange-500/40 bg-orange-500/10 px-2 py-0.5 text-[10px] font-bold text-orange-300">
            <ClipboardCheck className="hr-ico" />Chờ chấm
          </span>
        ) : null}
        {nextInterview && (
          <span
            className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${
              nextInterview.mode === "online"
                ? "border-blue-500/40 bg-blue-500/10 text-blue-300"
                : "border-amber-500/30 bg-amber-500/10 text-amber-300"
            }`}
            title={nextInterview.meet_url ?? (nextInterview.title ?? `Vòng ${nextInterview.round}`)}
          >
            <CalendarDays className="hr-ico" />{formatInterviewTime(nextInterview.scheduled_at!)} · {nextInterview.mode === "online" ? "Online" : "Offline"}
          </span>
        )}
        {app.ai_score != null && (
          <span
            className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${scoreColor(app.ai_score)}`}
            title={app.ai_evaluation ? VERDICT_LABEL[app.ai_evaluation.verdict] : undefined}
          >
            AI {app.ai_score}
          </span>
        )}
        {app.offer_approval_status === "pending" && (
          <span
            className="rounded-full border border-orange-500/40 bg-orange-500/10 px-2 py-0.5 text-[10px] font-bold text-orange-300"
            title="Thư mời nhận việc đang chờ Sếp duyệt"
          >
            Chờ duyệt offer
          </span>
        )}
        {app.onboarding && <OnboardingBadge o={app.onboarding} />}
        <DuplicateBadges app={app} />
        {app.referred_by && (
          <span className="rounded-full border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-[10px] font-bold text-amber-300">
            via {app.referred_by}
          </span>
        )}
        {app.cv_url && (
          <a
            href={app.cv_url}
            target="_blank"
            rel="noopener noreferrer"
            className="rounded-full border border-white/15 px-2 py-0.5 text-[10px] text-white/60 hover:text-white transition-colors"
          >
            CV ↗
          </a>
        )}
        {app.portfolio_url && (
          <a
            href={app.portfolio_url}
            target="_blank"
            rel="noopener noreferrer"
            className="rounded-full border border-white/15 px-2 py-0.5 text-[10px] text-white/60 hover:text-white transition-colors"
          >
            Portfolio ↗
          </a>
        )}
      </div>

      {/* Rejection reason preview */}
      {app.status === "rejected" && app.rejection_reason && (
        <p className="text-[11px] text-red-400/70 italic truncate">
          <X className="hr-ico" />{app.rejection_reason}
        </p>
      )}

      {/* Note preview */}
      {app.admin_notes && !showNote && (
        <p className="text-[11px] text-white/40 italic truncate">
          <MessageSquare className="hr-ico" />{app.admin_notes}
        </p>
      )}

      {/* Inline note editor */}
      {showNote && (
        <div className="space-y-1">
          <textarea
            value={note}
            onChange={(e) => setNote(e.target.value)}
            rows={2}
            className="w-full rounded border border-white/15 bg-white/5 px-2 py-1.5 text-xs text-white placeholder:text-white/30 focus:outline-none"
            placeholder="Add a note…"
          />
          <div className="flex gap-1">
            <button
              onClick={() => void saveNote(note)}
              disabled={saving}
              className="rounded bg-amber-600 px-2 py-0.5 text-[10px] font-bold hover:bg-amber-500 disabled:opacity-40"
            >
              Save
            </button>
            <button
              onClick={() => { setShowNote(false); setNote(app.admin_notes ?? ""); }}
              className="rounded border border-white/15 px-2 py-0.5 text-[10px] text-white/60 hover:bg-white/5"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {/* Action buttons (ẩn cả hàng khi không có quyền thao tác nào) */}
      {(nextStatus || canEdit || can("apps.delete")) && (
      <div className="flex flex-wrap gap-1 pt-0.5">
        {nextStatus && (
          <button
            onClick={() => move(nextStatus)}
            disabled={saving}
            className="rounded border border-white/20 px-2 py-0.5 text-[10px] font-bold text-white/80 hover:bg-white/10 disabled:opacity-40 transition-colors"
          >
            → {S.label(nextStatus)}
          </button>
        )}
        {canEdit && app.status !== "rejected" && (
          <button
            onClick={() => setShowRejectModal(true)}
            disabled={saving}
            className="rounded border border-red-500/30 px-2 py-0.5 text-[10px] font-bold text-red-400 hover:bg-red-500/10 disabled:opacity-40 transition-colors"
          >
            <X className="hr-ico" />Reject
          </button>
        )}
        {canEdit && app.status === "rejected" && (
          <button
            onClick={() => move("new")}
            disabled={saving}
            className="rounded border border-white/20 px-2 py-0.5 text-[10px] font-bold text-white/60 hover:bg-white/10 disabled:opacity-40"
          >
            <RotateCcw className="hr-ico" />Reopen
          </button>
        )}
        {canEdit && can("apps.view_notes") && (
          <button
            onClick={() => setShowNote((v) => !v)}
            className="rounded border border-white/15 px-2 py-0.5 text-[10px] text-white/50 hover:bg-white/5"
          >
            {showNote ? <X className="hr-ico-solo" /> : <MessageSquare className="hr-ico-solo" />}
          </button>
        )}
        {can("apps.delete") && (
          <button
            onClick={deleteApp}
            disabled={saving}
            className="rounded border border-white/10 px-2 py-0.5 text-[10px] text-white/30 hover:border-red-500/40 hover:text-red-400 transition-colors disabled:opacity-40"
            title="Delete application"
          >
            <Trash2 className="hr-ico-solo" />
          </button>
        )}
      </div>
      )}

      {/* Candidate modal */}
      {showModal && (
        <CandidateModal
          app={app}
          saving={saving}
          onMove={(status, reason) => void move(status, reason)}
          onDeleteApp={() => void deleteApp()}
          onSaveNote={(n) => { setNote(n); void saveNote(n); }}
          onPatch={(patch) => onUpdate(app.id, patch)}
          onClose={() => setShowModal(false)}
        />
      )}

      {/* Reject modal */}
      {showRejectModal && (
        <RejectModal
          appName={app.full_name}
          onConfirm={(reason) => {
            setShowRejectModal(false);
            void move("rejected", reason);
          }}
          onCancel={() => setShowRejectModal(false)}
        />
      )}
    </div>
  );
}

/** Mở CandidateModal ngoài pipeline (vd. từ bảng xếp hạng) — tự lo move / note / xoá. */
function CandidateModalHost({
  app,
  onUpdate,
  onDelete,
  onClose,
}: {
  app: Application;
  onUpdate: (id: string, patch: Partial<Application>) => void;
  onDelete: (id: string) => void;
  onClose: () => void;
}) {
  const mail = useCandidateMail();
  const { can } = useHrSession();
  const [saving, setSaving] = useState(false);

  async function move(status: ApplicationStatus, rejection_reason?: string) {
    if (status === app.status) return;
    setSaving(true);
    try {
      const extra = await patchStatus(app.id, status, rejection_reason, can("apps.edit"));
      if (extra) {
        onUpdate(app.id, { status, rejection_reason: status === "rejected" ? (rejection_reason ?? null) : null, ...extra } as Partial<Application>);
        promptMailForStatus(mail.prompt, app, status);
      }
    } finally {
      setSaving(false);
    }
  }

  async function deleteApp() {
    if (!confirm(`Delete application from "${app.full_name}"? This cannot be undone.`)) return;
    setSaving(true);
    try {
      const res = await hrFetch(`/api/hr/applications/${app.id}`, { method: "DELETE" });
      if (res.ok) { onDelete(app.id); onClose(); }
    } finally {
      setSaving(false);
    }
  }

  async function saveNote(newNote: string) {
    setSaving(true);
    try {
      await hrFetch(`/api/hr/applications/${app.id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ admin_notes: newNote }),
      });
      onUpdate(app.id, { admin_notes: newNote });
    } finally {
      setSaving(false);
    }
  }

  return (
    <CandidateModal
      app={app}
      saving={saving}
      onMove={(status, reason) => void move(status, reason)}
      onDeleteApp={() => void deleteApp()}
      onSaveNote={(n) => void saveNote(n)}
      onPatch={(patch) => onUpdate(app.id, patch)}
      onClose={onClose}
    />
  );
}

// ── Pipeline view ─────────────────────────────────────────────────────────────

function PipelineView({
  apps,
  onUpdate,
  onDelete,
}: {
  apps: Application[];
  onUpdate: (id: string, patch: Partial<Application>) => void;
  onDelete: (id: string) => void;
}) {
  const S = useStatuses();
  const mail = useCandidateMail();
  const { me, can } = useHrSession();
  // Kế toán chỉ thấy cột từ Interview trở đi (trừ nhóm loại) + cột nào đang có thẻ của mình (vd. đã có offer_status).
  const columnKeys = useMemo(() => {
    // Cột Freelancer không hiện — hồ sơ freelancer ở tab Freelancer (2026-11-05).
    const keys = S.keys.filter((k) => k !== FREELANCER_STATUS);
    if (me?.role !== "accountant") return keys;
    const allowed = new Set<string>(accountantStatusKeys(S.list));
    for (const a of apps) allowed.add(a.status);
    return keys.filter((k) => allowed.has(k));
  }, [me?.role, S, apps]);
  const [overCol, setOverCol] = useState<ApplicationStatus | null>(null);
  const [pendingReject, setPendingReject] = useState<Application | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Cột thu gọn — nhớ qua localStorage, mặc định thu gọn Rejected (cột dài nhất).
  // PipelineView chỉ render phía client sau khi đăng nhập (sau khi có phiên) → đọc localStorage ngay được.
  const [collapsed, setCollapsed] = useState<ApplicationStatus[]>(() => {
    try {
      const raw = localStorage.getItem(COLLAPSED_KEY);
      if (raw) return JSON.parse(raw) as ApplicationStatus[];
    } catch { /* bỏ qua giá trị hỏng */ }
    return ["rejected"];
  });
  function toggleCollapsed(status: ApplicationStatus) {
    setCollapsed((prev) => {
      const next = prev.includes(status) ? prev.filter((s) => s !== status) : [...prev, status];
      try { localStorage.setItem(COLLAPSED_KEY, JSON.stringify(next)); } catch { /* private mode */ }
      return next;
    });
  }

  // Optimistic: đổi cột ngay, lỗi thì trả về chỗ cũ.
  async function moveTo(app: Application, status: ApplicationStatus, reason?: string) {
    const prev = { status: app.status, rejection_reason: app.rejection_reason };
    onUpdate(app.id, {
      status,
      rejection_reason: status === "rejected" ? (reason ?? null) : null,
    } as Partial<Application>);
    setError(null);
    let extra: Partial<Application> | null = null;
    try {
      extra = await patchStatus(app.id, status, reason, can("apps.edit"));
    } catch {
      extra = null;
    }
    if (!extra) {
      onUpdate(app.id, prev as Partial<Application>);
      setError(`Không chuyển được "${app.full_name}" sang ${S.label(status)} — thử lại.`);
    } else {
      if (Object.keys(extra).length) onUpdate(app.id, extra);
      promptMailForStatus(mail.prompt, app, status);
    }
  }

  function handleDrop(e: React.DragEvent, status: ApplicationStatus) {
    e.preventDefault();
    setOverCol(null);
    const id = e.dataTransfer.getData(DRAG_MIME);
    const app = apps.find((a) => a.id === id);
    if (!app || app.status === status) return;
    // Chặn sớm ở client hướng kéo không có quyền (server vẫn kiểm lại).
    if (!canMove(can, app.status, status)) {
      setError(MOVE_DENIED);
      return;
    }
    // Vào Rejected vẫn hỏi lý do (KPI rejection cần dữ liệu này).
    if (status === "rejected") setPendingReject(app);
    else void moveTo(app, status);
  }

  return (
    <>
    {error && (
      <div className="mb-3 flex items-center justify-between rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-300">
        <span>{error}</span>
        <button onClick={() => setError(null)} className="text-red-300/70 hover:text-red-200"><X className="hr-ico-solo" /></button>
      </div>
    )}
    {/* Kiểu ClickUp: 1 hàng ngang cuộn được, cột rộng cố định, mỗi cột tự cuộn dọc.
        Thêm bao nhiêu status cũng không rớt hàng. Cột có thể thu gọn thành dải hẹp. */}
    <div className="-mx-1 flex h-[calc(100dvh-150px)] min-h-[420px] snap-x snap-mandatory scroll-px-1 gap-3 overflow-x-auto overflow-y-hidden px-1 pb-3 sm:h-[calc(100vh-180px)] sm:snap-none">
      {columnKeys.map((status) => {
        const col = apps.filter((a) => a.status === status);
        const isCollapsed = collapsed.includes(status);
        const dropProps = {
          onDragOver: (e: React.DragEvent) => {
            if (!e.dataTransfer.types.includes(DRAG_MIME)) return;
            e.preventDefault();
            e.dataTransfer.dropEffect = "move";
            if (overCol !== status) setOverCol(status);
          },
          onDragLeave: (e: React.DragEvent) => {
            // Chỉ bỏ highlight khi rời hẳn cột, không phải khi đi qua card con.
            if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOverCol(null);
          },
          onDrop: (e: React.DragEvent) => handleDrop(e, status),
        };
        const ring = overCol === status ? "bg-white/[0.06] ring-1 ring-amber-500/50" : "";

        if (isCollapsed) {
          return (
            <button
              key={status}
              type="button"
              {...dropProps}
              onClick={() => toggleCollapsed(status)}
              title={`Mở rộng ${S.label(status)}`}
              className={`hr-lane flex w-10 shrink-0 snap-start flex-col items-center gap-3 rounded-xl border border-white/10 bg-white/[0.02] py-3 transition-colors hover:bg-white/[0.05] ${ring}`}
            >
              <span className="text-xs font-bold text-white/50">{col.length}</span>
              <span
                className={`rounded-full border px-0.5 py-2.5 text-[10px] font-bold uppercase tracking-wider [writing-mode:vertical-rl] ${S.color(status)}`}
              >
                {S.label(status)}
              </span>
            </button>
          );
        }

        return (
          <div
            key={status}
            {...dropProps}
            className={`hr-lane flex w-[85vw] max-w-[320px] shrink-0 snap-start flex-col gap-2 rounded-xl p-1 transition-colors sm:w-[272px] ${ring}`}
          >
            {/* Column header */}
            <div className="flex items-center justify-between gap-2 px-1">
              <span
                className={`hr-lane-title truncate rounded-full border px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider ${S.color(status)}`}
              >
                {S.label(status)}
              </span>
              <div className="flex items-center gap-1.5">
                <span className="text-xs font-bold text-white/50">{col.length}</span>
                <button
                  type="button"
                  onClick={() => toggleCollapsed(status)}
                  title="Thu gọn cột"
                  className="rounded px-1 text-xs text-white/30 hover:bg-white/10 hover:text-white/70"
                >
                  <ChevronsLeft className="hr-ico-solo" />
                </button>
              </div>
            </div>
            {/* Cards — cuộn dọc riêng trong cột */}
            <div className="min-h-[60px] flex-1 space-y-2 overflow-y-auto pr-0.5">
              {col.length === 0 && (
                <div className="rounded-lg border border-dashed border-white/10 py-4 text-center text-[10px] text-white/20">
                  Empty
                </div>
              )}
              {col.map((app) => (
                <AppCard key={app.id} app={app} onUpdate={onUpdate} onDelete={onDelete} />
              ))}
            </div>
          </div>
        );
      })}
    </div>
    {pendingReject && (
      <RejectModal
        appName={pendingReject.full_name}
        onConfirm={(reason) => {
          const app = pendingReject;
          setPendingReject(null);
          void moveTo(app, "rejected", reason);
        }}
        onCancel={() => setPendingReject(null)}
      />
    )}
    </>
  );
}

// ── KPI view ──────────────────────────────────────────────────────────────────

function KPIView({ apps }: { apps: Application[] }) {
  // Rejection reason stats
  const rejectionStats = useMemo(() => {
    const map = new Map<string, number>();
    for (const app of apps) {
      if (app.status === "rejected" && app.rejection_reason) {
        const key = app.rejection_reason;
        map.set(key, (map.get(key) ?? 0) + 1);
      }
    }
    return [...map.entries()]
      .map(([reason, count]) => ({ reason, count }))
      .sort((a, b) => b.count - a.count);
  }, [apps]);

  const totalRejected = apps.filter((a) => a.status === "rejected").length;
  const withReason = apps.filter((a) => a.status === "rejected" && a.rejection_reason).length;

  const S = useStatuses();
  const wonKeys = S.list.filter((st) => st.kind === "won").map((st) => st.key);
  const rows = useMemo(() => {
    const map = new Map<string, { total: number; counts: Record<string, number> }>();
    for (const app of apps) {
      const key = app.referred_by ?? "(direct)";
      if (!map.has(key)) map.set(key, { total: 0, counts: {} });
      const row = map.get(key)!;
      row.total += 1;
      row.counts[app.status] = (row.counts[app.status] ?? 0) + 1;
    }
    return [...map.entries()]
      .map(([name, r]) => ({ name, ...r }))
      .sort((a, b) => b.total - a.total);
  }, [apps]);
  const textColor = (k: string) => S.color(k).split(" ").find((c) => c.startsWith("text-")) ?? "";

  if (rows.length === 0) {
    return <p className="py-8 text-center text-sm text-white/40">No applications yet.</p>;
  }

  return (
    <div className="space-y-6">
    <div className="overflow-x-auto rounded-xl border border-white/10">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-white/10 text-[10px] uppercase tracking-wider text-white/40">
            <th className="px-4 py-3 text-left">Referrer</th>
            <th className="px-3 py-3 text-center">Total</th>
            {S.list.map((st) => (
              <th key={st.key} className="px-3 py-3 text-center">{st.label}</th>
            ))}
            <th className="px-3 py-3 text-center">Won %</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => {
            const won = wonKeys.reduce((n, k) => n + (row.counts[k] ?? 0), 0);
            const offerRate = row.total > 0 ? Math.round((won / row.total) * 100) : 0;
            return (
              <tr
                key={row.name}
                className={`border-b border-white/5 hover:bg-white/[0.02] transition-colors ${
                  i % 2 === 0 ? "" : "bg-white/[0.015]"
                }`}
              >
                <td className="px-4 py-3 font-medium text-white">
                  {row.name === "(direct)" ? (
                    <span className="text-white/40 italic">{row.name}</span>
                  ) : (
                    <span className="whitespace-nowrap rounded-full border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-xs font-bold text-amber-300">
                      {row.name}
                    </span>
                  )}
                </td>
                <td className="px-3 py-3 text-center font-bold text-white">{row.total}</td>
                {S.list.map((st) => (
                  <td key={st.key} className={`px-3 py-3 text-center ${textColor(st.key)}`}>
                    {row.counts[st.key] || "—"}
                  </td>
                ))}
                <td className="px-3 py-3 text-center">
                  {offerRate > 0 ? (
                    <span className="font-bold text-green-400">{offerRate}%</span>
                  ) : (
                    <span className="text-white/30">—</span>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>

    {/* Rejection Reasons Breakdown */}
    {totalRejected > 0 && (
      <div className="rounded-xl border border-white/10 p-5 space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-bold text-white">Rejection Reasons</h3>
          <span className="text-[10px] text-white/40">
            {withReason}/{totalRejected} rejected with reason ({totalRejected > 0 ? Math.round((withReason / totalRejected) * 100) : 0}%)
          </span>
        </div>

        {rejectionStats.length === 0 ? (
          <p className="text-xs text-white/30 italic">No rejection reasons recorded yet.</p>
        ) : (
          <div className="space-y-2">
            {rejectionStats.map(({ reason, count }) => {
              const pct = totalRejected > 0 ? Math.round((count / totalRejected) * 100) : 0;
              return (
                <div key={reason} className="space-y-1">
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-xs text-white/70 truncate flex-1">{reason}</span>
                    <span className="shrink-0 text-xs font-bold text-red-300">
                      {count} <span className="text-white/30 font-normal">({pct}%)</span>
                    </span>
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-white/5">
                    <div
                      className="h-full rounded-full bg-red-500/50 transition-all"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    )}
    </div>
  );
}

// ── JobsView ──────────────────────────────────────────────────────────────────

const JOB_TYPES: JobType[] = ["fulltime", "parttime", "remote", "freelancer"];

type JobDraft = {
  title: string; type: JobType; location: string; level: string;
  salary: string; summary: string; description: string;
  categories: string; requirements: string; responsibilities: string;
  nice_to_have: string; skills: string; image_url: string; is_active: boolean;
  accepts_freelance: boolean;
  /** "YYYY-MM-DD" hoặc "" (không có hạn). */
  apply_deadline: string;
};

const EMPTY_DRAFT: JobDraft = {
  title: "", type: "fulltime", location: "", level: "", salary: "",
  summary: "", description: "", categories: "", requirements: "",
  responsibilities: "", nice_to_have: "", skills: "", image_url: "", is_active: true,
  accepts_freelance: false, apply_deadline: "",
};

function jobToDraft(j: Job): JobDraft {
  return {
    title: j.title, type: j.type, location: j.location, level: j.level,
    salary: j.salary, summary: j.summary, description: j.description,
    categories: j.categories.join(", "),
    requirements: j.requirements.join("\n"),
    responsibilities: j.responsibilities.join("\n"),
    nice_to_have: j.nice_to_have.join("\n"),
    skills: j.skills.join(", "),
    image_url: j.image_url, is_active: j.is_active,
    accepts_freelance: j.accepts_freelance === true,
    apply_deadline: j.apply_deadline ?? "",
  };
}

function draftToPayload(d: JobDraft) {
  return {
    title: d.title, type: d.type, location: d.location, level: d.level,
    salary: d.salary, summary: d.summary, description: d.description,
    categories: d.categories.split(",").map((s) => s.trim()).filter(Boolean),
    requirements: d.requirements.split("\n").map((s) => s.trim()).filter(Boolean),
    responsibilities: d.responsibilities.split("\n").map((s) => s.trim()).filter(Boolean),
    nice_to_have: d.nice_to_have.split("\n").map((s) => s.trim()).filter(Boolean),
    skills: d.skills.split(",").map((s) => s.trim()).filter(Boolean),
    image_url: d.image_url, is_active: d.is_active,
    accepts_freelance: d.accepts_freelance,
    apply_deadline: d.apply_deadline || null,
  };
}

const labelCls = "block text-[10px] font-bold uppercase tracking-wider text-white/40 mb-1";
const inputCls = "w-full rounded-lg border border-white/15 bg-white/5 px-3 py-2 text-sm text-white placeholder:text-white/25 focus:border-amber-500/50 focus:outline-none";

function JobImageUpload({
  currentUrl, onUploaded,
}: {
  currentUrl: string; onUploaded: (url: string) => void;
}) {
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);

  async function handleFile(file: File) {
    setUploading(true);
    setError("");
    const data = new FormData();
    data.append("file", file);
    try {
      const res = await hrFetch("/api/hr/upload", {
        method: "POST",
        body: data,
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "Upload failed");
      onUploaded(json.url);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Upload failed");
    } finally {
      setUploading(false);
    }
  }

  return (
    <div className="mt-1 space-y-2">
      {/* Preview */}
      {currentUrl && (
        <div className="relative h-32 w-full overflow-hidden rounded-lg border border-white/10">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={currentUrl} alt="Job" className="h-full w-full object-cover" />
        </div>
      )}
      {/* Upload zone */}
      <div
        className="flex cursor-pointer items-center justify-center gap-2 rounded-lg border border-dashed border-white/20 bg-white/[0.03] px-4 py-3 transition-colors hover:border-amber-500/50 hover:bg-white/5"
        onClick={() => fileRef.current?.click()}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          const file = e.dataTransfer.files?.[0];
          if (file) handleFile(file);
        }}
      >
        {uploading ? (
          <span className="text-xs text-white/50">Uploading...</span>
        ) : (
          <>
            <svg className="h-4 w-4 text-white/30" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M7 16a4 4 0 01-.88-7.903A5 5 0 1115.9 6L16 6a5 5 0 011 9.9M15 13l-3-3m0 0l-3 3m3-3v12" />
            </svg>
            <span className="text-xs text-white/40">
              Drop image or <span className="text-amber-400/70 underline">browse</span>
            </span>
          </>
        )}
      </div>
      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => { const f = e.target.files?.[0]; if (f) handleFile(f); }}
      />
      {error && <p className="text-[11px] text-red-400">{error}</p>}
      <p className="text-[10px] text-white/25 mt-1">
        Recommended: 480 x 320 px (3:2 landscape). Image will be cropped to fit card on /careers.
      </p>
    </div>
  );
}

function JobForm({
  initial, onSave, onCancel,
}: {
  initial: JobDraft;
  onSave: (job: Job) => void; onCancel: () => void;
}) {
  const [d, setD] = useState<JobDraft>(initial);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState("");
  const [showAdvanced, setShowAdvanced] = useState(false);
  const isNew = !("id" in initial);

  function set(k: keyof JobDraft, v: string | boolean) {
    setD((prev) => ({ ...prev, [k]: v }));
  }

  async function save() {
    if (!d.title) { setErr("Title is required"); return; }
    setSaving(true); setErr("");
    try {
      const payload = draftToPayload(d);
      const id: string | undefined = (initial as JobDraft & { id?: string }).id;
      const url = id ? `/api/hr/jobs/${id}` : "/api/hr/jobs";
      const method = id ? "PATCH" : "POST";
      const res = await hrFetch(url, {
        method, headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error);
      onSave(json.job as Job);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Save failed");
    } finally { setSaving(false); }
  }

  return (
    <div className="space-y-4 rounded-xl border border-amber-500/20 bg-white/[0.02] p-5">
      <h3 className="text-sm font-bold text-white">{isNew ? "New Job" : "Edit Job"}</h3>

      {/* Row 1: title + type */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div>
          <label className={labelCls}>Title *</label>
          <input className={inputCls} value={d.title} onChange={(e) => set("title", e.target.value)} placeholder="2D Character Artist" />
        </div>
        <div>
          <label className={labelCls}>Type</label>
          <select className={inputCls} value={d.type} onChange={(e) => set("type", e.target.value as JobType)}>
            {JOB_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
          </select>
        </div>
      </div>

      {/* Row 2: location + level + salary */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div>
          <label className={labelCls}>Location</label>
          <input className={inputCls} value={d.location} onChange={(e) => set("location", e.target.value)} placeholder="Remote / Hanoi" />
        </div>
        <div>
          <label className={labelCls}>Level</label>
          <input className={inputCls} value={d.level} onChange={(e) => set("level", e.target.value)} placeholder="Junior / Senior" />
        </div>
        <div>
          <label className={labelCls}>Salary</label>
          <input className={inputCls} value={d.salary} onChange={(e) => set("salary", e.target.value)} placeholder="$500–$800/month" />
        </div>
      </div>

      {/* Categories + Hạn nộp + Summary */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="sm:col-span-2">
          <label className={labelCls}>Categories (comma-separated)</label>
          <input className={inputCls} value={d.categories} onChange={(e) => set("categories", e.target.value)} placeholder="Art, Animation" />
        </div>
        <div>
          <label className={labelCls}>Hạn nộp (tuỳ chọn)</label>
          <div className="flex gap-1.5">
            <input type="date" className={inputCls} value={d.apply_deadline} onChange={(e) => set("apply_deadline", e.target.value)} />
            {d.apply_deadline && (
              <button type="button" onClick={() => set("apply_deadline", "")} title="Bỏ hạn nộp"
                className="shrink-0 rounded-lg border border-white/15 px-2 text-xs text-white/50 hover:bg-white/5">✕</button>
            )}
          </div>
          <p className="mt-1 text-[10px] text-white/35">Để trống = tuyển đến khi đủ. Có hạn → hiện trên trang job + gửi Google.</p>
        </div>
      </div>
      <div>
        <label className={labelCls}>Summary (shown in detail panel)</label>
        <textarea rows={2} className={inputCls} value={d.summary} onChange={(e) => set("summary", e.target.value)} placeholder="Short overview…" />
      </div>

      {/* Advanced toggle */}
      <button type="button" onClick={() => setShowAdvanced((v) => !v)}
        className="text-[11px] text-white/40 hover:text-white/70 transition-colors">
        {showAdvanced ? "▲ Hide advanced fields" : "▼ Show advanced fields (requirements, skills, image…)"}
      </button>

      {showAdvanced && (
        <div className="space-y-4 border-t border-white/10 pt-4">
          <div>
            <label className={labelCls}>Description (card preview)</label>
            <textarea rows={2} className={inputCls} value={d.description} onChange={(e) => set("description", e.target.value)} />
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className={labelCls}>Requirements (one per line)</label>
              <textarea rows={4} className={inputCls} value={d.requirements} onChange={(e) => set("requirements", e.target.value)} />
            </div>
            <div>
              <label className={labelCls}>Responsibilities (one per line)</label>
              <textarea rows={4} className={inputCls} value={d.responsibilities} onChange={(e) => set("responsibilities", e.target.value)} />
            </div>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className={labelCls}>Nice to have (one per line)</label>
              <textarea rows={3} className={inputCls} value={d.nice_to_have} onChange={(e) => set("nice_to_have", e.target.value)} />
            </div>
            <div>
              <label className={labelCls}>Skills (comma-separated)</label>
              <textarea rows={3} className={inputCls} value={d.skills} onChange={(e) => set("skills", e.target.value)} />
            </div>
          </div>
          <div>
            <label className={labelCls}>Job Image</label>
            <JobImageUpload
              currentUrl={d.image_url}
              onUploaded={(url) => set("image_url", url)}
            />
            <input className={`${inputCls} mt-2`} value={d.image_url} onChange={(e) => set("image_url", e.target.value)} placeholder="https://cdn.tdgamestudio.com/… (or upload above)" />
          </div>
        </div>
      )}

      <JobRulesFields jobId={(initial as JobDraft & { id?: string }).id ?? null} />

      {/* Active + Actions */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/10 pt-3">
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
          <label className="flex cursor-pointer items-center gap-2 text-sm text-white/70">
            <input type="checkbox" checked={d.is_active}
              onChange={(e) => set("is_active", e.target.checked)}
              className="h-4 w-4 accent-amber-500" />
            Publish (visible on /careers)
          </label>
          <label className="flex cursor-pointer items-center gap-2 text-sm text-white/70"
            title="Ứng viên chọn Freelancer: bật → vào cột Freelancer + mail “sẽ xem xét”; tắt → Lưu hồ sơ + mail “chưa mở freelance”">
            <input type="checkbox" checked={d.accepts_freelance}
              onChange={(e) => set("accepts_freelance", e.target.checked)}
              className="h-4 w-4 accent-amber-500" />
            Nhận freelancer
          </label>
        </div>
        <div className="flex gap-2">
          <button onClick={onCancel}
            className="rounded-lg border border-white/15 px-4 py-2 text-xs text-white/60 hover:bg-white/5">
            Cancel
          </button>
          <button onClick={save} disabled={saving}
            className="rounded-lg bg-amber-600 px-5 py-2 text-xs font-bold hover:bg-amber-500 disabled:opacity-40">
            {saving ? "Saving…" : isNew ? "Create Job" : "Save Changes"}
          </button>
        </div>
      </div>
      {err && <p className="text-xs text-red-400">{err}</p>}
    </div>
  );
}

const BASE_URL = typeof window !== "undefined" ? window.location.origin : "https://www.tdgamestudio.com";

function JobsView({ jobs, onUpdate, onCreate, onDelete, apps, onUpdateApp, onDeleteApp }: {
  jobs: Job[];
  onUpdate: (j: Job) => void; onCreate: (j: Job) => void; onDelete: (id: string) => void;
  apps: Application[];
  onUpdateApp: (id: string, patch: Partial<Application>) => void;
  onDeleteApp: (id: string) => void;
}) {
  const S = useStatuses();
  const { can, me } = useHrSession();
  // Link job gắn mã ref của TÀI KHOẢN đang đăng nhập (không còn gõ tay / lưu trình duyệt).
  const ownRef = me?.refCode ?? "";
  // HR tạo link cho headhunter (người ngoài, không có tài khoản): gõ mã của họ → Copy Link dùng mã đó.
  const [hhRef, setHhRef] = useState("");
  // Danh sách người giới thiệu đã có (gợi ý cho ô mã headhunter) + nhắc khi mã mới được thêm tự động.
  const canSeeReferrers = can("referrals.view");
  const canManageReferrers = can("referrals.manage");
  const [knownReferrers, setKnownReferrers] = useState<{ name: string; ref_codes: string[]; active: boolean }[]>([]);
  const [hhNote, setHhNote] = useState("");
  useEffect(() => {
    if (!canSeeReferrers) return;
    let alive = true;
    hrFetch("/api/hr/referrals/referrers")
      .then((r) => (r.ok ? r.json() : { referrers: [] }))
      .then((j) => alive && setKnownReferrers(j.referrers ?? []))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [canSeeReferrers]);
  const refCode = normalizeRefCode(hhRef) ?? ownRef;
  const [rankingId, setRankingId] = useState<string | null>(null);
  const [closeOut, setCloseOut] = useState<{ jobId: string; reason: "filled" | "paused" } | null>(null);
  const moveApps = useContext(AppsMovedContext);
  const [openAppId, setOpenAppId] = useState<string | null>(null);
  const openApp = openAppId ? apps.find((a) => a.id === openAppId) : undefined;
  const [editingId, setEditingId] = useState<string | null>(null);
  const [showCreate, setShowCreate] = useState(false);
  const [toggling, setToggling] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [testsId, setTestsId] = useState<string | null>(null);
  // Leader phụ trách: danh sách lấy từ endpoint riêng (HR không gọi được /api/hr/users).
  const canAssignLeader = can("jobs.assign_leader");
  const [leaders, setLeaders] = useState<{ id: string; display_name: string }[]>([]);
  const [leaderBusy, setLeaderBusy] = useState<string | null>(null);
  const [leaderError, setLeaderError] = useState("");
  useEffect(() => {
    if (!canAssignLeader) return;
    let alive = true;
    hrFetch("/api/hr/users/leaders")
      .then((r) => (r.ok ? r.json() : { leaders: [] }))
      .then((j) => alive && setLeaders(j.leaders ?? []))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [canAssignLeader]);

  async function assignLeader(job: Job, leaderId: string) {
    setLeaderBusy(job.id);
    setLeaderError("");
    try {
      const res = await hrFetch(`/api/hr/jobs/${job.id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ leader_user_id: leaderId || null }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error ?? `HTTP ${res.status}`);
      onUpdate({ ...job, leader_user_id: json.job?.leader_user_id ?? (leaderId || null) });
    } catch (e) {
      setLeaderError(e instanceof Error ? e.message : "Không gán được Leader");
    } finally {
      setLeaderBusy(null);
    }
  }

  function copyLink(job: Job) {
    // Link thẳng trang nộp đơn (mô tả + form); preview link vẫn theo job (generateMetadata của /apply).
    const path = `/apply/${encodeURIComponent(job.slug)}`;
    const url = refCode
      ? `${BASE_URL}${path}?ref=${encodeURIComponent(refCode)}`
      : `${BASE_URL}${path}`;
    navigator.clipboard.writeText(url).then(() => {
      setCopiedId(job.id);
      setTimeout(() => setCopiedId(null), 2000);
    });
    void registerTypedReferrer();
  }

  // Mã headhunter gõ tay chưa có trong danh sách → thêm "chưa phân loại" để Sếp/HR phân loại sau (409 = đã có, bỏ qua).
  async function registerTypedReferrer() {
    const code = normalizeRefCode(hhRef);
    if (!code || !canManageReferrers) return;
    if (knownReferrers.some((r) => r.ref_codes.some((c) => normalizeRefCode(c) === code))) return;
    try {
      const res = await hrFetch("/api/hr/referrals/referrers", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name: code, kind: null, ref_codes: [code] }),
      });
      if (res.status === 201) {
        const j = await res.json().catch(() => ({}));
        if (j.referrer) setKnownReferrers((l) => [...l, { name: j.referrer.name, ref_codes: j.referrer.ref_codes ?? [code], active: true }]);
        setHhNote(`Mã ${code} đã thêm vào danh sách người giới thiệu, chưa phân loại — vào tab Hoa hồng để phân loại.`);
      }
    } catch {
      /* không chặn việc copy link */
    }
  }

  async function toggleActive(job: Job) {
    setToggling(job.id);
    try {
      const res = await hrFetch(`/api/hr/jobs/${job.id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ is_active: !job.is_active }),
      });
      const json = await res.json();
      if (res.ok) onUpdate(json.job as Job);
    } finally { setToggling(null); }
  }

  async function reopenHiring(job: Job) {
    if (!confirm(`Mở tuyển lại “${job.title}”? Ứng viên nộp mới sẽ vào cột New như bình thường.`)) return;
    setToggling(job.id);
    try {
      const res = await hrFetch(`/api/hr/jobs/${job.id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ is_filled: false, is_paused: false }),
      });
      const json = await res.json().catch(() => ({}));
      if (res.ok) onUpdate(json.job as Job);
      else alert(json.error ?? `HTTP ${res.status}`);
    } finally { setToggling(null); }
  }

  async function deleteJob(id: string) {
    if (!confirm("Delete this job? This cannot be undone.")) return;
    const res = await hrFetch(`/api/hr/jobs/${id}`, {
      method: "DELETE",
    });
    if (res.ok) onDelete(id);
  }

  const activeCount = jobs.filter((j) => j.is_active).length;

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <h2 className="text-lg font-bold text-white">Jobs</h2>
          <span className="text-xs text-white/50">{jobs.length} total · {activeCount} active</span>
        </div>
        {!showCreate && (
          <button onClick={() => { setShowCreate(true); setEditingId(null); }}
            className="rounded-lg border border-amber-500/50 px-4 py-2 text-xs font-bold text-amber-400 hover:bg-amber-500/10 transition-colors">
            + New Job
          </button>
        )}
      </div>

      {/* Ref code banner — mã tài khoản, hoặc mã headhunter khi tạo link hộ */}
      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-amber-500/20 bg-amber-500/5 px-4 py-3">
        <span className="text-xs font-bold text-amber-400/80"><Link2 className="hr-ico" />Mã ref của bạn:</span>
        {ownRef ? (
          <code className="rounded-md bg-amber-500/10 px-2 py-1 text-xs text-amber-300">{ownRef}</code>
        ) : (
          <span className="text-[10px] text-white/40 italic">chưa có — nhờ Sếp kiểm tra tab Tài khoản</span>
        )}
        <span className="text-white/20">·</span>
        <label className="flex items-center gap-2 text-[11px] text-white/50">
          Tạo link cho headhunter:
          <input
            value={hhRef}
            onChange={(e) => { setHhRef(e.target.value); setHhNote(""); }}
            list={canSeeReferrers ? "hr-referrer-codes" : undefined}
            placeholder="mã của headhunter, vd. cat-tuong"
            className="w-48 rounded-lg border border-amber-500/30 bg-transparent px-2.5 py-1.5 text-xs text-white placeholder:text-white/25 focus:border-amber-500/60 focus:outline-none"
          />
        </label>
        {canSeeReferrers && (
          <datalist id="hr-referrer-codes">
            {knownReferrers.filter((r) => r.active && r.ref_codes[0]).map((r) => (
              <option key={r.ref_codes[0]} value={r.ref_codes[0]}>{`${r.name} — ${r.ref_codes[0]}`}</option>
            ))}
          </datalist>
        )}
        {hhNote && <span role="status" className="basis-full text-[11px] text-emerald-400">{hhNote}</span>}
        <span className="text-[10px] text-white/40">
          {refCode ? <>Copy Link sẽ gắn <code className="text-amber-300/70">?ref={refCode}</code>{hhRef && normalizeRefCode(hhRef) ? " (headhunter)" : " (của bạn)"}</> : "Copy Link chưa gắn người giới thiệu"}
        </span>
      </div>

      {/* Create form */}
      {showCreate && (
        <JobForm initial={EMPTY_DRAFT}
          onSave={(j) => { onCreate(j); setShowCreate(false); }}
          onCancel={() => setShowCreate(false)} />
      )}

      {/* Job list */}
      {jobs.length === 0 && !showCreate && (
        <p className="py-10 text-center text-sm text-white/30">No jobs yet — create one above.</p>
      )}

      {leaderError && <p role="alert" className="text-[13px] text-red-400">{leaderError}</p>}

      <div className="space-y-2">
        {jobs.map((job) => (
          <div key={job.id} className="rounded-xl border border-white/10 bg-white/[0.03]">
            {/* Row */}
            <div className="flex flex-wrap items-center gap-3 px-4 py-3">
              {/* Status dot */}
              <span className={`h-2 w-2 shrink-0 rounded-full ${job.is_active ? "bg-green-400" : "bg-white/20"}`} />

              {/* Title + meta */}
              <div className="min-w-0 flex-1">
                <span className="font-semibold text-white">{job.title}</span>
                <span className="ml-2 text-xs text-white/40">
                  {job.type} · {job.location || "—"} · {job.level || "—"}
                </span>
                {job.salary && <span className="ml-2 text-xs text-amber-400/70">{job.salary}</span>}
                {job.accepts_freelance && (
                  <span className="ml-2 rounded-full border border-amber-500/30 px-2 py-0.5 text-[10px] text-amber-400/80">Nhận freelancer</span>
                )}
                {job.is_filled && (
                  <span
                    title="Job vẫn hiện trên website; ai nộp thêm vào Lưu hồ sơ + nhận mail báo đã tuyển đủ"
                    className="ml-2 rounded-full border border-teal-500/40 px-2 py-0.5 text-[10px] text-teal-300">Đã tuyển đủ</span>
                )}
                {job.is_paused && (
                  <span
                    title="Job vẫn hiện trên website; ai nộp thêm vào Lưu hồ sơ + nhận mail báo tạm dừng tuyển"
                    className="ml-2 rounded-full border border-orange-500/40 px-2 py-0.5 text-[10px] text-orange-300">Tạm dừng</span>
                )}
              </div>

              {/* Actions */}
              <div className="flex flex-wrap items-center gap-2">
                {/* Leader phụ trách */}
                {canAssignLeader && (
                  <label className="flex items-center gap-1.5 text-[10px] text-white/50">
                    Leader phụ trách
                    <select
                      aria-label={`Leader phụ trách ${job.title}`}
                      value={job.leader_user_id ?? ""}
                      disabled={leaderBusy === job.id}
                      onChange={(e) => void assignLeader(job, e.target.value)}
                      className="rounded-lg border border-white/15 bg-white/5 px-2 py-1 text-[11px] text-white focus:outline-none disabled:opacity-50"
                    >
                      <option value="">Chưa gán</option>
                      {leaders.map((l) => (
                        <option key={l.id} value={l.id}>{l.display_name}</option>
                      ))}
                      {/* Leader đã bị khoá/đổi vai vẫn hiện để select không nhảy về "Chưa gán" sai sự thật. */}
                      {job.leader_user_id && !leaders.some((l) => l.id === job.leader_user_id) && (
                        <option value={job.leader_user_id}>(tài khoản không còn là Leader)</option>
                      )}
                    </select>
                  </label>
                )}

                {/* Toggle active */}
                <button
                  onClick={() => void toggleActive(job)}
                  disabled={toggling === job.id}
                  className={`rounded-full border px-3 py-1 text-[10px] font-bold transition-colors disabled:opacity-40 ${
                    job.is_active
                      ? "border-green-500/40 bg-green-500/10 text-green-400 hover:bg-red-500/10 hover:text-red-400 hover:border-red-500/40"
                      : "border-white/15 text-white/40 hover:border-green-500/40 hover:text-green-400"
                  }`}
                >
                  {job.is_active ? "Published" : "Draft"}
                </button>

                {/* Apply link (open) */}
                <a href={`/apply/${job.slug}`} target="_blank" rel="noopener noreferrer"
                  className="rounded-lg border border-white/15 px-2 py-1 text-[10px] text-white/50 hover:text-white transition-colors"
                  title="Open apply page">
                  ↗
                </a>

                {/* Copy refer link */}
                <button
                  onClick={() => copyLink(job)}
                  title={refCode ? `Copy link with ?ref=${refCode}` : "Copy apply link (no ref code set)"}
                  className={`rounded-lg border px-3 py-1 text-[10px] font-bold transition-colors ${
                    copiedId === job.id
                      ? "border-green-500/40 bg-green-500/10 text-green-400"
                      : refCode
                        ? "border-amber-500/40 bg-amber-500/10 text-amber-400 hover:bg-amber-500/20"
                        : "border-white/15 text-white/40 hover:bg-white/5"
                  }`}
                >
                  {copiedId === job.id ? <><Check className="hr-ico" />Copied!</> : <><Copy className="hr-ico" />Copy Link</>}
                </button>

                {/* Xếp hạng ứng viên phù hợp (AI) */}
                {can("apps.view_ai") && (
                <button
                  onClick={() => setRankingId(rankingId === job.id ? null : job.id)}
                  className={`rounded-lg border px-3 py-1 text-[10px] transition-colors ${
                    rankingId === job.id
                      ? "border-amber-500/40 bg-amber-500/10 text-amber-300"
                      : "border-white/15 text-white/60 hover:bg-white/5"
                  }`}>
                  <Trophy className="hr-ico" />Xếp hạng
                </button>
                )}

                {/* Đã tuyển đủ: bật cờ job + mail "Vị trí đã tuyển đủ" + chuyển ứng viên đang mở sang Lưu hồ sơ.
                    Tạm dừng: tương tự, mail "Vị trí tạm dừng tuyển". Job đã đủ / tạm dừng → "Tuyển lại" (tắt cờ, không mail). */}
                {can("apps.edit") && (job.is_filled || job.is_paused ? (
                  <button
                    onClick={() => void reopenHiring(job)}
                    disabled={toggling === job.id}
                    className="rounded-lg border border-white/15 px-3 py-1 text-[10px] text-white/60 hover:bg-white/5 transition-colors disabled:opacity-40">
                    <RotateCcw className="hr-ico" />Tuyển lại
                  </button>
                ) : (
                  <>
                    <button
                      onClick={() => setCloseOut({ jobId: job.id, reason: "paused" })}
                      className="rounded-lg border border-white/15 px-3 py-1 text-[10px] text-white/60 hover:bg-white/5 transition-colors">
                      <CirclePause className="hr-ico" />Tạm dừng
                    </button>
                    <button
                      onClick={() => setCloseOut({ jobId: job.id, reason: "filled" })}
                      className="rounded-lg border border-white/15 px-3 py-1 text-[10px] text-white/60 hover:bg-white/5 transition-colors">
                      <CircleCheck className="hr-ico" />Đã tuyển đủ
                    </button>
                  </>
                ))}

                {/* Bài test */}
                <button
                  onClick={() => setTestsId(testsId === job.id ? null : job.id)}
                  className={`rounded-lg border px-3 py-1 text-[10px] transition-colors ${
                    testsId === job.id
                      ? "border-cyan-500/40 bg-cyan-500/10 text-cyan-300"
                      : "border-white/15 text-white/60 hover:bg-white/5"
                  }`}>
                  <ClipboardCheck className="hr-ico" />Test
                </button>

                {/* Edit */}
                <button
                  onClick={() => setEditingId(editingId === job.id ? null : job.id)}
                  className="rounded-lg border border-white/15 px-3 py-1 text-[10px] text-white/60 hover:bg-white/5 transition-colors">
                  {editingId === job.id ? "Close" : "Edit"}
                </button>

                {/* Delete */}
                <button onClick={() => void deleteJob(job.id)}
                  className="rounded-lg border border-white/10 px-2 py-1 text-[10px] text-white/30 hover:border-red-500/40 hover:text-red-400 transition-colors">
                  <X className="hr-ico-solo" />
                </button>
              </div>
            </div>

            {/* Inline edit form */}
            {editingId === job.id && (
              <div className="border-t border-white/10 px-4 py-4">
                <JobForm
                  initial={{ ...jobToDraft(job), ...{ id: job.id } } as JobDraft & { id: string }}
                  onSave={(j) => { onUpdate(j); setEditingId(null); }}
                  onCancel={() => setEditingId(null)} />
              </div>
            )}

            {/* Bài test của job */}
            {testsId === job.id && (
              <div className="border-t border-white/10 px-4 py-4">
                <JobTestsPanel jobId={job.id} />
              </div>
            )}

            {/* Bảng xếp hạng */}
            {rankingId === job.id && can("apps.view_ai") && (
              <div className="border-t border-white/10 px-3 py-4 sm:px-4">
                <RankingPanel
                  jobId={job.id}
                  statusLabel={(k) => S.label(k as ApplicationStatus)}
                  statusColor={(k) => S.color(k as ApplicationStatus)}
                  isLost={(k) => S.list.find((st) => st.key === k)?.kind === "lost"}
                  onOpen={setOpenAppId}
                />
              </div>
            )}
          </div>
        ))}
      </div>

      {closeOut && (
        <CloseOutDialog
          jobId={closeOut.jobId}
          reason={closeOut.reason}
          statusLabel={(k) => S.label(k as ApplicationStatus)}
          onClose={() => setCloseOut(null)}
          onMoved={(ids, status) => moveApps(ids, status as ApplicationStatus)}
          onFilled={onUpdate}
        />
      )}

      {openApp && (
        <CandidateModalHost
          app={openApp}
          onUpdate={onUpdateApp}
          onDelete={onDeleteApp}
          onClose={() => setOpenAppId(null)}
        />
      )}
    </div>
  );
}

// ── Data view (filterable table) ─────────────────────────────────────────────

function DataView({
  apps,
  jobs,
  onUpdate,
  onDelete,
}: {
  apps: Application[];
  jobs: Job[];
  onUpdate: (id: string, patch: Partial<Application>) => void;
  onDelete: (id: string) => void;
}) {
  const S = useStatuses();
  const { can } = useHrSession();
  const [filterStatus, setFilterStatus] = useState<string>("all");
  const [filterJob, setFilterJob] = useState<string>("all");
  const [filterSource, setFilterSource] = useState<string>("all");
  const [filterType, setFilterType] = useState<string>("all");
  const [filterDup, setFilterDup] = useState<string>("all");
  const [search, setSearch] = useState("");
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const sources = useMemo(() => {
    const set = new Set<string>();
    for (const a of apps) if (a.source) set.add(a.source);
    return [...set].sort();
  }, [apps]);

  const workTypes = useMemo(() => {
    const set = new Set<string>();
    for (const a of apps) if (a.work_type) set.add(a.work_type);
    return [...set].sort();
  }, [apps]);

  const filtered = useMemo(() => {
    let list = apps;
    if (filterStatus !== "all") list = list.filter((a) => a.status === filterStatus);
    if (filterJob !== "all") list = list.filter((a) => a.job_id === filterJob);
    if (filterSource !== "all") list = list.filter((a) => a.source === filterSource);
    if (filterType !== "all") list = list.filter((a) => a.work_type === filterType);
    if (filterDup === "notify") list = list.filter(needsReferrerNotice);
    else if (filterDup !== "all") list = list.filter((a) => a.duplicate_kind === filterDup);
    if (search) {
      const q = search.toLowerCase();
      list = list.filter(
        (a) =>
          a.full_name.toLowerCase().includes(q) ||
          (a.email ?? "").toLowerCase().includes(q) ||
          (a.phone ?? "").toLowerCase().includes(q) ||
          (a.referred_by ?? "").toLowerCase().includes(q),
      );
    }
    return list.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
  }, [apps, filterStatus, filterJob, filterSource, filterType, filterDup, search]);

  const selectCls = "rounded-lg border border-white/15 bg-white/5 px-2 py-1.5 text-xs text-white focus:border-amber-500/50 focus:outline-none";

  // Chi tiết + thao tác nhanh — dùng chung cho bảng (desktop) và thẻ (mobile).
  const renderDetail = (app: Application) => (
    <>
      <AppDetail app={app} />
      {/* Quick actions */}
      <div className="flex flex-wrap gap-2 mt-3 pt-3 border-t border-white/10">
        {S.next(app.status) && canMove(can, app.status, S.next(app.status)!) && (
          <QuickAction app={app} targetStatus={S.next(app.status)!} onUpdate={onUpdate} />
        )}
        {can("apps.edit") && app.status !== "rejected" && (
          <QuickAction app={app} targetStatus="rejected" onUpdate={onUpdate} variant="reject" />
        )}
        {can("apps.edit") && app.status === "rejected" && (
          <QuickAction app={app} targetStatus="new" onUpdate={onUpdate} variant="reopen" />
        )}
        {can("apps.delete") && (
        <button
          onClick={async () => {
            if (!confirm(`Delete application from "${app.full_name}"? This cannot be undone.`)) return;
            const res = await hrFetch(`/api/hr/applications/${app.id}`, {
              method: "DELETE",
            });
            if (res.ok) onDelete(app.id);
          }}
          className="rounded border border-white/10 px-3 py-1 text-[10px] font-bold text-white/30 hover:border-red-500/40 hover:text-red-400 transition-colors ml-auto"
        >
          <Trash2 className="hr-ico" />Delete
        </button>
        )}
      </div>
    </>
  );

  return (
    <div className="space-y-4">
      {/* Filters */}
      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-white/10 bg-white/[0.02] px-4 py-3">
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder={can("apps.view_contact") ? "Search name, email, phone..." : "Search name..."}
          className="w-56 rounded-lg border border-white/15 bg-white/5 px-3 py-1.5 text-xs text-white placeholder:text-white/25 focus:border-amber-500/50 focus:outline-none"
        />
        <select value={filterStatus} onChange={(e) => setFilterStatus(e.target.value)} className={selectCls}>
          <option value="all">All Status</option>
          {S.keys.filter((s) => s !== FREELANCER_STATUS).map((s) => <option key={s} value={s}>{S.label(s)}</option>)}
        </select>
        <select value={filterJob} onChange={(e) => setFilterJob(e.target.value)} className={selectCls}>
          <option value="all">All Jobs</option>
          {jobs.map((j) => <option key={j.id} value={j.id}>{j.title}</option>)}
        </select>
        <select value={filterType} onChange={(e) => setFilterType(e.target.value)} className={selectCls}>
          <option value="all">All Types</option>
          {workTypes.map((t) => <option key={t} value={t}>{t}</option>)}
        </select>
        <select value={filterSource} onChange={(e) => setFilterSource(e.target.value)} className={selectCls}>
          <option value="all">All Sources</option>
          {sources.map((s) => <option key={s} value={s}>{s}</option>)}
        </select>
        <select value={filterDup} onChange={(e) => setFilterDup(e.target.value)} className={selectCls}>
          <option value="all">Tất cả (trùng)</option>
          <option value="auto_rejected">Tự động từ chối</option>
          <option value="open_duplicate">Nộp trùng</option>
          <option value="returning">Ứng viên cũ</option>
          {can("apps.view_notes") && <option value="notify">Cần báo người giới thiệu</option>}
        </select>
        <span className="text-[10px] text-white/40 ml-auto">{filtered.length} / {apps.length} applicants</span>
      </div>

      {/* Table */}
      {filtered.length === 0 ? (
        <p className="py-10 text-center text-sm text-white/30">No applicants match your filters.</p>
      ) : (
        <>
        {/* Mobile: danh sách thẻ, bấm để mở chi tiết */}
        <div className="space-y-2 sm:hidden">
          {filtered.map((app) => (
            <div key={app.id} className={`rounded-xl border p-3 ${expandedId === app.id ? "border-amber-500/30 bg-amber-500/5" : "border-white/10 bg-white/[0.03]"}`}>
              <button
                onClick={() => setExpandedId(expandedId === app.id ? null : app.id)}
                className="flex w-full items-start justify-between gap-2 text-left"
              >
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-white">{app.full_name}</p>
                  <p className="truncate text-xs text-white/50">{app.jobs?.title ?? "—"}</p>
                </div>
                <div className="flex shrink-0 flex-col items-end gap-1">
                  <span className={`whitespace-nowrap rounded-full border px-2 py-0.5 text-[10px] font-bold ${S.color(app.status)}`}>
                    {S.label(app.status)}
                  </span>
                  <span className="text-[10px] text-white/35">{new Date(app.created_at).toLocaleDateString("vi-VN")}</span>
                </div>
              </button>
              {app.referred_by && (
                <span className="mt-2 inline-block rounded-full border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-[10px] font-bold text-amber-300">
                  via {app.referred_by}
                </span>
              )}
              {expandedId === app.id && <div className="mt-2">{renderDetail(app)}</div>}
            </div>
          ))}
        </div>

        <div className="hidden overflow-x-auto rounded-xl border border-white/10 sm:block">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-white/10 text-[10px] uppercase tracking-wider text-white/40">
                <th className="px-3 py-3 text-left">Name</th>
                <th className="px-3 py-3 text-left">Job</th>
                <th className="px-3 py-3 text-center">Status</th>
                <th className="px-3 py-3 text-center">Type</th>
                <th className="px-3 py-3 text-left">Email</th>
                <th className="px-3 py-3 text-center">Source</th>
                <th className="px-3 py-3 text-center">Referrer</th>
                <th className="px-3 py-3 text-center">Date</th>
                <th className="px-3 py-3 text-center">Links</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((app, i) => (
                <Fragment key={app.id}>
                  <tr
                    onClick={() => setExpandedId(expandedId === app.id ? null : app.id)}
                    className={`border-b border-white/5 cursor-pointer transition-colors hover:bg-white/[0.04] ${
                      i % 2 === 0 ? "" : "bg-white/[0.015]"
                    } ${expandedId === app.id ? "bg-amber-500/5" : ""}`}
                  >
                    <td className="px-3 py-2.5 font-medium text-white">{app.full_name}</td>
                    <td className="px-3 py-2.5 text-white/60 text-xs">{app.jobs?.title ?? "—"}</td>
                    <td className="px-3 py-2.5 text-center">
                      <span className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${S.color(app.status)}`}>
                        {S.label(app.status)}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 text-center text-xs text-white/50">{app.work_type}</td>
                    <td className="px-3 py-2.5 text-xs text-white/50">{app.email ?? "—"}</td>
                    <td className="px-3 py-2.5 text-center text-xs text-white/40">{app.source ?? "—"}</td>
                    <td className="px-3 py-2.5 text-center">
                      {app.referred_by ? (
                        <span className="rounded-full border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-[10px] font-bold text-amber-300">
                          {app.referred_by}
                        </span>
                      ) : <span className="text-xs text-white/25">—</span>}
                    </td>
                    <td className="px-3 py-2.5 text-center text-xs text-white/40">
                      {new Date(app.created_at).toLocaleDateString("vi-VN")}
                    </td>
                    <td className="px-3 py-2.5 text-center">
                      <div className="flex items-center justify-center gap-1" onClick={(e) => e.stopPropagation()}>
                        {app.cv_url && (
                          <a href={app.cv_url} target="_blank" rel="noopener noreferrer"
                            className="rounded border border-white/15 px-1.5 py-0.5 text-[9px] text-white/50 hover:text-white">CV</a>
                        )}
                        {app.portfolio_url && (
                          <a href={app.portfolio_url} target="_blank" rel="noopener noreferrer"
                            className="rounded border border-white/15 px-1.5 py-0.5 text-[9px] text-white/50 hover:text-white">PF</a>
                        )}
                      </div>
                    </td>
                  </tr>
                  {expandedId === app.id && (
                    <tr className="bg-white/[0.02]">
                      <td colSpan={9} className="px-6 py-4">
                        {renderDetail(app)}
                      </td>
                    </tr>
                  )}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
        </>
      )}
    </div>
  );
}

function QuickAction({
  app, targetStatus, onUpdate, variant,
}: {
  app: Application; targetStatus: ApplicationStatus;
  onUpdate: (id: string, patch: Partial<Application>) => void;
  variant?: "reject" | "reopen";
}) {
  const S = useStatuses();
  const mail = useCandidateMail();
  const { can } = useHrSession();
  const [saving, setSaving] = useState(false);
  const [showRejectModal, setShowRejectModal] = useState(false);

  async function move(rejection_reason?: string) {
    setSaving(true);
    try {
      const body: Record<string, unknown> = { status: targetStatus };
      if (rejection_reason !== undefined) body.rejection_reason = rejection_reason;
      if (targetStatus !== "rejected" && can("apps.edit")) body.rejection_reason = null;
      const res = await hrFetch(`/api/hr/applications/${app.id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      if (res.ok) {
        const extra = await serverSideFields(res);
        onUpdate(app.id, { status: targetStatus, rejection_reason: targetStatus === "rejected" ? (rejection_reason ?? null) : null, ...extra } as Partial<Application>);
        promptMailForStatus(mail.prompt, app, targetStatus);
      }
    } finally { setSaving(false); }
  }

  const cls = variant === "reject"
    ? "border-red-500/30 text-red-400 hover:bg-red-500/10"
    : variant === "reopen"
      ? "border-white/20 text-white/60 hover:bg-white/10"
      : "border-white/20 text-white/80 hover:bg-white/10";

  const label = variant === "reject" ? <><X className="hr-ico" />Reject</>
    : variant === "reopen" ? <><RotateCcw className="hr-ico" />Reopen</>
    : `→ ${S.label(targetStatus)}`;

  return (
    <>
      <button
        onClick={() => variant === "reject" ? setShowRejectModal(true) : void move()}
        disabled={saving}
        className={`rounded border px-3 py-1 text-[10px] font-bold transition-colors disabled:opacity-40 ${cls}`}
      >
        {saving ? "..." : label}
      </button>
      {showRejectModal && (
        <RejectModal
          appName={app.full_name}
          onConfirm={(reason) => {
            setShowRejectModal(false);
            void move(reason);
          }}
          onCancel={() => setShowRejectModal(false)}
        />
      )}
    </>
  );
}

/** GET /api/hr/applications/[id]/backups — Sếp/HR thấy tên, vai khác chỉ thấy số lượng. */
type BackupPerson = { id: string; full_name: string; status: string };
type BackupHint =
  | { full: true; pool: BackupPerson[]; open: BackupPerson[] }
  | { full: false; poolCount: number; openCount: number };
const backupTotal = (h: BackupHint) => (h.full ? h.pool.length + h.open.length : h.poolCount + h.openCount);

const OFFER_CHOICES = [
  { key: "pending", label: "Chờ trả lời" },
  { key: "accepted", label: "Đã nhận" },
  { key: "declined", label: "Từ chối" },
] as const;

type OfferApprovalView = {
  status: "draft" | "pending" | "approved" | "changes_requested";
  submitted_by: string | null;
  submitted_at: string | null;
  reviewed_by: string | null;
  reviewed_at: string | null;
  review_note: string | null;
};

/**
 * Khối "Offer" trong hồ sơ — luồng theo bước: ① soạn thư mời nhận việc (PDF) → ② Sếp duyệt (người không phải Sếp
 * bấm "Gửi Sếp duyệt"; Sếp Duyệt / Yêu cầu sửa; Sếp tự lưu thư = đã duyệt) → ③ gửi mail offer (đính kèm PDF)
 * → kết quả offer. Nút chính (cam) đổi theo bước hiện tại. Chỉ hiện khi hồ sơ ở Offer hoặc đã có kết quả.
 */
function OfferSection({ app, onPatch }: { app: Application; onPatch: (patch: Partial<Application>) => void }) {
  const { can, me } = useHrSession();
  const S = useStatuses();
  const moveApps = useContext(AppsMovedContext);
  const { prompt, openOfferLetter, lastSentAt, dialogOpen } = useCandidateMail();
  const [saving, setSaving] = useState(false);
  // Vừa đặt "Đã nhận" + job còn ứng viên mở khác → gợi ý "Báo đã tuyển đủ" (số ứng viên; null = không gợi ý).
  const [filledState, setFilledState] = useState<{ appId: string; n: number } | null>(null);
  const filledHint = filledState?.appId === app.id ? filledState.n : null;
  const setFilledHint = (n: number | null) => setFilledState(n === null ? null : { appId: app.id, n });
  // Vừa đặt "Từ chối" → ứng viên dự phòng cùng job (null = không hiện).
  const openApp = useContext(OpenAppContext);
  // Gợi ý gắn mã hồ sơ: đổi sang ứng viên khác trong cùng hộp thoại thì gợi ý của hồ sơ trước không hiện.
  const [backupState, setBackupHint] = useState<(BackupHint & { appId: string }) | null>(null);
  const backupHint = backupState?.appId === app.id ? backupState : null;
  const [closeOutOpen, setCloseOutOpen] = useState(false);
  const [error, setError] = useState("");
  // Trạng thái bước: thư mời đã lưu chưa (ai, lúc nào, duyệt chưa) + mail offer đã gửi chưa (lần gần nhất).
  const [letter, setLetter] = useState<{ saved: boolean; by: string | null; at: string | null; data: unknown; approval: OfferApprovalView } | null>(null);
  const [reloadTick, setReloadTick] = useState(0);
  // onPatch / nhãn hiện tại đọc qua ref để effect tải không phụ thuộc vào chúng (tránh tải lặp).
  const patchRef = useRef(onPatch);
  const badgeRef = useRef(app.offer_approval_status ?? null);
  useEffect(() => {
    patchRef.current = onPatch;
    badgeRef.current = app.offer_approval_status ?? null;
  });
  const [sentAt, setSentAt] = useState<string | null>(null);
  const [busy, setBusy] = useState<"" | "submit" | "approve" | "changes" | "pdf">("");
  const [noteOpen, setNoteOpen] = useState(false);
  const [note, setNote] = useState("");
  const canSetResult = can("apps.offer");
  const canMail = can("emails.send_offer");
  const canSeeEmails = can("apps.view_emails");
  const isBoss = me?.role === "boss";
  const visible = app.status === "offer" || !!app.offer_status;

  // Tải lại khi đóng hộp thoại thư mời / mail hoặc vừa gửi xong.
  useEffect(() => {
    if (!visible || !canMail || dialogOpen) return;
    let alive = true;
    hrFetch(`/api/hr/applications/${app.id}/offer-letter`)
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        if (!alive || !j) return;
        const approval: OfferApprovalView = (j.approval as OfferApprovalView | undefined) ?? {
          status: "draft", submitted_by: null, submitted_at: null, reviewed_by: null, reviewed_at: null, review_note: null,
        };
        setLetter({ saved: !!j.saved, by: j.updated_by ?? null, at: j.updated_at ?? null, data: j.data, approval });
        // Nhãn "Chờ duyệt offer" trên card theo trạng thái thật (sau khi đóng hộp thoại / duyệt xong).
        const badge = j.saved && approval.status === "pending" ? "pending" : null;
        if (badge !== badgeRef.current) patchRef.current({ offer_approval_status: badge });
      })
      .catch(() => {});
    if (canSeeEmails) {
      hrFetch(`/api/hr/applications/${app.id}/emails`)
        .then((r) => (r.ok ? r.json() : null))
        .then((j) => {
          if (!alive || !j) return;
          const offers = ((j.emails ?? []) as { kind: string; created_at: string }[]).filter((e) => e.kind === "offer");
          setSentAt(offers[0]?.created_at ?? null);
        })
        .catch(() => {});
    }
    return () => {
      alive = false;
    };
  }, [app.id, visible, canMail, canSeeEmails, dialogOpen, lastSentAt, reloadTick]);

  if (!visible) return null;
  if (!canSetResult && !canMail && !app.offer_status) return null;

  async function setResult(v: (typeof OFFER_CHOICES)[number]["key"]) {
    const warn = leaveAcceptedWarning(app.offer_status ?? null, v);
    if (warn && !confirm(warn)) return;
    setSaving(true);
    setError("");
    setBackupHint(null);
    try {
      const res = await hrFetch(`/api/hr/applications/${app.id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ offer_status: v }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error ?? `HTTP ${res.status}`);
      onPatch({ offer_status: j.application?.offer_status ?? v });
      setFilledHint(null);
      if (v === "accepted" && can("apps.edit")) {
        const n = await countOpenCandidates(app.job_id, app.id);
        setFilledHint(n > 0 ? n : null);
      }
      // Ứng viên rút lại → gợi ý người dự phòng cùng job (Lưu hồ sơ trước — có thể đã nhận mail "đã tuyển đủ").
      if (v === "declined") {
        const r = await hrFetch(`/api/hr/applications/${app.id}/backups`).catch(() => null);
        const j = r?.ok ? ((await r.json().catch(() => null)) as BackupHint | null) : null;
        if (j) setBackupHint({ ...j, appId: app.id });
        else setError("Đã lưu kết quả, nhưng không tải được danh sách ứng viên dự phòng");
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Không lưu được kết quả offer");
    } finally {
      setSaving(false);
    }
  }

  /** POST submit / review rồi cập nhật trạng thái duyệt tại chỗ. */
  async function postApproval(kind: "submit" | "approve" | "changes") {
    setBusy(kind);
    setError("");
    try {
      const res = await hrFetch(`/api/hr/applications/${app.id}/offer-letter/${kind === "submit" ? "submit" : "review"}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        // Duyệt gắn với bản thư Sếp đang xem (updated_at lấy từ GET).
        body: JSON.stringify(
          kind === "submit"
            ? {}
            : kind === "approve"
              ? { decision: "approve", updated_at: letter?.at }
              : { decision: "changes", note: note.trim(), updated_at: letter?.at },
        ),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) {
        // Thư vừa được sửa → tải lại bản mới để Sếp xem rồi duyệt.
        if (res.status === 409) {
          setReloadTick((t) => t + 1);
          setNoteOpen(false);
        }
        throw new Error(j.error ?? `HTTP ${res.status}`);
      }
      setLetter((l) => (l ? { ...l, approval: j.approval as OfferApprovalView } : l));
      onPatch({ offer_approval_status: (j.approval as OfferApprovalView).status === "pending" ? "pending" : null });
      setNoteOpen(false);
      setNote("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Không thực hiện được");
    } finally {
      setBusy("");
    }
  }

  async function viewLetter() {
    setBusy("pdf");
    setError("");
    // Xem đúng bản đã tải cùng updated_at (bản Sếp sẽ duyệt), không tải lại bản có thể mới hơn.
    const data = letter?.data;
    const err = data
      ? await openPdfInNewTab(() => fetchPdfBlob(`/api/hr/applications/${app.id}/offer-letter/preview`, data))
      : "Chưa tải được thư";
    if (err) setError(err);
    setBusy("");
  }

  const openLetter = () => openOfferLetter({ appId: app.id, candidateName: app.full_name });
  const openMail = () => prompt({ appId: app.id, candidateName: app.full_name, kind: "offer" });
  const ap = letter?.approval ?? null;
  const step: "loading" | "compose" | "draft" | "pending" | "changes" | "send" | "sent" = !canMail
    ? "sent"
    : letter === null
      ? "loading"
      : !letter.saved
        ? "compose"
        : ap?.status === "approved"
          ? sentAt
            ? "sent"
            : "send"
          : ap?.status === "pending"
            ? "pending"
            : ap?.status === "changes_requested"
              ? "changes"
              : "draft";
  const at = (iso: string | null) => (iso ? `, ${formatInterviewTime(iso)}` : "");

  return (
    <section className="space-y-2" aria-label="Offer">
      <h4 className="hr-section-title px-1">Offer</h4>
      <div className="hr-group space-y-3 px-4 py-3">
        {canMail && (
          <div className="space-y-2">
            <p className="text-[13px] text-white/60">
              {step === "loading" && "Đang kiểm tra thư mời…"}
              {step === "compose" && "Chưa có thư mời nhận việc. Soạn thư trước; thư cần Sếp duyệt rồi mới gửi mail offer (thư PDF tự đính kèm)."}
              {step === "draft" && ap && previousReviewNote(ap) && !isBoss && (
                <span className="block text-white/70">✏️ Sếp yêu cầu sửa (lần trước): {previousReviewNote(ap)}</span>
              )}
              {step === "draft" &&
                (isBoss
                  ? `Thư mời đã lưu${letter?.by ? ` bởi ${letter.by}` : ""}${at(letter?.at ?? null)} — chưa duyệt. Mở thư và bấm Lưu để duyệt.`
                  : `Thư mời đã lưu${letter?.by ? ` bởi ${letter.by}` : ""}${at(letter?.at ?? null)}. Bước tiếp: gửi Sếp duyệt.`)}
              {step === "pending" &&
                `⏳ Chờ Sếp duyệt${ap?.submitted_by ? ` (gửi bởi ${ap.submitted_by}${at(ap.submitted_at)})` : ""}.`}
              {step === "changes" && `✏️ Sếp yêu cầu sửa: ${ap?.review_note ?? ""}`}
              {step === "send" &&
                `✓ Sếp đã duyệt${ap?.reviewed_by && !isBoss ? ` (${ap.reviewed_by})` : ""}${at(ap?.reviewed_at ?? null)}. Bước tiếp: gửi mail offer.`}
              {step === "sent" && sentAt && `✓ Đã gửi mail offer lúc ${formatInterviewTime(sentAt)}. Ghi kết quả khi ứng viên trả lời.`}
              {step === "sent" && !sentAt && "Thư mời đã lưu."}
            </p>
            {sentAt && step !== "sent" && step !== "send" && step !== "compose" && step !== "loading" && (
              <p className="text-[12px] text-white/45">Đã từng gửi mail offer lúc {formatInterviewTime(sentAt)}; thư đã sửa nên cần duyệt lại.</p>
            )}
            <div className="flex flex-wrap items-center gap-2">
              {step === "compose" && (
                <button type="button" onClick={openLetter} className="hr-primary-btn h-9 px-4 text-[14px] font-semibold">
                  ① Soạn thư mời nhận việc
                </button>
              )}
              {step === "draft" && (
                <>
                  {isBoss ? (
                    <button type="button" onClick={openLetter} className="hr-primary-btn h-9 px-4 text-[14px] font-semibold">
                      Mở thư để duyệt
                    </button>
                  ) : (
                    <>
                      <button type="button" disabled={!!busy} onClick={() => void postApproval("submit")} className="hr-primary-btn h-9 px-4 text-[14px] font-semibold">
                        {busy === "submit" ? "Đang gửi…" : "② Gửi Sếp duyệt"}
                      </button>
                      <button type="button" onClick={openLetter} className="hr-secondary-btn">
                        Sửa thư mời
                      </button>
                    </>
                  )}
                </>
              )}
              {step === "pending" &&
                (isBoss ? (
                  <>
                    <button type="button" disabled={!!busy} onClick={() => void postApproval("approve")} className="hr-primary-btn h-9 px-4 text-[14px] font-semibold">
                      {busy === "approve" ? "Đang duyệt…" : "Duyệt"}
                    </button>
                    <button type="button" disabled={!!busy} onClick={() => setNoteOpen((o) => !o)} className="hr-secondary-btn" aria-expanded={noteOpen}>
                      Yêu cầu sửa
                    </button>
                    <button type="button" disabled={busy === "pdf"} onClick={() => void viewLetter()} className="hr-secondary-btn">
                      {busy === "pdf" ? "Đang tạo…" : "Xem thư (PDF)"}
                    </button>
                  </>
                ) : (
                  <button type="button" onClick={openLetter} className="hr-secondary-btn">
                    Sửa thư mời
                  </button>
                ))}
              {step === "changes" && (
                <>
                  <button type="button" onClick={openLetter} className={isBoss ? "hr-primary-btn h-9 px-4 text-[14px] font-semibold" : "hr-secondary-btn"}>
                    Sửa thư mời
                  </button>
                  {!isBoss && (
                    <button type="button" disabled={!!busy} onClick={() => void postApproval("submit")} className="hr-primary-btn h-9 px-4 text-[14px] font-semibold">
                      {busy === "submit" ? "Đang gửi…" : "Gửi duyệt lại"}
                    </button>
                  )}
                </>
              )}
              {step === "send" && (
                <>
                  <button type="button" onClick={openMail} className="hr-primary-btn h-9 px-4 text-[14px] font-semibold">
                    ③ Gửi mail offer
                  </button>
                  <button type="button" onClick={openLetter} className="hr-secondary-btn">
                    Sửa thư mời
                  </button>
                </>
              )}
              {step === "sent" && (
                <>
                  <button type="button" onClick={openLetter} className="hr-secondary-btn">
                    Sửa thư mời
                  </button>
                  <button type="button" onClick={openMail} className="hr-secondary-btn">
                    Gửi lại mail offer
                  </button>
                </>
              )}
            </div>
            {step === "pending" && isBoss && noteOpen && (
              <div className="space-y-2">
                <textarea
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  maxLength={500}
                  rows={3}
                  placeholder="Cần sửa gì? (bắt buộc, tối đa 500 ký tự)"
                  aria-label="Ghi chú yêu cầu sửa thư mời"
                  className="w-full rounded-lg border border-white/15 bg-white/5 px-3 py-2 text-[13px] text-white placeholder:text-white/35"
                />
                <button
                  type="button"
                  disabled={!!busy || !note.trim()}
                  onClick={() => void postApproval("changes")}
                  className="hr-primary-btn h-9 px-4 text-[14px] font-semibold"
                >
                  {busy === "changes" ? "Đang gửi…" : "Gửi yêu cầu sửa"}
                </button>
              </div>
            )}
          </div>
        )}
        {(canSetResult || app.offer_status) && (
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[13px] text-white/60">Kết quả offer</span>
            <div className="hr-segmented" role="group" aria-label="Kết quả offer">
              {OFFER_CHOICES.map((c) => (
                <button
                  key={c.key}
                  type="button"
                  aria-pressed={app.offer_status === c.key}
                  disabled={!canSetResult || saving}
                  onClick={() => void setResult(c.key)}
                >
                  {c.label}
                </button>
              ))}
            </div>
          </div>
        )}
        {filledHint !== null && app.offer_status === "accepted" && (
          <div role="status" className="flex flex-wrap items-center gap-2 rounded-lg border border-amber-500/30 bg-amber-500/5 px-3 py-2 text-[13px] text-white/80">
            <span>Job này còn {filledHint} ứng viên đang mở — Báo đã tuyển đủ?</span>
            <button type="button" onClick={() => setCloseOutOpen(true)} className="hr-secondary-btn">
              Báo đã tuyển đủ
            </button>
            <button type="button" onClick={() => setFilledHint(null)} className="text-white/40 hover:text-white/70" aria-label="Ẩn gợi ý">
              <X className="hr-ico-solo" />
            </button>
          </div>
        )}
        {canMail && app.offer_status === "declined" && (
          <div className="flex flex-wrap items-center gap-2 text-[13px] text-white/70">
            <span>Ứng viên đã từ chối offer.</span>
            <button
              type="button"
              onClick={() => prompt({ appId: app.id, candidateName: app.full_name, kind: "offer_declined" })}
              className="hr-secondary-btn"
            >
              Gửi mail xác nhận cho ứng viên
            </button>
          </div>
        )}
        {backupHint && app.offer_status === "declined" && (
          <div role="status" className="space-y-1.5 rounded-lg border border-amber-500/30 bg-amber-500/5 px-3 py-2 text-[13px] text-white/80">
            <div className="flex items-start justify-between gap-2">
              <span>
                {backupTotal(backupHint) > 0
                  ? "Ứng viên rút lại — job này còn người dự phòng:"
                  : "Ứng viên rút lại — job này không còn ứng viên dự phòng nào. Cân nhắc mở lại job để tuyển tiếp."}
              </span>
              <button type="button" onClick={() => setBackupHint(null)} className="text-white/40 hover:text-white/70" aria-label="Ẩn gợi ý">
                <X className="hr-ico-solo" />
              </button>
            </div>
            {backupHint.full ? (
              (
                [
                  [
                    can("apps.edit")
                      ? 'Lưu hồ sơ (có thể đã nhận mail "đã tuyển đủ" — liên hệ lại rồi chuyển về Interview/Offer)'
                      : 'Lưu hồ sơ (có thể đã nhận mail "đã tuyển đủ")',
                    backupHint.pool,
                  ],
                  ["Đang trong pipeline", backupHint.open],
                ] as const
              ).map(([label, list]) =>
                list.length === 0 ? null : (
                  <div key={label}>
                    <p className="text-[12px] text-white/55">
                      {label}: {list.length}
                    </p>
                    <div className="mt-1 flex flex-wrap gap-1.5">
                      {list.slice(0, 8).map((b) => (
                        <button key={b.id} type="button" onClick={() => openApp(b.id)} className="hr-secondary-btn">
                          {b.full_name} · {S.label(b.status)}
                        </button>
                      ))}
                      {list.length > 8 && <span className="self-center text-[12px] text-white/45">+{list.length - 8} người nữa</span>}
                    </div>
                  </div>
                ),
              )
            ) : (
              backupTotal(backupHint) > 0 && (
                <p className="text-[12px] text-white/60">
                  {backupHint.poolCount} hồ sơ ở Lưu hồ sơ, {backupHint.openCount} hồ sơ đang trong pipeline — báo HR liên hệ lại người phù hợp.
                </p>
              )
            )}
          </div>
        )}
        {closeOutOpen && (
          <CloseOutDialog
            jobId={app.job_id}
            excludeId={app.id}
            statusLabel={(k) => S.label(k as ApplicationStatus)}
            onClose={() => setCloseOutOpen(false)}
            onMoved={(ids, status) => {
              moveApps(ids, status as ApplicationStatus);
              setFilledHint(null);
            }}
          />
        )}
        {error && <p role="alert" className="text-[13px] text-red-400">{error}</p>}
        {/* key theo ngày đi làm: sửa ngày ở khối Onboard (cùng dữ liệu) → khối hoa hồng tải lại.
            Ngược lại, sửa ở đây → onStartDateChange cập nhật app.onboarding → khối Onboard tải lại. */}
        <ReferralOfferBlock
          key={app.onboarding?.start_date ?? ""}
          appId={app.id}
          offerStatus={app.offer_status ?? null}
          onStartDateChange={(start_date, confirmed) =>
            onPatch({ onboarding: app.onboarding ? { ...app.onboarding, start_date, confirmed } : app.onboarding })
          }
        />
      </div>
    </section>
  );
}

// ── Main dashboard ────────────────────────────────────────────────────────────

type View = "pipeline" | "freelancers" | "chat" | "kpi" | "jobs" | "data" | "templates" | "referrals" | "accounts";

type ThemeState = readonly [HrThemePref, (p: HrThemePref) => void];

export default function HRDashboard() {
  return (
    <HrSessionProvider>
      <HrGate />
    </HrSessionProvider>
  );
}

/** Chưa biết phiên → nền trống; chưa đăng nhập → form; có phiên → bàn làm việc. */
function HrGate() {
  const { me, loading, connError, refresh } = useHrSession();
  // Giữ theme ở đây (1 chỗ) để đổi qua lại form ↔ bàn làm việc không bị gỡ data-hr-theme.
  const theme = useHrTheme();
  const [retrying, setRetrying] = useState(false);
  // Server lỗi (502 lúc pm2 restart) khi chưa có phiên → tự hỏi lại mỗi 5 giây.
  const waiting = !loading && !me && !!connError;
  useEffect(() => {
    if (!waiting) return;
    const t = setInterval(() => void refresh(), 5000);
    return () => clearInterval(t);
  }, [waiting, refresh]);
  if (loading) return <div className="hr-app min-h-screen" />;
  if (waiting) {
    return (
      <HrAuthCard theme={theme} subtitle="Mất kết nối">
        <div className="space-y-4">
          <p className="text-[14px] leading-relaxed text-white/80">{connError}</p>
          <button
            type="button"
            disabled={retrying}
            onClick={() => {
              setRetrying(true);
              void refresh().finally(() => setRetrying(false));
            }}
            className="hr-primary-btn w-full py-2.5"
          >
            {retrying ? "Đang thử lại…" : "Thử lại"}
          </button>
        </div>
      </HrAuthCard>
    );
  }
  if (!me) return <HrLogin theme={theme} />;
  return <HrWorkspace key={`${me.user.id}:${me.role}`} theme={theme} />;
}

type LoginMode = "login" | "forgot" | "forgot-sent";

function HrLogin({ theme }: { theme: ThemeState }) {
  const { signIn } = useHrSession();
  const [mode, setMode] = useState<LoginMode>("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  function go(next: LoginMode) {
    setError("");
    setMode(next);
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setError("");
    setBusy(true);
    try {
      if (mode === "login") {
        const err = await signIn(email.trim(), password);
        if (err) setError(err);
      } else if (mode === "forgot") {
        // Server luôn trả ok — không lộ email nào có tài khoản.
        await hrFetch("/api/hr/auth/forgot", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ email: email.trim() }),
        }).catch(() => null);
        setMode("forgot-sent");
      }
    } finally {
      setBusy(false);
    }
  }

  if (mode === "forgot-sent") {
    return (
      <HrAuthCard theme={theme} subtitle="Quên mật khẩu">
        <div className="space-y-4">
          <p className="text-[14px] leading-relaxed text-white/80">Nếu email có tài khoản, link đặt lại đã được gửi.</p>
          <button type="button" onClick={() => go("login")} className="hr-primary-btn w-full py-2.5">
            Quay lại đăng nhập
          </button>
        </div>
      </HrAuthCard>
    );
  }

  return (
    <HrAuthCard theme={theme} subtitle={mode === "forgot" ? "Quên mật khẩu" : "TD Games Studio"}>
      <form onSubmit={(e) => void submit(e)} className="space-y-3">
        {mode === "forgot" && (
          <p className="text-[13px] leading-relaxed text-white/60">Nhập email tài khoản, hệ thống gửi link đặt lại mật khẩu (hạn 1 giờ).</p>
        )}
        <input
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="Email"
          aria-label="Email"
          autoComplete="username"
          autoFocus
          className={AUTH_INPUT}
        />
        {mode === "login" && (
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Mật khẩu"
            aria-label="Mật khẩu"
            autoComplete="current-password"
            className={AUTH_INPUT}
          />
        )}
        {error && <p role="alert" className="text-[13px] text-red-400">{error}</p>}
        <button
          type="submit"
          disabled={
            busy || !email.trim() || (mode === "login" && !password)
          }
          className="hr-primary-btn w-full py-2.5"
        >
          {busy
            ? mode === "forgot" ? "Đang gửi…" : "Đang đăng nhập…"
            : mode === "forgot" ? "Gửi link đặt lại" : "Đăng nhập"}
        </button>
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          {mode === "login" ? (
            <button type="button" onClick={() => go("forgot")} className={AUTH_LINK}>Quên mật khẩu?</button>
          ) : (
            <button type="button" onClick={() => go("login")} className={AUTH_LINK}>Đăng nhập bằng email</button>
          )}
        </div>
      </form>
    </HrAuthCard>
  );
}

function HrWorkspace({ theme }: { theme: ThemeState }) {
  const { me, can, refresh: refreshSession, signOut } = useHrSession();
  const recorderUserKey = me ? (me.user.id ?? me.user.email) : "";
  // Ghi âm PV: đang ghi → dừng & lưu trước; còn bản trong máy chưa lên server → cảnh báo (không xoá).
  async function guardedSignOut() {
    if (isRecordingActive()) {
      if (!confirm("Đang ghi âm — dừng, lưu rồi đăng xuất?")) return;
      await stopActiveRecording();
    }
    const n = recorderUserKey ? await unsavedCount(recorderUserKey).catch(() => 0) : 0;
    if (n > 0 && !confirm(`Còn ${n} bản ghi âm chưa lưu trên máy này — vẫn đăng xuất? (Bản ghi vẫn giữ trong máy, đăng nhập lại sẽ tải lên.)`)) return;
    resetQueueUser();
    await signOut();
  }
  const [themePref, setThemePref] = theme;
  const [view, setView] = useState<View>("pipeline");
  const [chatNeeds, setChatNeeds] = useState(0);
  const [chatThread, setChatThread] = useState<string | null>(null);
  const chatAllowed = can("chat.clients") || can("chat.candidates");
  // Bấm thông báo đẩy chat → /hr?view=chat&thread=<id>.
  useEffect(() => {
    const t = setTimeout(() => {
      const q = new URLSearchParams(window.location.search);
      if (q.get("view") !== "chat") return;
      setView("chat");
      setChatThread(q.get("thread"));
    }, 0);
    return () => clearTimeout(t);
  }, []);
  // Badge "Chat": số cuộc cần người trả lời (cập nhật 30s; trong tab Chat thì ChatView cập nhật).
  useEffect(() => {
    if (!chatAllowed) return;
    const tick = async () => {
      if (document.hidden) return;
      try {
        const r = await hrFetch("/api/hr/chat/threads?filter=needs&audience=all");
        if (r.ok) setChatNeeds((await r.json()).counts?.needs ?? 0);
      } catch {
        /* im lặng */
      }
    };
    void tick();
    const i = setInterval(tick, 30_000);
    return () => clearInterval(i);
  }, [chatAllowed]);
  const [apps, setApps] = useState<Application[]>([]);
  const [jobs, setJobs] = useState<Job[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [reminding, setReminding] = useState(false);
  const [remindMsg, setRemindMsg] = useState("");

  const [statuses, setStatuses] = useState<StatusDef[]>(DEFAULT_STATUSES);
  const statusApi = useMemo(() => buildStatusApi(statuses), [statuses]);
  const [staffNames, setStaffNames] = useState<Map<string, string>>(() => new Map());
  const [showStatusMgr, setShowStatusMgr] = useState(false);
  const [searchOpenId, setSearchOpenId] = useState<string | null>(null);
  const searchOpenApp = searchOpenId ? apps.find((a) => a.id === searchOpenId) : undefined;

  const loadData = useCallback(async () => {
    const [appsRes, jobsRes, stRes, dirRes] = await Promise.all([
      hrFetch("/api/hr/applications"),
      hrFetch("/api/hr/jobs"),
      hrFetch("/api/hr/statuses").catch(() => null),
      hrFetch("/api/hr/users/directory").catch(() => null),
    ]);
    // Phiên hết hạn / bị khoá giữa chừng → hỏi lại phiên, về form đăng nhập.
    if (appsRes.status === 401) {
      await refreshSession();
      return;
    }
    if (!appsRes.ok) throw new Error(`HTTP ${appsRes.status}`);
    const [appsData, jobsData] = await Promise.all([appsRes.json(), jobsRes.ok ? jobsRes.json() : { jobs: [] }]);
    setApps(appsData.applications ?? []);
    setJobs(jobsData.jobs ?? []);
    setLoadError("");
    // Tên người phụ trách — lỗi thì card chỉ hiện avatar "?" (không chặn dashboard).
    if (dirRes?.ok) {
      const dir = await dirRes.json().catch(() => null);
      if (Array.isArray(dir?.users)) {
        setStaffNames(new Map((dir.users as { id: string; display_name: string }[]).map((u) => [u.id, u.display_name])));
      }
    }
    // Không chặn nếu bảng statuses lỗi/chưa migrate → giữ DEFAULT_STATUSES.
    if (stRes?.ok) {
      const st = await stRes.json().catch(() => null);
      if (Array.isArray(st?.statuses) && st.statuses.length > 0) setStatuses(st.statuses);
    }
  }, [refreshSession]);

  useEffect(() => {
    let alive = true;
    // Qua microtask — không setState đồng bộ trong effect.
    Promise.resolve()
      .then(loadData)
      .catch(() => alive && setLoadError("Không tải được dữ liệu — bấm tải lại."))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [loadData]);

  async function refresh() {
    setLoading(true);
    try { await loadData(); }
    catch { setLoadError("Không tải được dữ liệu — bấm tải lại."); }
    finally { setLoading(false); }
  }

  async function sendReminder() {
    setReminding(true);
    setRemindMsg("");
    try {
      const res = await hrFetch("/api/hr/remind");
      const data = await res.json();
      if (!res.ok) {
        setRemindMsg(data.error ?? `HTTP ${res.status}`);
      } else if (data.sent) {
        setRemindMsg(`Sent — ${data.staleCount} stale application(s) reported to Discord`);
      } else {
        setRemindMsg(`${data.reason ?? "Nothing to report"}`);
      }
    } catch {
      setRemindMsg("Reminder failed");
    } finally {
      setReminding(false);
    }
  }

  function updateApp(id: string, patch: Partial<Application>) {
    setApps((prev) => prev.map((a) => (a.id === id ? { ...a, ...patch } : a)));
  }

  function deleteApp(id: string) {
    setApps((prev) => prev.filter((a) => a.id !== id));
  }

  // Bảng fulltime (Pipeline/Data/KPI/Jobs/số đang xử lý) bỏ hồ sơ freelancer — chúng ở tab Freelancer.
  const fulltimeApps = useMemo(() => apps.filter((a) => !isFreelanceApp(a)), [apps]);
  const freelanceApps = useMemo(() => apps.filter(isFreelanceApp), [apps]);

  const moveApps = useCallback((ids: string[], status: ApplicationStatus) => {
    const set = new Set(ids);
    setApps((prev) => prev.map((a) => (set.has(a.id) ? { ...a, status } : a)));
  }, []);

  // Tab theo quyền: Jobs = quản lý job; KPI dựa trên người giới thiệu + lý do loại (apps.view_notes).
  const views: View[] = [
    "pipeline",
    "freelancers",
    ...(can("chat.clients") || can("chat.candidates") ? (["chat"] as View[]) : []),
    "data",
    ...(can("apps.view_notes") ? (["kpi"] as View[]) : []),
    ...(can("jobs.manage") ? (["jobs"] as View[]) : []),
    ...(can("emails.templates") ? (["templates"] as View[]) : []),
    ...(can("referrals.view") ? (["referrals"] as View[]) : []),
    // Tài khoản & quyền: chỉ Sếp.
    ...(me?.role === "boss" ? (["accounts"] as View[]) : []),
  ];
  const activeView: View = views.includes(view) ? view : "pipeline";

  // ── Dashboard ──────────────────────────────────────────────────────────────
  const lostKeys = new Set(statuses.filter((st) => st.kind === "lost").map((st) => st.key));
  const activeCount = fulltimeApps.filter((a) => !lostKeys.has(a.status)).length;
  // Mọi tab dùng hết chiều ngang (màn rộng không bị cắt cột Pipeline) — cùng một độ rộng để
  // header/nội dung không nhảy khi đổi tab. Lề ngang do px-* ở header/main lo.
  const pageWidth = "max-w-none";

  return (
    <StatusContext.Provider value={statusApi}>
    <StaffContext.Provider value={staffNames}>
    <AppsMovedContext.Provider value={moveApps}>
    <OpenAppContext.Provider value={setSearchOpenId}>
    <CandidateMailProvider>
    <div className="hr-app min-h-screen text-white">
      {/* Thanh công cụ kiểu macOS: tiêu đề trái, segmented control giữa, nút văn bản phải.
          Mobile: hàng 1 = tiêu đề + nút, hàng 2 = segmented full ngang. */}
      <header className="hr-toolbar sticky top-0 z-10 px-4 py-2.5 sm:px-6 lg:px-10">
        <div className={`mx-auto flex ${pageWidth} flex-wrap items-center justify-between gap-x-4 gap-y-2.5`}>
          <div className="flex items-baseline gap-2.5">
            <h1 className="text-[17px] font-semibold tracking-tight text-white">HR Dashboard</h1>
            <span className="text-[13px] text-white/50">{activeCount} đang xử lý</span>
          </div>

          <div className="hr-segmented order-last w-full md:order-none md:w-auto" role="group" aria-label="Chế độ xem">
            {views.map((v) => (
              <button key={v} type="button" aria-pressed={activeView === v} onClick={() => setView(v)}>
                {v === "chat" ? (
                  <>
                    Chat
                    {chatNeeds > 0 && (
                      <span className="ml-1 rounded-full bg-red-500 px-1.5 text-[10px] font-bold text-white">{chatNeeds}</span>
                    )}
                  </>
                ) : v === "pipeline" ? "Pipeline" : v === "freelancers" ? "Freelancer" : v === "data" ? "Data" : v === "kpi" ? "KPI" : v === "templates" ? "Mẫu mail" : v === "referrals" ? "Hoa hồng" : v === "accounts" ? "Tài khoản & quyền" : "Jobs"}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-0.5">
            {can("jobs.manage") && (
              <>
                <button onClick={() => setShowStatusMgr(true)} title="Thêm / bớt / sửa status pipeline" className="hr-toolbar-btn">
                  Statuses
                </button>
                <button onClick={sendReminder} disabled={reminding} title="Send stale-application reminder to Discord now" className="hr-toolbar-btn">
                  {reminding ? "Đang gửi…" : "Remind"}
                </button>
              </>
            )}
            <button onClick={refresh} disabled={loading} title="Tải lại dữ liệu" aria-label="Tải lại dữ liệu" className="hr-toolbar-btn">
              <svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden className={loading ? "animate-spin" : undefined}>
                <path d="M16.5 10a6.5 6.5 0 1 1-1.9-4.6" />
                <path d="M16.5 3.5v3.6h-3.6" />
              </svg>
            </button>
            <PushToggle />
            <div className="mx-1 sm:mx-1.5">
              <ThemeToggle pref={themePref} onChange={setThemePref} />
            </div>
            {me && (
              <span className="hidden max-w-[220px] truncate px-1.5 text-[13px] text-white/80 sm:inline" title={me.user.email || me.user.displayName}>
                {me.user.displayName} <span className="text-white/50">· {me.roleLabel}</span>
              </span>
            )}
            {me && <UnsavedRecordingsBadge userKey={recorderUserKey} />}
            <button onClick={() => void guardedSignOut()} title={me ? `Đăng xuất (${me.user.displayName})` : "Đăng xuất"} className="hr-toolbar-btn hr-toolbar-btn--danger">
              Đăng xuất
            </button>
          </div>
        </div>

        {remindMsg && (
          <div className={`mx-auto ${pageWidth} mt-2`}>
            <p className="text-[13px] text-white/60">{remindMsg}</p>
          </div>
        )}
      </header>

      {/* Body */}
      <main className={`mx-auto ${pageWidth} px-3 py-4 sm:px-6 sm:py-6 lg:px-10`}>
        <CandidateSearch
          statusLabel={(k) => statusApi.label(k as ApplicationStatus)}
          statusColor={(k) => statusApi.color(k as ApplicationStatus)}
          onOpen={setSearchOpenId}
        />
        {loadError && <p className="mb-3 text-[13px] text-red-400">{loadError}</p>}
        {activeView === "chat" ? (
          // Chat không cần danh sách ứng viên → không chờ tải hồ sơ.
          <ChatView initialThreadId={chatThread} onCount={setChatNeeds} onOpenApp={setSearchOpenId} />
        ) : loading && apps.length === 0 ? (
          <p className="py-16 text-center text-sm text-white/30">Loading…</p>
        ) : activeView === "pipeline" ? (
          <PipelineView apps={fulltimeApps} onUpdate={updateApp} onDelete={deleteApp} />
        ) : activeView === "freelancers" ? (
          <FreelancerView apps={freelanceApps} jobs={jobs} staffNames={staffNames} onOpen={setSearchOpenId} />
        ) : activeView === "data" ? (
          <DataView apps={fulltimeApps} jobs={jobs} onUpdate={updateApp} onDelete={deleteApp} />
        ) : activeView === "kpi" ? (
          <KPIView apps={fulltimeApps} />
        ) : activeView === "templates" ? (
          <EmailTemplatesPanel />
        ) : activeView === "referrals" ? (
          <CommissionPanel />
        ) : activeView === "accounts" ? (
          <AccountsPanel />
        ) : (
          <JobsView
            jobs={jobs}
            onUpdate={(j) => setJobs((prev) => prev.map((x) => x.id === j.id ? j : x))}
            onCreate={(j) => setJobs((prev) => [j, ...prev])}
            onDelete={(id) => setJobs((prev) => prev.filter((x) => x.id !== id))}
            apps={fulltimeApps}
            onUpdateApp={updateApp}
            onDeleteApp={deleteApp}
          />
        )}
      </main>
      {searchOpenApp && (
        <CandidateModalHost
          app={searchOpenApp}
          onUpdate={updateApp}
          onDelete={deleteApp}
          onClose={() => setSearchOpenId(null)}
        />
      )}
      {showStatusMgr && can("jobs.manage") && (
        <StatusManager
          statuses={statuses}
          counts={apps.reduce<Record<string, number>>((m, a) => ({ ...m, [a.status]: (m[a.status] ?? 0) + 1 }), {})}
          onChange={setStatuses}
          onMoved={(from, to) =>
            setApps((prev) => prev.map((a) => (a.status === from ? { ...a, status: to } : a)))
          }
          onClose={() => setShowStatusMgr(false)}
        />
      )}
    </div>
    </CandidateMailProvider>
    </OpenAppContext.Provider>
    </AppsMovedContext.Provider>
    </StaffContext.Provider>
    </StatusContext.Provider>
  );
}
