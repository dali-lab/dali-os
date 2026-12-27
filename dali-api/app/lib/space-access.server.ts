import { prisma } from "~/lib/db.server";
import { elevatedRolesWithheld } from "~/lib/elevated-roles.server";
import { cachedForRequest } from "~/lib/request-cache";

export type ProjectSpaceState = {
  archived: boolean;
  /** Assigned to the project, but only in terms that have ended. */
  earlierOnly: boolean;
  /** Was on the team in any term, or was a term's PI. */
  pastReader: boolean;
};

export type OfferingSpaceState = {
  archived: boolean;
  /** An instructor, or an Approved applicant. */
  pastReader: boolean;
  instructor: boolean;
};

const OPEN: ProjectSpaceState = { archived: false, earlierOnly: false, pastReader: false };

async function loadProjectState(userId: string, projectId: string): Promise<ProjectSpaceState> {
  const project = await prisma.project.findUnique({
    where: { id: projectId },
    select: {
      status: true,
      assignments: { where: { userId }, select: { term: { select: { endDate: true } } } },
      projectTerms: { where: { piUserId: userId }, select: { termId: true }, take: 1 },
    },
  });
  if (!project) return OPEN;
  const now = Date.now();
  const assigned = project.assignments.length > 0;
  const current = project.assignments.some((a) => a.term.endDate.getTime() >= now);
  return {
    archived: project.status === "Archived",
    earlierOnly: assigned && !current,
    pastReader: assigned || project.projectTerms.length > 0,
  };
}

/** What a project's status and the viewer's terms on it do to their access to its space. */
export function projectSpaceState(userId: string, projectId: string, request?: Request): Promise<ProjectSpaceState> {
  if (!request) return loadProjectState(userId, projectId);
  return cachedForRequest(request, `projectSpace:${userId}:${projectId}`, () => loadProjectState(userId, projectId));
}

async function loadOfferingState(userId: string, offeringId: string): Promise<OfferingSpaceState> {
  const offering = await prisma.educationOffering.findUnique({
    where: { id: offeringId },
    select: {
      status: true,
      instructors: { where: { userId }, select: { id: true }, take: 1 },
      applications: { where: { applicantUserId: userId, status: "Approved" }, select: { id: true }, take: 1 },
    },
  });
  if (!offering) return { archived: false, pastReader: false, instructor: false };
  const instructor = !elevatedRolesWithheld() && offering.instructors.length > 0;
  return { archived: offering.status === "Archived", instructor, pastReader: instructor || offering.applications.length > 0 };
}

export function offeringSpaceState(userId: string, offeringId: string, request?: Request): Promise<OfferingSpaceState> {
  if (!request) return loadOfferingState(userId, offeringId);
  return cachedForRequest(request, `offeringSpace:${userId}:${offeringId}${elevatedRolesWithheld() ? ":withheld" : ""}`, () => loadOfferingState(userId, offeringId));
}

/** Whether items in this space are view-only for the viewer, whoever they are. */
export async function isReadOnlySpace(
  userId: string,
  workspaceType: string | null | undefined,
  workspaceId: string | null | undefined,
  request?: Request,
): Promise<boolean> {
  if (!workspaceId) return false;
  if (workspaceType === "Project") return (await projectSpaceState(userId, workspaceId, request)).archived;
  if (workspaceType === "EducationOffering") return (await offeringSpaceState(userId, workspaceId, request)).archived;
  return false;
}
