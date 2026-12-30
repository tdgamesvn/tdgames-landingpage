import { NextResponse } from "next/server";
import { requireHrUser, loadScopedApplication, loadScope, type HrContext } from "@/lib/hr-session";
import { canTickItem, isOnboardingEligible, onboardingProgress, setItemDone } from "@/lib/hr-onboarding";
import { ensureOnboarding, loadPlatformLink, markReminded, updateOnboardingItems, type OnboardingRow } from "@/lib/hr-onboarding-store";
import { applyStartDateChange, effectiveStartDate } from "@/lib/referral-store";
import { syncPlatformStartDate } from "@/lib/platform-start-sync";
import { formatDateVi, isValidDate } from "@/lib/offer-letter";
import { loadOfferLetterForApp, readJsonBody } from "@/lib/offer-letter-store";
import { probationEndFrom, type PlatformStatus } from "@/lib/hr-platform-bridge";
import { platformBridge } from "@/lib/platform-bridge-client";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

const COLUMNS = "id, job_id, email, offer_status, work_type";
const FORBIDDEN = "Bạn không có quyền làm việc này";

async function isJobLeader(ctx: HrContext, jobId: unknown): Promise<boolean> {
  if (ctx.role !== "leader") return false;
  const scope = await loadScope(ctx);
  return scope.leaderJobIds.includes(String(jobId));
}

/** Trạng thái Platform của hồ sơ đã mời (lỗi mạng → status null + câu lỗi, không làm hỏng cả payload). */
async function loadPlatformState(appId: string, employeeId: string, startDate: string | null) {
  const r = await platformBridge("hiring_status", { hiring_refs: [appId] }, 4_000);
  if (!r.ok) {
    const error = r.status === 503 ? "Chưa cấu hình kết nối Platform" : "Không kết nối được Platform — thử lại sau";
    return { status: null as PlatformStatus | null, error, start_mismatch: null as string | null };
  }
  const items: PlatformStatus[] = Array.isArray(r.data?.items) ? r.data.items : [];
  const status = items.find((x) => x.employee_id === employeeId) ?? items[0] ?? null;
  const pDate = status?.start_date ?? null;
  const start_mismatch = pDate && isValidDate(pDate) && pDate !== startDate ? formatDateVi(pDate) : null;
  return { status, error: null as string | null, start_mismatch };
}

async function buildPayload(ctx: HrContext, appId: string, jobLeader: boolean, initialRow: OnboardingRow, appEmail: string | null) {
  const start = await effectiveStartDate(appId);
  const canEdit = ctx.role === "boss" || ctx.perms.has("onboard.edit");
  let row = initialRow;

  const link = await loadPlatformLink(appId);
  const employeeId = link?.employee_id ?? null;
  let state: { status: PlatformStatus | null; error: string | null; start_mismatch: string | null } = {
    status: null,
    error: null,
    start_mismatch: null,
  };
  if (employeeId) {
    state = await loadPlatformState(appId, employeeId, start.date);
    // Platform đã có email công việc → tự tích mục "accounts" (nếu còn trong checklist và chưa tích).
    const accounts = row.items.find((x) => x.id === "accounts");
    if (state.status?.steps.work_email_at && accounts && accounts.done_at === null && !row.reminded.accounts_auto) {
      const nowIso = new Date().toISOString();
      const res = await updateOnboardingItems(appId, (items) => {
        const cur = items.find((x) => x.id === "accounts");
        if (!cur) return null;
        if (cur.done_at !== null) return items;
        return items.map((x) =>
          x.id === "accounts" ? { ...x, done_at: nowIso, done_by_user_id: null, done_by_name: "Platform" } : x,
        );
      });
      if (typeof res === "object") {
        // Đánh dấu đã tự tích 1 lần: người bỏ tích sau đó thì không bị tích lại.
        await markReminded(appId, "accounts_auto", state.status.start_date ?? start.date ?? "").catch(() => {});
      }
      row = await ensureOnboarding(appId);
    }
  }

  // Chỉ người có quyền mời mới nhận gợi ý (kèm email cá nhân ứng viên); leader/viewer → null.
  let defaults: { position: string; level: string; probation_end: string; personal_email: string } | null = null;
  if (canEdit && !employeeId) {
    const { data } = await loadOfferLetterForApp(appId);
    defaults = {
      position: data.jobTitle,
      level: "",
      probation_end: start.date ? probationEndFrom(start.date, data.probationNote, "") : "",
      personal_email: appEmail ?? "",
    };
  }
  const platform = {
    employee_id: employeeId,
    invited_at: link?.invited_at ?? null,
    // Người không có quyền sửa không thấy email gợi ý / email công việc.
    status: canEdit || !state.status ? state.status : { ...state.status, suggested_email: null, work_email: null },
    error: state.error,
    start_mismatch: state.start_mismatch,
    can_invite: canEdit && !employeeId,
    offer_defaults: defaults,
  };
  return {
    eligible: true as const,
    start: { date: start.date, confirmed: start.confirmed },
    items: row.items,
    progress: onboardingProgress(row.items),
    reminded: row.reminded,
    platform,
    can: {
      edit: canEdit,
      tickIds: row.items
        .filter((item) => canTickItem({ role: ctx.role, perms: ctx.perms, isJobLeader: jobLeader, item }))
        .map((item) => item.id),
    },
  };
}

