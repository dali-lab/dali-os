import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server");
// Only reached by the hiring-application category, which these tests keep
// empty (no reviewer rows, not Core) — stubbed so the module loads without
// the real hiring stack.
vi.mock("~/hiring/lib/confidentiality", () => ({
  getCycleConfidentialityState: vi.fn().mockResolvedValue({ status: "none" }),
  confidentialityCleared: (state: { status: string }) => state.status === "signed",
}));
vi.mock("~/hiring/lib/cycle-access.server", () => ({ seesAllCycleDomains: vi.fn() }));
vi.mock("~/hiring/lib/anonymization.server", () => ({ domainApplicationBlindLabels: vi.fn() }));
// Page-body search is raw SQL against tsvector/pg_trgm, which the Prisma mock
// can't stand in for — its own behavior is covered in doc-search.test.ts.
vi.mock("~/lib/doc-search.server", () => ({ searchPageContent: vi.fn() }));
vi.mock("~/help/library.server", () => ({ visibleHelpArticles: vi.fn().mockResolvedValue([]) }));
vi.mock("~/resources/lib/resources-search.server", () => ({ searchResourcesPages: vi.fn().mockResolvedValue([]) }));
vi.mock("~/lib/fileAccess.server", () => ({ filterViewableFiles: vi.fn() }));
vi.mock("~/lib/pageAccess.server", () => ({
  PAGE_ACCESS_SELECT: { id: true, accessMarker: true },
  getPageAccessBulk: vi.fn(),
}));

import { prisma } from "~/lib/db.server";
import { getCycleConfidentialityState } from "~/hiring/lib/confidentiality";
import { seesAllCycleDomains } from "~/hiring/lib/cycle-access.server";
import { domainApplicationBlindLabels } from "~/hiring/lib/anonymization.server";
import { runWithoutElevatedRoles } from "~/lib/elevated-roles.server";
import { searchPageContent } from "~/lib/doc-search.server";
import { getPageAccessBulk } from "~/lib/pageAccess.server";
import { filterViewableFiles } from "~/lib/fileAccess.server";
import { visibleHelpArticles } from "~/help/library.server";
import { parseHelpArticle } from "~/help/article-format";
import { buildUrl } from "~/lib/search";
import { searchResourcesPages } from "~/resources/lib/resources-search.server";
import { CATEGORY_RAW_TAKE, runCategorySearch, runSearch, runSearchWithOverflow } from "~/lib/search.server";
import type { UserRoles } from "~/lib/roles";

const mockPageContent = searchPageContent as unknown as ReturnType<typeof vi.fn>;

const mockPrisma = prisma as unknown as Record<
  string,
  Record<string, ReturnType<typeof vi.fn>>
>;

// Plain lab member — no elevated flags, so only the ungated categories run.
const MEMBER: UserRoles = {
  isLabMember: true,
  isCurrentMember: true,
  isCore: false,
  isAdmin: false,
  isDomainLead: false,
  isInstructor: false,
  isInterviewer: false,
  hasAlumniView: false,
  isStaff: false,
  canViewForms: false,
  canViewStaffing: false,
};

const like = (q: string) => ({ contains: q, mode: "insensitive" });
const prefix = (q: string) => ({ startsWith: q, mode: "insensitive" });
const allWords = (q: string, fields: (l: ReturnType<typeof like>) => unknown[]) =>
  q.split(/[^a-z0-9]+/i).filter(Boolean).map((w) => ({ OR: fields(like(w.toLowerCase())) }));
const UPDATED = [{ updatedAt: "desc" }, { id: "asc" }];
const CREATED = [{ createdAt: "desc" }, { id: "asc" }];

beforeEach(() => {
  vi.clearAllMocks();
  // Categories not under test stay empty. Most models in the shared db mock
  // default findMany to []; user/cycleReviewer don't, so set them explicitly,
  // and re-pin the ones individual tests override.
  mockPrisma.user.findMany.mockResolvedValue([]);
  mockPrisma.cycleReviewer.findMany.mockResolvedValue([]);
  mockPrisma.project.findMany.mockResolvedValue([]);
  mockPageContent.mockResolvedValue([]);
  mockPrisma.task.findMany.mockResolvedValue([]);
  mockPrisma.projectFile.findMany.mockResolvedValue([]);
  vi.mocked(filterViewableFiles).mockImplementation(async (_u, files) => files);
});

describe("runSearch gating", () => {
  it("returns nothing for a non-member session without querying", async () => {
    const results = await runSearch({
      userId: "u1",
      roles: { ...MEMBER, isLabMember: false },
      q: "query",
    });
    expect(results).toEqual([]);
    expect(mockPrisma.task.findMany).not.toHaveBeenCalled();
  });
});

const people = (n: number) =>
  Array.from({ length: n }, (_, i) => ({
    id: `u${i}`,
    firstName: "Ada",
    lastName: String.fromCharCode(65 + i),
    daliEmail: null,
    dartmouthEmail: null,
    photoUrl: null,
  }));
const projectRows = (n: number) =>
  Array.from({ length: n }, (_, i) => ({ id: `p${i}`, name: `Atlas ${String.fromCharCode(65 + i)}`, description: null }));

describe("runSearch default path", () => {
  it("fetches the 40 most recent candidates and ranks at most 5 per category", async () => {
    mockPrisma.project.findMany.mockResolvedValue(projectRows(7));

    const results = await runSearch({ userId: "u1", roles: MEMBER, q: "atlas" });

    const args = mockPrisma.project.findMany.mock.calls[0][0];
    expect(args.take).toBe(40);
    expect(args.orderBy).toEqual(CREATED);
    expect(results.filter((r) => r.type === "project")).toHaveLength(5);
  });
});

describe("runSearchWithOverflow", () => {
  it("reports a category that had more than 5 and still returns 5 of it", async () => {
    mockPrisma.project.findMany.mockResolvedValue(projectRows(7));
    const found = await runSearchWithOverflow({ userId: "u1", roles: MEMBER, q: "atlas" });
    expect(found.results.filter((r) => r.type === "project")).toHaveLength(5);
    expect(found.categoriesWithMore).toEqual(["project"]);
    expect(mockPrisma.project.findMany.mock.calls[0][0].take).toBe(40);
  });

  it("does not flag a category with exactly 5", async () => {
    mockPrisma.project.findMany.mockResolvedValue(projectRows(5));
    const found = await runSearchWithOverflow({ userId: "u1", roles: MEMBER, q: "atlas" });
    expect(found.categoriesWithMore).toEqual([]);
  });

  it("returns nothing for a non-member", async () => {
    expect(await runSearchWithOverflow({ userId: "u1", roles: { ...MEMBER, isLabMember: false }, q: "atlas" })).toEqual({
      results: [],
      categoriesWithMore: [],
    });
  });
});

