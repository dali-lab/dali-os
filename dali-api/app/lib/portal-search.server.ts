import { prisma } from "~/lib/db.server";
import { MIN_QUERY_LENGTH, PER_CATEGORY_CAP, rankResults, type Rankable, type SearchResult } from "~/lib/search";
import { wordClauses } from "~/lib/search-words";
import { applicantPortalPath } from "~/lib/applicant-portal-path";
import { derivedCycleStatus } from "~/hiring/lib/cycles";

const RAW_TAKE = 40;
const MY_APPLICATIONS_TAKE = 50;

export type PortalSearchOpts = { userId: string; q: string };

export async function runPortalSearch({ userId, q: raw }: PortalSearchOpts): Promise<SearchResult[]> {
  const q = raw.trim();
  if (q.length < MIN_QUERY_LENGTH) return [];
  const [applications, offerings, courseContent] = await Promise.all([
    searchMyApplications(userId, q),
    searchOfferings(userId, q),
    searchEnrolledCourseContent(userId, q),
  ]);
  return [...applications, ...offerings, ...courseContent];
}

function applicationStatus(updates: { newStatus: string; createdAt: Date }[]): string {
  const latest = updates.slice().sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())[0]?.newStatus;
  if (latest === "Withdrawn") return "Withdrawn";
  return updates.some((u) => u.newStatus === "Submitted") ? "Submitted" : "Draft";
}

async function searchMyApplications(userId: string, q: string): Promise<SearchResult[]> {
  const apps = await prisma.application.findMany({
    where: { userId, applicationCycle: { applicants: "Students" } },
    select: {
      id: true,
      updatedAt: true,
      statusUpdates: { select: { newStatus: true, createdAt: true } },
      applicationCycle: {
        select: {
          id: true,
          name: true,
          closeDate: true,
          statusUpdates: { orderBy: { createdAt: "desc" }, take: 1, select: { newStatus: true } },
          domains: { where: { isReady: true }, select: { closeDate: true } },
        },
      },
      domainApplications: {
        where: { selected: true },
        select: { domain: { select: { name: true } } },
      },
    },
    orderBy: { createdAt: "desc" },
    take: MY_APPLICATIONS_TAKE,
  });
  const entries: Rankable[] = apps.map((a) => {
    const cycle = a.applicationCycle;
    const status = applicationStatus(a.statusUpdates);
    const roles = a.domainApplications.map((d) => d.domain?.name).filter((n): n is string => !!n);
    const url =
      status === "Draft" && derivedCycleStatus(cycle) === "Open"
        ? applicantPortalPath("Students", cycle.id)
        : `/portal/hiring?cycle=${cycle.id}`;
    return {
      result: {
        type: "cycle",
        id: a.id,
        title: cycle.name,
        subtitle: [`Application ${status.toLowerCase()}`, ...roles].join(" · "),
        url,
        changedAt: a.updatedAt.toISOString(),
      },
      text: [cycle.name],
      secondary: roles,
      recency: a.updatedAt,
    };
  });
  return rankResults(entries, q, PER_CATEGORY_CAP);
}

async function searchOfferings(userId: string, q: string): Promise<SearchResult[]> {
  const rows = await prisma.educationOffering.findMany({
    where: {
      AND: wordClauses(q, (l) => [{ title: l }]),
      OR: [
        { status: { in: ["Published", "Archived"] } },
        { applications: { some: { applicantUserId: userId } } },
      ],
    },
    select: { id: true, title: true, type: true, iconEmoji: true, status: true, createdAt: true },
    take: RAW_TAKE,
    orderBy: [{ createdAt: "desc" }, { id: "asc" }],
  });
  return rankResults(
    rows.map((o) => ({
      result: {
        type: "education",
        id: o.id,
        title: o.title,
        subtitle: o.status === "Archived" ? `${o.type} · Past` : o.type,
        url: `/portal/education/${o.id}`,
        iconEmoji: o.iconEmoji,
      },
      text: [o.title],
      recency: o.createdAt,
    })),
    q,
    PER_CATEGORY_CAP,
  );
}

async function searchEnrolledCourseContent(userId: string, q: string): Promise<SearchResult[]> {
  const enrolled = await prisma.educationApplication.findMany({
    where: { applicantUserId: userId, status: "Approved" },
    select: { offering: { select: { id: true, title: true } } },
  });
  if (enrolled.length === 0) return [];
  const courseTitle = new Map(enrolled.map((e) => [e.offering.id, e.offering.title]));
  const offeringIds = [...courseTitle.keys()];
  const inCourses = { workspaceType: "EducationOffering" as const, workspaceId: { in: offeringIds }, archivedAt: null };

  const [pages, files, assignments] = await Promise.all([
    prisma.page.findMany({
      where: { ...inCourses, kind: { not: "Folder" }, AND: wordClauses(q, (l) => [{ title: l }]) },
      select: { id: true, title: true, workspaceId: true, iconEmoji: true, updatedAt: true },
      take: RAW_TAKE,
      orderBy: [{ updatedAt: "desc" }, { id: "asc" }],
    }),
    prisma.projectFile.findMany({
      where: { ...inCourses, AND: wordClauses(q, (l) => [{ title: l }]) },
      select: { id: true, title: true, workspaceId: true, updatedAt: true },
      take: RAW_TAKE,
      orderBy: [{ updatedAt: "desc" }, { id: "asc" }],
    }),
    prisma.educationAssignment.findMany({
      where: {
        OR: [{ offeringId: { in: offeringIds } }, { session: { offeringId: { in: offeringIds } } }],
        AND: wordClauses(q, (l) => [{ title: l }]),
      },
      select: {
        id: true,
        title: true,
        dueAt: true,
        offeringId: true,
        session: { select: { offeringId: true } },
      },
      take: RAW_TAKE,
      orderBy: [{ dueAt: { sort: "desc", nulls: "last" } }, { id: "asc" }],
    }),
  ]);

  const entry = (
    id: string,
    title: string,
    offeringId: string,
    kind: string,
    url: string,
    recency: Date | null,
    iconEmoji?: string | null,
  ): Rankable => ({
    result: {
      type: "education",
      id,
      title: title || "Untitled",
      subtitle: `${kind} · ${courseTitle.get(offeringId) ?? "Course"}`,
      url,
      iconEmoji,
    },
    text: [title],
    recency,
  });

  const entries: Rankable[] = [
    ...pages.flatMap((p) =>
      p.workspaceId
        ? [entry(p.id, p.title, p.workspaceId, "Page", `/portal/education/${p.workspaceId}/page/${p.id}`, p.updatedAt, p.iconEmoji)]
        : [],
    ),
    ...files.flatMap((f) =>
      f.workspaceId
        ? [entry(f.id, f.title, f.workspaceId, "File", `/portal/education/${f.workspaceId}/file/${f.id}`, f.updatedAt)]
        : [],
    ),
    ...assignments.flatMap((a) => {
      const offeringId = a.offeringId ?? a.session?.offeringId;
      if (!offeringId || !courseTitle.has(offeringId)) return [];
      return [
        entry(a.id, a.title, offeringId, "Assignment", `/portal/education/${offeringId}/assignments/${a.id}`, a.dueAt),
      ];
    }),
  ];
  return rankResults(entries, q, PER_CATEGORY_CAP);
}
