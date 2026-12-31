"use client";

// Dùng chung cho tab Hoa hồng: kiểu dữ liệu API, định dạng tiền, ô nhập quy tắc (RuleEditor).

import { useState } from "react";
import { DEFAULT_RULES, milestoneLabel, parseRule, type CommissionKind, type CommissionRule, type PayoutKind, type ScheduleStep } from "@/lib/referral-commission";
import { HR_BONUS_LEVELS, HR_LEVEL_LABEL, type HrBonusLevel, type WorkState } from "@/lib/hr-bonus";
import type { PayoutView } from "@/lib/referral-store";
import { formatVnd } from "@/lib/offer-letter";

export const inputCls = "rounded-lg border border-white/15 bg-white/5 px-3 py-1.5 text-[13px] text-white placeholder:text-white/30 focus:outline-none disabled:opacity-50";
export const warnCls = "rounded-md border border-amber-500/40 bg-amber-500/10 px-2 py-1 text-[12px] text-amber-300";

export type { PayoutView };

export type ReferrerView = {
  id: string;
  name: string;
  kind: CommissionKind | null;
  ref_codes: string[];
  hr_user_id: string | null;
  active: boolean;
  rule: CommissionRule | null;
  phone: string;
  email: string;
  bank_info: string;
  note: string;
  totals: { paid: number; outstanding: number };
};

export const KIND_LABEL: Record<PayoutKind, string> = { internal: "Nội bộ", external: "Headhunter", hr: "Thưởng HR" };
export const kindText = (k: PayoutKind | null) => (k ? KIND_LABEL[k] : "Chưa phân loại");

export const money = (n: number) => formatVnd(n);

export const viDate = (ymd: string | null) => (ymd ? `${ymd.slice(8, 10)}/${ymd.slice(5, 7)}/${ymd.slice(0, 4)}` : "");

/** "1.000.000 đ · 50% đủ 1 tháng, 50% đủ 2 tháng" */
export function scheduleText(steps: ScheduleStep[]): string {
  return steps.map((s) => `${s.percent}% ${milestoneLabel(s.months, s.days).toLowerCase()}`).join(", ");
}
function amountText(a: CommissionRule["amount"]): string {
  if (a.type === "fixed") return money(a.vnd);
  if (a.type === "salary_multiple") return `${a.multiple} × lương tháng`;
  return HR_BONUS_LEVELS.map((l) => `${HR_LEVEL_LABEL[l]} ${money(a.levels[l])}`).join(", ");
}
export const ruleText = (r: CommissionRule) => `${amountText(r.amount)} · ${scheduleText(r.schedule)}`;

/** Mức của từng level; null khi không rõ (chỉ hiện tên level). */
export type LevelAmounts = Record<HrBonusLevel, number> | null;

/** Chọn level của ứng viên → tính hoa hồng giới thiệu nội bộ. Chỉ ghi khi bấm Lưu. */
export function LevelPicker(p: { name: string; saved: HrBonusLevel | null; amounts: LevelAmounts; busy: boolean; onSave: (l: HrBonusLevel) => void }) {
  const [val, setVal] = useState<HrBonusLevel | "">(p.saved ?? "");
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <select className={inputCls} value={val} disabled={p.busy} aria-label={`Level của ${p.name}`} onChange={(e) => setVal(e.target.value as HrBonusLevel | "")}>
        {!p.saved && <option value="">Chọn level</option>}
        {HR_BONUS_LEVELS.map((l) => <option key={l} value={l}>{HR_LEVEL_LABEL[l]}{p.amounts ? `: ${money(p.amounts[l])}` : ""}</option>)}
      </select>
      {val !== "" && val !== p.saved && (
        <button
          type="button"
          disabled={p.busy}
          className="hr-secondary-btn hr-secondary-btn--sm"
          onClick={() => {
            if (p.saved && !confirm("Các khoản chưa duyệt sẽ được tính lại theo level mới. Tiếp tục?")) return;
            p.onSave(val);
          }}
        >
          Lưu level
        </button>
      )}
    </span>
  );
}

/** Platform báo còn làm hay đã nghỉ. Không hiện gì khi còn làm hoặc đã có ngày nghỉ. */
export function PlatformNote({ state, left }: { state: WorkState | null; left: boolean }) {
  if (left) return <div className={`mt-1 ${warnCls}`}>Platform báo đã nghỉ. Nhập ngày nghỉ trên Platform hoặc ở hồ sơ rồi mới duyệt / trả được.</div>;
  if (state === "not_linked") return <div className="mt-1 text-[11px] text-white/45">Chưa nối Platform, kiểm tay còn làm hay không</div>;
  if (state === "unknown") return <div className="mt-1 text-[11px] text-amber-300/80">Chưa kiểm được Platform</div>;
  return null;
}

export type NeedsManualItem = { application_id: string; candidate_name: string; reason: string | null };

