"use client";

// Mức hoa hồng / thưởng HR theo từng job: khối trong form job + bảng "Mức theo job" ở tab Hoa hồng.

import { useEffect, useState } from "react";
import type { CommissionRule } from "@/lib/referral-commission";
import type { JobRuleRow } from "@/lib/hr-bonus-store";
import { hrFetch, useHrSession } from "./HrSession";
import { RuleEditor, callJson, ruleText } from "./CommissionShared";

type Rules3 = { internal: CommissionRule | null; external: CommissionRule | null; hr: CommissionRule | null };

/** Quy tắc hoa hồng riêng của job (form job + bảng "Mức theo job"). null khi không có quyền xem. */
export function JobRulesFields({ jobId, onSaved }: { jobId: string | null; onSaved?: () => void }) {
  const { can, me } = useHrSession();
  const isBoss = me?.role === "boss"; // mức thưởng HR: chỉ Sếp (server cũng chặn)
  const canView = can("referrals.view");
  const canManage = can("referrals.manage");
  const [rules, setRules] = useState<Rules3 | null>(null);
  const [draft, setDraft] = useState<Rules3 | null>(null);
  const [invalid, setInvalid] = useState<{ internal: string | null; external: string | null; hr: string | null }>({ internal: null, external: null, hr: null });
  const [err, setErr] = useState("");
  const [ok, setOk] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!canView || !jobId) return;
    let alive = true;
    void callJson(hrFetch, `/api/hr/referrals/job-rules/${jobId}`, "GET").then((r) => {
      if (!alive) return;
      if (!r.ok) return setErr(r.error);
      const v = { internal: (r.data.internal as CommissionRule | null) ?? null, external: (r.data.external as CommissionRule | null) ?? null, hr: (r.data.hr as CommissionRule | null) ?? null };
      setRules(v);
      setDraft(v);
    });
    return () => {
      alive = false;
    };
  }, [canView, jobId]);

  if (!canView) return null;

  async function save() {
    if (!jobId || !draft) return;
    setBusy(true);
    setErr("");
    setOk(false);
    const r = await callJson(hrFetch, `/api/hr/referrals/job-rules/${jobId}`, "PUT", { internal: draft.internal, external: draft.external, ...(isBoss ? { hr: draft.hr } : {}) });
    setBusy(false);
    if (!r.ok) return setErr(r.error);
    setOk(true);
    onSaved?.();
  }

  return (
    <div className="space-y-3 border-t border-white/10 pt-4">
      <h4 className="text-[11px] font-bold uppercase tracking-wider text-white/40">Hoa hồng & thưởng HR của job</h4>
      {!jobId ? (
        <p className="text-[12px] text-white/50">Lưu job trước rồi đặt mức hoa hồng.</p>
      ) : !rules || !draft ? (
        <p className="text-[12px] text-white/50">{err || "Đang tải…"}</p>
      ) : (
        <>
          <div>
            <p className="mb-1 text-[12px] font-semibold text-white/70">Nội bộ</p>
            <RuleEditor value={rules.internal} allowEmpty emptyLabel="dùng mặc định công ty" disabled={!canManage} onChange={(v) => { setOk(false); setDraft((d) => d && { ...d, internal: v }); }} onInvalid={(m) => setInvalid((x) => ({ ...x, internal: m }))} />
          </div>
          <div>
            <p className="mb-1 text-[12px] font-semibold text-white/70">Freelancer / headhunter</p>
            <RuleEditor value={rules.external} allowEmpty emptyLabel="dùng mặc định công ty" disabled={!canManage} onChange={(v) => { setOk(false); setDraft((d) => d && { ...d, external: v }); }} onInvalid={(m) => setInvalid((x) => ({ ...x, external: m }))} />
          </div>
          <div>
            <p className="mb-1 text-[12px] font-semibold text-white/70">Thưởng HR tự tuyển</p>
            <RuleEditor value={rules.hr} allowEmpty fixedOnly emptyLabel="theo cấp bậc Sếp chọn khi chốt" disabled={!isBoss} onChange={(v) => { setOk(false); setDraft((d) => d && { ...d, hr: v }); }} onInvalid={(m) => setInvalid((x) => ({ ...x, hr: m }))} />
            {!isBoss && <p className="mt-1 text-[11px] text-white/40">Chỉ Sếp sửa được mức thưởng HR.</p>}
          </div>
          {canManage && (
            <div className="flex items-center gap-3">
              <button type="button" disabled={busy || !!invalid.internal || !!invalid.external || !!invalid.hr} className="hr-secondary-btn" onClick={() => void save()}>
                {busy ? "Đang lưu…" : "Lưu mức hoa hồng"}
              </button>
              {ok && <span className="text-[12px] text-emerald-400">Đã lưu</span>}
            </div>
          )}
          {err && <p role="alert" className="text-[12px] text-red-400">{err}</p>}
        </>
      )}
    </div>
  );
}

export function JobRulesTable({ rows, onReload }: { rows: JobRuleRow[]; onReload: () => Promise<void> }) {
  const canManage = useHrSession().can("referrals.manage");
  const [open, setOpen] = useState<string | null>(null);
  const cell = (r: CommissionRule | null, empty: string) => (r ? <span className="text-white/85">{ruleText(r)}</span> : <span className="text-white/40">{empty}</span>);
  return (
    <section className="hr-group overflow-x-auto" data-testid="job-rules-table">
      <h3 className="px-4 pt-4 text-[14px] font-bold text-white">Mức theo job</h3>
      <table className="mt-2 w-full min-w-[820px] text-left text-[13px]">
        <thead>
          <tr className="text-[11px] uppercase tracking-wider text-white/40">
            <th className="px-4 py-2 font-bold">Job</th>
            <th className="px-2 py-2 font-bold">Nội bộ</th>
            <th className="px-2 py-2 font-bold">Headhunter</th>
            <th className="px-2 py-2 font-bold">Thưởng HR</th>
            <th className="px-4 py-2"><span className="sr-only">Thao tác</span></th>
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 && <tr><td colSpan={5} className="px-4 py-6 text-white/50">Chưa có job nào.</td></tr>}
          {rows.flatMap((r) => [
            <tr key={r.job_id} className="border-t border-white/10 align-top">
              <td className="px-4 py-2.5 font-semibold text-white/90">{r.title}{!r.is_active && <span className="ml-1.5 text-[11px] font-normal text-white/40">(đã ẩn)</span>}</td>
              <td className="px-2 py-2.5">{cell(r.internal, "mặc định công ty")}</td>
              <td className="px-2 py-2.5">{cell(r.external, "mặc định công ty")}</td>
              <td className="px-2 py-2.5">{cell(r.hr, "theo cấp bậc")}</td>
              <td className="px-4 py-2.5 text-right">
                {canManage && (
                  <button type="button" aria-expanded={open === r.job_id} className="hr-secondary-btn hr-secondary-btn--sm" onClick={() => setOpen(open === r.job_id ? null : r.job_id)}>
                    {open === r.job_id ? "Đóng" : "Sửa"}
                  </button>
                )}
              </td>
            </tr>,
            ...(open === r.job_id
              ? [<tr key={`${r.job_id}-edit`}><td colSpan={5} className="px-4 pb-4"><JobRulesFields jobId={r.job_id} onSaved={() => void onReload()} /></td></tr>]
              : []),
          ])}
        </tbody>
      </table>
    </section>
  );
}
