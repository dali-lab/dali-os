import { boardTaskReadFilter } from "~/projects/lib/board-access.server";
import type { Prisma } from "~/generated/prisma/client";
import { prisma } from "~/lib/db.server";
import { LAB_MEMBER_WHERE } from "~/lib/prisma-shapes";
import { userTextWhere } from "~/lib/person-search";
import { wordClauses } from "~/lib/search-words";
import { resolvePhotoUrl } from "~/lib/photo";
import type { UserRoles } from "~/lib/roles";
import { confidentialityCleared, getCycleConfidentialityState } from "~/hiring/lib/confidentiality";
import { statusLabelFor } from "~/lib/task-status-labels";
import {
  buildUrl,
  computeHiringVisibility,
  GUIDE_PAGES,
  MIN_QUERY_LENGTH,
  PER_CATEGORY_CAP,
  pageKindLabel,
  matchScore,
  rankResults,
  type Rankable,
  searchPageKind,
  type SearchResult,
  type SearchResultType,
} from "~/lib/search";
import { searchPageContent } from "~/lib/doc-search.server";
import { parseStoredSections } from "~/drive/lib/page-doc-sections.server";
import { ensureBlocks } from "~/collab/legacy/pm-to-blocknote";
import { blocksToPlainText } from "~/components/doc/schema/configs";
import { PAGE_ACCESS_SELECT, getPageAccessBulk } from "~/lib/pageAccess.server";
import { DEVELOPER_ACCESS } from "~/lib/developer-access";
import { docPages } from "~/docs/library";
import { extractHeadings } from "~/docs/model";
import { visibleHelpArticles } from "~/help/library.server";
import { searchResourcesPages } from "~/resources/lib/resources-search.server";
import { categorize } from "~/lib/file-type";
import { taskHref } from "~/lib/task-href";
import { filterViewableFiles } from "~/lib/fileAccess.server";
import { excerpt } from "~/lib/search-display";
import { resolveDynamicQueries } from "~/lib/groups.server";
import {
  countLabel,
  formResponseCounts,
  iso,
  join,
  latestTermCodes,
  pageLocations,
  responsesLabel,
} from "~/lib/search-context.server";

const RAW_TAKE = 40;
const PREFIX_TAKE = 10;
const NONE = Promise.resolve<SearchResult[]>([]);

type SearchBudget = { rawTake: number; cap: number };
const DEFAULT_BUDGET: SearchBudget = { rawTake: RAW_TAKE, cap: PER_CATEGORY_CAP };
const UPDATED_DESC = [{ updatedAt: "desc" as const }, { id: "asc" as const }];
const CREATED_DESC = [{ createdAt: "desc" as const }, { id: "asc" as const }];

const titleMissed = (title: string, q: string) => matchScore(title, q) === null;

const withExtras = (results: SearchResult[], extras: (r: SearchResult) => Partial<SearchResult>): SearchResult[] =>
  results.map((r) => ({ ...r, ...extras(r) }));

const startsWith = (q: string) => ({ startsWith: q, mode: "insensitive" as const });

async function mergeCandidates<R extends { id: string }>(...lists: Promise<R[]>[]): Promise<R[]> {
  const seen = new Set<string>();
  return (await Promise.all(lists)).flat().filter((r) => !seen.has(r.id) && !!seen.add(r.id));
}

export const CATEGORY_RAW_TAKE = 500;

type SearchSource = {
  type: SearchResultType;
  enabled: boolean;
  run: (b: SearchBudget) => Promise<SearchResult[]>;
};

type SearchOpts = { userId: string; roles: UserRoles; q: string; request?: Request };

