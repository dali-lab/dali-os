import { versionContentType } from "~/lib/file-type";
import type { PageKind, Prisma, WorkspaceType } from "~/generated/prisma/client";
import { prisma } from "~/lib/db.server";
import { PAGE_ACCESS_SELECT, getPageAccessBulk } from "~/lib/pageAccess.server";
import { filterViewableFiles } from "~/lib/fileAccess.server";
import { searchPageContent } from "~/lib/doc-search.server";
import { DRIVE_PAGE_KINDS } from "~/drive/lib/drive.server";
import { searchDriveTitles } from "~/drive/lib/drive-search.server";
import { loadCardPreview, loadFilePreview } from "~/drive/lib/card-preview.server";
import { withPlaces } from "~/drive/lib/home-places.server";
import { pageOpenHref } from "~/drive/lib/page-href";
import { MODIFIED_DAYS, type HomeSearchRow, type HomeActivity, type HomeData, type HomeDoc, type HomeItem, type HomeItemKind, type HomeMeeting, type HomeSearchFilters } from "~/drive/lib/space-ui";

// The calendar imports Drive, so Drive reaches it lazily to keep the domains one-way.
const upcomingMeetings = () => import("~/calendar/lib/upcoming-meetings-list.server");

const MEETINGS_SHOWN = 2;
const DOCS_PER_MEETING = 2;
const RECENTS_SHOWN = 8;
const STARRED_SHOWN = 8;
const MEETING_WINDOW_DAYS = 14;

type PlacedRow = { workspaceType: string; workspaceId: string | null; projectId?: string | null };

const PAGE_ROW = { ...PAGE_ACCESS_SELECT, contentDocId: true, title: true, kind: true, iconEmoji: true, updatedAt: true } as const;

function pageKind(kind: string): HomeItemKind {
  if (kind === "Whiteboard") return "whiteboard";
  if (kind === "Slides") return "slides";
  if (kind === "Form") return "form";
  if (kind === "Folder") return "folder";
  return "doc";
}

function pageHref(kind: string, id: string): string {
  return kind === "Form" ? `/forms/edit/${id}` : pageOpenHref(kind, id);
}

/** Names for the spaces a set of rows live in: "My Drive", "Lab", "Core", a project or a course. */
async function spaceLabels(rows: PlacedRow[], viewerId: string) {
  const projectIds = [...new Set(rows.flatMap((r) => (r.workspaceType === "Project" ? (r.workspaceId ?? []) : (r.projectId ?? []))))];
  const offeringIds = [...new Set(rows.filter((r) => r.workspaceType === "EducationOffering").flatMap((r) => r.workspaceId ?? []))];
  const [projects, offerings] = await Promise.all([
    projectIds.length ? prisma.project.findMany({ where: { id: { in: projectIds } }, select: { id: true, name: true } }) : [],
    offeringIds.length ? prisma.educationOffering.findMany({ where: { id: { in: offeringIds } }, select: { id: true, title: true } }) : [],
  ]);
  const names = new Map<string, string>([...projects.map((p) => [p.id, p.name] as const), ...offerings.map((o) => [o.id, o.title] as const)]);
  return (row: PlacedRow): { key: string; label: string } => {
    const project = row.workspaceType === "Project" ? row.workspaceId : (row.projectId ?? null);
    if (project) return { key: project, label: names.get(project) ?? "Project" };
    if (row.workspaceType === "EducationOffering" && row.workspaceId) return { key: row.workspaceId, label: names.get(row.workspaceId) ?? "Course" };
    if (row.workspaceType === "Member") return { key: "mine", label: row.workspaceId === viewerId ? "My Drive" : "Personal" };
    if (row.workspaceType === "Core") return { key: "core", label: "Core" };
    return { key: "lab", label: "Lab" };
  };
}

async function viewablePages<T extends { id: string }>(userId: string, rows: T[], request: Request): Promise<T[]> {
  const access = await getPageAccessBulk(userId, rows as never, request);
  return rows.filter((r) => access.get(r.id)?.canView === true);
}