/** Checklist onboard + ngày đi làm của hồ sơ (chỉ hồ sơ đã nhận offer, không phải freelancer). */
export async function GET(request: Request, { params }: Ctx) {
  const auth = await requireHrUser(request, "onboard.view");
  if ("response" in auth) return auth.response;
  const { ctx } = auth;
  const { id } = await params;
  try {
    const app = await loadScopedApplication(ctx, id, COLUMNS);
    if (!app) return NextResponse.json({ error: "Not found" }, { status: 404 });
    if (!isOnboardingEligible({ offer_status: (app.offer_status as string | null) ?? null, work_type: (app.work_type as string | null) ?? null })) {
      // Không còn eligible nhưng đã mời Platform → vẫn cho huỷ lời mời.
      const link = await loadPlatformLink(id);
      if (link?.employee_id) {
        const canEdit = ctx.role === "boss" || ctx.perms.has("onboard.edit");
        return NextResponse.json({ eligible: false, platform: { employee_id: link.employee_id, can_cancel: canEdit } });
      }
      return NextResponse.json({ eligible: false });
    }
    const jobLeader = await isJobLeader(ctx, app.job_id);
    const row = await ensureOnboarding(id);
    return NextResponse.json(await buildPayload(ctx, id, jobLeader, row, (app.email as string | null) ?? null));
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Không đọc được onboard" }, { status: 500 });
  }
}

/** Tích/bỏ tích 1 mục (`{item_id, done}`) hoặc đổi ngày đi làm (`{start_date}`). */
export async function PATCH(request: Request, { params }: Ctx) {
  const auth = await requireHrUser(request, "onboard.view");
  if ("response" in auth) return auth.response;
  const { ctx } = auth;
  const { id } = await params;
  const body = await readJsonBody(request);
  if ("response" in body) return body.response;
  const b = body.data;
  if (!b || typeof b !== "object" || Array.isArray(b)) {
    return NextResponse.json({ error: "Dữ liệu không hợp lệ" }, { status: 400 });
  }
  const rec = b as Record<string, unknown>;
  const keys = Object.keys(rec);
  const isTick = keys.length === 2 && typeof rec.item_id === "string" && typeof rec.done === "boolean";
  const isStart =
    keys.length === 1 && "start_date" in rec && (rec.start_date === null || typeof rec.start_date === "string");
  if (!isTick && !isStart) return NextResponse.json({ error: "Dữ liệu không hợp lệ" }, { status: 400 });
  if (isStart && rec.start_date !== null && !isValidDate(rec.start_date as string)) {
    return NextResponse.json({ error: "Ngày đi làm không hợp lệ" }, { status: 400 });
  }

  try {
    const app = await loadScopedApplication(ctx, id, COLUMNS);
    if (!app) return NextResponse.json({ error: "Not found" }, { status: 404 });
    if (!isOnboardingEligible({ offer_status: (app.offer_status as string | null) ?? null, work_type: (app.work_type as string | null) ?? null })) {
      return NextResponse.json({ error: "Hồ sơ chưa nhận offer" }, { status: 409 });
    }
    const jobLeader = await isJobLeader(ctx, app.job_id);

    if (isStart) {
      if (!(ctx.role === "boss" || ctx.perms.has("onboard.edit"))) {
        return NextResponse.json({ error: FORBIDDEN }, { status: 403 });
      }
      await applyStartDateChange(id, rec.start_date as string | null, ctx.user.displayName);
      // Đã mời vào Platform → sửa ngày bên đó luôn (tin chào Discord theo ngày đi làm). Lỗi chỉ ghi log.
      await syncPlatformStartDate(id);
    } else {
      const current = await ensureOnboarding(id);
      const item = current.items.find((x) => x.id === rec.item_id);
      if (!item) return NextResponse.json({ error: "Không tìm thấy mục" }, { status: 404 });
      if (!canTickItem({ role: ctx.role, perms: ctx.perms, isJobLeader: jobLeader, item })) {
        return NextResponse.json({ error: FORBIDDEN }, { status: 403 });
      }
      const actor = { id: ctx.user.id ?? ctx.user.email, name: ctx.user.displayName };
      const nowIso = new Date().toISOString();
      const result = await updateOnboardingItems(id, (items) =>
        setItemDone(items, rec.item_id as string, rec.done as boolean, actor, nowIso),
      );
      if (result === "not_found") return NextResponse.json({ error: "Không tìm thấy mục" }, { status: 404 });
      if (result === "conflict") {
        return NextResponse.json({ error: "Vừa có người khác cập nhật, tải lại rồi thử lại" }, { status: 409 });
      }
    }
    const row = await ensureOnboarding(id);
    return NextResponse.json(await buildPayload(ctx, id, jobLeader, row, (app.email as string | null) ?? null));
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Không cập nhật được onboard" }, { status: 500 });
  }
}
