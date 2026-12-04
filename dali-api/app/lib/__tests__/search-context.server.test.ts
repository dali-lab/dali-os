import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/hiring/lib/confidentiality", () => ({
  getCycleConfidentialityState: vi.fn().mockResolvedValue({ status: "none" }),
}));
vi.mock("~/lib/doc-search.server", () => ({ searchPageContent: vi.fn() }));
vi.mock("~/help/library.server", () => ({ visibleHelpArticles: vi.fn().mockResolvedValue([]) }));
vi.mock("~/resources/lib/resources-search.server", () => ({ searchResourcesPages: vi.fn().mockResolvedValue([]) }));
vi.mock("~/lib/fileAccess.server", () => ({ filterViewableFiles: vi.fn() }));
vi.mock("~/lib/groups.server", () => ({ resolveDynamicQueries: vi.fn() }));
vi.mock("~/lib/pageAccess.server", () => ({
  PAGE_ACCESS_SELECT: { id: true },
  getPageAccessBulk: vi.fn(),
}));

import { prisma } from "~/lib/db.server";
import { searchPageContent } from "~/lib/doc-search.server";
import { getPageAccessBulk } from "~/lib/pageAccess.server";
import { filterViewableFiles } from "~/lib/fileAccess.server";
import { visibleHelpArticles } from "~/help/library.server";
import { parseHelpArticle } from "~/help/article-format";
import { resolveDynamicQueries } from "~/lib/groups.server";
import { runSearch } from "~/lib/search.server";
import type { UserRoles } from "~/lib/roles";

const db = prisma as unknown as Record<string, Record<string, ReturnType<typeof vi.fn>>>;

const MEMBER: UserRoles = {
  isLabMemberOrAlum: true,
  isLabMember: true,
  isCore: false,
  isAdmin: false,
  isDomainLead: false,
  isInstructor: false,
  isInterviewer: false,
  isAlumni: false,
  isStaff: false,
  canViewForms: true,
  canViewStaffing: false,
};

const search = async (q: string, type: string) =>
  (await runSearch({ userId: "u1", roles: MEMBER, q })).filter((r) => r.type === type);

const WHEN = new Date("2026-11-01T12:00:00.000Z");

beforeEach(() => {
  vi.clearAllMocks();
  db.user.findMany.mockResolvedValue([]);
  db.cycleReviewer.findMany.mockResolvedValue([]);
  db.project.findMany.mockResolvedValue([]);
  db.task.findMany.mockResolvedValue([]);
  db.projectFile.findMany.mockResolvedValue([]);
  db.pageDoc.findMany.mockResolvedValue([]);
  db.page.findMany.mockResolvedValue([]);
  db.projectTerm.findMany.mockResolvedValue([]);
  db.formSubmission.groupBy.mockResolvedValue([]);
  db.groupDefinition.findMany.mockResolvedValue([]);
  vi.mocked(searchPageContent).mockResolvedValue([]);
  vi.mocked(resolveDynamicQueries).mockResolvedValue(new Map());
  vi.mocked(filterViewableFiles).mockImplementation(async (_u, files) => files);
  vi.mocked(getPageAccessBulk).mockImplementation(
    async (_u, pages) => new Map(pages.map((p) => [p.id, { canView: true, canEdit: false, canComment: false }])),
  );
});

describe("people", () => {
  it("keeps the email as the subtitle with no context, time or snippet", async () => {
    db.user.findMany.mockResolvedValue([
      { id: "u1", firstName: "Ada", lastName: "Lovelace", daliEmail: "ada@example.edu", dartmouthEmail: null, photoUrl: null, updatedAt: WHEN },
    ]);
    const [person] = await search("ada", "person");
    expect(person.subtitle).toBe("ada@example.edu");
    expect(person.context).toBeUndefined();
    expect(person.changedAt).toBeUndefined();
    expect(person.snippet).toBeUndefined();
  });
});

describe("projects", () => {
  const project = (over = {}) => ({
    id: "p1",
    name: "Atlas",
    description: "A query engine for lab data",
    iconEmoji: null,
    status: "Active",
    createdAt: WHEN,
    ...over,
  });

  it("adds the latest term and status, creation time, and a description quote when only the description matched", async () => {
    db.project.findMany.mockResolvedValue([project()]);
    db.projectTerm.findMany.mockResolvedValue([
      { projectId: "p1", term: { code: "26S", sortKey: 262 } },
      { projectId: "p1", term: { code: "26F", sortKey: 264 } },
    ]);
    const [p] = await search("query", "project");
    expect(p).toMatchObject({
      subtitle: "Project",
      context: "26F · Active",
      changedAt: WHEN.toISOString(),
      snippet: "A query engine for lab data",
    });
  });

  it("has no snippet when the title matched and falls back to status when there is no term", async () => {
    db.project.findMany.mockResolvedValue([project({ status: "Paused" })]);
    const [p] = await search("atlas", "project");
    expect(p.context).toBe("Paused");
    expect(p.snippet).toBeUndefined();
  });

  it("looks terms up once for all ranked projects", async () => {
    db.project.findMany.mockResolvedValue([project(), project({ id: "p2", name: "Atlas B" })]);
    await search("atlas", "project");
    expect(db.projectTerm.findMany).toHaveBeenCalledTimes(1);
    expect(db.projectTerm.findMany.mock.calls[0][0].where).toEqual({ projectId: { in: ["p1", "p2"] } });
  });
});