function searchSources(opts: SearchOpts, q: string): SearchSource[] {
  const roles = opts.roles;
  return [
    { type: "person", enabled: true, run: (b) => searchPeople(q, b) },
    { type: "project", enabled: true, run: (b) => searchProjects(q, b) },
    { type: "task", enabled: true, run: (b) => searchTasks(q, b, roles.isCore) },
    { type: "education", enabled: true, run: (b) => searchOfferings(q, b) },
    { type: "document", enabled: true, run: (b) => searchDocuments(opts.userId, q, b, opts.request) },
    { type: "guide", enabled: true, run: (b) => searchGuides(q, b) },
    { type: "helpArticle", enabled: true, run: (b) => searchHelpArticles(opts, q, b) },
    { type: "devDoc", enabled: DEVELOPER_ACCESS.allow(roles), run: (b) => searchDevDocs(q, b) },
    { type: "resources", enabled: true, run: (b) => searchResourcesPages(opts, q, b) },
    { type: "document", enabled: true, run: (b) => searchProjectFiles(opts.userId, q, b, opts.request) },
    { type: "application", enabled: true, run: (b) => searchApplications(opts.userId, roles, q, b) },
    { type: "group", enabled: roles.canViewForms, run: (b) => searchGroups(q, b) },
    { type: "form", enabled: true, run: (b) => searchFormPages(opts.userId, q, b, opts.request) },
    { type: "rubric", enabled: roles.isCore || roles.isDomainLead, run: (b) => searchRubrics(q, b) },
    {
      type: "confidentialityAgreement",
      enabled: roles.isCore || roles.isDomainLead,
      run: (b) => searchAgreements(q, b),
    },
    { type: "cycle", enabled: roles.isCore, run: (b) => searchCycles(q, b) },
    { type: "partner", enabled: roles.isCore, run: (b) => searchPartnerOrgs(q, b) },
    { type: "partnerContact", enabled: roles.isCore, run: (b) => searchPartnerContacts(q, b) },
    { type: "partnerApplication", enabled: roles.canViewStaffing, run: (b) => searchPartnerApplications(q, b) },
  ];
}

function normalizedQuery(opts: SearchOpts): string | null {
  const q = opts.q.trim();
  if (q.length < MIN_QUERY_LENGTH) return null;
  if (!opts.roles.isLabMemberOrAlum) return null;
  return q;
}

export async function runSearch(opts: SearchOpts): Promise<SearchResult[]> {
  const q = normalizedQuery(opts);
  if (q === null) return [];
  const tasks = searchSources(opts, q).map((s) => (s.enabled ? s.run(DEFAULT_BUDGET) : NONE));
  return (await Promise.all(tasks)).flat();
}

/** Like `runSearch`, but reports which categories had more than the usual cap. */
export async function runSearchWithOverflow(
  opts: SearchOpts,
): Promise<{ results: SearchResult[]; categoriesWithMore: SearchResultType[] }> {
  const q = normalizedQuery(opts);
  if (q === null) return { results: [], categoriesWithMore: [] };
  const budget: SearchBudget = { ...DEFAULT_BUDGET, cap: PER_CATEGORY_CAP + 1 };
  const sources = searchSources(opts, q);
  const settled = await Promise.all(sources.map((s) => (s.enabled ? s.run(budget) : NONE)));
  const more = new Set<SearchResultType>();
  const results = settled.flatMap((rows, i) => {
    if (rows.length <= PER_CATEGORY_CAP) return rows;
    more.add(sources[i].type);
    return rows.slice(0, PER_CATEGORY_CAP);
  });
  return { results, categoriesWithMore: [...more] };
}

/** One category's window: rows `skip` to `skip + limit` inclusive, so one extra row
 *  means more. Only the CATEGORY_RAW_TAKE most recent matches are ranked. */
export async function runCategorySearch(
  opts: SearchOpts & { category: SearchResultType; skip: number; limit: number },
): Promise<SearchResult[]> {
  const q = normalizedQuery(opts);
  if (q === null) return [];
  const end = opts.skip + opts.limit;
  const budget: SearchBudget = {
    rawTake: CATEGORY_RAW_TAKE,
    cap: Math.min(end + 1, CATEGORY_RAW_TAKE),
  };
  const sources = searchSources(opts, q).filter((s) => s.type === opts.category && s.enabled);
  const merged = (await Promise.all(sources.map((s) => s.run(budget)))).flat();
  return merged.slice(opts.skip, end + 1);
}

