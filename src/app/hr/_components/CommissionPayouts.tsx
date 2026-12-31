"use client";

// Tab Hoa hồng — mục "Khoản": lọc, tổng, duyệt / huỷ / đã chuyển khoản / sửa từng khoản.

import { useMemo, useState } from "react";
import { filterPayouts, beneficiaryKey, type PayoutKind, type PayoutStatus } from "@/lib/referral-commission";
import { HR_LEVEL_LABEL, payoutCode, payoutKpis, payoutsCsv, type HrBonusLevel } from "@/lib/hr-bonus";
import { hrFetch, useHrSession } from "./HrSession";
import { KIND_LABEL, LevelPicker, PlatformNote, callJson, inputCls, kindText, money, viDate, warnCls, type LevelAmounts, type PayoutView, type ReferrerView } from "./CommissionShared";

const STATUS_LABEL: Record<PayoutStatus, string> = {
  upcoming: "Sắp tới",
  due: "Đến hạn",
  approved: "Chờ trả",
  paid: "Đã trả",
  cancelled: "Đã huỷ",
};
const STATUS_CLS: Record<PayoutStatus, string> = {
  upcoming: "text-white/60",
  due: "text-amber-300",
  approved: "text-sky-300",
  paid: "text-emerald-400",
  cancelled: "text-white/35",
};
const ALL: PayoutStatus[] = ["upcoming", "due", "approved", "paid", "cancelled"];

/** Người bấm Huỷ (khoản tự huỷ khi nghỉ / offer rút thì không có). */
function cancelledBy(p: PayoutView): string | null {
  const e = (p.edits as { field?: string; new?: unknown; by?: string }[]).findLast((x) => x?.field === "status" && x.new === "cancelled");
  return e?.by ?? null;
}

type Open = { id: string; kind: "pay" | "edit" | "cancel" } | null;

