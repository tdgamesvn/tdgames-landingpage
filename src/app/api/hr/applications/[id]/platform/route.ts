import { NextResponse } from "next/server";
import { requireHrUser, loadScopedApplication } from "@/lib/hr-session";
import { isOnboardingEligible } from "@/lib/hr-onboarding";
import { clearPlatformEmployee, loadPlatformLink, markReminded, setPlatformInvited } from "@/lib/hr-onboarding-store";
import { mapOfferSalary } from "@/lib/hr-platform-bridge";
import { platformBridge } from "@/lib/platform-bridge-client";
import { platformErrorResponse } from "@/lib/hr-platform-route";
import { isValidDate } from "@/lib/offer-letter";
import { loadOfferLetterRow, readJsonBody } from "@/lib/offer-letter-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

const COLUMNS = "id, job_id, full_name, email, offer_status, work_type";
const FORBIDDEN = "Bạn không có quyền làm việc này";
const BAD = "Dữ liệu không hợp lệ";
const SERVER_ERROR = "Không xử lý được yêu cầu — thử lại sau";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const canEdit = (ctx: { role: string; perms: Set<string> }) => ctx.role === "boss" || ctx.perms.has("onboard.edit");

/** Mời hồ sơ đã nhận offer vào Platform. Response chỉ có cờ lương, không có số tiền. */
export async function POST(request: Request, { params }: Ctx) {
  const auth = await requireHrUser(request, "onboard.view");
  if ("response" in auth) return auth.response;
  const { ctx } = auth;
  if (!canEdit(ctx)) return NextResponse.json({ error: FORBIDDEN }, { status: 403 });
  const { id } = await params;
  const body = await readJsonBody(request);
  if ("response" in body) return body.response;
  const b = body.data;
  if (!b || typeof b !== "object" || Array.isArray(b)) return NextResponse.json({ error: BAD }, { status: 400 });
  const rec = b as Record<string, unknown>;
  const str = (v: unknown, max: number) => (typeof v === "string" && v.trim().length > 0 && v.length <= max ? v.trim() : null);
  const department_id = str(rec.department_id, 64);
  const bodyEmail = str(rec.personal_email, 200);
  const position = str(rec.position, 200);
  const level = typeof rec.level === "string" && rec.level.length <= 100 ? rec.level.trim() : null;
  const start_date = typeof rec.start_date === "string" && isValidDate(rec.start_date) ? rec.start_date : null;
  const probation_end = typeof rec.probation_end === "string" && isValidDate(rec.probation_end) ? rec.probation_end : null;
  if (!department_id || !UUID.test(department_id)) return NextResponse.json({ error: "Chưa chọn phòng ban" }, { status: 400 });
  if (!position) return NextResponse.json({ error: "Chưa nhập vị trí" }, { status: 400 });
  if (level === null) return NextResponse.json({ error: BAD }, { status: 400 });
  if (!start_date) return NextResponse.json({ error: "Ngày đi làm không hợp lệ" }, { status: 400 });
  if (!probation_end) return NextResponse.json({ error: "Ngày hết thử việc không hợp lệ" }, { status: 400 });

  try {
    const app = await loadScopedApplication(ctx, id, COLUMNS);
    if (!app) return NextResponse.json({ error: "Not found" }, { status: 404 });
    if (!isOnboardingEligible({ offer_status: (app.offer_status as string | null) ?? null, work_type: (app.work_type as string | null) ?? null })) {
      return NextResponse.json({ error: "Hồ sơ chưa nhận offer" }, { status: 409 });
    }

    // Email cá nhân: lấy từ hồ sơ (email ứng viên nộp); chỉ Sếp được ghi đè bằng giá trị trong body.
    const appEmail = typeof app.email === "string" ? app.email.trim() : "";
    const personal_email = ctx.role === "boss" && bodyEmail ? bodyEmail : appEmail;
    if (!personal_email || personal_email.length > 200 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(personal_email)) {
      return NextResponse.json({ error: "Email cá nhân không hợp lệ" }, { status: 400 });
    }

    // Lương lấy từ thư mời đã duyệt (server-side), chỉ gửi sang Platform; không trả về trình duyệt.
    const offer = await loadOfferLetterRow(id);
    let salary: { component_name: string; amount: number }[] = [];
    let reason: string | null = null;
    let skipped: string[] = [];
    if (!offer || offer.approval.status !== "approved") {
      reason = "Chưa có thư mời đã duyệt";
    } else {
      const m = mapOfferSalary(offer.data);
      skipped = m.skipped;
      if (m.blocked === "net") reason = "Thư mời ghi lương NET — nhập lương trên Platform";
      else if (m.blocked === "probation_pct") reason = "Thư mời có lương thử việc khác 100% — nhập lương trên Platform";
      else if (m.blocked === "empty") reason = "Thư mời chưa có khoản lương";
      else if (m.items.length === 0) reason = "Thư mời không có khoản lương khớp Platform";
      else salary = m.items;
    }

    const r = await platformBridge("hiring_invite", {
      hiring_ref: id,
      full_name: String(app.full_name ?? ""),
      personal_email,
      department_id,
      position,
      level,
      start_date,
      probation_end,
      salary,
    });
    if (!r.ok) return platformErrorResponse(r);
    const d = r.data ?? {};
    if (typeof d.employee_id !== "string" || !d.employee_id) {
      return NextResponse.json({ error: "Không kết nối được Platform — thử lại sau" }, { status: 502 });
    }

    await setPlatformInvited(id, d.employee_id);
    await markReminded(id, "platform_invite", start_date).catch(() => {});

    const platSkipped: string[] = Array.isArray(d.salary_skipped)
      ? d.salary_skipped.filter((x: unknown): x is string => typeof x === "string")
      : [];
    const written = typeof d.salary_written === "number" ? d.salary_written : 0;
    if (salary.length > 0 && written === 0 && platSkipped.length === 0) {
      reason = "Lương không ghi thêm (nhân sự đã có trên Platform)";
    }
    return NextResponse.json({
      employee_id: d.employee_id,
      onboarding_status: typeof d.onboarding_status === "string" ? d.onboarding_status : null,
      suggested_email: typeof d.suggested_email === "string" ? d.suggested_email : null,
      salary: {
        sent: salary.length > 0 && written > 0,
        reason,
        skipped: [...new Set([...skipped, ...platSkipped])],
      },
    });
  } catch {
    return NextResponse.json({ error: SERVER_ERROR }, { status: 500 });
  }
}