function simpleResults(
  type: Exclude<SearchResultType, "task">,
  subtitle: string,
  rows: { id: string; label: string | null; iconEmoji?: string | null; recency?: Date | null }[],
  q: string,
  cap: number,
): SearchResult[] {
  return rankResults(
    rows.map((r) => ({
      result: {
        type,
        id: r.id,
        title: r.label || "Untitled",
        subtitle,
        url: buildUrl[type](r.id),
        iconEmoji: r.iconEmoji,
        changedAt: iso(r.recency),
      },
      text: [r.label || ""],
      recency: r.recency,
    })),
    q,
    cap,
  );
}

async function searchPeople(q: string, b: SearchBudget): Promise<SearchResult[]> {
  const rows = await prisma.user.findMany({
    where: {
      ...LAB_MEMBER_WHERE,
      ...userTextWhere(q, ["firstName", "lastName", "daliEmail", "dartmouthEmail"]),
    },
    select: {
      id: true,
      firstName: true,
      lastName: true,
      daliEmail: true,
      dartmouthEmail: true,
      photoUrl: true,
      updatedAt: true,
    },
    take: b.rawTake,
    orderBy: UPDATED_DESC,
  });
  const ranked = rankResults(
    rows.map((u) => {
      const name = `${u.firstName ?? ""} ${u.lastName ?? ""}`.trim() || "Member";
      const email = u.daliEmail ?? u.dartmouthEmail ?? undefined;
      return {
        result: { type: "person", id: u.id, title: name, subtitle: email, url: buildUrl.person(u.id) },
        text: [name, email ?? ""],
        recency: u.updatedAt,
      };
    }),
    q,
    b.cap,
  );
  const rawPhotoById = new Map(rows.map((u) => [u.id, u.photoUrl]));
  return Promise.all(
    ranked.map(async (result) => ({
      ...result,
      photoUrl: await resolvePhotoUrl(rawPhotoById.get(result.id)),
    })),
  );
}

async function searchProjects(q: string, b: SearchBudget): Promise<SearchResult[]> {
  const find = (where: Prisma.ProjectWhereInput, take: number) =>
    prisma.project.findMany({
      where: { status: { not: "Archived" }, ...where },
      select: { id: true, name: true, description: true, iconEmoji: true, createdAt: true, status: true },
      take,
      orderBy: CREATED_DESC,
    });
  const rows = await mergeCandidates(
    find({ AND: wordClauses(q, (l) => [{ name: l }, { description: l }]) }, b.rawTake),
    find({ name: startsWith(q) }, PREFIX_TAKE),
  );
  const ranked = rankResults(
    rows.map((p) => ({
      result: {
        type: "project" as const,
        id: p.id,
        title: p.name,
        subtitle: "Project",
        url: buildUrl.project(p.id),
        iconEmoji: p.iconEmoji,
      },
      text: [p.name],
      secondary: [p.description ?? ""],
      recency: p.createdAt,
    })),
    q,
    b.cap,
  );
  const termCodes = await latestTermCodes(ranked.map((r) => r.id));
  const byId = new Map(rows.map((p) => [p.id, p]));
  return withExtras(ranked, (r) => {
    const p = byId.get(r.id)!;
    return {
      context: join(termCodes.get(r.id), p.status),
      changedAt: iso(p.createdAt),
      ...(p.description && titleMissed(p.name, q) && { snippet: excerpt(p.description, q) }),
    };
  });
}

async function searchTasks(q: string, b: SearchBudget, viewerIsCore: boolean): Promise<SearchResult[]> {
  const find = (titleWhere: Prisma.TaskWhereInput[], take: number) =>
    prisma.task.findMany({
      where: {
        archivedAt: null,
        AND: [{ project: { status: { not: "Archived" } } }, boardTaskReadFilter(viewerIsCore), ...titleWhere],
      },
      select: {
        id: true,
        title: true,
        status: true,
        projectId: true,
        activityAt: true,
        project: { select: { name: true, kind: true } },
      },
      take,
      orderBy: [{ activityAt: "desc" }, { id: "asc" }],
    });
  const rows = await mergeCandidates(
    find(wordClauses(q, (l) => [{ title: l }]), b.rawTake),
    find([{ title: startsWith(q) }], PREFIX_TAKE),
  );
  const activityById = new Map(rows.map((t) => [t.id, t.activityAt]));
  const ranked = rankResults(
    rows.map((t) => ({
      result: {
        type: "task" as const,
        id: t.id,
        title: t.title,
        subtitle: `${t.project.name} · ${statusLabelFor(t.project.kind, t.status)}`,
        url: taskHref({ id: t.id, projectId: t.projectId, projectKind: t.project.kind }),
      },
      text: [t.title],
      recency: t.activityAt,
    })),
    q,
    b.cap,
  );
  return withExtras(ranked, (r) => ({ changedAt: iso(activityById.get(r.id)) }));
}

