"use client";

// Thưởng tuyển dụng HR: ca chờ Sếp chốt, mức thưởng, lịch sử đổi mức. HR xem được, chỉ Sếp bấm (server cũng chặn).

import { useState } from "react";
import { HR_BONUS_LEVELS, HR_LEVEL_LABEL, parseHrBonusConfig, type HrBonusConfig, type HrBonusLevel } from "@/lib/hr-bonus";
import type { HrCase, JobRuleRow, RuleHistoryRow } from "@/lib/hr-bonus-store";
import { parseRule, type CommissionRule } from "@/lib/referral-commission";
import { hrFetch, useHrSession } from "./HrSession";
import { KIND_LABEL, PlatformNote, StepsEditor, callJson, inputCls, money, ruleText, scheduleText, stepsToRaw, toStepDrafts, viDate } from "./CommissionShared";

const dayTime = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "";

// ── Ca chờ chốt / đã chốt ──────────────────────────────────────────────────

export function HrCases({ config, cases, onReload }: { config: HrBonusConfig; cases: { pending: HrCase[]; decided: HrCase[] }; onReload: () => Promise<void> }) {
  if (!config.enabled && !cases.decided.length) return null;
  const incomplete = cases.decided.filter((c) => c.refillable.length > 0).length;
  return (
    <section className="hr-group px-4 py-3" data-testid="hr-bonus-cases">
      <h3 className="text-[14px] font-bold text-white">
        Thưởng HR chờ Sếp chốt {cases.pending.length > 0 && <span className="text-amber-300">({cases.pending.length})</span>}
      </h3>
      {cases.pending.length === 0 && (
        <p className="mt-1 text-[12px] text-white/45">{config.enabled ? "Không có ca nào chờ chốt." : "Thưởng HR đang tắt, không nhận ca mới. Bật ở mục Cài đặt."}</p>
      )}
      <ul className="divide-y divide-white/10">
        {cases.pending.map((c) => <PendingCase key={c.application_id} c={c} config={config} onReload={onReload} />)}
      </ul>
      {cases.decided.length > 0 && (
        <details className="mt-2 border-t border-white/10 pt-2" open={incomplete > 0 || undefined}>
          <summary className="cursor-pointer text-[13px] text-white/60">
            Đã chốt ({cases.decided.length}){incomplete > 0 && <span className="text-amber-300"> · {incomplete} ca còn thiếu đợt</span>}
          </summary>
          <ul className="divide-y divide-white/10">
            {cases.decided.map((c) => <DecidedCase key={c.application_id} c={c} onReload={onReload} />)}
          </ul>
        </details>
      )}
    </section>
  );
}

function useDecide(appId: string, onReload: () => Promise<void>) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  async function decide(body: Record<string, unknown>) {
    setBusy(true);
    setErr("");
    const r = await callJson(hrFetch, `/api/hr/referrals/hr-bonus/${appId}`, "POST", body);
    if (!r.ok) setErr(r.error);
    else await onReload();
    setBusy(false);
  }
  return { busy, err, decide };
}

