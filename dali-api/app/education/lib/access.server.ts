import { redirect } from "react-router";
import { prisma } from "~/lib/db.server";
import { requireAuth, forbidden, type AuthSuccess } from "~/lib/auth";
import { isCore, isLabMemberOrAlum } from "~/lib/roles";
import { redirectToLogin } from "~/lib/login-next";
import { isOfferingManager } from "~/lib/offering-manager.server";

export { isOfferingManager };

/**
 * Offerings this user may manage. Core sees everything ("all"); instructors
 * see the offerings they hold an InstructorAssignment for.
 */
export async function manageableOfferingIds(
  userId: string,
): Promise<string[] | "all"> {
  if (await isCore(userId)) return "all";
  const rows = await prisma.instructorAssignment.findMany({
    where: { userId },
    select: { offeringId: true },
  });
  return rows.map((r) => r.offeringId);
}

export async function requireOfferingManager(
  request: Request,
  offeringId: string,
): Promise<{ ok: true; auth: AuthSuccess } | { ok: false; response: Response }> {
  const auth = await requireAuth(request);
  if (!auth.ok) return { ok: false, response: auth.response };
  if (!(await isOfferingManager(auth.user.sub, offeringId))) {
    return { ok: false, response: forbidden(request) };
  }
  return { ok: true, auth };
}

export async function requireEducationCore(
  request: Request,
): Promise<{ ok: true; auth: AuthSuccess } | { ok: false; response: Response }> {
  const auth = await requireAuth(request);
  if (!auth.ok) return { ok: false, response: auth.response };
  if (!(await isCore(auth.user.sub))) {
    return { ok: false, response: forbidden(request) };
  }
  return { ok: true, auth };
}

/**
 * Member-shell education routes send non-member Dartmouth students to the
 * portal mirror. Keys on the "dartmouth" auth type rather than the lab-wide
 * redirectNonMemberToPortal helper because the destination differs: a
 * Dartmouth student belongs on /portal/education, not the generic /portal.
 */
export function redirectDartmouthToPortal(auth: AuthSuccess): Response | null {
  if (auth.user.type === "dartmouth") return redirect("/portal/education");
  return null;
}

/**
 * Gate for course-hub routes: an Approved application, or manager preview.
 * With `allowLabViewer`, a lab member who is neither gets in read-only
 * (`isViewer`) on a non-draft offering.
 * Throws a redirect back to the offering detail page (member or portal
 * surface per `surface`) when neither holds. Every hub loader must call this
 * itself — React Router runs parent and child loaders in parallel, so a
 * parent's redirect doesn't stop a child loader from executing.
 */
export async function requireEnrollment(
  request: Request,
  offeringId: string,
  surface: "member" | "portal",
  opts: { allowLabViewer?: boolean } = {},
): Promise<{
  auth: AuthSuccess;
  applicationId: string | null;
  isManager: boolean;
  isViewer: boolean;
}> {
  const auth = await requireAuth(request);
  if (!auth.ok) throw redirectToLogin(request);

  // A Dartmouth-auth user who manages this offering (an external instructor, or
  // Core signed in via CAS) works from the member shell — including the "view as
  // student" preview — so resolve manager status before the portal bounce
  // instead of redirecting every Dartmouth user unconditionally.
  const isManager =
    surface === "member" && (await isOfferingManager(auth.user.sub, offeringId));

  if (surface === "member" && auth.user.type === "dartmouth" && !isManager) {
    throw redirect(`/portal/education/${offeringId}/hub`);
  }
  if (surface === "portal" && auth.user.type === "member") {
    throw redirect(`/education/${offeringId}/hub`);
  }

  const application = await prisma.educationApplication.findUnique({
    where: {
      applicantUserId_offeringId: {
        applicantUserId: auth.user.sub,
        offeringId,
      },
    },
    select: { id: true, status: true },
  });

  const enrolled = application?.status === "Approved";
  if (!enrolled && !isManager && opts.allowLabViewer && (await canViewAsLabMember(auth, offeringId, surface))) {
    return { auth, applicationId: null, isManager: false, isViewer: true };
  }
  if (!enrolled && !isManager) {
    throw redirect(
      surface === "member"
        ? `/education/${offeringId}`
        : `/portal/education/${offeringId}`,
    );
  }
  return {
    auth,
    applicationId: enrolled ? application!.id : null,
    isManager,
    isViewer: false,
  };
}

async function canViewAsLabMember(auth: AuthSuccess, offeringId: string, surface: "member" | "portal") {
  if (surface !== "member" || auth.user.type !== "member") return false;
  const offering = await prisma.educationOffering.findUnique({
    where: { id: offeringId },
    select: { status: true },
  });
  if (!offering || offering.status === "Draft") return false;
  return isLabMemberOrAlum(auth.user.sub);
}