async function searchProjectFiles(
  userId: string,
  q: string,
  b: SearchBudget,
  request?: Request,
): Promise<SearchResult[]> {
  const rows = await prisma.projectFile.findMany({
    where: {
      archivedAt: null,
      AND: wordClauses(q, (l) => [{ title: l }, { currentVersion: { fileName: l } }]),
    },
    select: {
      id: true,
      title: true,
      projectId: true,
      workspaceType: true,
      workspaceId: true,
      folderPageId: true,
      linkAccess: true,
      linkPermission: true,
      updatedAt: true,
      currentVersion: { select: { fileName: true } },
      project: { select: { name: true } },
    },
    take: b.rawTake,
    orderBy: UPDATED_DESC,
  });
  const viewable = await filterViewableFiles(userId, rows, request);
  const ranked = rankResults(
    viewable.map((f) => ({
      result: {
        type: "document" as const,
        id: f.id,
        title: f.title || "Untitled",
        subtitle: f.project?.name ?? "",
        url: `/documents/file/${f.id}`,
        fileCategory: categorize({ fileName: f.currentVersion?.fileName || f.title || "" }),
      },
      text: [f.title, f.currentVersion?.fileName ?? ""],
      recency: f.updatedAt,
    })),
    q,
    b.cap,
  );
  const byId = new Map(viewable.map((f) => [f.id, f]));
  const places = ranked.map((r) => {
    const f = byId.get(r.id)!;
    return {
      id: r.id,
      workspaceType: f.projectId ? "Project" : (f.workspaceType ?? "Lab"),
      workspaceId: f.workspaceId,
      parentPageId: f.folderPageId,
      projectName: f.project?.name,
    };
  });
  const locations = await pageLocations(places);
  return withExtras(ranked, (r) => ({ context: locations.get(r.id), changedAt: iso(byId.get(r.id)?.updatedAt) }));
}

async function searchOfferings(q: string, b: SearchBudget): Promise<SearchResult[]> {
  const rows = await prisma.educationOffering.findMany({
    where: { status: "Published", AND: wordClauses(q, (l) => [{ title: l }]) },
    select: { id: true, title: true, createdAt: true },
    take: b.rawTake,
    orderBy: CREATED_DESC,
  });
  return simpleResults(
    "education",
    "Education",
    rows.map((r) => ({ id: r.id, label: r.title, recency: r.createdAt })),
    q,
    b.cap,
  );
}

async function searchPartnerOrgs(q: string, b: SearchBudget): Promise<SearchResult[]> {
  const rows = await prisma.partnerOrg.findMany({
    where: { AND: wordClauses(q, (l) => [{ name: l }]) },
    select: { id: true, name: true, createdAt: true },
    take: b.rawTake,
    orderBy: CREATED_DESC,
  });
  return simpleResults(
    "partner",
    "Partner",
    rows.map((r) => ({ id: r.id, label: r.name, recency: r.createdAt })),
    q,
    b.cap,
  );
}

async function searchPartnerContacts(q: string, b: SearchBudget): Promise<SearchResult[]> {
  const rows = await prisma.partnerContact.findMany({
    where: { AND: wordClauses(q, (l) => [{ name: l }, { email: l }]) },
    select: { id: true, name: true, email: true, createdAt: true },
    take: b.rawTake,
    orderBy: CREATED_DESC,
  });
  return rankResults(
    rows.map((c) => ({
      result: {
        type: "partnerContact" as const,
        id: c.id,
        title: c.name,
        subtitle: c.email,
        url: buildUrl.partnerContact(c.id),
      },
      text: [c.name, c.email],
      recency: c.createdAt,
    })),
    q,
    b.cap,
  );
}