describe("people search", () => {
  it("finds a member by full name in either order", async () => {
    mockPrisma.user.findMany.mockResolvedValue([{ ...people(1)[0], lastName: "Lovelace" }]);

    const results = await runSearch({ userId: "u1", roles: MEMBER, q: "Lovelace Ada" });

    const where = mockPrisma.user.findMany.mock.calls[0][0].where;
    expect(where.AND).toHaveLength(2);
    expect(where.AND[0].OR).toContainEqual({ firstName: { contains: "lovelace", mode: "insensitive" } });
    expect(where.AND[1].OR).toContainEqual({ lastName: { contains: "ada", mode: "insensitive" } });
    expect(results.filter((r) => r.type === "person").map((r) => r.title)).toEqual(["Ada Lovelace"]);
  });
});

describe("application search", () => {
  const CORE: UserRoles = { ...MEMBER, isCore: true };
  const adaApplication = {
    id: "da1",
    domain: { displayName: "Data Dev" },
    application: { applicationCycleId: "c1", user: { firstName: "Ada", lastName: "Lovelace" } },
  };

  beforeEach(() => {
    mockPrisma.applicationCycle.findMany.mockResolvedValue([{ id: "c1" }]);
    mockPrisma.domainApplication.findMany.mockResolvedValue([adaApplication]);
    vi.mocked(seesAllCycleDomains).mockResolvedValue(true);
    vi.mocked(domainApplicationBlindLabels).mockResolvedValue(new Map());
    vi.mocked(getCycleConfidentialityState).mockResolvedValue({ status: "signed" } as never);
  });

  const find = (roles: UserRoles) =>
    runCategorySearch({ userId: "u1", roles, q: "ada", category: "application", skip: 0, limit: 5 });
  const cycleWhere = () => mockPrisma.applicationCycle.findMany.mock.calls[0][0].where;
  const reach = () => mockPrisma.domainApplication.findMany.mock.calls[0][0].where.OR;

  it("leaves Lab members cycles out for Core, except the domains they review there", async () => {
    mockPrisma.cycleReviewer.findMany.mockResolvedValue([
      { applicationCycleId: "c1", domainId: "design" },
      { applicationCycleId: "lab", domainId: "design" },
    ]);
    await find(CORE);
    expect(cycleWhere()).toEqual({ applicants: { not: "LabMembers" } });
    expect(reach()).toEqual([
      { application: { applicationCycleId: { in: ["c1"] } } },
      { application: { applicationCycleId: "lab" }, domainId: "design" },
    ]);
  });

  it("searches every cycle for an Admin", async () => {
    expect((await find({ ...CORE, isAdmin: true })).map((r) => r.title)).toEqual(["Ada Lovelace"]);
    expect(cycleWhere()).toEqual({});
    expect(reach()).toEqual([{ application: { applicationCycleId: { in: ["c1"] } } }]);
  });

  it("does not name a blinded applicant to a Core member who reviews them", async () => {
    vi.mocked(seesAllCycleDomains).mockResolvedValue(false);
    vi.mocked(domainApplicationBlindLabels).mockResolvedValue(new Map([["da1", "Applicant 1"]]));
    expect(await find(CORE)).toEqual([]);
  });

  it("finds a reviewer's applicants only in cycles whose agreement they signed", async () => {
    mockPrisma.cycleReviewer.findMany.mockResolvedValue([{ applicationCycleId: "c1", domainId: "design" }]);
    expect((await find(MEMBER)).map((r) => r.title)).toEqual(["Ada Lovelace"]);
    expect(reach()).toEqual([{ application: { applicationCycleId: "c1" }, domainId: "design" }]);
    vi.mocked(getCycleConfidentialityState).mockResolvedValue({ status: "unsigned" } as never);
    expect(await find(MEMBER)).toEqual([]);
  });

  it("finds no applicants for an API key", async () => {
    mockPrisma.cycleReviewer.findMany.mockResolvedValue([{ applicationCycleId: "c1", domainId: "design" }]);
    expect(await runWithoutElevatedRoles(() => find(MEMBER))).toEqual([]);
  });

  const nameWhere = () =>
    mockPrisma.domainApplication.findMany.mock.calls[0][0].where.application.user;

  it.each(["ada l", "Ada Lovelace", "lovelace ada"])(
    "finds an applicant when %j spans first and last name",
    async (q) => {
      const results = await runCategorySearch({ userId: "u1", roles: CORE, q, category: "application", skip: 0, limit: 5 });

      expect(results.map((r) => r.title)).toEqual(["Ada Lovelace"]);
      const words = q.toLowerCase().split(" ");
      expect(nameWhere().AND).toHaveLength(words.length);
      words.forEach((word, i) => {
        expect(nameWhere().AND[i].OR).toEqual([
          { firstName: { contains: word, mode: "insensitive" } },
          { lastName: { contains: word, mode: "insensitive" } },
        ]);
      });
    },
  );

  it("drops an applicant when a word matches neither name", async () => {
    const results = await runCategorySearch({ userId: "u1", roles: CORE, q: "ada x", category: "application", skip: 0, limit: 5 });

    expect(results).toEqual([]);
  });
});

