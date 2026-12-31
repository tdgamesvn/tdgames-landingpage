import { NextResponse } from "next/server";
import { requireBoss, requireHrUser, type HrAuthResult } from "@/lib/hr-session";
import { parseProposal, parseProposalReview } from "@/lib/hr-bonus";
import { createProposal, reviewProposal, withdrawProposal } from "@/lib/hr-bonus-review";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
type Ctx = { params: Promise<{ appId: string }> };
type User = { id: string; name: string; boss: boolean };

async function handle(auth: HrAuthResult, { params }: Ctx, fail: string, run: (appId: string, user: User) => Promise<NextResponse>): Promise<NextResponse> {
  if ("response" in auth) return auth.response;
  const { appId } = await params;
  if (!UUID_RE.test(appId)) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const { user, role } = auth.ctx;
  if (!user.id) return NextResponse.json({ error: "Cần đăng nhập bằng tài khoản /hr" }, { status: 403 });
  try {
    return await run(appId, { id: user.id, name: user.displayName, boss: role === "boss" });
  } catch (e) {
    console.error("[referrals] hr-bonus proposal", appId, e);
    return NextResponse.json({ error: fail }, { status: 500 });
  }
}

/** HR gửi đề xuất thưởng: { level, steps: ["d15"], note }. Không tự duyệt được. */
export async function POST(req: Request, ctx: Ctx) {
  return handle(await requireHrUser(req, "referrals.manage"), ctx, "Không gửi được đề xuất", async (appId, user) => {
    const input = parseProposal(await req.json().catch(() => null));
    if ("error" in input) return NextResponse.json({ error: input.error }, { status: 400 });
    const denied = await createProposal(appId, input, user);
    return denied ? NextResponse.json({ error: denied.error }, { status: denied.status }) : NextResponse.json({ ok: true });
  });
}

/** Rút lại đề xuất đang chờ. */
export async function DELETE(req: Request, ctx: Ctx) {
  return handle(await requireHrUser(req, "referrals.manage"), ctx, "Không rút được đề xuất", async (appId, user) => {
    const denied = await withdrawProposal(appId, user);
    return denied ? NextResponse.json({ error: denied.error }, { status: denied.status }) : NextResponse.json({ ok: true });
  });
}

/** Sếp: { action: "approve", proposal_id, level, amount } | { action: "reject", proposal_id, reason }. Chỉ Sếp. */
export async function PATCH(req: Request, ctx: Ctx) {
  return handle(await requireBoss(req), ctx, "Không xử lý được đề xuất", async (appId, user) => {
    const review = parseProposalReview(await req.json().catch(() => null));
    if ("error" in review) return NextResponse.json({ error: review.error }, { status: 400 });
    const r = await reviewProposal(appId, review, user);
    return "error" in r ? NextResponse.json({ error: r.error }, { status: r.status }) : NextResponse.json({ ok: true, warning: r.warning });
  });
}