describe("tasks", () => {
  it("adds the activity time and keeps the subtitle", async () => {
    db.task.findMany.mockResolvedValue([
      { id: "t1", title: "Fix query", status: "Todo", projectId: "p1", activityAt: WHEN, project: { name: "Atlas", kind: "Standard" } },
    ]);
    const [t] = await search("query", "task");
    expect(t.subtitle).toMatch(/^Atlas · /);
    expect(t.changedAt).toBe(WHEN.toISOString());
    expect(t.context).toBeUndefined();
  });
});

describe("documents", () => {
  const stub = (titleRows: object[], parents: object[] = [], projects: object[] = []) => {
    db.page.findMany.mockImplementation(async (args: any) =>
      args.where.id?.in ? parents : args.where.kind === "Form" ? [] : titleRows,
    );
    db.project.findMany.mockResolvedValue(projects);
  };
  const row = (over = {}) => ({
    id: "d1",
    title: "Query plan",
    iconEmoji: null,
    kind: "FreeForm",
    updatedAt: WHEN,
    workspaceType: "Lab",
    workspaceId: null,
    parentPageId: null,
    ...over,
  });

  it("shows the drive with no parent folder", async () => {
    stub([row()]);
    const [d] = await search("query", "document");
    expect(d).toMatchObject({ context: "General", changedAt: WHEN.toISOString(), subtitle: "Document" });
    expect(d.snippet).toBeUndefined();
  });

  it("shows the drive and the immediate parent folder", async () => {
    stub([row({ workspaceType: "Member", parentPageId: "f1" })], [{ id: "f1", title: "Plans", kind: "Folder" }]);
    const [d] = await search("query", "document");
    expect(d.context).toBe("My Drive › Plans");
  });

  it("shows the project name for a project page", async () => {
    stub([row({ workspaceType: "Project", workspaceId: "p1" })], [], [{ id: "p1", name: "Atlas" }]);
    const [d] = await search("query", "document");
    expect(d.context).toBe("Atlas");
  });

  it("shows the notebook title for a notebook entry", async () => {
    stub([row({ parentPageId: "n1" })], [{ id: "n1", title: "Weekly sync", kind: "Notebook" }]);
    const [d] = await search("query", "document");
    expect(d.context).toBe("Weekly sync");
  });

  it("looks parents up once for every survivor", async () => {
    stub(
      [row({ parentPageId: "f1" }), row({ id: "d2", title: "Query two", parentPageId: "f2" })],
      [{ id: "f1", title: "A", kind: "Folder" }, { id: "f2", title: "B", kind: "Folder" }],
    );
    await search("query", "document");
    const parentCalls = db.page.findMany.mock.calls.filter((c) => c[0].where.id?.in);
    expect(parentCalls).toHaveLength(1);
    expect(parentCalls[0][0].where.id.in.sort()).toEqual(["f1", "f2"]);
  });

  it("quotes the body only when the title did not match", async () => {
    db.page.findMany.mockImplementation(async (args: any) =>
      args.where.id?.in ? [row({ id: "d9", title: "Week 3 notes" })] : [],
    );
    vi.mocked(searchPageContent).mockResolvedValue([
      { pageId: "d9", title: "Week 3 notes", iconEmoji: null, kind: "FreeForm", snippet: "the query engine rollout", fuzzy: false },
    ]);
    const [d] = await search("query", "document");
    expect(d.snippet).toBe("the query engine rollout");
    expect(d.changedAt).toBe(WHEN.toISOString());
    expect(d.subtitle).toBe("the query engine rollout");
  });
});