async function searchDocuments(
  userId: string,
  q: string,
  b: SearchBudget,
  request?: Request,
): Promise<SearchResult[]> {
  const findTitles = (titleWhere: Prisma.PageWhereInput[], take: number) =>
    prisma.page.findMany({
      where: { archivedAt: null, kind: { not: "Form" }, AND: titleWhere },
      select: { ...PAGE_ACCESS_SELECT, title: true, iconEmoji: true, kind: true, updatedAt: true },
      take,
      orderBy: UPDATED_DESC,
    });
  const [titleRows, rawContentHits] = await Promise.all([
    mergeCandidates(
      findTitles(wordClauses(q, (l) => [{ title: l }]), b.rawTake * 3),
      findTitles([{ title: startsWith(q) }], PREFIX_TAKE),
    ),
    searchPageContent(q, b.cap * 3),
  ]);

  const contentPages = rawContentHits.length
    ? await prisma.page.findMany({
        where: { id: { in: rawContentHits.map((h) => h.pageId) } },
        select: { ...PAGE_ACCESS_SELECT, updatedAt: true },
      })
    : [];
  const access = await getPageAccessBulk(userId, [...titleRows, ...contentPages], request);
  const canView = (id: string) => access.get(id)?.canView === true;

  const rows = titleRows.filter((r) => canView(r.id));
  const contentHits = rawContentHits.filter((h) => canView(h.pageId));

  const kindById = new Map(rows.map((r) => [r.id, searchPageKind(r.kind)]));
  const titleResults = simpleResults(
    "document",
    "Document",
    rows.map((r) => ({ id: r.id, label: r.title, iconEmoji: r.iconEmoji, recency: r.updatedAt })),
    q,
    b.cap,
  ).map((r) => {
    const pageKind = kindById.get(r.id);
    return pageKind ? { ...r, pageKind, subtitle: pageKindLabel(pageKind) } : r;
  });

  const seen = new Set(titleResults.map((r) => r.id));
  const contentResults = contentHits
    .filter((hit) => !seen.has(hit.pageId))
    .map((hit) => {
      const pageKind = searchPageKind(hit.kind);
      return {
        type: "document" as const,
        id: hit.pageId,
        title: hit.title,
        subtitle: hit.snippet || pageKindLabel(pageKind),
        url: buildUrl.document(hit.pageId),
        iconEmoji: hit.iconEmoji,
        ...(pageKind && { pageKind }),
      };
    });

  const survivors = [...titleResults, ...contentResults].slice(0, b.cap);
  const pageById = new Map<string, (typeof titleRows)[number] | (typeof contentPages)[number]>(
    [...contentPages, ...titleRows].map((p) => [p.id, p]),
  );
  const locations = await pageLocations(survivors.map((r) => ({ id: r.id, ...pageById.get(r.id) })));
  const snippetById = new Map(contentHits.map((h) => [h.pageId, h.snippet]));
  return withExtras(survivors, (r) => ({
    context: locations.get(r.id),
    changedAt: iso(pageById.get(r.id)?.updatedAt),
    ...(snippetById.get(r.id) && titleMissed(r.title, q) && { snippet: snippetById.get(r.id) }),
  }));
}

// Flatten a guide's authored content into one searchable string: each section's
// title plus its body text (legacy ProseMirror bodies convert to blocks first).
function guideContentText(row: { sections: unknown }): string {
  return parseStoredSections(row.sections)
    .map((s) => `${s.title} ${blocksToPlainText(ensureBlocks(s.body))}`)
    .join(" ");
}