describe("runCategorySearch", () => {
  it("queries only that category, most recent first with id as tie-breaker, with the larger candidate bound", async () => {
    mockPrisma.user.findMany.mockResolvedValue(people(3));

    await runCategorySearch({ userId: "u1", roles: MEMBER, q: "ada", category: "person", skip: 0, limit: 5 });

    expect(mockPrisma.user.findMany.mock.calls[0][0]).toMatchObject({ take: CATEGORY_RAW_TAKE, orderBy: UPDATED });
    expect(mockPrisma.project.findMany).not.toHaveBeenCalled();
    expect(mockPrisma.task.findMany).not.toHaveBeenCalled();
  });

  it("returns the window plus one extra row so the caller can tell there is more", async () => {
    mockPrisma.user.findMany.mockResolvedValue(people(7));

    const first = await runCategorySearch({ userId: "u1", roles: MEMBER, q: "ada", category: "person", skip: 0, limit: 5 });
    expect(first.map((r) => r.title)).toEqual(["Ada A", "Ada B", "Ada C", "Ada D", "Ada E", "Ada F"]);

    const second = await runCategorySearch({ userId: "u1", roles: MEMBER, q: "ada", category: "person", skip: 5, limit: 5 });
    expect(second.map((r) => r.title)).toEqual(["Ada F", "Ada G"]);
  });

  it("passes the request to page access lookups for documents and forms", async () => {
    const request = new Request("http://localhost/api/search?q=atlas");
    mockPrisma.page.findMany.mockResolvedValue([{ id: "d1", title: "Atlas", iconEmoji: null, kind: "FreeForm" }]);
    vi.mocked(getPageAccessBulk).mockResolvedValue(new Map() as never);
    vi.mocked(getPageAccessBulk).mockClear();
    await runCategorySearch({ userId: "u1", roles: MEMBER, q: "atlas", category: "document", skip: 0, limit: 5, request });
    await runCategorySearch({ userId: "u1", roles: MEMBER, q: "atlas", category: "form", skip: 0, limit: 5, request });
    const calls = vi.mocked(getPageAccessBulk).mock.calls;
    expect(calls).toHaveLength(2);
    for (const call of calls) expect(call[2]).toBe(request);
  });

  it("returns an empty window past the end", async () => {
    mockPrisma.user.findMany.mockResolvedValue(people(2));
    expect(await runCategorySearch({ userId: "u1", roles: MEMBER, q: "ada", category: "person", skip: 10, limit: 5 })).toEqual([]);
  });

  it("covers both document sources and keeps titles first across pages", async () => {
    mockPrisma.page.findMany.mockResolvedValue([{ id: "d1", title: "Atlas notes", iconEmoji: null, kind: "FreeForm" }]);
    vi.mocked(getPageAccessBulk).mockResolvedValue(new Map([["d1", { canView: true }]]) as never);
    mockPrisma.projectFile.findMany.mockResolvedValue([
      { id: "f1", title: "Atlas plan", currentVersion: { fileName: "plan.pdf" }, project: { name: "Atlas" } },
    ]);

    const rows = await runCategorySearch({ userId: "u1", roles: MEMBER, q: "atlas", category: "document", skip: 0, limit: 5 });

    expect(rows.map((r) => r.id)).toEqual(["d1", "f1"]);
    expect(mockPrisma.projectFile.findMany.mock.calls[0][0]).toMatchObject({ take: CATEGORY_RAW_TAKE, orderBy: UPDATED });
    expect(mockPageContent).toHaveBeenCalledWith("atlas", 18);
  });

  it("does not run a category the caller's roles gate out", async () => {
    const rows = await runCategorySearch({ userId: "u1", roles: MEMBER, q: "ada", category: "partner", skip: 0, limit: 5 });
    expect(rows).toEqual([]);
    expect(mockPrisma.partnerOrg.findMany).not.toHaveBeenCalled();
  });

  it("returns nothing for a non-member", async () => {
    const rows = await runCategorySearch({
      userId: "u1",
      roles: { ...MEMBER, isLabMember: false },
      q: "ada",
      category: "person",
      skip: 0,
      limit: 5,
    });
    expect(rows).toEqual([]);
    expect(mockPrisma.user.findMany).not.toHaveBeenCalled();
  });
});

describe("runSearch — projects", () => {
  it("requires each word in the name or description, excluding Archived", async () => {
    mockPrisma.project.findMany.mockResolvedValue([
      { id: "p1", name: "Atlas", description: "A query engine for lab data" },
    ]);

    const results = await runSearch({ userId: "u1", roles: MEMBER, q: "query" });

    expect(mockPrisma.project.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          status: { not: "Archived" },
          AND: [{ OR: [{ name: like("query") }, { description: like("query") }] }],
        },
      }),
    );
    // Name doesn't contain the query; the description match must still rank.
    expect(results).toContainEqual(
      expect.objectContaining({ type: "project", id: "p1", title: "Atlas", subtitle: "Project", url: "/projects/p1" }),
    );
  });
});

describe("runSearch — tasks", () => {
  it("returns board tasks deep-linked to the task modal on the project board", async () => {
    mockPrisma.task.findMany.mockResolvedValue([
      {
        id: "t1",
        title: "Query builder",
        status: "InProgress",
        projectId: "p1",
        project: { name: "DALI OS" },
      },
    ]);

    const results = await runSearch({ userId: "u1", roles: MEMBER, q: "query" });

    // Tasks of Archived projects are excluded, like project search itself;
    // auto-archived tasks are off the board so they're out here too.
    expect(mockPrisma.task.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          archivedAt: null,
          AND: [
            { project: { status: { not: "Archived" } } },
            { project: { kind: { notIn: ["CoreBoard", "EducationBoard", "AlumniOutreach"] } } },
            { OR: [{ title: like("query") }] },
          ],
        },
      }),
    );
    expect(results).toContainEqual({
      type: "task",
      id: "t1",
      title: "Query builder",
      subtitle: "DALI OS · In progress",
      url: "/projects/p1?side=task:t1",
    });
  });

  it("labels and links an outreach card with the Alumni page's words", async () => {
    mockPrisma.task.findMany.mockResolvedValue([
      { id: "t9", title: "Ada Lovelace · Venue scout", status: "InReview", projectId: "a1", project: { name: "Alumni outreach", kind: "AlumniOutreach" } },
    ]);
    const results = await runSearch({ userId: "u1", roles: { ...MEMBER, isCore: true }, q: "venue" });
    expect(results).toContainEqual(
      expect.objectContaining({ id: "t9", subtitle: "Alumni outreach · Replied", url: "/core/alumni?side=task:t9" }),
    );
  });

  it("leaves Core board tasks in the results for Core members only", async () => {
    mockPrisma.task.findMany.mockResolvedValue([]);
    await runSearch({ userId: "u1", roles: { ...MEMBER, isCore: true }, q: "query" });
    expect(mockPrisma.task.findMany.mock.calls[0]![0].where.AND.slice(0, 2)).toEqual([
      { project: { status: { not: "Archived" } } },
      {},
    ]);
  });
});