async function meetingsSection(userId: string, request: Request, now: Date): Promise<HomeMeeting[]> {
  const upcoming = (await (await upcomingMeetings()).listUpcomingMeetings(userId, now, new Date(now.getTime() + MEETING_WINDOW_DAYS * 86_400_000)))
    .filter((m) => m.source === "dali" && m.scheduledMeetingId)
    .slice(0, MEETINGS_SHOWN);
  if (upcoming.length === 0) return [];
  const meetings = await prisma.scheduledMeeting.findMany({
    where: { id: { in: upcoming.map((m) => m.scheduledMeetingId!) } },
    select: {
      id: true,
      notebookId: true,
      project: { select: { id: true, name: true, iconEmoji: true } },
      whiteboardPage: { select: { id: true } },
      notePages: { where: { archivedAt: null }, orderBy: { createdAt: "desc" }, select: { id: true, meetingOccurrenceStart: true } },
      shareGrants: { select: { pageId: true } },
    },
  });
  const byId = new Map(meetings.map((m) => [m.id, m]));
  const candidates = upcoming.map((u) => {
    const m = byId.get(u.scheduledMeetingId!);
    const start = new Date(u.occurrenceStart).getTime();
    const thisNote = (m?.notePages ?? []).filter((n) => n.meetingOccurrenceStart?.getTime() === start).map((n) => n.id);
    const ids = [...thisNote, ...(m?.notebookId ? [m.notebookId] : []), ...(m?.whiteboardPage ? [m.whiteboardPage.id] : []), ...(m?.shareGrants.map((g) => g.pageId) ?? [])];
    return [...new Set(ids)];
  });
  const pageIds = [...new Set(candidates.flat())];
  const pages = pageIds.length ? await prisma.page.findMany({ where: { id: { in: pageIds }, archivedAt: null }, select: PAGE_ROW }) : [];
  const visible = new Map((await viewablePages(userId, pages, request)).map((p) => [p.id, p]));
  return upcoming.map((u, i) => {
    const m = byId.get(u.scheduledMeetingId!);
    const docs: HomeDoc[] = candidates[i]
      .flatMap((id) => visible.get(id) ?? [])
      .slice(0, DOCS_PER_MEETING)
      .map((p) => ({ id: p.id, title: p.title, href: pageHref(p.kind, p.id) }));
    return {
      id: u.id,
      title: u.title,
      startsAt: u.startsAt,
      space: m?.project ? { id: m.project.id, name: m.project.name, iconEmoji: m.project.iconEmoji } : null,
      docs,
    };
  });
}

type ItemPage = { id: string; title: string; kind: string; iconEmoji?: string | null; workspaceType: string; workspaceId: string | null };

async function itemsFor<P extends ItemPage>(userId: string, pages: P[], when: (p: P) => Date): Promise<HomeItem[]> {
  const label = await spaceLabels(pages, userId);
  return pages.map((p) => ({
    id: p.id,
    kind: pageKind(p.kind),
    title: p.title,
    iconEmoji: p.iconEmoji ?? null,
    href: pageHref(p.kind, p.id),
    spaceLabel: label(p).label,
    at: when(p).toISOString(),
    ...(p.kind === "Notebook" ? { notebook: true } : {}),
  }));
}