async function searchGuides(q: string, b: SearchBudget): Promise<SearchResult[]> {
  // The guide set is fixed and tiny (GUIDE_PAGES), so load the authored rows and
  // rank in memory. A guide still ranks on its declared title/keywords before
  // anyone has opened it to create its PageDoc row.
  const rows = await prisma.pageDoc.findMany({
    where: { pageKey: { in: GUIDE_PAGES.map((g) => g.pageKey) } },
    select: { pageKey: true, title: true, sections: true },
  });
  const byKey = new Map(rows.map((r) => [r.pageKey, r]));

  const ranked = rankResults(
    GUIDE_PAGES.map((g) => {
      const row = byKey.get(g.pageKey);
      const title = row?.title?.trim() || g.title;
      return {
        result: {
          type: "guide" as const,
          id: g.pageKey,
          title,
          subtitle: "Guide",
          url: buildUrl.guide(g.pageKey),
        },
        text: [title],
        secondary: [...(g.keywords ?? []), row ? guideContentText(row) : ""],
      };
    }),
    q,
    b.cap,
  );
  return withExtras(ranked, (r) => {
    const row = byKey.get(r.id);
    const snippet = row && titleMissed(r.title, q) ? excerpt(guideContentText(row), q) : "";
    return snippet ? { snippet } : {};
  });
}

type BodyRankable = Rankable & { body: string };

function rankWithBody(entries: BodyRankable[], q: string, cap: number): SearchResult[] {
  const strong = rankResults(entries, q, cap);
  if (strong.length >= cap) return strong;
  const seen = new Set(strong.map((r) => r.id));
  const weak = rankResults(
    entries.filter((e) => !seen.has(e.result.id)).map((e) => ({ ...e, text: [], secondary: [e.body] })),
    q,
    cap - strong.length,
  );
  return [...strong, ...weak];
}

function docSnippet(r: SearchResult, q: string, summary: string, body: string) {
  if (!titleMissed(r.title, q)) return {};
  const snippet = excerpt(summary, q) || excerpt(body, q) || excerpt(summary, "");
  return snippet ? { snippet } : {};
}

async function searchHelpArticles(opts: SearchOpts, q: string, b: SearchBudget): Promise<SearchResult[]> {
  const articles = await visibleHelpArticles({ userId: opts.userId, roles: opts.roles, request: opts.request });
  const byId = new Map(articles.map((a) => [a.slug, a]));
  const ranked = rankWithBody(
    articles.map((a) => ({
      result: {
        type: "helpArticle" as const,
        id: a.slug,
        title: a.title,
        subtitle: "Help",
        url: a.url,
      },
      text: [a.title],
      secondary: [a.summary, ...(a.keywords ?? []), ...extractHeadings(a.body).map((h) => h.text)],
      body: a.body,
    })),
    q,
    b.cap,
  );
  return withExtras(ranked, (r) => {
    const a = byId.get(r.id);
    return a ? docSnippet(r, q, a.summary, a.body) : {};
  });
}

async function searchDevDocs(q: string, b: SearchBudget): Promise<SearchResult[]> {
  const pages = [...docPages().values()];
  const bySlug = new Map(pages.map((p) => [p.slug, p]));
  const ranked = rankWithBody(
    pages.map((p) => ({
      result: {
        type: "devDoc" as const,
        id: p.slug,
        title: p.title,
        subtitle: "Developer docs",
        url: buildUrl.devDoc(p.slug),
      },
      text: [p.title],
      secondary: [p.description, ...extractHeadings(p.body).map((h) => h.text)],
      body: p.body,
    })),
    q,
    b.cap,
  );
  return withExtras(ranked, (r) => {
    const p = bySlug.get(r.id);
    return p ? docSnippet(r, q, p.description, p.body) : {};
  });
}

async function searchGroups(q: string, b: SearchBudget): Promise<SearchResult[]> {
  const find = (nameWhere: Prisma.GroupDefinitionWhereInput[], take: number) =>
    prisma.groupDefinition.findMany({
      where: { archivedAt: null, AND: nameWhere },
      select: { id: true, name: true, createdAt: true, type: true, dynamicQuery: true, staticMemberIds: true },
      take,
      orderBy: CREATED_DESC,
    });
  const rows = await mergeCandidates(
    find(wordClauses(q, (l) => [{ name: l }]), b.rawTake),
    find([{ name: startsWith(q) }], PREFIX_TAKE),
  );
  const ranked = simpleResults(
    "group",
    "Group",
    rows.map((r) => ({ id: r.id, label: r.name, recency: r.createdAt })),
    q,
    b.cap,
  );
  const byId = new Map(rows.map((g) => [g.id, g]));
  const dynamic = ranked.flatMap((r) => byId.get(r.id)?.dynamicQuery ?? []);
  const resolved = dynamic.length ? await resolveDynamicQueries(dynamic) : new Map<string, string[]>();
  return withExtras(ranked, (r) => {
    const g = byId.get(r.id)!;
    const members = g.type === "Static" ? g.staticMemberIds : (resolved.get(g.dynamicQuery ?? "") ?? []);
    return { changedAt: undefined, context: join(groupKind(g), countLabel(new Set(members).size, "member", "members")) };
  });
}