describe("runSearch — project files", () => {
  it("matches title or current version filename, excluding archived files", async () => {
    mockPrisma.projectFile.findMany.mockResolvedValue([
      {
        id: "f1",
        title: "Pitch deck",
        currentVersion: { fileName: "query-pitch-final.pdf" },
        project: { name: "Atlas" },
      },
    ]);

    const results = await runSearch({ userId: "u1", roles: MEMBER, q: "query" });

    expect(mockPrisma.projectFile.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          archivedAt: null,
          AND: [{ OR: [{ title: like("query") }, { currentVersion: { fileName: like("query") } }] }],
        },
      }),
    );
    // Title doesn't match — the filename field must carry the ranking.
    expect(results).toContainEqual(
      expect.objectContaining({
        type: "document",
        id: "f1",
        title: "Pitch deck",
        subtitle: "Atlas",
        url: "/documents/file/f1",
        fileCategory: "pdf",
      }),
    );
  });

  it("drops files the viewer can't open and checks access as the searcher", async () => {
    mockPrisma.projectFile.findMany.mockResolvedValue([
      { id: "mine", title: "Query mine", currentVersion: null, project: null },
      { id: "theirs", title: "Query theirs", currentVersion: null, project: null },
    ]);
    vi.mocked(filterViewableFiles).mockImplementation(async (_u, files) =>
      files.filter((f) => f.id === "mine"),
    );

    const results = await runSearch({ userId: "u1", roles: MEMBER, q: "query" });

    expect(filterViewableFiles).toHaveBeenCalledWith("u1", expect.any(Array), undefined);
    expect(results.filter((r) => r.type === "document").map((r) => r.id)).toEqual(["mine"]);
    expect(mockPrisma.projectFile.findMany.mock.calls[0][0].select).toMatchObject({
      linkAccess: true,
      folderPageId: true,
    });
  });

  it.each([
    ["roster.xlsx", "office"],
    ["headshot.png", "image"],
    ["demo.mp4", "video"],
    ["bundle.zip", "archive"],
    ["mystery.bin", "other"],
  ])("classifies %s as %s from the uploaded filename", async (fileName, category) => {
    mockPrisma.projectFile.findMany.mockResolvedValue([
      { id: "f1", title: "Query file", currentVersion: { fileName }, project: { name: "Atlas" } },
    ]);

    const [file] = (await runSearch({ userId: "u1", roles: MEMBER, q: "query" })).filter(
      (r) => r.type === "document",
    );

    expect(file.fileCategory).toBe(category);
  });

  it("falls back to the title for a file with no current version", async () => {
    mockPrisma.projectFile.findMany.mockResolvedValue([
      { id: "f1", title: "query-notes.pdf", currentVersion: null, project: null },
    ]);

    const [file] = (await runSearch({ userId: "u1", roles: MEMBER, q: "query" })).filter(
      (r) => r.type === "document",
    );

    expect(file.fileCategory).toBe("pdf");
  });
});


