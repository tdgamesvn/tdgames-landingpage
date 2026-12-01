"use client";

/**
 * Hộp thoại "Mời vào Platform" (khối Onboard): điền sẵn từ thư mời, chọn phòng ban, gửi
 * POST /api/hr/applications/[id]/platform. Email cá nhân: chỉ Sếp được sửa (server cũng chặn);
 * người khác thấy dạng chỉ đọc và body không gửi email. Không hiển thị số tiền lương.
 */

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { hrFetch, useHrSession } from "./HrSession";

export type InviteResult = {
  employee_id: string;
  onboarding_status: string | null;
  suggested_email: string | null;
  salary: { sent: boolean; reason: string | null; skipped: string[] };
};

export type InviteDefaults = { position: string; level: string; probation_end: string; personal_email: string };

type Dept = { id: string; name: string };

const inputCls =
  "w-full rounded-lg bg-[var(--hr-fill)] px-3 py-1.5 text-[13px] text-[var(--hr-ink)] ring-1 ring-[var(--hr-hair)] focus:outline-none focus:ring-2 focus:ring-[var(--hr-orange)] disabled:opacity-50";
const labelCls = "block space-y-1 text-[12px] font-semibold text-[var(--hr-ink-2)]";

export default function PlatformInviteDialog({
  appId,
  fullName,
  startDate,
  defaults,
  onClose,
  onInvited,
}: {
  appId: string;
  fullName: string;
  startDate: string | null;
  defaults: InviteDefaults;
  onClose: () => void;
  onInvited: (r: InviteResult) => void;
}) {
  const { me } = useHrSession();
  const isBoss = me?.role === "boss";
  const [depts, setDepts] = useState<Dept[] | null>(null);
  const [deptError, setDeptError] = useState("");
  const [email, setEmail] = useState(defaults.personal_email);
  const [position, setPosition] = useState(defaults.position);
  const [deptId, setDeptId] = useState("");
  const [level, setLevel] = useState(defaults.level);
  const [start, setStart] = useState(startDate ?? "");
  const [probation, setProbation] = useState(defaults.probation_end);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let alive = true;
    hrFetch("/api/hr/platform/departments")
      .then(async (r) => {
        const j = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(j.error ?? `HTTP ${r.status}`);
        return (j.departments ?? []) as Dept[];
      })
      .then((list) => alive && setDepts(list))
      .catch((e) => alive && setDeptError(e instanceof Error ? e.message : "Không tải được phòng ban"));
    return () => {
      alive = false;
    };
  }, []);

  // Esc chỉ đóng hộp thoại này (pha capture để hồ sơ phía sau không đóng theo).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopImmediatePropagation();
      if (!sending) onClose();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onClose, sending]);

  const ready = !!deptId && position.trim() !== "" && /^\d{4}-\d{2}-\d{2}$/.test(start) && /^\d{4}-\d{2}-\d{2}$/.test(probation);

  async function submit() {
    if (!ready || sending) return;
    setSending(true);
    setError("");
    try {
      const body: Record<string, string> = {
        department_id: deptId,
        position: position.trim(),
        level: level.trim(),
        start_date: start,
        probation_end: probation,
      };
      // Chỉ Sếp sửa email mới gửi; còn lại server dùng email trong hồ sơ.
      if (isBoss && email.trim() && email.trim() !== defaults.personal_email) body.personal_email = email.trim();
      const res = await hrFetch(`/api/hr/applications/${appId}/platform`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(String(j.error ?? `HTTP ${res.status}`));
        return;
      }
      onInvited(j as InviteResult);
    } catch {
      setError("Không kết nối được máy chủ");
    } finally {
      setSending(false);
    }
  }

  return createPortal(
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 backdrop-blur-sm px-4" onClick={() => !sending && onClose()}>
      <div
        role="dialog"
        aria-label="Mời vào Platform"
        className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-2xl border border-white/15 hr-sheet p-6 shadow-2xl space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="text-base font-bold text-white">Mời vào Platform</h3>
            <p className="mt-1 text-xs text-white/50">Tạo hồ sơ nhân sự trên Platform và gửi lời mời cài mật khẩu.</p>
          </div>
          <button onClick={onClose} disabled={sending} className="text-white/40 hover:text-white/70" aria-label="Đóng">
            <X className="hr-ico" />
          </button>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <label className={`${labelCls} sm:col-span-2`}>
            Họ tên
            <p className="text-[13px] font-normal text-[var(--hr-ink)]">{fullName || "—"}</p>
          </label>
          <label className={`${labelCls} sm:col-span-2`}>
            Email cá nhân
            {isBoss ? (
              <input type="email" className={inputCls} value={email} disabled={sending} onChange={(e) => setEmail(e.target.value)} />
            ) : (
              <p className="text-[13px] font-normal text-[var(--hr-ink)]">{defaults.personal_email || "—"}</p>
            )}
          </label>
          <label className={labelCls}>
            Chức danh
            <input className={inputCls} value={position} maxLength={200} disabled={sending} onChange={(e) => setPosition(e.target.value)} />
          </label>
          <label className={labelCls}>
            Phòng ban (bắt buộc)
            <select className={inputCls} value={deptId} disabled={sending || !depts} onChange={(e) => setDeptId(e.target.value)}>
              <option value="">{depts ? "— Chọn phòng ban —" : deptError ? "Không tải được" : "Đang tải…"}</option>
              {(depts ?? []).map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
          </label>
          <label className={labelCls}>
            Level (tuỳ chọn)
            <input className={inputCls} value={level} maxLength={100} disabled={sending} onChange={(e) => setLevel(e.target.value)} />
          </label>
          <label className={labelCls}>
            Ngày đi làm
            <input type="date" className={inputCls} value={start} min="2020-01-01" disabled={sending} onChange={(e) => setStart(e.target.value)} />
          </label>
          <label className={labelCls}>
            Hết thử việc
            <input type="date" className={inputCls} value={probation} min="2020-01-01" disabled={sending} onChange={(e) => setProbation(e.target.value)} />
          </label>
        </div>
        {deptError && <p role="alert" className="text-[12px] text-[var(--hr-danger-ink)]">{deptError}</p>}

        <fieldset className="space-y-1.5">
          <legend className="text-[12px] font-semibold text-[var(--hr-ink-2)]">Loại email công việc</legend>
          <label className="flex items-center gap-2 text-[13px] text-[var(--hr-ink)]">
            <input type="radio" name="mail-kind" checked readOnly className="accent-amber-500" /> Tự tạo Gmail
          </label>
          <label className="flex items-center gap-2 text-[13px] text-[var(--hr-ink-3)]">
            <input type="radio" name="mail-kind" disabled /> Workspace (sắp có)
          </label>
        </fieldset>

        <p className="text-[12px] text-[var(--hr-ink-2)]">Gửi kèm lương từ thư mời: nếu thư mời đã duyệt.</p>

        {error && <p role="alert" className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-300">{error}</p>}

        <div className="flex items-center justify-end gap-2 pt-1">
          <button onClick={onClose} disabled={sending} className="hr-secondary-btn">
            Huỷ
          </button>
          <button onClick={() => void submit()} disabled={!ready || sending} className="hr-primary-btn h-9 px-4 text-[14px] font-semibold">
            {sending ? "Đang mời…" : "Mời vào Platform"}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
