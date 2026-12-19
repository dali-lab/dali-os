import { prisma } from "~/lib/db.server";
import { resolvePhotoUrl } from "~/lib/photo";
import { currentTerm } from "~/lib/roles";
import { cachedTerms } from "~/lib/reference-cache.server";
import { ALL_PROJECTS_SPACE_KEY } from "~/drive/lib/drive-spaces";
import { loadEducationWorkspaces } from "~/drive/lib/drive-hub.server";
import type { PastSpace, SpaceFacts, SpaceKind, SpacesColumnData } from "~/drive/lib/space-ui";

type Viewer = { userId: string; isCore: boolean };

/** The spaces column: the viewer's current-term projects and courses, the count of the other projects, and how many Past spaces they can open. */
export async function loadSpacesColumn({ userId, isCore, termId }: Viewer & { termId: string | null }): Promise<SpacesColumnData> {
  const term = termId ?? (await currentTerm())?.id ?? null;
  const live = { status: { not: "Archived" as const } };
  const [projects, allProjectsCount, courses, past, allCourses] = await Promise.all([
    prisma.project.findMany({
      where: { ...live, assignments: { some: { userId, ...(term ? { termId: term } : {}) } } },
      orderBy: { name: "asc" },
      select: { id: true, name: true, iconEmoji: true },
    }),
    prisma.project.count({
      where: {
        ...live,
        ...(term ? { projectTerms: { some: { termId: term } } } : {}),
        assignments: { none: { userId, ...(term ? { termId: term } : {}) } },
      },
    }),
    prisma.educationOffering.findMany({
      where: {
        status: { not: "Archived" },
        OR: [{ instructors: { some: { userId } } }, { applications: { some: { applicantUserId: userId, status: "Approved" } } }],
      },
      orderBy: { title: "asc" },
      select: { id: true, title: true, iconEmoji: true },
    }),
    countPast({ userId, isCore }),
    isCore ? loadEducationWorkspaces({ userId, isCore, termId }) : [],
  ]);
  return {
    showCore: isCore,
    projects: projects.map((p) => ({ id: p.id, name: p.name, iconEmoji: p.iconEmoji })),
    allProjectsCount,
    courses: courses.map((c) => ({ id: c.id, name: c.title, iconEmoji: c.iconEmoji })),
    allCoursesCount: allCourses.length,
    pastCount: past,
  };
}

function pastProjectWhere({ userId, isCore }: Viewer) {
  return {
    status: "Archived" as const,
    ...(isCore ? {} : { OR: [{ assignments: { some: { userId } } }, { projectTerms: { some: { piUserId: userId } } }] }),
  };
}

function pastOfferingWhere({ userId, isCore }: Viewer) {
  return {
    status: "Archived" as const,
    ...(isCore
      ? {}
      : { OR: [{ instructors: { some: { userId } } }, { applications: { some: { applicantUserId: userId, status: "Approved" as const } } }] }),
  };
}

async function countPast(viewer: Viewer): Promise<number> {
  const [projects, offerings] = await Promise.all([
    prisma.project.count({ where: pastProjectWhere(viewer) }),
    prisma.educationOffering.count({ where: pastOfferingWhere(viewer) }),
  ]);
  return projects + offerings;
}

/** Ended projects and courses the viewer may open, with the term each ended in. */
export async function loadPastSpaces(viewer: Viewer): Promise<PastSpace[]> {
  const { userId } = viewer;
  const [projects, offerings, terms] = await Promise.all([
    prisma.project.findMany({
      where: pastProjectWhere(viewer),
      select: {
        id: true,
        name: true,
        iconEmoji: true,
        projectTerms: { select: { term: { select: { code: true, sortKey: true } } } },
        assignments: { select: { userId: true, term: { select: { sortKey: true } } } },
      },
    }),
    prisma.educationOffering.findMany({
      where: pastOfferingWhere(viewer),
      select: {
        id: true,
        title: true,
        iconEmoji: true,
        startsAt: true,
        endsAt: true,
        instructors: { select: { userId: true } },
        applications: { where: { status: "Approved" }, select: { applicantUserId: true } },
      },
    }),
    cachedTerms(),
  ]);
  const [pageCounts, fileCounts] = await Promise.all([
    prisma.page.groupBy({
      by: ["workspaceType", "workspaceId"],
      where: {
        archivedAt: null,
        kind: { not: "Folder" },
        OR: [
          { workspaceType: "Project", workspaceId: { in: projects.map((p) => p.id) } },
          { workspaceType: "EducationOffering", workspaceId: { in: offerings.map((o) => o.id) } },
        ],
      },
      _count: { _all: true },
    }),
    prisma.projectFile.groupBy({
      by: ["projectId", "workspaceType", "workspaceId"],
      where: {
        archivedAt: null,
        OR: [
          { projectId: { in: projects.map((p) => p.id) } },
          { workspaceType: "EducationOffering", workspaceId: { in: offerings.map((o) => o.id) } },
        ],
      },
      _count: { _all: true },
    }),
  ]);
  const itemsOf = new Map<string, number>();
  for (const row of pageCounts) if (row.workspaceId) itemsOf.set(row.workspaceId, (itemsOf.get(row.workspaceId) ?? 0) + row._count._all);
  for (const row of fileCounts) {
    const key = row.projectId ?? row.workspaceId;
    if (key) itemsOf.set(key, (itemsOf.get(key) ?? 0) + row._count._all);
  }

  const out: PastSpace[] = [];
  for (const p of projects) {
    const last = [...p.projectTerms].sort((a, b) => b.term.sortKey - a.term.sortKey)[0]?.term ?? null;
    const lastSort = Math.max(0, ...p.assignments.map((a) => a.term.sortKey));
    const team = new Set(p.assignments.filter((a) => a.term.sortKey === lastSort).map((a) => a.userId));
    const mine = p.assignments.some((a) => a.userId === userId);
    out.push({
      id: p.id,
      kind: "project",
      name: p.name,
      iconEmoji: p.iconEmoji,
      endedTerm: last?.code ?? null,
      endedSortKey: last?.sortKey ?? 0,
      mine,
      members: team.size,
      items: itemsOf.get(p.id) ?? 0,
      scope: mine ? "projects" : ALL_PROJECTS_SPACE_KEY,
    });
  }
  for (const o of offerings) {
    const ended = o.endsAt ?? o.startsAt;
    const term = ended ? terms.find((t) => t.startDate <= ended && ended <= t.endDate) : undefined;
    const students = new Set(o.applications.map((a) => a.applicantUserId));
    out.push({
      id: o.id,
      kind: "course",
      name: o.title,
      iconEmoji: o.iconEmoji,
      endedTerm: term?.code ?? null,
      endedSortKey: term?.sortKey ?? 0,
      mine: students.has(userId) || o.instructors.some((i) => i.userId === userId),
      members: students.size,
      items: itemsOf.get(o.id) ?? 0,
      scope: "education",
    });
  }
  return out;
}