describe("runSearch — documents", () => {
  const hit = (id: string, title: string, snippet = "…matched sentence…", kind = "FreeForm") => ({
    pageId: id,
    title,
    iconEmoji: null,
    kind,
    snippet,
    fuzzy: false,
  });

  // Title pass and the content-hit access lookup share prisma.page.findMany;
  // the lookup is the only call filtering by id.
  const stubPages = (titleRows: Array<{ id: string; title: string; iconEmoji: string | null; kind?: string }>) =>
    mockPrisma.page.findMany.mockImplementation(async (args: any) =>
      args.where.id?.in ? args.where.id.in.map((id: string) => ({ id })) : titleRows,
    );
  const allow = (viewable: string[] | "all") =>
    vi.mocked(getPageAccessBulk).mockImplementation(
      async (_u, pages) =>
        new Map(
          pages.map((p) => [
            p.id,
            { canView: viewable === "all" || viewable.includes(p.id), canEdit: false, canComment: false },
          ]),
        ),
    );
  const docsOf = async (userId = "u1") =>
    (await runSearch({ userId, roles: MEMBER, q: "query" })).filter((r) => r.type === "document");

  beforeEach(() => {
    stubPages([]);
    allow("all");
  });

  it("surfaces a page whose body matches even though its title does not", async () => {
    stubPages([]);
    mockPageContent.mockResolvedValue([hit("pg1", "Week 3 notes", "the query engine rollout")]);

    const results = await runSearch({ userId: "u1", roles: MEMBER, q: "query" });

    expect(results).toContainEqual(
      expect.objectContaining({
        type: "document",
        id: "pg1",
        title: "Week 3 notes",
        subtitle: "the query engine rollout",
        url: "/documents/pg1",
        iconEmoji: null,
      }),
    );
  });

  it("ranks title matches above body matches", async () => {
    stubPages([
      { id: "pg-title", title: "Query runbook", iconEmoji: null },
    ]);
    mockPageContent.mockResolvedValue([hit("pg-body", "Unrelated title")]);

    const results = await runSearch({ userId: "u1", roles: MEMBER, q: "query" });
    const docs = results.filter((r) => r.type === "document");

    expect(docs.map((d) => d.id)).toEqual(["pg-title", "pg-body"]);
  });

  it("does not list a page twice when its title and body both match", async () => {
    stubPages([
      { id: "pg1", title: "Query runbook", iconEmoji: null },
    ]);
    mockPageContent.mockResolvedValue([hit("pg1", "Query runbook")]);

    const docs = (await runSearch({ userId: "u1", roles: MEMBER, q: "query" })).filter(
      (r) => r.type === "document",
    );

    expect(docs).toHaveLength(1);
    // The title match wins, so the subtitle stays the plain type label.
    expect(docs[0].subtitle).toBe("Document");
  });

  it("caps the category even when both sources are full", async () => {
    stubPages(
      Array.from({ length: 5 }, (_, i) => ({ id: `t${i}`, title: `Query ${i}`, iconEmoji: null })),
    );
    mockPageContent.mockResolvedValue(
      Array.from({ length: 5 }, (_, i) => hit(`b${i}`, `Body ${i}`)),
    );

    const docs = (await runSearch({ userId: "u1", roles: MEMBER, q: "query" })).filter(
      (r) => r.type === "document",
    );

    expect(docs).toHaveLength(5);
    expect(docs.every((d) => d.id.startsWith("t"))).toBe(true);
  });

  it("falls back to the type label when a hit has no snippet", async () => {
    stubPages([]);
    mockPageContent.mockResolvedValue([hit("pg1", "Notes", "")]);

    const docs = (await runSearch({ userId: "u1", roles: MEMBER, q: "query" })).filter(
      (r) => r.type === "document",
    );

    expect(docs[0].subtitle).toBe("Document");
  });

  it("drops a member's personal note the viewer cannot open and keeps a viewable page", async () => {
    stubPages([
      { id: "note-private", title: "Query journal", iconEmoji: null },
      { id: "pg-open", title: "Query runbook", iconEmoji: null },
    ]);
    allow(["pg-open"]);

    expect((await docsOf()).map((d) => d.id)).toEqual(["pg-open"]);
  });

  it("hides a Core-folder doc from a non-Core viewer but keeps it for a Core viewer", async () => {
    stubPages([{ id: "core-doc", title: "Query budget", iconEmoji: null }]);
    vi.mocked(getPageAccessBulk).mockImplementation(
      async (userId, pages) =>
        new Map(pages.map((p) => [p.id, { canView: userId === "core-user", canEdit: false, canComment: false }])),
    );

    expect(await docsOf("plain-user")).toEqual([]);
    expect((await docsOf("core-user")).map((d) => d.id)).toEqual(["core-doc"]);
  });

  it("drops a body hit on a non-viewable page and keeps the snippet on a viewable one", async () => {
    mockPageContent.mockResolvedValue([hit("secret", "Private", "secret text"), hit("open", "Open", "open text")]);
    allow(["open"]);

    const docs = await docsOf();

    expect(docs).toEqual([expect.objectContaining({ id: "open", subtitle: "open text" })]);
  });

  it("selects the access fields and over-fetches the title query", async () => {
    await docsOf();

    const titleCall = mockPrisma.page.findMany.mock.calls
      .map((c) => c[0])
      .find((args) => args.where.kind?.not === "Form");
    expect(titleCall.select).toEqual({
      id: true,
      accessMarker: true,
      title: true,
      iconEmoji: true,
      kind: true,
      updatedAt: true,
    });
    expect(titleCall.take).toBe(120);
  });

  it("asks the content pass for 3x the cap, then caps the merged list with titles first", async () => {
    stubPages(Array.from({ length: 2 }, (_, i) => ({ id: `t${i}`, title: `Query ${i}`, iconEmoji: null })));
    mockPageContent.mockResolvedValue(Array.from({ length: 15 }, (_, i) => hit(`b${i}`, `Body ${i}`)));

    const docs = await docsOf();

    expect(mockPageContent).toHaveBeenCalledWith("query", 15);
    expect(docs.map((d) => d.id)).toEqual(["t0", "t1", "b0", "b1", "b2"]);
  });

  it.each(["Folder", "Whiteboard", "Notebook"])(
    "labels a %s title match by its kind instead of as a document",
    async (kind) => {
      stubPages([{ id: "pg1", title: "Query", iconEmoji: null, kind }]);

      const [doc] = await docsOf();

      expect(doc).toMatchObject({ id: "pg1", pageKind: kind, subtitle: kind });
    },
  );

  it.each(["FreeForm", "Structured"])("leaves a %s page as a plain document", async (kind) => {
    stubPages([{ id: "pg1", title: "Query", iconEmoji: null, kind }]);

    const [doc] = await docsOf();

    expect(doc.subtitle).toBe("Document");
    expect(doc).not.toHaveProperty("pageKind");
  });

  it("keeps a folder's custom emoji alongside its kind", async () => {
    stubPages([{ id: "pg1", title: "Query", iconEmoji: "📁", kind: "Folder" }]);

    const [doc] = await docsOf();

    expect(doc).toMatchObject({ iconEmoji: "📁", pageKind: "Folder" });
  });

  it("carries the kind on a body hit and labels it by kind when there is no snippet", async () => {
    mockPageContent.mockResolvedValue([
      hit("nb", "Standups", "", "Notebook"),
      hit("wb", "Sketch", "the query flow", "Whiteboard"),
    ]);

    const docs = await docsOf();

    expect(docs).toEqual([
      expect.objectContaining({ id: "nb", pageKind: "Notebook", subtitle: "Notebook" }),
      expect.objectContaining({ id: "wb", pageKind: "Whiteboard", subtitle: "the query flow" }),
    ]);
  });

  it("skips the content access lookup when the body pass finds nothing", async () => {
    await docsOf();

    expect(
      mockPrisma.page.findMany.mock.calls.some((c) => c[0].where.id?.in),
    ).toBe(false);
  });
});

describe("runSearch — non-members", () => {
  it("does not run for a non-member session", async () => {
    const results = await runSearch({
      userId: "u1",
      roles: { ...MEMBER, isLabMember: false },
      q: "calendar",
    });
    expect(results).toEqual([]);
  });
});

describe("runSearch — partner orgs and contacts", () => {
  it("does not query partner tables for a non-Core member", async () => {
    await runSearch({ userId: "u1", roles: MEMBER, q: "atlas" });

    expect(mockPrisma.partnerOrg.findMany).not.toHaveBeenCalled();
    expect(mockPrisma.partnerContact.findMany).not.toHaveBeenCalled();
  });

  it("surfaces matching orgs and contacts to a Core viewer, deep-linked to the org/contact pages", async () => {
    mockPrisma.partnerOrg.findMany.mockResolvedValue([{ id: "org1", name: "Atlas Robotics" }]);
    mockPrisma.partnerContact.findMany.mockResolvedValue([
      { id: "ct1", name: "Atlas Jones", email: "atlas@example.com" },
    ]);

    const results = await runSearch({ userId: "u1", roles: { ...MEMBER, isCore: true }, q: "atlas" });

    expect(results).toContainEqual({
      type: "partner",
      id: "org1",
      title: "Atlas Robotics",
      subtitle: "Partner",
      url: "/core/partners/orgs/org1",
    });
    expect(results).toContainEqual({
      type: "partnerContact",
      id: "ct1",
      title: "Atlas Jones",
      subtitle: "atlas@example.com",
      url: "/core/partners/contacts/ct1",
    });
  });
});

