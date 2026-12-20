import { redirect } from "react-router";
import { prisma } from "~/lib/db.server";
import { requireAuth, redirectPartnerToPortal, isLabMemberSession } from "~/lib/auth";
import { elevatedRolesWithheld } from "~/lib/elevated-roles.server";
import { redirectToLogin } from "~/lib/login-next";
import { currentTerm, isCore, isCurrentMember } from "~/lib/roles";
import { HUB_EXISTS, HUB_MOVE_FORBIDDEN, LAB_WIDE_HUB, LAB_WIDE_LABEL } from "./hubs";

// Core, the page's creator, or a lead of its domain this term lays it out.
export async function canEditResourcesPage(
  userId: string,
  page: { createdById: string | null; domainId: string | null },
): Promise<boolean> {
  if (page.createdById === userId || (await isCore(userId))) return true;
  if (!page.domainId || elevatedRolesWithheld()) return false;
  const term = await currentTerm();
  if (!term) return false;
  const lead = await prisma.domainLeadAssignment.findFirst({
    where: { userId, domainId: page.domainId, termId: term.id },
    select: { id: true },
  });
  return lead !== null;
}

/** The domains this user leads this term (empty for anyone else). */
export async function ledDomainIds(userId: string): Promise<string[]> {
  if (elevatedRolesWithheld()) return [];
  const term = await currentTerm();
  if (!term) return [];
  const rows = await prisma.domainLeadAssignment.findMany({
    where: { userId, termId: term.id },
    select: { domainId: true },
  });
  return rows.map((r) => r.domainId);
}

export { LAB_WIDE_HUB, LAB_WIDE_LABEL };

export interface HubDomainOption {
  id: string;
  name: string;
  taken: boolean;
}

/** The domains this user may start a hub for: Lab-wide and every domain for Core, the ones they lead this term otherwise. */
export async function hubDomainOptions(userId: string, core: boolean): Promise<HubDomainOption[]> {
  const led = core ? null : await ledDomainIds(userId);
  if (led && led.length === 0) return [];
  const rows = await prisma.domain.findMany({
    where: { active: true, isSystem: false, ...(led ? { id: { in: led } } : {}) },
    select: { id: true, displayName: true, resourcesPage: { select: { id: true } } },
    orderBy: { displayName: "asc" },
  });
  const domains = rows.map((d) => ({ id: d.id, name: d.displayName, taken: d.resourcesPage !== null }));
  return core ? [{ id: LAB_WIDE_HUB, name: LAB_WIDE_LABEL, taken: false }, ...domains] : domains;
}

export async function checkHubMove(
  userId: string,
  core: boolean,
  target: string,
): Promise<{ domainId: string | null } | { error: string; status: 403 | 409 }> {
  const option = (await hubDomainOptions(userId, core)).find((d) => d.id === target);
  if (!option) return { error: HUB_MOVE_FORBIDDEN, status: 403 };
  if (option.taken) return { error: HUB_EXISTS, status: 409 };
  return { domainId: target === LAB_WIDE_HUB ? null : target };
}

/** A current member (or Core): who may open Resources at all. Null otherwise. */
export async function resourcesViewer(userId: string, request?: Request): Promise<{ core: boolean } | null> {
  const [labMember, core] = await Promise.all([isCurrentMember(userId, request), isCore(userId, request)]);
  return labMember || core ? { core } : null;
}

export interface HubAccess {
  hub: {
    id: string;
    title: string;
    description: string | null;
    coverUrl: string | null;
    publishedAt: Date | null;
    domainId: string | null;
    createdById: string | null;
    domain: { displayName: string } | null;
  };
  viewerId: string;
  core: boolean;
  canEdit: boolean;
}

/** One hub for a caller outside the web session (MCP): null unless the flag is on, they are a member, and the hub is published or theirs to edit. */
export async function loadHubAccess(
  userId: string,
  ref: { hubId?: string; domainId?: string },
  request?: Request,
): Promise<HubAccess | null> {
  const viewer = await resourcesViewer(userId, request);
  if (!viewer) return null;
  const where = ref.hubId ? { id: ref.hubId } : ref.domainId ? { domainId: ref.domainId } : null;
  if (!where) return null;
  const hub = await prisma.resourcesPage.findFirst({
    where,
    select: {
      id: true,
      title: true,
      description: true,
      coverUrl: true,
      publishedAt: true,
      domainId: true,
      createdById: true,
      domain: { select: { displayName: true } },
    },
  });
  if (!hub) return null;
  const canEdit = await canEditResourcesPage(userId, hub);
  if (!hub.publishedAt && !canEdit) return null;
  return { hub, viewerId: userId, core: viewer.core, canEdit };
}

export async function requireResourcesViewer(request: Request) {
  const auth = await requireAuth(request);
  if (!auth.ok) throw redirectToLogin(request);
  if (!(await isLabMemberSession(auth, request))) throw redirect("/portal");
  const partnerRedirect = await redirectPartnerToPortal(auth);
  if (partnerRedirect) throw partnerRedirect;

  const viewer = await resourcesViewer(auth.user.sub, request);
  if (!viewer) throw new Response("Not found", { status: 404 });
  const { core } = viewer;

  return {
    user: auth.user,
    core,
    userName:
      [auth.user.firstName, auth.user.lastName].filter(Boolean).join(" ") || auth.user.email,
  };
}

/** The hub every tab shares; a draft is a 404 to anyone who can't edit it. */
export async function loadHubShell(request: Request, pageId: string) {
  const viewer = await requireResourcesViewer(request);
  const page = await prisma.resourcesPage.findUnique({
    where: { id: pageId },
    select: {
      id: true,
      title: true,
      description: true,
      coverUrl: true,
      publishedAt: true,
      domainId: true,
      createdById: true,
      domain: { select: { displayName: true } },
    },
  });
  if (!page) throw new Response("Not found", { status: 404 });
  const canEdit = await canEditResourcesPage(viewer.user.sub, page);
  if (!page.publishedAt && !canEdit) throw new Response("Not found", { status: 404 });
  return { viewer, page, canEdit };
}
