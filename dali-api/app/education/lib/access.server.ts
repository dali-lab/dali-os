import { redirect } from "react-router";
import { prisma } from "~/lib/db.server";
import { requireAuth, forbidden, isLabMemberSession, type AuthSuccess } from "~/lib/auth";
import { isCore } from "~/lib/roles";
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

export async function redirectNonMemberToPortalEducation(
  auth: AuthSuccess,
  request: Request,
): Promise<Response | null> {
  return (await isLabMemberSession(auth, request)) ? null : redirect("/portal/education");
}

/**
 * Gate for course-hub routes: an Approved application, or manager preview.
 * Throws a redirect back to the offering detail page (member or portal
 * surface per `surface`) when neither holds. Every hub loader must call this
 * itself — React Router runs parent and child loaders in parallel, so a
 * parent's redirect doesn't stop a child loader from executing.
 */
export async function requireEnrollment(
  request: Request,
  offeringId: string,
  surface: "member" | "portal",
): Promise<{
  auth: AuthSuccess;
  applicationId: string | null;
  isManager: boolean;
}> {
  const auth = await requireAuth(request);
  if (!auth.ok) throw redirectToLogin(request);

  const labMember = await isLabMemberSession(auth, request);
  const isManager =
    surface === "member" && (await isOfferingManager(auth.user.sub, offeringId));

  if (surface === "member" && !labMember && !isManager) {
    throw redirect(`/portal/education/${offeringId}/hub`);
  }
  if (surface === "portal" && labMember) {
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
  };
}