describe("runSearch — help articles", () => {
  const rooms = parseHelpArticle("rooms", "---\ntitle: Booking rooms\nsummary: Find a room.\nkeywords: [reserve]\n---\nBody");
  const help = async (q: string, roles = MEMBER) =>
    (await runSearch({ userId: "u1", roles, q })).filter((r) => r.type === "helpArticle");

  beforeEach(() => vi.mocked(visibleHelpArticles).mockResolvedValue([rooms]));

  it("finds an article the viewer can see, by title or keyword", async () => {
    const result = expect.objectContaining({
      type: "helpArticle",
      id: "rooms",
      title: "Booking rooms",
      subtitle: "Help",
      url: "/help/articles/rooms",
    });
    expect(await help("booking")).toContainEqual(result);
    expect(await help("reserve")).toContainEqual(result);
    expect(vi.mocked(visibleHelpArticles)).toHaveBeenCalledWith({ userId: "u1", roles: MEMBER, request: undefined });
  });

  it("leaves out articles the viewer can't see", async () => {
    vi.mocked(visibleHelpArticles).mockResolvedValue([]);
    expect(await help("booking")).toEqual([]);
  });

  it("matches headings and body text below title and keyword matches, with a body snippet", async () => {
    const guide = parseHelpArticle(
      "guide",
      "---\ntitle: Moving around\nsummary: Getting about.\n---\n## Pinned tabs\n\nHold the zebra key to pin a tab.",
    );
    vi.mocked(visibleHelpArticles).mockResolvedValue([guide, rooms]);
    expect((await help("pinned")).map((r) => r.id)).toEqual(["guide"]);
    const body = await help("zebra");
    expect(body).toEqual([expect.objectContaining({ id: "guide", snippet: expect.stringContaining("zebra key") })]);
    const both = parseHelpArticle("tail", "---\ntitle: Tail\nsummary: s\n---\nreserve a room here");
    vi.mocked(visibleHelpArticles).mockResolvedValue([both, rooms]);
    expect((await help("reserve")).map((r) => r.id)).toEqual(["rooms", "tail"]);
  });

  it("builds article urls under /help/articles", () => {
    expect(buildUrl.helpArticle("rooms")).toBe("/help/articles/rooms");
  });
});

describe("runSearch — developer docs", () => {
  const dev = async (q: string, roles = MEMBER) =>
    (await runSearch({ userId: "u1", roles, q })).filter((r) => r.type === "devDoc");

  it("finds developer docs pages by title, description and body for lab members and alumni", async () => {
    expect(await dev("webhooks")).toContainEqual(
      expect.objectContaining({ type: "devDoc", id: "building/webhooks", url: "/docs/building/webhooks", subtitle: "Developer docs" }),
    );
    expect((await dev("Introduction")).map((r) => r.id)).toContain("building/overview");
    expect((await dev("DALI-Signature")).length).toBeGreaterThan(0);
  });

  it("returns nothing to a viewer without developer access", async () => {
    expect(await dev("webhooks", { ...MEMBER, isLabMember: false, isCore: true })).toEqual([]);
  });
});

describe("runSearch — forms", () => {
  const viewable = (ids: string[]) =>
    vi.mocked(getPageAccessBulk).mockImplementation(
      async (_u, pages) =>
        new Map(pages.map((p) => [p.id, { canView: ids.includes(p.id), canEdit: false, canComment: false }])),
    );

  it("returns the Form pages the viewer can view, without canViewForms", async () => {
    mockPrisma.page.findMany.mockImplementation(async (args: any) =>
      args.where.kind === "Form"
        ? [
            { id: "seen", title: "Intake form", iconEmoji: null },
            { id: "hidden", title: "Intake secret", iconEmoji: null },
          ]
        : [],
    );
    viewable(["seen"]);
    const results = await runSearch({ userId: "u1", roles: MEMBER, q: "intake" });
    expect(results.filter((r) => r.type === "form")).toEqual([
      expect.objectContaining({ id: "seen", title: "Intake form", subtitle: "Form" }),
    ]);
    expect(mockPrisma.form.findMany).not.toHaveBeenCalled();
  });

  it("queries live Form pages by title only", async () => {
    await runSearch({ userId: "u1", roles: MEMBER, q: "intake" });
    const formQuery = mockPrisma.page.findMany.mock.calls.map((c) => c[0]).find((a: any) => a.where.kind === "Form");
    expect(formQuery.where).toEqual({ kind: "Form", archivedAt: null, AND: [{ OR: [{ title: like("intake") }] }] });
  });

  it("keeps Form pages out of the page-title search so a form is not listed twice or leaked", async () => {
    await runSearch({ userId: "u1", roles: MEMBER, q: "query" });
    expect(mockPrisma.page.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { archivedAt: null, kind: { not: "Form" }, AND: [{ OR: [{ title: like("query") }] }] },
      }),
    );
  });
});

describe("Resources categories", () => {
  const hubResult = { type: "resources" as const, id: "h1", title: "Design", url: "/resources/h1" };

  beforeEach(() => {
    vi.mocked(searchResourcesPages).mockResolvedValue([hubResult]);
  });

  it("joins the default search with the caller and query handed through", async () => {
    const results = await runSearch({ userId: "u1", roles: MEMBER, q: " design " });
    expect(results).toEqual(expect.arrayContaining([hubResult]));
    expect(vi.mocked(searchResourcesPages).mock.calls[0][0]).toMatchObject({ userId: "u1" });
    expect(vi.mocked(searchResourcesPages).mock.calls[0][1]).toBe("design");
  });

  it("pages a single category", async () => {
    const { results } = (await runSearchWithOverflow({ userId: "u1", roles: MEMBER, q: "design" })) as { results: unknown[] };
    expect(results).toEqual(expect.arrayContaining([hubResult]));
    expect(await runCategorySearch({ userId: "u1", roles: MEMBER, q: "design", category: "resources", skip: 0, limit: 5 })).toEqual([hubResult]);
    expect(vi.mocked(searchResourcesPages).mock.calls.length).toBe(2);
  });

  it("returns nothing for a non-member session", async () => {
    const results = await runSearch({ userId: "u1", roles: { ...MEMBER, isLabMember: false }, q: "design" });
    expect(results).toEqual([]);
    expect(searchResourcesPages).not.toHaveBeenCalled();
  });
});