/** Hồ sơ tính hoa hồng theo level mà chưa chọn level → chọn ngay tại đây, app tính lại số tiền. */
export function LevelNeeded({ payouts, amounts, onReload }: { payouts: PayoutView[]; amounts: LevelAmounts; onReload: () => Promise<void> }) {
  const { can, me } = useHrSession();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const rows = [...new Map(payouts.filter((p) => p.needs_level).map((p) => [p.application_id, p])).values()];
  if (!rows.length) return null;

  async function save(appId: string, level: HrBonusLevel) {
    setBusy(true);
    setErr("");
    const r = await callJson(hrFetch, `/api/hr/referrals/applications/${appId}`, "PATCH", { level });
    if (r.ok) await onReload();
    else setErr(r.error);
    setBusy(false);
  }

  return (
    <section className="hr-group px-4 py-4" data-testid="level-needed">
      <h3 className="text-[14px] font-bold text-white">Cần chọn level ({rows.length})</h3>
      <p className="text-[12px] text-white/50">Hoa hồng giới thiệu nội bộ tính theo level lúc nhận việc. Chưa chọn thì khoản chưa có số tiền.</p>
      <ul className="mt-2 divide-y divide-white/10">
        {rows.map((p) => {
          const bossOnly = (p.is_hr || p.is_self) && me?.role !== "boss";
          return (
            <li key={p.application_id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-[13px]">
              <span className="text-white/80">
                <strong className="text-white/90">{p.candidate_name}</strong> · {p.job_title || "—"}
                {p.job_level && <span className="text-white/45"> (job ghi {p.job_level})</span>}
                <span className="text-white/45"> · {p.beneficiary_name} giới thiệu</span>
              </span>
              {bossOnly ? <span className="text-[12px] text-white/45">Chờ Sếp chọn</span>
                : can("referrals.manage") ? <LevelPicker name={p.candidate_name} saved={p.level} amounts={amounts} busy={busy} onSave={(l) => void save(p.application_id, l)} />
                : <span className="text-[12px] text-white/45">Chờ HR chọn</span>}
            </li>
          );
        })}
      </ul>
      {err && <p role="alert" className="text-[12px] text-red-400">{err}</p>}
    </section>
  );
}

export default function CommissionPayouts({
  payouts,
  referrers,
  today,
  onPayout,
}: {
  payouts: PayoutView[];
  referrers: ReferrerView[];
  today: string;
  onPayout: (p: PayoutView) => void;
}) {
  const { can, me } = useHrSession();
  const isBoss = me?.role === "boss";
  const canManage = can("referrals.manage");
  const canPay = can("referrals.pay");
  const [statuses, setStatuses] = useState<PayoutStatus[]>(["due", "approved"]);
  const [who, setWho] = useState("");
  const [jobId, setJobId] = useState("");
  const [kind, setKind] = useState<PayoutKind | "none" | "">("");
  const [month, setMonth] = useState(""); // theo ngày đến hạn
  const [open, setOpen] = useState<Open>(null);
  const [busy, setBusy] = useState("");
  const [rowErr, setRowErr] = useState<Record<string, string>>({});
  // Ô nhập của form đang mở
  const [fDate, setFDate] = useState(today);
  const [fAmount, setFAmount] = useState("");
  const [fDue, setFDue] = useState("");
  const [fNote, setFNote] = useState("");
  const [fReason, setFReason] = useState("");

  const beneficiaries = useMemo(() => {
    const m = new Map<string, string>();
    for (const p of payouts) m.set(beneficiaryKey(p), p.beneficiary_name);
    for (const r of referrers) m.set(r.id, r.name);
    return [...m.entries()].sort((a, b) => a[1].localeCompare(b[1], "vi"));
  }, [payouts, referrers]);
  const jobs = useMemo(() => {
    const m = new Map<string, string>();
    for (const p of payouts) if (p.job_id) m.set(p.job_id, p.job_title || p.job_id);
    return [...m.entries()].sort((a, b) => a[1].localeCompare(b[1], "vi"));
  }, [payouts]);

  const months = useMemo(
    () => [...new Set([today.slice(0, 7), ...payouts.map((p) => p.due_date?.slice(0, 7) ?? "")])].filter(Boolean).sort().reverse(),
    [payouts, today],
  );
  const kpiMonth = month || today.slice(0, 7);
  const kpi = payoutKpis(payouts, kpiMonth);
  const kpiLabel = `${kpiMonth.slice(5)}/${kpiMonth.slice(0, 4)}`;

  const { rows, total } = filterPayouts(payouts, {
    statuses,
    beneficiaryKey: who || null,
    jobId: jobId || null,
    month: month || null,
    kind: kind || null,
  });

  function exportCsv() {
    const url = URL.createObjectURL(new Blob([payoutsCsv(rows, { kind: kindText, status: STATUS_LABEL })], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `hoa-hong-${month || today}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function openForm(p: PayoutView, kind: "pay" | "edit" | "cancel") {
    setOpen({ id: p.id, kind });
    setFDate(today);
    setFAmount(p.amount === null ? "" : String(p.amount));
    setFDue(p.due_date ?? "");
    setFNote(p.note);
    setFReason("");
    setRowErr((e) => ({ ...e, [p.id]: "" }));
  }

  async function send(p: PayoutView, body: Record<string, unknown>) {
    setBusy(p.id);
    setRowErr((e) => ({ ...e, [p.id]: "" }));
    const r = await callJson(hrFetch, `/api/hr/referrals/payouts/${p.id}`, "PATCH", body);
    setBusy("");
    if (!r.ok) {
      setRowErr((e) => ({ ...e, [p.id]: r.error }));
      return;
    }
    onPayout(r.data.payout as PayoutView);
    setOpen(null);
  }

  function submitEdit(p: PayoutView) {
    const body: Record<string, unknown> = { action: "edit" };
    if (p.status === "paid") {
      if (fNote !== p.note) body.note = fNote;
    } else {
      if (fAmount.trim() !== "" && Number(fAmount) !== p.amount) body.amount = Number(fAmount);
      if ((fDue || null) !== p.due_date) body.due_date = fDue || null;
      if (fNote !== p.note) body.note = fNote;
    }
    if (Object.keys(body).length === 1) {
      setOpen(null);
      return;
    }
    void send(p, body);
  }

  const toggle = (s: PayoutStatus) => setStatuses((cur) => (cur.includes(s) ? cur.filter((x) => x !== s) : [...cur, s]));

  return (
    <div className="space-y-3">
      <dl className="grid grid-cols-2 gap-2 lg:grid-cols-4" data-testid="payout-kpis">
        {[
          ["Chờ duyệt", String(kpi.waiting), kpi.noRule ? `mọi tháng · thêm ${kpi.noRule} khoản chưa có số tiền` : "mọi tháng"],
          ["Đã duyệt", String(kpi.approvedCount), `duyệt trong ${kpiLabel}`],
          ["Tổng tiền đã duyệt", money(kpi.approvedTotal), `duyệt trong ${kpiLabel}, gồm khoản đã trả`],
          ["Tổng tiền đã trả", money(kpi.paidTotal), `trả trong ${kpiLabel}`],
        ].map(([label, value, hint]) => (
          <div key={label} className="hr-group px-4 py-3">
            <dt className="text-[12px] text-white/55">{label}</dt>
            <dd className="mt-0.5 text-[20px] font-bold tabular-nums text-white">{value}</dd>
            <dd className="text-[11px] text-white/40">{hint}</dd>
          </div>
        ))}
      </dl>
      <div className="flex flex-wrap items-center gap-2">
        {ALL.map((s) => (
          <button
            key={s}
            type="button"
            aria-pressed={statuses.includes(s)}
            onClick={() => toggle(s)}
            className={`rounded-full border px-3 py-1 text-[12px] ${statuses.includes(s) ? "border-amber-500/60 bg-amber-500/15 text-amber-200" : "border-white/15 text-white/50"}`}
          >
            {STATUS_LABEL[s]}
          </button>
        ))}
        <select className={inputCls} value={kind} onChange={(e) => setKind(e.target.value as typeof kind)} aria-label="Loại">
          <option value="">Mọi loại</option>
          {(Object.keys(KIND_LABEL) as PayoutKind[]).map((k) => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}
          <option value="none">Chưa phân loại</option>
        </select>
        <select className={inputCls} value={who} onChange={(e) => setWho(e.target.value)} aria-label="Người nhận">
          <option value="">Mọi người nhận</option>
          {beneficiaries.map(([k, n]) => <option key={k} value={k}>{n}</option>)}
        </select>
        <select className={inputCls} value={jobId} onChange={(e) => setJobId(e.target.value)} aria-label="Job">
          <option value="">Mọi job</option>
          {jobs.map(([k, n]) => <option key={k} value={k}>{n}</option>)}
        </select>
        <select className={inputCls} value={month} onChange={(e) => setMonth(e.target.value)} aria-label="Tháng đến hạn">
          <option value="">Đến hạn: mọi tháng</option>
          {months.map((m) => <option key={m} value={m}>Đến hạn: {m.slice(5)}/{m.slice(0, 4)}</option>)}
        </select>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-[13px] text-white/70">
          {rows.length} khoản · Tổng <strong className="text-white">{money(total)}</strong>
        </p>
        <button type="button" disabled={rows.length === 0} className="hr-secondary-btn hr-secondary-btn--sm" onClick={exportCsv}>
          Xuất Excel ({rows.length} khoản đang lọc)
        </button>
      </div>

      <div className="hr-group overflow-x-auto">
        <table className="w-full min-w-[1060px] text-left text-[13px]">
          <thead>
            <tr className="text-[11px] uppercase tracking-wider text-white/40">
              <th className="px-4 py-2 font-bold">Mã phiếu</th>
              <th className="px-2 py-2 font-bold">Người nhận</th>
              <th className="px-2 py-2 font-bold">Ứng viên</th>
              <th className="px-2 py-2 font-bold">Job</th>
              <th className="px-2 py-2 font-bold">Mốc</th>
              <th className="px-2 py-2 font-bold">Số tiền</th>
              <th className="px-2 py-2 font-bold">Đến hạn</th>
              <th className="px-2 py-2 font-bold">Trạng thái</th>
              <th className="px-4 py-2 text-right font-bold">Thao tác</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && (
              <tr><td colSpan={9} className="px-4 py-6 text-white/50">Không có khoản nào khớp bộ lọc.</td></tr>
            )}
            {rows.map((p) => {
              const att = p.needs_attention;
              const selfLock = p.is_self && !isBoss; // khoản của chính mình: nhờ Sếp duyệt/sửa/trả
              const bossOnly = p.is_hr && !isBoss; // khoản của tài khoản HR: chỉ Sếp duyệt
              const leftBeforeDue = !!p.left_date && (!p.due_date || p.due_date > p.left_date) && (p.status === "due" || p.status === "approved");
              const canApprove = canManage && !selfLock && !bossOnly && !p.platform_left && !leftBeforeDue && p.status === "due" && !att && p.amount !== null;
              const canCancel = canManage && p.status !== "paid" && p.status !== "cancelled";
              const canPayNow = canPay && !selfLock && !p.platform_left && !leftBeforeDue && p.status === "approved" && !att;
              const canEdit = canPay && !selfLock && p.status !== "cancelled";
              const isOpen = open?.id === p.id;
              return (
                <tr key={p.id} className="border-t border-white/10 align-top" data-testid={`payout-${p.id}`}>
                  <td className="whitespace-nowrap px-4 py-2.5 font-mono text-[12px] text-white/60">{payoutCode(p.code_no)}</td>
                  <td className="px-2 py-2.5">
                    <div className="font-semibold text-white/90">{p.beneficiary_name}</div>
                    <div className="text-[11px] text-white/40">{kindText(p.beneficiary_kind)}</div>
                  </td>
                  <td className="px-2 py-2.5 text-white/80">
                    {p.candidate_name}
                    {p.start_date && <div className="text-[11px] text-white/40">đi làm {viDate(p.start_date)}</div>}
                    {p.left_date && <div className="text-[11px] text-white/40">nghỉ {viDate(p.left_date)}</div>}
                    {p.status !== "paid" && p.status !== "cancelled" && p.date_notes.map((n) => <div key={n} className="max-w-[220px] text-[11px] text-amber-300/80">{n}</div>)}
                    <div className="max-w-[220px]"><PlatformNote state={p.work_state} left={p.platform_left} /></div>
                  </td>
                  <td className="px-2 py-2.5 text-white/60">{p.job_title || "—"}</td>
                  <td className="px-2 py-2.5 text-white/70">{p.label}</td>
                  <td className="px-2 py-2.5">
                    {p.needs_level ? (
                      <span className="text-amber-300">Chưa chọn level</span>
                    ) : p.amount_issue === "no_rule" ? (
                      <span className="text-amber-300">Chưa đặt mức</span>
                    ) : p.amount_issue === "no_salary" ? (
                      <span className="text-amber-300">Thiếu lương</span>
                    ) : p.amount === null ? (
                      "—"
                    ) : (
                      money(p.amount)
                    )}
                    {p.level && p.beneficiary_kind === "internal" && <div className="text-[11px] text-white/40">{HR_LEVEL_LABEL[p.level]}</div>}
                  </td>
                  <td className="px-2 py-2.5 text-white/70">
                    {p.due_date ? (
                      <>
                        {viDate(p.due_date)}
                        {p.due_estimated && <span className="ml-1 text-[11px] text-white/40">(dự kiến)</span>}
                      </>
                    ) : (
                      <span className="text-white/40">chưa có ngày</span>
                    )}
                  </td>
                  <td className="px-2 py-2.5">
                    <div className={`font-semibold ${STATUS_CLS[p.status]}`}>{STATUS_LABEL[p.status]}</div>
                    {p.status === "paid" && p.paid_date && <div className="text-[11px] text-white/40">{viDate(p.paid_date)}</div>}
                    {p.status === "cancelled" && p.cancel_reason && <div className="max-w-[180px] text-[11px] text-white/40">{p.cancel_reason}{cancelledBy(p) && ` (${cancelledBy(p)} huỷ)`}</div>}
                    {att && <div className={`mt-1 ${warnCls}`}>Offer đã đổi — cần xử lý tay</div>}
                    {leftBeforeDue && <div className={`mt-1 max-w-[180px] ${warnCls}`}>Nghỉ trước hạn đợt này, không trả được. Bấm Huỷ.</div>}
                    {p.status === "approved" && p.bank_changed_recent && (
                      <div className={`mt-1 ${warnCls}`}>TK nhận tiền vừa đổi bởi {p.bank_changed_by ?? "ai đó"} — kiểm tra trước khi chuyển</div>
                    )}
                    {selfLock && p.status !== "paid" && p.status !== "cancelled" && (
                      <div className="mt-1 max-w-[180px] text-[11px] text-white/45">Khoản của bạn — nhờ Sếp duyệt/trả</div>
                    )}
                    {bossOnly && !selfLock && p.status === "due" && <div className="mt-1 text-[11px] text-white/45">Chờ Sếp duyệt</div>}
                    {p.note && <div className="mt-1 max-w-[180px] text-[11px] text-white/45">{p.note}</div>}
                  </td>
                  <td className="px-4 py-2.5">
                    <div className="flex flex-wrap justify-end gap-1.5">
                      {canApprove && (
                        <button type="button" disabled={busy === p.id} className="hr-primary-btn h-8 px-3 text-[12px] font-semibold" onClick={() => void send(p, { action: "approve", amount: p.amount })}>
                          Xác nhận còn làm
                        </button>
                      )}
                      {canPayNow && (
                        <button type="button" className="hr-primary-btn h-8 px-3 text-[12px] font-semibold" onClick={() => openForm(p, "pay")}>
                          Đã chuyển khoản
                        </button>
                      )}
                      {canEdit && (
                        <button type="button" className="hr-secondary-btn hr-secondary-btn--sm" onClick={() => openForm(p, "edit")}>
                          Sửa
                        </button>
                      )}
                      {canCancel && (
                        <button type="button" className="hr-secondary-btn hr-secondary-btn--sm text-red-400" onClick={() => openForm(p, "cancel")}>
                          Huỷ (UV đã nghỉ)
                        </button>
                      )}
                    </div>
                    {isOpen && open?.kind === "pay" && (
                      <div className="mt-2 space-y-2 text-right">
                        {p.bank_changed_recent && (
                          <p className={warnCls}>TK nhận tiền vừa đổi bởi {p.bank_changed_by ?? "ai đó"} — kiểm tra trước khi chuyển</p>
                        )}
                        <div className="flex flex-wrap items-center justify-end gap-2">
                          <label className="text-[12px] text-white/60">Ngày chuyển <input type="date" className={inputCls} value={fDate} max={today} onChange={(e) => setFDate(e.target.value)} /></label>
                          <button type="button" disabled={busy === p.id || !fDate} className="hr-primary-btn h-8 px-3 text-[12px] font-semibold" onClick={() => void send(p, { action: "pay", paid_date: fDate })}>Xác nhận</button>
                          <button type="button" className="hr-secondary-btn hr-secondary-btn--sm" onClick={() => setOpen(null)}>Đóng</button>
                        </div>
                      </div>
                    )}
                    {isOpen && open?.kind === "cancel" && (
                      <div className="mt-2 flex flex-wrap items-center justify-end gap-2">
                        <input className={`${inputCls} w-52`} value={fReason} maxLength={500} onChange={(e) => setFReason(e.target.value)} placeholder="Lý do huỷ (bắt buộc)" aria-label="Lý do huỷ" />
                        <button type="button" disabled={busy === p.id || !fReason.trim()} className="hr-primary-btn h-8 px-3 text-[12px] font-semibold" onClick={() => void send(p, { action: "cancel", reason: fReason.trim() })}>Huỷ khoản</button>
                        <button type="button" className="hr-secondary-btn hr-secondary-btn--sm" onClick={() => setOpen(null)}>Đóng</button>
                      </div>
                    )}
                    {isOpen && open?.kind === "edit" && (
                      <div className="mt-2 space-y-2 text-right">
                        {p.status === "paid" ? (
                          <p className="text-[12px] text-white/50">Khoản đã trả chỉ sửa được ghi chú.</p>
                        ) : (
                          <div className="flex flex-wrap items-center justify-end gap-2">
                            <label className="text-[12px] text-white/60">Số tiền <input className={`${inputCls} w-32`} inputMode="numeric" value={fAmount} onChange={(e) => setFAmount(e.target.value.replace(/[^\d]/g, ""))} /></label>
                            <label className="text-[12px] text-white/60">Hạn <input type="date" className={inputCls} value={fDue} onChange={(e) => setFDue(e.target.value)} /></label>
                            {p.status === "approved" && !isBoss && (
                              <span className="w-full text-[11px] text-white/45">Sửa số tiền sẽ đưa khoản về Chờ xác nhận ({p.is_hr ? "Sếp" : "HR"} duyệt lại).</span>
                            )}
                          </div>
                        )}
                        <div className="flex flex-wrap items-center justify-end gap-2">
                          <input className={`${inputCls} w-64`} value={fNote} maxLength={1000} onChange={(e) => setFNote(e.target.value)} placeholder="Ghi chú" aria-label="Ghi chú" />
                          <button type="button" disabled={busy === p.id} className="hr-primary-btn h-8 px-3 text-[12px] font-semibold" onClick={() => submitEdit(p)}>Lưu</button>
                          <button type="button" className="hr-secondary-btn hr-secondary-btn--sm" onClick={() => setOpen(null)}>Đóng</button>
                        </div>
                      </div>
                    )}
                    {rowErr[p.id] && <p role="alert" className="mt-1 text-right text-[12px] text-red-400">{rowErr[p.id]}</p>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