async function recentsSection(userId: string, request: Request): Promise<HomeItem[]> {
  const take = RECENTS_SHOWN * 3;
  const [visited, edited, files] = await Promise.all([
    prisma.userFavorite.findMany({
      where: { userId, visitedAt: { not: null }, page: { is: { archivedAt: null, kind: { in: DRIVE_PAGE_KINDS } } } },
      orderBy: { visitedAt: "desc" },
      take,
      select: { visitedAt: true, page: { select: PAGE_ROW } },
    }),
    prisma.page.findMany({
      where: { lastEditedById: userId, archivedAt: null, kind: { in: DRIVE_PAGE_KINDS, not: "Folder" } },
      orderBy: { updatedAt: "desc" },
      take,
      select: PAGE_ROW,
    }),
    prisma.projectFile.findMany({
      where: { archivedAt: null, currentVersion: { is: { uploadedById: userId } } },
      orderBy: { updatedAt: "desc" },
      take,
      select: { id: true, title: true, updatedAt: true, projectId: true, workspaceType: true, workspaceId: true, folderPageId: true, linkAccess: true, linkPermission: true, currentVersion: { select: { s3Key: true, fileName: true, contentType: true } } },
    }),
  ]);
  const pageTimes = new Map<string, { page: (typeof edited)[number]; at: Date; activity: HomeActivity }>();
  for (const v of visited) if (v.page && v.page.kind !== "Folder") pageTimes.set(v.page.id, { page: v.page, at: v.visitedAt!, activity: "opened" });
  for (const p of edited) {
    const seen = pageTimes.get(p.id);
    if (!seen || seen.at <= p.updatedAt) pageTimes.set(p.id, { page: p, at: p.updatedAt, activity: "edited" });
  }
  const candidates = [...pageTimes.values()].map((v) => v.page);
  const [access, viewableFiles] = await Promise.all([
    getPageAccessBulk(userId, candidates as never, request),
    filterViewableFiles(userId, files, request),
  ]);
  const pages = candidates.filter((p) => access.get(p.id)?.canView === true);
  const atOf = new Map([...pageTimes].map(([id, v]) => [id, v.at]));
  const formIds = pages.filter((p) => p.kind === "Form").map((p) => p.id);
  const [pageItems, fileLabel, responseCounts] = await Promise.all([
    itemsFor(userId, pages, (p) => atOf.get(p.id)!),
    spaceLabels(viewableFiles.map((f) => ({ workspaceType: f.workspaceType ?? "Lab", workspaceId: f.workspaceId, projectId: f.projectId })), userId),
    formIds.length
      ? prisma.formSubmission.groupBy({ by: ["formId"], where: { formId: { in: formIds } }, _count: { _all: true } })
      : [],
  ]);
  const responsesOf = new Map(responseCounts.map((r) => [r.formId, r._count._all]));
  for (const item of pageItems) {
    item.activity = pageTimes.get(item.id)!.activity;
    if (item.kind === "form") item.responses = responsesOf.get(item.id) ?? 0;
  }
  const fileItems: HomeItem[] = viewableFiles.map((f) => ({
    id: f.id,
    kind: "file",
    title: f.title,
    href: `/documents/file/${f.id}`,
    spaceLabel: fileLabel({ workspaceType: f.workspaceType ?? "Lab", workspaceId: f.workspaceId, projectId: f.projectId }).label,
    at: f.updatedAt.toISOString(),
    contentType: versionContentType(f.currentVersion),
    activity: "added",
  }));
  const recents = [...pageItems, ...fileItems].sort((a, b) => b.at.localeCompare(a.at)).slice(0, RECENTS_SHOWN);
  const placed = await withPlaces(userId, recents, { pages, files: viewableFiles }, request);
  return Promise.all(
    placed.map(async (item) => {
      const page = pageTimes.get(item.id)?.page;
      const file = viewableFiles.find((f) => f.id === item.id);
      const preview = page
        ? await loadCardPreview(userId, { ...page, canEdit: access.get(page.id)?.canEdit === true }, request)
        : file && (await loadFilePreview(file));
      return preview ? { ...item, preview } : item;
    }),
  );
}

async function starredSection(userId: string, request: Request): Promise<HomeItem[]> {
  const rows = await prisma.userFavorite.findMany({
    where: { userId, favoritedAt: { not: null }, page: { is: { archivedAt: null } } },
    orderBy: [{ position: { sort: "asc", nulls: "last" } }, { favoritedAt: "desc" }],
    take: STARRED_SHOWN * 2,
    select: { page: { select: PAGE_ROW } },
  });
  const pages = await viewablePages(userId, rows.flatMap((r) => r.page ?? []), request);
  const items = (await itemsFor(userId, pages, (p) => p.updatedAt)).slice(0, STARRED_SHOWN);
  return withPlaces(userId, items, { pages, files: [] }, request);
}

/** Home: the viewer's next meetings with their docs, what they opened or edited last, and their stars. Personal only. */
export async function loadHome(userId: string, request: Request, now = new Date()): Promise<HomeData> {
  const [meetings, recents, starred] = await Promise.all([
    meetingsSection(userId, request, now),
    recentsSection(userId, request),
    starredSection(userId, request),
  ]);
  return { meetings, recents, starred };
}

const SEARCH_LIMIT = 40;

function matchesType(row: HomeSearchRow, type: string): boolean {
  if (type === "all") return true;
  return row.kind === type;
}