describe("project files", () => {
  it("shows the project name and the file's updated time", async () => {
    db.projectFile.findMany.mockResolvedValue([
      { id: "f1", title: "Query deck", projectId: "p1", workspaceType: null, workspaceId: null, folderPageId: "fo1", updatedAt: WHEN, currentVersion: null, project: { name: "Atlas" } },
    ]);
    const [f] = await search("query", "document");
    expect(f).toMatchObject({ subtitle: "Atlas", context: "Atlas", changedAt: WHEN.toISOString() });
  });

  it("shows the drive and folder for a lab file", async () => {
    db.projectFile.findMany.mockResolvedValue([
      { id: "f1", title: "Query deck", projectId: null, workspaceType: "Lab", workspaceId: null, folderPageId: "fo1", updatedAt: WHEN, currentVersion: null, project: null },
    ]);
    db.page.findMany.mockImplementation(async (args: any) =>
      args.where.id?.in ? [{ id: "fo1", title: "Decks", kind: "Folder" }] : [],
    );
    const [f] = await search("query", "document");
    expect(f.context).toBe("General › Decks");
  });
});

describe("forms", () => {
  const form = { id: "fm1", title: "Query intake", iconEmoji: null, updatedAt: WHEN, workspaceType: "Lab", workspaceId: null, parentPageId: null };
  const stubForm = () =>
    db.page.findMany.mockImplementation(async (args: any) => (args.where.kind === "Form" ? [form] : []));

  it.each([
    [0, "No responses"],
    [1, "1 response"],
    [7, "7 responses"],
  ])("shows %i responses as %s", async (n, label) => {
    stubForm();
    db.formSubmission.groupBy.mockResolvedValue(n ? [{ formId: "fm1", _count: { _all: n } }] : []);
    const [f] = await search("query", "form");
    expect(f).toMatchObject({ subtitle: "Form", context: `General · ${label}`, changedAt: WHEN.toISOString() });
  });

  it("counts responses in one grouped query for the survivor ids", async () => {
    stubForm();
    await search("query", "form");
    expect(db.formSubmission.groupBy).toHaveBeenCalledTimes(1);
    expect(db.formSubmission.groupBy.mock.calls[0][0].where).toEqual({ formId: { in: ["fm1"] } });
  });
});

describe("groups", () => {
  const group = (over = {}) => ({
    id: "g1",
    name: "Query team",
    createdAt: WHEN,
    type: "Static",
    dynamicQuery: null,
    staticMemberIds: ["a", "b"],
    ...over,
  });

  it("counts a static group's members with no time", async () => {
    db.groupDefinition.findMany.mockResolvedValue([group()]);
    const [g] = await search("query", "group");
    expect(g).toMatchObject({ subtitle: "Group", context: "Group · 2 members" });
    expect(g.changedAt).toBeUndefined();
  });

  it("says 1 member in the singular", async () => {
    db.groupDefinition.findMany.mockResolvedValue([group({ staticMemberIds: ["a"] })]);
    expect((await search("query", "group"))[0].context).toBe("Group · 1 member");
  });

  it("resolves dynamic groups in one batch and names the kind", async () => {
    db.groupDefinition.findMany.mockResolvedValue([
      group({ type: "Dynamic", dynamicQuery: "domain:d1", staticMemberIds: [] }),
      group({ id: "g2", name: "Query core", type: "Dynamic", dynamicQuery: "core", staticMemberIds: [] }),
    ]);
    vi.mocked(resolveDynamicQueries).mockResolvedValue(
      new Map([["domain:d1", ["a", "b", "c"]], ["core", ["a"]]]),
    );
    const groups = await search("query", "group");
    expect(resolveDynamicQueries).toHaveBeenCalledTimes(1);
    expect(groups.map((g) => g.context).sort()).toEqual(["Domain · 3 members", "Team · 1 member"]);
  });
});

describe("guides and help", () => {
  it("quotes the guide body only when the title did not match", async () => {
    db.pageDoc.findMany.mockResolvedValue([
      {
        pageKey: "drive.mine",
        title: "My Drive",
        sections: [{ id: "s1", title: "Overview", body: [{ type: "paragraph", content: [{ type: "text", text: "upload a spreadsheet here" }] }], videoKey: null }],
      },
    ]);
    const [byBody] = await search("spreadsheet", "guide");
    expect(byBody.snippet).toContain("spreadsheet");
    const [byTitle] = await search("my drive", "guide");
    expect(byTitle.snippet).toBeUndefined();
  });

  it("quotes the help summary only when the title did not match", async () => {
    vi.mocked(visibleHelpArticles).mockResolvedValue([
      parseHelpArticle("rooms", "---\ntitle: Booking rooms\nsummary: Find a room.\nkeywords: [reserve]\n---\nBody"),
    ]);
    const [byKeyword] = await search("reserve", "helpArticle");
    expect(byKeyword.snippet).toBe("Find a room.");
    const [byTitle] = await search("booking", "helpArticle");
    expect(byTitle.snippet).toBeUndefined();
    expect(byTitle.context).toBeUndefined();
  });
});