function PendingCase({ c, config, onReload }: { c: HrCase; config: HrBonusConfig; onReload: () => Promise<void> }) {
  const isBoss = useHrSession().me?.role === "boss";
  const { busy, err, decide } = useDecide(c.application_id, onReload);
  const [level, setLevel] = useState<HrBonusLevel | "">("");
  const [refusing, setRefusing] = useState(false);
  const [reason, setReason] = useState("");
  const rule: CommissionRule | null = c.job_rule ?? (level ? { amount: { type: "fixed", vnd: config.levels[level] }, schedule: config.schedule } : null);

  return (
    <li className="py-3" data-testid={`hr-case-${c.application_id}`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 text-[13px]">
          <p className="text-white/80">
            <strong className="text-white">{c.candidate_name}</strong> · {c.job_title || "—"}
            {c.job_level && <span className="text-white/45"> (job ghi {c.job_level})</span>}
          </p>
          <p className="mt-0.5 text-white/55">
            Link của HR {c.hr_name} · đi làm {viDate(c.start_date)}
            {!c.start_confirmed && " (dự kiến)"}
            {c.left_date && ` · nghỉ ${viDate(c.left_date)}`}
          </p>
          <PlatformNote state={c.work_state} left={c.platform_left} />
          {c.dangers.map((d) => (
            <p key={d} role="alert" className="mt-1 rounded-md border border-red-500/40 bg-red-500/10 px-2 py-1 text-[12px] text-red-300">{d}</p>
          ))}
          {c.notes.length > 0 && (
            <ul className="mt-1 list-disc pl-4 text-[12px] text-white/50">{c.notes.map((n) => <li key={n}>{n}</li>)}</ul>
          )}
        </div>
        {isBoss ? (
          <div className="flex flex-wrap items-center gap-2">
            {!c.job_rule && (
              <select className={inputCls} value={level} disabled={busy} aria-label={`Cấp bậc của ${c.candidate_name}`} onChange={(e) => setLevel(e.target.value as HrBonusLevel | "")}>
                <option value="">Chọn cấp bậc</option>
                {HR_BONUS_LEVELS.map((l) => <option key={l} value={l}>{HR_LEVEL_LABEL[l]}: {money(config.levels[l])}</option>)}
              </select>
            )}
            <button
              type="button"
              disabled={busy || !rule || c.platform_left}
              className="hr-primary-btn h-8 px-3 text-[12px] font-semibold"
              onClick={() => {
                if (c.dangers.length && !confirm(`${c.dangers.join("\n")}\n\nVẫn thưởng HR ca này?`)) return;
                void decide({ action: "bonus", level: c.job_rule ? null : level });
              }}
            >
              Thưởng
            </button>
            <button type="button" disabled={busy} className="hr-secondary-btn hr-secondary-btn--sm" onClick={() => setRefusing((x) => !x)}>Không thưởng</button>
          </div>
        ) : (
          <span className="text-[12px] text-white/45">Chờ Sếp chốt</span>
        )}
      </div>
      {isBoss && rule && <p className="mt-1 text-[12px] text-white/50">{c.job_rule ? "Mức riêng của job: " : ""}{ruleText(rule)}</p>}
      {refusing && (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <input className={`${inputCls} w-72 max-w-full`} value={reason} maxLength={500} placeholder="Lý do không thưởng (bắt buộc)" aria-label="Lý do không thưởng" onChange={(e) => setReason(e.target.value)} />
          <button type="button" disabled={busy || !reason.trim()} className="hr-primary-btn h-8 px-3 text-[12px] font-semibold" onClick={() => void decide({ action: "none", reason: reason.trim() })}>Lưu</button>
          <button type="button" className="hr-secondary-btn hr-secondary-btn--sm" onClick={() => setRefusing(false)}>Đóng</button>
        </div>
      )}
      {err && <p role="alert" className="mt-1 text-[12px] text-red-400">{err}</p>}
    </li>
  );
}

function DecidedCase({ c, onReload }: { c: HrCase; onReload: () => Promise<void> }) {
  const isBoss = useHrSession().me?.role === "boss";
  const { busy, err, decide } = useDecide(c.application_id, onReload);
  return (
    <li className="flex flex-wrap items-start justify-between gap-2 py-2 text-[13px]">
      <div className="min-w-0">
        <p className="text-white/80"><strong className="text-white/90">{c.candidate_name}</strong> · {c.job_title || "—"} · HR {c.hr_name}</p>
        <p className="text-[12px] text-white/50">
          {c.decision === "bonus" ? `Thưởng${c.level ? `, mức ${HR_LEVEL_LABEL[c.level]}` : ", mức riêng của job"}` : `Không thưởng: ${c.reason}`}
          {c.decided_by && ` · ${c.decided_by}, ${dayTime(c.decided_at)}`}
        </p>
        {err && <p role="alert" className="text-[12px] text-red-400">{err}</p>}
      </div>
      {isBoss && c.refillable.length > 0 && (
        <button
          type="button"
          disabled={busy || c.platform_left}
          className="hr-secondary-btn hr-secondary-btn--sm"
          onClick={() => {
            if (confirm(`Tạo đợt còn thiếu cho ${c.candidate_name}: ${c.refillable.join(", ")}?`)) void decide({ action: "refill" });
          }}
        >
          Tạo đợt còn thiếu
        </button>
      )}
      {isBoss && !(c.decision === "bonus" && c.locked) && (
        <button
          type="button"
          disabled={busy}
          className="hr-secondary-btn hr-secondary-btn--sm"
          onClick={() => {
            if (confirm(c.decision === "bonus" ? `Bỏ chốt ${c.candidate_name}? Các đợt chưa duyệt sẽ bị xoá.` : `Bỏ chốt ${c.candidate_name}? Ca này quay lại danh sách chờ.`)) void decide({ action: "reset" });
          }}
        >
          Bỏ chốt
        </button>
      )}
    </li>
  );
}

// ── Cài đặt: mức thưởng HR ─────────────────────────────────────────────────

export function HrBonusSettings({ config, onReload }: { config: HrBonusConfig; onReload: () => Promise<void> }) {
  const isBoss = useHrSession().me?.role === "boss";
  const [enabled, setEnabled] = useState(config.enabled);
  const [levels, setLevels] = useState(() => Object.fromEntries(HR_BONUS_LEVELS.map((l) => [l, String(config.levels[l])])) as Record<HrBonusLevel, string>);
  const [steps, setSteps] = useState(() => toStepDrafts(config.schedule));
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const parsed = parseHrBonusConfig({
    enabled,
    levels: Object.fromEntries(HR_BONUS_LEVELS.map((l) => [l, levels[l] === "" ? NaN : Number(levels[l])])),
    schedule: stepsToRaw(steps),
  });
  const invalid = "error" in parsed ? parsed.error : "";

  async function save() {
    if ("error" in parsed) return;
    setBusy(true);
    setMsg(null);
    const r = await callJson(hrFetch, "/api/hr/referrals/hr-bonus", "PUT", parsed);
    setBusy(false);
    setMsg(r.ok ? { ok: true, text: "Đã lưu. Ca đã chốt giữ mức cũ." } : { ok: false, text: r.error });
    if (r.ok) await onReload();
  }

  return (
    <section className="hr-group max-w-2xl space-y-3 px-4 py-4" data-testid="hr-bonus-settings">
      <h3 className="text-[14px] font-bold text-white">Thưởng tuyển dụng HR</h3>
      <p className="text-[12px] text-white/50">
        Áp cho ứng viên nộp qua link của tài khoản HR và đã nhận offer. Sếp chốt từng ca rồi các đợt mới sinh; hồ sơ có người giới thiệu thì HR không được thưởng thêm.
      </p>
      <label className="flex items-center gap-2 text-[13px] text-white/80">
        <input type="checkbox" className="h-4 w-4 accent-amber-500" checked={enabled} disabled={!isBoss} onChange={(e) => { setMsg(null); setEnabled(e.target.checked); }} />
        Bật thưởng HR
      </label>
      <div className="space-y-1.5">
        {HR_BONUS_LEVELS.map((l) => (
          <label key={l} className="flex flex-wrap items-center gap-2 text-[13px] text-white/60">
            <span className="w-44">{HR_LEVEL_LABEL[l]}</span>
            <input className={`${inputCls} w-36`} inputMode="numeric" disabled={!isBoss} value={levels[l]} onChange={(e) => { setMsg(null); setLevels((x) => ({ ...x, [l]: e.target.value.replace(/[^\d]/g, "") })); }} />
            {Number(levels[l]) > 0 && <span className="text-white/40">= {money(Number(levels[l]))}</span>}
          </label>
        ))}
      </div>
      <StepsEditor steps={steps} disabled={!isBoss} onChange={(s) => { setMsg(null); setSteps(s); }} />
      {invalid && <p role="alert" className="text-[12px] text-red-400">{invalid}</p>}
      {isBoss ? (
        <div className="flex items-center gap-3">
          <button type="button" disabled={busy || !!invalid} className="hr-primary-btn h-9 px-4 text-[14px] font-semibold" onClick={() => void save()}>{busy ? "Đang lưu…" : "Lưu thưởng HR"}</button>
          {msg && <span role={msg.ok ? "status" : "alert"} className={`text-[13px] ${msg.ok ? "text-emerald-400" : "text-red-400"}`}>{msg.text}</span>}
        </div>
      ) : (
        <p className="text-[12px] text-white/45">Chỉ Sếp sửa được mục này.</p>
      )}
    </section>
  );
}

// ── Cài đặt: lịch sử đổi mức ───────────────────────────────────────────────

function valueText(scope: RuleHistoryRow["scope"], v: unknown): string {
  if (v === null || v === undefined) return "không đặt";
  if (scope === "hr_bonus") {
    const c = parseHrBonusConfig(v);
    return "error" in c ? "—" : `${c.enabled ? "Bật" : "Tắt"} · ${HR_BONUS_LEVELS.map((l) => money(c.levels[l])).join(" / ")} · ${scheduleText(c.schedule)}`;
  }
  const r = parseRule(v);
  return "error" in r ? "—" : ruleText(r);
}

export function RuleHistory({ rows, jobs }: { rows: RuleHistoryRow[]; jobs: JobRuleRow[] }) {
  const title = (r: RuleHistoryRow) =>
    r.scope === "hr_bonus" ? "Thưởng HR"
    : r.scope === "default" ? `Mặc định công ty, ${KIND_LABEL[r.kind]}`
    : `${jobs.find((j) => j.job_id === r.job_id)?.title ?? "Job đã xoá"}, ${KIND_LABEL[r.kind]}`;
  return (
    <section className="hr-group max-w-3xl px-4 py-4" data-testid="rule-history">
      <h3 className="text-[14px] font-bold text-white">Lịch sử đổi mức</h3>
      {rows.length === 0 ? (
        <p className="mt-1 text-[12px] text-white/45">Chưa có lần đổi nào từ khi có mục này.</p>
      ) : (
        <ul className="mt-1 divide-y divide-white/10">
          {rows.map((r) => (
            <li key={r.id} className="py-2 text-[13px]">
              <p className="text-white/80">{title(r)} <span className="text-white/45">· {r.by_name}, {dayTime(r.at)}</span></p>
              <p className="text-[12px] text-white/50">{valueText(r.scope, r.old)} → <span className="text-white/75">{valueText(r.scope, r.new)}</span></p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