const SEARCH_PAGE = { ...PAGE_ROW, createdById: true } as const;
const SEARCH_FILE = {
  id: true, title: true, updatedAt: true, projectId: true, workspaceType: true, workspaceId: true, folderPageId: true, linkAccess: true, linkPermission: true,
  currentVersion: { select: { fileName: true, contentType: true, uploadedById: true } },
} as const;

const drivePagesFor = (userId: string) =>
  ({
    archivedAt: null,
    kind: { in: DRIVE_PAGE_KINDS },
    NOT: { parent: { kind: "Notebook" } },
    OR: [{ workspaceType: { not: "Member" } }, { workspaceId: userId }],
  }) satisfies Prisma.PageWhereInput;

/** Pages and files whose title or text matches `q`. */
async function matching(userId: string, q: string, ownerId: string | undefined, request: Request) {
  const [content, titles] = await Promise.all([
    searchPageContent(q, SEARCH_LIMIT, ownerId),
    searchDriveTitles({ userId, q, termId: null, request, limit: SEARCH_LIMIT, ownerId }),
  ]);
  const snippets = new Map(content.map((h) => [h.pageId, h.snippet]));
  const ids = [...new Set([...content.map((h) => h.pageId), ...titles.map((t) => t.id)])];
  if (ids.length === 0) return { pages: [], files: [], snippets };
  const [pageRows, fileRows] = await Promise.all([
    prisma.page.findMany({ where: { id: { in: ids }, ...drivePagesFor(userId) }, select: SEARCH_PAGE }),
    prisma.projectFile.findMany({ where: { id: { in: ids }, archivedAt: null }, select: SEARCH_FILE }),
  ]);
  const [pages, files] = await Promise.all([viewablePages(userId, pageRows, request), filterViewableFiles(userId, fileRows, request)]);
  return { pages, files, snippets };
}

const BROWSE_BATCH = 100;
const BROWSE_BATCHES = 5;

/** Reads newest first until enough rows are ones the viewer can open. */
async function firstViewable<T>(read: (skip: number) => Promise<T[]>, viewable: (rows: T[]) => Promise<T[]>): Promise<T[]> {
  const out: T[] = [];
  for (let batch = 0; batch < BROWSE_BATCHES && out.length < SEARCH_LIMIT; batch++) {
    const rows = await read(batch * BROWSE_BATCH);
    out.push(...(await viewable(rows)));
    if (rows.length < BROWSE_BATCH) break;
  }
  return out;
}

const KINDS_BY_TYPE: Record<string, PageKind[]> = {
  whiteboard: ["Whiteboard"],
  slides: ["Slides"],
  form: ["Form"],
  folder: ["Folder"],
  doc: ["FreeForm", "Structured", "Notebook"],
};
const NAMED_SPACES: WorkspaceType[] = ["Project", "EducationOffering", "Member", "Core"];

function pagesInSpace(space: string, userId: string): Prisma.PageWhereInput {
  if (space === "all") return {};
  if (space === "mine") return { workspaceType: "Member", workspaceId: userId };
  if (space === "lab") return { workspaceType: { notIn: NAMED_SPACES } };
  return { workspaceType: { in: ["Project", "EducationOffering"] }, workspaceId: space };
}

function filesInSpace(space: string, userId: string): Prisma.ProjectFileWhereInput {
  if (space === "all") return {};
  if (space === "mine") return { projectId: null, workspaceType: "Member", workspaceId: userId };
  if (space === "lab") return { projectId: null, OR: [{ workspaceType: null }, { workspaceType: { notIn: NAMED_SPACES } }] };
  return { OR: [{ projectId: space }, { workspaceType: { in: ["Project", "EducationOffering"] }, workspaceId: space }] };
}

