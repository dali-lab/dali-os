import { redirect } from "react-router";
import { requireAuth, redirectToPortalUnlessLabMember } from "~/lib/auth";
import { redirectToLogin } from "~/lib/login-next";
import { canManageStaffing, canViewStaffing } from "~/lib/roles";
import { prisma } from "~/lib/db.server";
import type { Slot } from "./form-slots";
import { termFormsEnabled, withQuery } from "./term-forms-flag.server";
import { loadBidderIds, loadTermIntents } from "./bid-intent.server";
import type { IntentAnswer } from "./bid-intent";

export type TermFormsAccess = { userId: string; canManage: boolean };

/** Core only. Signed out goes to login, non-Core home, and a viewer the flag doesn't reach to `offPath`. */
export async function requireTermFormsAccess(
  request: Request,
  offPath: string,
): Promise<TermFormsAccess | Response> {
  const auth = await requireAuth(request);
  if (!auth.ok) return redirectToLogin(request);
  const portal = await redirectToPortalUnlessLabMember(auth, request);
  if (portal) return portal;
  if (!(await canViewStaffing(auth.user.sub))) return redirect("/");
  if (!(await termFormsEnabled(request, auth.user.sub))) return redirect(offPath);
  return { userId: auth.user.sub, canManage: await canManageStaffing(auth.user.sub) };
}

/** An old board address: with the flag on it moves to the Term forms page, query kept. */
export async function redirectOldBoardIfFlagged(request: Request, slot: Slot): Promise<Response | null> {
  const auth = await requireAuth(request);
  if (!auth.ok) return null;
  if (!(await termFormsEnabled(request, auth.user.sub))) return null;
  return redirect(withQuery(`/core/term-forms/${slot}`, request));
}

export type ReuseSource = { termCode: string; formName: string; questionCount: number; editedAt: string };

/** The form a not-open row would start from: the slot's newest binding. */
export async function loadReuseSource(slot: Slot): Promise<ReuseSource | null> {
  const b = await prisma.staffingCycleFormBinding.findFirst({
    where: { slot },
    orderBy: { staffingCycle: { term: { sortKey: "desc" } } },
    select: {
      staffingCycle: { select: { term: { select: { code: true } } } },
      form: {
        select: {
          name: true,
          updatedAt: true,
          versions: { orderBy: { versionNumber: "desc" }, take: 1, select: { questions: true } },
        },
      },
    },
  });
  if (!b) return null;
  const questions = b.form.versions[0]?.questions;
  return {
    termCode: b.staffingCycle.term.code,
    formName: b.form.name,
    questionCount: Array.isArray(questions) ? questions.length : 0,
    editedAt: b.form.updatedAt.toISOString(),
  };
}

export type MissingPerson = { userId: string; name: string; email: string | null; intent?: IntentAnswer };

export async function loadMissingPeople(
  userIds: string[],
  intents?: Map<string, IntentAnswer>,
): Promise<MissingPerson[]> {
  if (userIds.length === 0) return [];
  const users = await prisma.user.findMany({
    where: { id: { in: userIds } },
    select: { id: true, firstName: true, lastName: true, daliEmail: true, dartmouthEmail: true },
  });
  return users
    .map((u) => ({
      userId: u.id,
      name: [u.firstName, u.lastName].filter(Boolean).join(" ") || u.daliEmail || u.dartmouthEmail || "Member",
      email: u.daliEmail ?? u.dartmouthEmail ?? null,
      ...(intents ? { intent: intents.get(u.id) ?? ("none" as const) } : {}),
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export type BidIntentView = {
  hasIntent: boolean;
  /** Bid for the term without saying yes to it. */
  oddBidders: MissingPerson[];
  otherBidForms: { id: string; name: string }[];
};

export async function loadBidIntentView(b: {
  cycleId: string;
  termId: string;
  otherBidFormIds: string[];
}): Promise<{ view: BidIntentView; intents: Map<string, IntentAnswer> }> {
  const [intents, bidders, forms] = await Promise.all([
    loadTermIntents(b.termId),
    loadBidderIds(b),
    b.otherBidFormIds.length
      ? prisma.form.findMany({ where: { id: { in: b.otherBidFormIds } }, select: { id: true, name: true } })
      : Promise.resolve([]),
  ]);
  const odd = [...bidders].filter((id) => intents.get(id) !== "yes");
  return {
    intents,
    view: {
      hasIntent: intents.size > 0,
      oddBidders: await loadMissingPeople(odd, intents),
      otherBidForms: b.otherBidFormIds.flatMap((id) => forms.filter((f) => f.id === id)),
    },
  };
}