describe("multi-word matching", () => {
  const CORE: UserRoles = { ...MEMBER, isCore: true, canViewForms: true, canViewStaffing: true };
  const wordsOf = (where: { AND: { OR: unknown[] }[] }) => where.AND.length;

  it("matches a task title whose words are separated by punctuation", async () => {
    mockPrisma.task.findMany.mockResolvedValue([
      { id: "t1", title: "Design + Staff 26F", status: "Todo", projectId: "p1", project: { name: "Ops", kind: "Project" } },
      { id: "t2", title: "Budget", status: "Todo", projectId: "p1", project: { name: "Ops", kind: "Project" } },
    ]);

    const results = await runSearch({ userId: "u1", roles: MEMBER, q: "staff design" });

    expect(results.filter((r) => r.type === "task").map((r) => r.title)).toEqual(["Design + Staff 26F"]);
    expect(mockPrisma.task.findMany.mock.calls[0][0].where.AND.slice(2)).toEqual(
      allWords("staff design", (l) => [{ title: l }]),
    );
  });

  it.each(["ui/ux", "ui ux", "UI / UX"])("finds a UI/UX title for %j", async (q) => {
    mockPrisma.task.findMany.mockResolvedValue([
      { id: "t1", title: "UI/UX Lead / Staff Meetings", status: "Todo", projectId: "p1", project: { name: "Ops", kind: "Project" } },
    ]);

    const results = await runSearch({ userId: "u1", roles: MEMBER, q });

    expect(results.filter((r) => r.type === "task")).toHaveLength(1);
    expect(mockPrisma.task.findMany.mock.calls[0][0].where.AND.slice(2)).toEqual(
      allWords("ui ux", (l) => [{ title: l }]),
    );
  });

  it("applies the per-word AND to every category's name or title filter", async () => {
    mockPrisma.partnerContact.findMany.mockResolvedValue([]);
    await runSearch({ userId: "u1", roles: CORE, q: "ui/ux design" });

    const w = (l: ReturnType<typeof like>) => l;
    const expectWords = (model: string, fields: (l: ReturnType<typeof like>) => unknown[], pick = (a: any) => a.where.AND) =>
      expect(pick(mockPrisma[model].findMany.mock.calls[0][0])).toEqual(allWords("ui/ux design", fields));
    void w;

    expectWords("project", (l) => [{ name: l }, { description: l }]);
    expectWords("projectFile", (l) => [{ title: l }, { currentVersion: { fileName: l } }]);
    expectWords("educationOffering", (l) => [{ title: l }]);
    expectWords("partnerOrg", (l) => [{ name: l }]);
    expectWords("partnerContact", (l) => [{ name: l }, { email: l }]);
    expectWords("groupDefinition", (l) => [{ name: l }]);
    expectWords("rubric", (l) => [{ name: l }]);
    expectWords("signingDocument", (l) => [{ name: l }]);
    expectWords("applicationCycle", (l) => [{ name: l }]);
    expectWords("partnerApplication", (l) => [{ title: l }]);
    expect(wordsOf(mockPrisma.project.findMany.mock.calls[0][0].where)).toBe(3);
  });

  it("filters document titles and form titles by every word", async () => {
    vi.mocked(getPageAccessBulk).mockResolvedValue(new Map() as never);
    await runSearch({ userId: "u1", roles: MEMBER, q: "ui ux challenge" });

    const calls = mockPrisma.page.findMany.mock.calls.map((c) => c[0]);
    const docs = calls.find((a) => a.where.kind?.not === "Form");
    const forms = calls.find((a) => a.where.kind === "Form");
    const expected = allWords("ui ux challenge", (l) => [{ title: l }]);
    expect(docs.where.AND).toEqual(expected);
    expect(forms.where.AND).toEqual(expected);
  });

  it("finds a form titled with the words in a different order and punctuation", async () => {
    mockPrisma.page.findMany.mockImplementation(async (args: any) =>
      args.where.kind === "Form" ? [{ id: "f1", title: "Fullstack UI/UX Design challenge", iconEmoji: null }] : [],
    );
    vi.mocked(getPageAccessBulk).mockImplementation(
      async (_u, pages) => new Map(pages.map((p) => [p.id, { canView: true, canEdit: false, canComment: false }])),
    );

    const results = await runSearch({ userId: "u1", roles: MEMBER, q: "ui/ux design" });

    expect(results.filter((r) => r.type === "form").map((r) => r.id)).toEqual(["f1"]);
  });

  it("finds a group whose name has the words around punctuation", async () => {
    mockPrisma.groupDefinition.findMany.mockResolvedValue([{ id: "g1", name: "Domain UI/UX Design" }]);

    const results = await runSearch({ userId: "u1", roles: CORE, q: "ui ux" });

    expect(results.filter((r) => r.type === "group").map((r) => r.title)).toEqual(["Domain UI/UX Design"]);
  });

  it("drops a candidate that is missing one of the words", async () => {
    mockPrisma.task.findMany.mockResolvedValue([
      { id: "t1", title: "UI polish", status: "Todo", projectId: "p1", project: { name: "Ops", kind: "Project" } },
    ]);
    const results = await runSearch({ userId: "u1", roles: MEMBER, q: "ui ux" });
    expect(results.filter((r) => r.type === "task")).toEqual([]);
  });
});

describe("people search by email", () => {
  const ada = { ...people(1)[0], lastName: "Lovelace", daliEmail: "ada@example.edu" };

  it.each(["ada@example.edu", "ada@"])("keeps %j as one word so the email still matches", async (q) => {
    mockPrisma.user.findMany.mockResolvedValue([ada]);

    const results = await runSearch({ userId: "u1", roles: MEMBER, q });

    const where = mockPrisma.user.findMany.mock.calls[0][0].where;
    expect(where.AND).toHaveLength(1);
    expect(where.AND[0].OR).toContainEqual({ daliEmail: { contains: q, mode: "insensitive" } });
    expect(results.filter((r) => r.type === "person").map((r) => r.id)).toEqual(["u0"]);
  });
});