/** The newest pages and files the filters allow, for a search with no words in it. */
async function newest(userId: string, filters: HomeSearchFilters, ownerId: string | undefined, since: Date | null, request: Request) {
  const owner = ownerId ?? (filters.owner === "others" ? { not: userId } : undefined);
  const updatedAt = since ? { gte: since } : undefined;
  const page = { orderBy: [{ updatedAt: "desc" as const }, { id: "asc" as const }], take: BROWSE_BATCH };
  const [pages, files] = await Promise.all([
    filters.type === "file"
      ? []
      : firstViewable(
          (skip) =>
            prisma.page.findMany({
              ...page,
              skip,
              where: {
                ...drivePagesFor(userId),
                ...(filters.type === "all" ? {} : { kind: { in: KINDS_BY_TYPE[filters.type] ?? [] } }),
                createdById: owner,
                updatedAt,
                AND: [pagesInSpace(filters.space, userId)],
              },
              select: SEARCH_PAGE,
            }),
          (rows) => viewablePages(userId, rows, request),
        ),
    filters.type !== "all" && filters.type !== "file"
      ? []
      : firstViewable(
          (skip) =>
            prisma.projectFile.findMany({
              ...page,
              skip,
              where: {
                archivedAt: null,
                OR: [{ workspaceType: null }, { workspaceType: { not: "Member" } }, { workspaceId: userId }],
                ...(owner ? { currentVersion: { uploadedById: owner } } : {}),
                updatedAt,
                AND: [filesInSpace(filters.space, userId)],
              },
              select: SEARCH_FILE,
            }),
          (rows) => filterViewableFiles(userId, rows, request),
        ),
  ]);
  return { pages, files, snippets: new Map<string, string>() };
}

/**
 * Search across every space the viewer can open, narrowed by type, space, owner and modified date.
 * With no words, the newest items the filters allow.
 */
export async function searchHome({
  userId,
  q,
  filters,
  request,
  now = new Date(),
}: {
  userId: string;
  q: string;
  filters: HomeSearchFilters;
  request: Request;
  now?: Date;
}): Promise<HomeSearchRow[]> {
  const ownerId = filters.owner === "me" ? userId : filters.owner === "all" || filters.owner === "others" ? undefined : filters.owner;
  const days = MODIFIED_DAYS[filters.modified] ?? null;
  const since = days === null ? null : new Date(now.getTime() - days * 86_400_000);
  const { pages, files, snippets } = q ? await matching(userId, q, ownerId, request) : await newest(userId, filters, ownerId, since, request);
  if (pages.length === 0 && files.length === 0) return [];
  const label = await spaceLabels([...pages, ...files.map((f) => ({ workspaceType: f.workspaceType ?? "Lab", workspaceId: f.workspaceId, projectId: f.projectId }))], userId);
  const ownerIds = [...new Set([...pages.flatMap((p) => p.createdById ?? []), ...files.flatMap((f) => f.currentVersion?.uploadedById ?? [])])];
  const owners = ownerIds.length ? await prisma.user.findMany({ where: { id: { in: ownerIds } }, select: { id: true, firstName: true, lastName: true } }) : [];
  const ownerName = new Map(owners.map((u) => [u.id, `${u.firstName} ${u.lastName}`.trim()]));

  const rows: HomeSearchRow[] = [
    ...pages.map((p) => {
      const space = label(p);
      return {
        id: p.id, kind: pageKind(p.kind), title: p.title, href: pageHref(p.kind, p.id), spaceLabel: space.label, spaceKey: space.key,
        at: p.updatedAt.toISOString(), ownerId: p.createdById ?? null, ownerName: p.createdById ? (ownerName.get(p.createdById) ?? null) : null,
        snippet: snippets.get(p.id) ?? "", iconEmoji: p.iconEmoji ?? null, ...(p.kind === "Notebook" ? { notebook: true } : {}),
      };
    }),
    ...files.map((f) => {
      const space = label({ workspaceType: f.workspaceType ?? "Lab", workspaceId: f.workspaceId, projectId: f.projectId });
      const owner = f.currentVersion?.uploadedById ?? null;
      return {
        id: f.id, kind: "file" as const, title: f.title, href: `/documents/file/${f.id}`, spaceLabel: space.label, spaceKey: space.key,
        at: f.updatedAt.toISOString(), contentType: versionContentType(f.currentVersion), ownerId: owner,
        ownerName: owner ? (ownerName.get(owner) ?? null) : null, snippet: "",
      };
    }),
  ];
  const found = rows
    .filter((r) => matchesType(r, filters.type))
    .filter((r) => filters.space === "all" || r.spaceKey === filters.space)
    .filter((r) => (ownerId ? r.ownerId === ownerId : filters.owner === "all" || r.ownerId !== userId))
    .filter((r) => !since || new Date(r.at) >= since)
    .sort((a, b) => b.at.localeCompare(a.at))
    .slice(0, SEARCH_LIMIT);
  return withPlaces(userId, found, { pages, files }, request);
}