const MEMBER_SHOWN = 24;

async function peopleByIds(ids: string[]) {
  if (ids.length === 0) return [];
  const users = await prisma.user.findMany({
    where: { id: { in: ids } },
    orderBy: { firstName: "asc" },
    select: { id: true, firstName: true, lastName: true, photoUrl: true },
  });
  return Promise.all(
    users.map(async (u) => ({
      id: u.id,
      name: `${u.firstName} ${u.lastName}`.trim() || "Member",
      photoUrl: await resolvePhotoUrl(u.photoUrl),
    })),
  );
}

/** What a space page header shows: kind, start term, partner, and the people with access. */
export async function loadSpaceFacts(kind: Exclude<SpaceKind, "mine" | "lab">, id: string | null): Promise<SpaceFacts | null> {
  if (kind === "core") {
    const term = await currentTerm();
    const rows = await prisma.coreAssignment.findMany({
      where: term ? { termId: term.id } : undefined,
      select: { userId: true },
    });
    const ids = [...new Set(rows.map((r) => r.userId))];
    return {
      kind,
      name: "Core",
      iconEmoji: null,
      startTerm: null,
      partnerName: null,
      members: (await peopleByIds(ids.slice(0, MEMBER_SHOWN))),
      memberCount: ids.length,
    };
  }
  if (!id) return null;
  if (kind === "project") {
    const project = await prisma.project.findUnique({
      where: { id },
      select: {
        name: true,
        iconEmoji: true,
        projectTerms: { select: { term: { select: { code: true, sortKey: true } } } },
        assignments: { select: { userId: true, term: { select: { sortKey: true } } } },
        partners: { where: { endedAt: null }, orderBy: { startedAt: "asc" }, take: 1, select: { partnerOrg: { select: { name: true } } } },
      },
    });
    if (!project) return null;
    const first = [...project.projectTerms].sort((a, b) => a.term.sortKey - b.term.sortKey)[0]?.term.code ?? null;
    const lastSort = Math.max(0, ...project.assignments.map((a) => a.term.sortKey));
    const team = [...new Set(project.assignments.filter((a) => a.term.sortKey === lastSort).map((a) => a.userId))];
    return {
      kind,
      name: project.name,
      iconEmoji: project.iconEmoji,
      startTerm: first,
      partnerName: project.partners[0]?.partnerOrg.name ?? null,
      members: await peopleByIds(team.slice(0, MEMBER_SHOWN)),
      memberCount: team.length,
    };
  }
  const offering = await prisma.educationOffering.findUnique({
    where: { id },
    select: {
      title: true,
      iconEmoji: true,
      startsAt: true,
      instructors: { select: { userId: true } },
      applications: { where: { status: "Approved" }, select: { applicantUserId: true } },
    },
  });
  if (!offering) return null;
  const terms = await cachedTerms();
  const term = offering.startsAt ? terms.find((t) => t.startDate <= offering.startsAt! && offering.startsAt! <= t.endDate) : undefined;
  const everyone = [...new Set([...offering.instructors.map((i) => i.userId), ...offering.applications.map((a) => a.applicantUserId)])];
  return {
    kind,
    name: offering.title,
    iconEmoji: offering.iconEmoji,
    startTerm: term?.code ?? null,
    partnerName: null,
    members: await peopleByIds(everyone.slice(0, MEMBER_SHOWN)),
    memberCount: everyone.length,
  };
}
