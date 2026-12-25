import { redirect } from "react-router";
import { prisma } from "~/lib/db.server";
import { requireEnrollment } from "./access.server";
import { getUserRoles } from "~/lib/roles";
import { isFeatureEnabled } from "~/lib/feature-flags.server";
import { getModule } from "~/journeys/lib/journey";
import { loadLearnerJourney, type JourneyViewer } from "~/journeys/lib/journeys.server";
import { loadMyLabSite } from "~/journeys/lib/lab-site.server";
import { loadMySubmission } from "~/journeys/lib/studio.server";
import { progressAction } from "~/journeys/lib/progress-action.server";
import { portalJourneyPath } from "~/journeys/lib/paths";

const hubPath = (offeringId: string) => `/portal/education/${offeringId}/hub`;

export async function requirePortalJourney(request: Request, offeringId: string) {
  const { auth } = await requireEnrollment(request, offeringId, "portal");
  const userId = auth.user.sub;
  const roles = await getUserRoles(userId, request);
  if (!(await isFeatureEnabled("onboarding-journeys", userId, roles, request))) {
    throw new Response("Not found", { status: 404 });
  }
  const offering = await prisma.educationOffering.findUnique({
    where: { id: offeringId },
    select: { id: true, title: true, journey: { select: { id: true, domainId: true } } },
  });
  if (!offering?.journey) throw redirect(hubPath(offeringId));
  const viewer: JourneyViewer = { id: userId, isCore: false, isInstructor: false, leadDomainIds: [] };
  return { viewer, offering: { id: offering.id, title: offering.title }, journey: offering.journey };
}

async function learnerJourney(request: Request, offeringId: string) {
  const { viewer, offering, journey } = await requirePortalJourney(request, offeringId);
  const found = await loadLearnerJourney(viewer, journey.domainId, journey.id);
  if (!found) throw redirect(hubPath(offeringId));
  return { viewer, data: { offering, ...found, preview: false as const } };
}

export async function loadPortalJourney(request: Request, offeringId: string) {
  return (await learnerJourney(request, offeringId)).data;
}

export async function loadPortalJourneyModule(request: Request, offeringId: string, moduleId: string) {
  const { viewer, data } = await learnerJourney(request, offeringId);
  const mod = getModule(data.journey, moduleId);
  if (!mod) throw redirect(portalJourneyPath(offeringId));
  const submission = mod.studio ? await loadMySubmission(viewer, data.journey.id, mod.id) : null;
  const labSite = mod.lab ? await loadMyLabSite(viewer, data.journey.id, mod.id) : null;
  return { ...data, module: mod, submission, labSite };
}

export async function portalProgressAction(request: Request, offeringId: string) {
  const { viewer, journey } = await requirePortalJourney(request, offeringId);
  return progressAction(request, viewer, journey.id);
}