const DYNAMIC_KIND: Record<string, string> = {
  term: "Term",
  project: "Project",
  domain: "Domain",
  offering: "Education",
  alumni: "Alumni",
};

function groupKind(g: { type: string; dynamicQuery: string | null }): string {
  if (g.type === "Static") return "Group";
  return DYNAMIC_KIND[(g.dynamicQuery ?? "").split(":")[0]] ?? "Team";
}

async function searchFormPages(
  userId: string,
  q: string,
  b: SearchBudget,
  request?: Request,
): Promise<SearchResult[]> {
  const find = (titleWhere: Prisma.PageWhereInput[], take: number) =>
    prisma.page.findMany({
      where: { kind: "Form", archivedAt: null, AND: titleWhere },
      select: { ...PAGE_ACCESS_SELECT, title: true, iconEmoji: true, updatedAt: true },
      take,
      orderBy: UPDATED_DESC,
    });
  const pages = await mergeCandidates(
    find(wordClauses(q, (l) => [{ title: l }]), b.rawTake),
    find([{ title: startsWith(q) }], PREFIX_TAKE),
  );
  const access = await getPageAccessBulk(userId, pages, request);
  const viewable = pages.filter((p) => access.get(p.id)?.canView);
  const ranked = simpleResults(
    "form",
    "Form",
    viewable.map((p) => ({ id: p.id, label: p.title, iconEmoji: p.iconEmoji, recency: p.updatedAt })),
    q,
    b.cap,
  );
  const byId = new Map(viewable.map((p) => [p.id, p]));
  const [locations, counts] = await Promise.all([
    pageLocations(ranked.map((r) => ({ id: r.id, ...byId.get(r.id) }))),
    formResponseCounts(ranked.map((r) => r.id)),
  ]);
  return withExtras(ranked, (r) => ({
    context: join(locations.get(r.id), responsesLabel(counts.get(r.id) ?? 0)),
    changedAt: iso(byId.get(r.id)?.updatedAt),
  }));
}

async function searchRubrics(q: string, b: SearchBudget): Promise<SearchResult[]> {
  const rows = await prisma.rubric.findMany({
    where: { AND: wordClauses(q, (l) => [{ name: l }]) },
    select: { id: true, name: true, updatedAt: true },
    take: b.rawTake,
    orderBy: UPDATED_DESC,
  });
  return simpleResults(
    "rubric",
    "Rubric",
    rows.map((r) => ({ id: r.id, label: r.name, recency: r.updatedAt })),
    q,
    b.cap,
  );
}

async function searchAgreements(q: string, b: SearchBudget): Promise<SearchResult[]> {
  const rows = await prisma.signingDocument.findMany({
    where: { gateScope: "HiringCycle", archivedAt: null, AND: wordClauses(q, (l) => [{ name: l }]) },
    select: { id: true, name: true, updatedAt: true },
    take: b.rawTake,
    orderBy: UPDATED_DESC,
  });
  return simpleResults(
    "confidentialityAgreement",
    "Confidentiality agreement",
    rows.map((r) => ({ id: r.id, label: r.name, recency: r.updatedAt })),
    q,
    b.cap,
  );
}

async function searchCycles(q: string, b: SearchBudget): Promise<SearchResult[]> {
  const rows = await prisma.applicationCycle.findMany({
    where: { AND: wordClauses(q, (l) => [{ name: l }]) },
    select: { id: true, name: true, updatedAt: true },
    take: b.rawTake,
    orderBy: UPDATED_DESC,
  });
  return simpleResults(
    "cycle",
    "Hiring cycle",
    rows.map((r) => ({ id: r.id, label: r.name, recency: r.updatedAt })),
    q,
    b.cap,
  );
}