describe("ranking inputs", () => {
  it("ranks a project named for the query above one that only mentions it in the description", async () => {
    mockPrisma.project.findMany.mockResolvedValue([
      { id: "d", name: "Atlas", description: "design tooling", createdAt: new Date(9) },
      { id: "n", name: "Design Lab", description: null, createdAt: new Date(1) },
    ]);

    const projects = (await runSearch({ userId: "u1", roles: MEMBER, q: "design" })).filter((r) => r.type === "project");

    expect(projects.map((r) => r.id)).toEqual(["n", "d"]);
  });

  it("puts the more recently updated of two equal titles first", async () => {
    mockPrisma.task.findMany.mockResolvedValue([
      { id: "old", title: "Standup", status: "Todo", projectId: "p", project: { name: "Ops", kind: "Project" }, activityAt: new Date(1) },
      { id: "new", title: "Standup", status: "Todo", projectId: "p", project: { name: "Ops", kind: "Project" }, activityAt: new Date(2) },
    ]);
    const tasks = (await runSearch({ userId: "u1", roles: MEMBER, q: "standup" })).filter((r) => r.type === "task");
    expect(tasks.map((r) => r.id)).toEqual(["new", "old"]);
  });

  it("breaks person ties by profile recency", async () => {
    mockPrisma.user.findMany.mockResolvedValue([
      { ...people(1)[0], id: "old", firstName: "Ada", lastName: "Lovelace", updatedAt: new Date(1) },
      { ...people(1)[0], id: "new", firstName: "Ada", lastName: "Lovelace", updatedAt: new Date(2) },
    ]);
    const found = (await runSearch({ userId: "u1", roles: MEMBER, q: "ada" })).filter((r) => r.type === "person");
    expect(found.map((r) => r.id)).toEqual(["new", "old"]);
  });

  it("ranks a help article by title above one that only matches its summary", async () => {
    vi.mocked(visibleHelpArticles).mockResolvedValue([
      parseHelpArticle("a", "---\ntitle: Alpha\nsummary: Booking things.\nkeywords: []\n---\nBody"),
      parseHelpArticle("b", "---\ntitle: Zeta booking\nsummary: Other.\nkeywords: []\n---\nBody"),
    ]);
    const help = (await runSearch({ userId: "u1", roles: MEMBER, q: "booking" })).filter((r) => r.type === "helpArticle");
    expect(help.map((r) => r.id).slice(0, 2)).toEqual(["b", "a"]);
  });
});

describe("candidate fetch", () => {
  it("orders every category by recency with id as tie-breaker", async () => {
    const CORE: UserRoles = { ...MEMBER, isCore: true, canViewForms: true, canViewStaffing: true };
    vi.mocked(getPageAccessBulk).mockResolvedValue(new Map() as never);
    await runSearch({ userId: "u1", roles: CORE, q: "atlas" });

    for (const model of ["user", "projectFile", "rubric", "signingDocument", "applicationCycle", "partnerApplication"]) {
      expect(mockPrisma[model].findMany.mock.calls[0][0].orderBy, model).toEqual(UPDATED);
    }
    for (const model of ["project", "educationOffering", "partnerOrg", "partnerContact", "groupDefinition"]) {
      expect(mockPrisma[model].findMany.mock.calls[0][0].orderBy, model).toEqual(CREATED);
    }
    expect(mockPrisma.task.findMany.mock.calls[0][0].orderBy).toEqual([{ activityAt: "desc" }, { id: "asc" }]);
    for (const call of mockPrisma.page.findMany.mock.calls) {
      if (call[0].where.AND) expect(call[0].orderBy).toEqual(UPDATED);
    }
  });

  it("adds a small title-prefix fetch for projects, tasks, document titles, forms and groups", async () => {
    const CORE: UserRoles = { ...MEMBER, canViewForms: true };
    vi.mocked(getPageAccessBulk).mockResolvedValue(new Map() as never);
    await runSearch({ userId: "u1", roles: CORE, q: "atlas" });

    const prefixCalls = (model: string) =>
      mockPrisma[model].findMany.mock.calls.map((c) => c[0]).filter((a) => JSON.stringify(a.where).includes("startsWith"));
    expect(mockPrisma.project.findMany).toHaveBeenCalledTimes(2);
    expect(prefixCalls("project")[0]).toMatchObject({ where: { name: prefix("atlas") }, take: 10, orderBy: CREATED });
    expect(prefixCalls("task")[0].where.AND.at(-1)).toEqual({ title: prefix("atlas") });
    expect(prefixCalls("task")[0].take).toBe(10);
    expect(prefixCalls("groupDefinition")[0].where.AND).toEqual([{ name: prefix("atlas") }]);
    const pagePrefix = prefixCalls("page").map((a) => a.where.kind?.not === "Form" ? "doc" : "form");
    expect(pagePrefix.sort()).toEqual(["doc", "form"]);
  });

  it("does not add a prefix fetch for categories without a large title space", async () => {
    await runSearch({ userId: "u1", roles: { ...MEMBER, isCore: true }, q: "atlas" });
    expect(mockPrisma.partnerOrg.findMany).toHaveBeenCalledTimes(1);
    expect(mockPrisma.educationOffering.findMany).toHaveBeenCalledTimes(1);
  });

  it("keeps a prefix match the general window missed and lists it once", async () => {
    mockPrisma.project.findMany.mockImplementation(async (args: any) =>
      JSON.stringify(args.where).includes("startsWith")
        ? [
            { id: "exact", name: "Atlas", description: null },
            { id: "dup", name: "Atlas two", description: null },
          ]
        : [
            { id: "dup", name: "Atlas two", description: null },
            { id: "desc", name: "Other", description: "uses atlas" },
          ],
    );

    const projects = (await runSearch({ userId: "u1", roles: MEMBER, q: "atlas" })).filter((r) => r.type === "project");

    expect(projects.map((r) => r.id)).toEqual(["exact", "dup", "desc"]);
  });

  it("ranks prefix-fetched title pages with the same access check", async () => {
    mockPrisma.page.findMany.mockImplementation(async (args: any) =>
      JSON.stringify(args.where).includes("startsWith") && args.where.kind?.not === "Form"
        ? [{ id: "hidden", title: "Atlas secret", iconEmoji: null, kind: "FreeForm" }]
        : [],
    );
    vi.mocked(getPageAccessBulk).mockImplementation(async (_u, pages) =>
      new Map(pages.map((p) => [p.id, { canView: false, canEdit: false, canComment: false }])),
    );
    const docs = (await runSearch({ userId: "u1", roles: MEMBER, q: "atlas" })).filter((r) => r.type === "document");
    expect(docs).toEqual([]);
  });
});