/** Huỷ lời mời Platform (chỉ khi hồ sơ đã có platform_employee_id). */
export async function DELETE(request: Request, { params }: Ctx) {
  const auth = await requireHrUser(request, "onboard.view");
  if ("response" in auth) return auth.response;
  const { ctx } = auth;
  if (!canEdit(ctx)) return NextResponse.json({ error: FORBIDDEN }, { status: 403 });
  const { id } = await params;
  try {
    const app = await loadScopedApplication(ctx, id, "id");
    if (!app) return NextResponse.json({ error: "Not found" }, { status: 404 });
    const link = await loadPlatformLink(id);
    if (!link?.employee_id) return NextResponse.json({ error: "Hồ sơ chưa được mời vào Platform" }, { status: 409 });
    const r = await platformBridge("hiring_cancel", { hiring_ref: id });
    if (!r.ok) {
      if (r.status === 404) {
        // Platform không còn nhân sự này → gỡ liên kết cục bộ để không kẹt.
        await clearPlatformEmployee(id);
        return NextResponse.json({ ok: true, note: "Platform không còn nhân sự này — đã gỡ liên kết" });
      }
      return platformErrorResponse(r);
    }
    await clearPlatformEmployee(id);
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: SERVER_ERROR }, { status: 500 });
  }
}