async function searchPartnerApplications(q: string, b: SearchBudget): Promise<SearchResult[]> {
  const rows = await prisma.partnerApplication.findMany({
    where: { AND: wordClauses(q, (l) => [{ title: l }]) },
    select: { id: true, title: true, updatedAt: true, partnerOrg: { select: { name: true } } },
    take: b.rawTake,
    orderBy: UPDATED_DESC,
  });
  return rankResults(
    rows.map((r) => ({
      result: {
        type: "partnerApplication" as const,
        id: r.id,
        title: r.title || "Untitled",
        subtitle: r.partnerOrg?.name ?? "Partner application",
        url: buildUrl.partnerApplication(r.id),
      },
      text: [r.title || ""],
      recency: r.updatedAt,
    })),
    q,
    b.cap,
  );
}

// Role-gated applicant search — the security-critical part. Mirrors
// app/hiring/routes/applications.tsx and additionally requires the cycle's
// confidentiality agreement to be signed before any applicant name is disclosed
// (stricter than the list view).
async function searchApplications(
  userId: string,
  roles: UserRoles,
  q: string,
  b: SearchBudget,
): Promise<SearchResult[]> {
  const reviewerRows = await prisma.cycleReviewer.findMany({
    where: { userId },
    select: { applicationCycleId: true, domainId: true },
  });
  if (!roles.isCore && reviewerRows.length === 0) return [];

  const visibility = computeHiringVisibility(roles.isCore, reviewerRows);

  const candidateCycleIds = visibility.all
    ? (await prisma.applicationCycle.findMany({ select: { id: true } })).map((c) => c.id)
    : [...new Set(reviewerRows.map((r) => r.applicationCycleId))];

  // Leak-proofing: only cycles whose currently-bound confidentiality agreement
  // this user has access to (signed, or Core/Admin, who are exempt). Core is
  // exempt by definition, so the per-cycle check (three queries per cycle ever
  // run, on every keystroke) only runs for reviewers, who hold a few cycles.
  const signedCycleIds = roles.isCore
    ? candidateCycleIds
    : (
        await Promise.all(
          candidateCycleIds.map(async (id) =>
            confidentialityCleared(await getCycleConfidentialityState(userId, id)) ? id : null,
          ),
        )
      ).filter((id): id is string => id !== null);
  if (signedCycleIds.length === 0) return [];

  const nameMatch = { user: userTextWhere(q, ["firstName", "lastName"]) };
  let where: Prisma.DomainApplicationWhereInput;
  if (visibility.all) {
    where = {
      selected: true,
      application: { applicationCycleId: { in: signedCycleIds }, ...nameMatch },
    };
  } else {
    const pairs = visibility.pairs.filter((r) => signedCycleIds.includes(r.applicationCycleId));
    if (pairs.length === 0) return [];
    where = {
      selected: true,
      // Standard cycles link Domain via challengeVersion; Fellowship links it
      // directly — match whichever path is set (mirrors the reviewer route).
      OR: pairs.map((r) => ({
        application: { applicationCycleId: r.applicationCycleId, ...nameMatch },
        domainId: r.domainId,
      })),
    };
  }

  const apps = await prisma.domainApplication.findMany({
    where,
    select: {
      id: true,
      updatedAt: true,
      domain: { select: { displayName: true } },
      application: { select: { user: { select: { firstName: true, lastName: true } } } },
    },
    take: b.rawTake,
    orderBy: UPDATED_DESC,
  });

  return rankResults(
    apps.map((da) => {
      const u = da.application.user;
      const name = `${u.firstName ?? ""} ${u.lastName ?? ""}`.trim() || "Applicant";
      const domain = da.domain?.displayName;
      return {
        result: {
          type: "application" as const,
          id: da.id,
          title: name,
          subtitle: domain ? `Applicant · ${domain}` : "Applicant",
          url: buildUrl.application(da.id),
        },
        text: [name],
        recency: da.updatedAt,
      };
    }),
    q,
    b.cap,
  );
}