type Fetcher = (u: string, i?: RequestInit) => Promise<Response>;

/** Gọi API, trả { ok, data, error } — lỗi (kể cả 403/409) là chuỗi server trả nguyên văn. */
export async function callJson(
  hrFetch: Fetcher,
  url: string,
  method: string,
  body?: unknown,
): Promise<{ ok: boolean; data: Record<string, unknown>; error: string }> {
  try {
    const res = await hrFetch(url, {
      method,
      headers: body === undefined ? undefined : { "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    return { ok: res.ok, data, error: res.ok ? "" : String(data.error ?? `HTTP ${res.status}`) };
  } catch {
    return { ok: false, data: {}, error: "Không kết nối được máy chủ" };
  }
}

type Draft = {
  type: CommissionRule["amount"]["type"];
  vnd: string;
  levels: Record<HrBonusLevel, string>;
  multiple: string;
  steps: StepDraft[];
};

/** Một mốc trả đang nhập: số tháng hoặc số ngày sau khi đi làm. */
export type StepDraft = { unit: "months" | "days"; n: string; percent: string };

export const toStepDrafts = (steps: ScheduleStep[]): StepDraft[] =>
  steps.map((s) => ({ unit: s.days !== undefined ? "days" : "months", n: String(s.days ?? s.months), percent: String(s.percent) }));

const toNum = (s: string) => (s.trim() === "" ? NaN : Number(s));
export const stepsToRaw = (steps: StepDraft[]) => steps.map((s) => ({ [s.unit]: toNum(s.n), percent: toNum(s.percent) }));

export function StepsEditor({ steps, disabled, onChange }: { steps: StepDraft[]; disabled?: boolean; onChange: (s: StepDraft[]) => void }) {
  const set = (i: number, patch: Partial<StepDraft>) => onChange(steps.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  const digits = (v: string) => v.replace(/[^\d]/g, "");
  return (
    <div className="space-y-1.5">
      {steps.map((s, i) => (
        <div key={i} className="flex flex-wrap items-center gap-2 text-[13px] text-white/60">
          <span className="w-10 text-white/40">Mốc {i + 1}</span>
          <input className={`${inputCls} w-16`} inputMode="numeric" disabled={disabled} value={s.n} aria-label={`Thời gian mốc ${i + 1}`} onChange={(e) => set(i, { n: digits(e.target.value) })} />
          <select className={inputCls} disabled={disabled} value={s.unit} aria-label={`Đơn vị mốc ${i + 1}`} onChange={(e) => set(i, { unit: e.target.value as StepDraft["unit"] })}>
            <option value="months">tháng</option>
            <option value="days">ngày</option>
          </select>
          sau khi đi làm ·
          <input className={`${inputCls} w-16`} inputMode="numeric" disabled={disabled} value={s.percent} aria-label={`Phần trăm mốc ${i + 1}`} onChange={(e) => set(i, { percent: digits(e.target.value) })} />
          %
          {steps.length > 1 && !disabled && (
            <button type="button" className="text-[12px] text-red-400 hover:underline" onClick={() => onChange(steps.filter((_, j) => j !== i))}>
              Xoá
            </button>
          )}
        </div>
      ))}
      {!disabled && steps.length < 6 && (
        <button type="button" className="hr-secondary-btn hr-secondary-btn--sm" onClick={() => onChange([...steps, { unit: "months", n: "", percent: "" }])}>
          + Thêm mốc
        </button>
      )}
    </div>
  );
}

function toDraft(v: CommissionRule | null): Draft {
  // Chuyển từ mức chung sang theo level: điền sẵn mức mặc định của công ty.
  const a = v?.amount.type === "by_level" ? v.amount : DEFAULT_RULES.internal?.amount;
  return {
    levels: Object.fromEntries(HR_BONUS_LEVELS.map((l) => [l, a?.type === "by_level" ? String(a.levels[l]) : ""])) as Draft["levels"],
    type: v?.amount.type ?? "fixed",
    vnd: v?.amount.type === "fixed" ? String(v.amount.vnd) : "",
    multiple: v?.amount.type === "salary_multiple" ? String(v.amount.multiple) : "",
    steps: toStepDrafts(v?.schedule ?? [{ months: 1, percent: 50 }, { months: 2, percent: 50 }]),
  };
}

function draftToRaw(d: Draft) {
  return {
    amount:
      d.type === "fixed" ? { type: "fixed", vnd: toNum(d.vnd) }
      : d.type === "salary_multiple" ? { type: "salary_multiple", multiple: toNum(d.multiple) }
      : { type: "by_level", levels: Object.fromEntries(HR_BONUS_LEVELS.map((l) => [l, toNum(d.levels[l])])) },
    schedule: stepsToRaw(d.steps),
  };
}

/**
 * Quy tắc hoa hồng: cố định VND | hệ số lương + danh sách mốc {tháng hoặc ngày, %}. fixedOnly: chỉ số tiền cố định (thưởng HR).
 * allowLevels: thêm cách "Theo level" (chỉ mặc định nội bộ). Báo lỗi parseRule tại chỗ.
 * Hợp lệ → onChange(rule). Không hợp lệ → không gọi onChange, gọi onInvalid(lỗi) để nơi lưu chặn nút Lưu.
 * Giá trị khởi tạo đọc 1 lần (đổi `key` ở nơi dùng để nạp lại).
 */
export function RuleEditor(p: {
  value: CommissionRule | null;
  onChange: (v: CommissionRule | null) => void;
  allowEmpty: boolean;
  disabled?: boolean;
  emptyLabel?: string;
  fixedOnly?: boolean;
  allowLevels?: boolean;
  onInvalid?: (msg: string | null) => void;
}) {
  const [enabled, setEnabled] = useState(p.value !== null || !p.allowEmpty);
  const [d, setD] = useState<Draft>(() => toDraft(p.value));
  const [err, setErr] = useState("");

  function emit(nextEnabled: boolean, nd: Draft) {
    if (!nextEnabled) {
      setErr("");
      p.onInvalid?.(null);
      p.onChange(null);
      return;
    }
    const r = parseRule(draftToRaw(nd), p.allowLevels);
    if ("error" in r) {
      setErr(r.error);
      p.onInvalid?.(r.error);
      return;
    }
    setErr("");
    p.onInvalid?.(null);
    p.onChange(r);
  }
  const upd = (nd: Draft) => {
    setD(nd);
    emit(enabled, nd);
  };
  const dis = p.disabled;

  return (
    <div className="space-y-2">
      {p.allowEmpty && (
        <label className="flex items-center gap-2 text-[13px] text-white/70">
          <input
            type="checkbox"
            className="h-4 w-4 accent-amber-500"
            checked={enabled}
            disabled={dis}
            onChange={(e) => {
              setEnabled(e.target.checked);
              emit(e.target.checked, d);
            }}
          />
          Đặt mức
          {/* Nhãn cố định; trạng thái khi bỏ tích nói rõ ở dòng phụ (trước đây nhãn đổi theo ô tích → dễ hiểu ngược). */}
          {!enabled && <span className="text-white/40">— đang: {p.emptyLabel ?? "chưa đặt"}</span>}
        </label>
      )}
      {enabled && (
        <>
          <div className="flex flex-wrap items-center gap-2">
            {!p.fixedOnly && (
              <select className={inputCls} disabled={dis} value={d.type} onChange={(e) => upd({ ...d, type: e.target.value as Draft["type"] })} aria-label="Cách tính">
                <option value="fixed">Số tiền cố định</option>
                <option value="salary_multiple">Hệ số lương</option>
                {p.allowLevels && <option value="by_level">Theo level</option>}
              </select>
            )}
            {d.type === "by_level" ? null : d.type === "fixed" ? (
              <label className="flex items-center gap-1.5 text-[13px] text-white/60">
                <input className={`${inputCls} w-36`} inputMode="numeric" disabled={dis} value={d.vnd} onChange={(e) => upd({ ...d, vnd: e.target.value.replace(/[^\d]/g, "") })} placeholder="2000000" aria-label="Số tiền VND" />
                {d.vnd && Number(d.vnd) > 0 ? <span className="text-white/40">= {money(Number(d.vnd))}</span> : "VND"}
              </label>
            ) : (
              <label className="flex items-center gap-1.5 text-[13px] text-white/60">
                <input className={`${inputCls} w-24`} inputMode="decimal" disabled={dis} value={d.multiple} onChange={(e) => upd({ ...d, multiple: e.target.value.replace(",", ".") })} placeholder="0.5" aria-label="Hệ số lương" />
                × lương tháng
              </label>
            )}
          </div>
          {d.type === "by_level" && (
            <div className="space-y-1.5">
              {HR_BONUS_LEVELS.map((l) => (
                <label key={l} className="flex flex-wrap items-center gap-2 text-[13px] text-white/60">
                  <span className="w-44">{HR_LEVEL_LABEL[l]}</span>
                  <input className={`${inputCls} w-36`} inputMode="numeric" disabled={dis} value={d.levels[l]} onChange={(e) => upd({ ...d, levels: { ...d.levels, [l]: e.target.value.replace(/[^\d]/g, "") } })} />
                  {Number(d.levels[l]) > 0 && <span className="text-white/40">= {money(Number(d.levels[l]))}</span>}
                </label>
              ))}
            </div>
          )}
          <StepsEditor steps={d.steps} disabled={dis} onChange={(steps) => upd({ ...d, steps })} />
          {err && <p role="alert" className="text-[12px] text-red-400">{err}</p>}
        </>
      )}
    </div>
  );
}
