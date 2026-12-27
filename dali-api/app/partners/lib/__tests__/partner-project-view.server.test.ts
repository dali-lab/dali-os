import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("~/lib/db.server", () => ({
  prisma: {
    projectPartner: { findFirst: vi.fn() },
    project: { findUnique: vi.fn() },
    projectAssignment: { findMany: vi.fn() },
    epic: { findMany: vi.fn() },
    task: { findMany: vi.fn() },
    page: { findMany: vi.fn() },
    projectFile: { findMany: vi.fn() },
  },
}));
vi.mock("~/lib/roles", () => ({ currentTerm: vi.fn() }));
vi.mock("~/lib/photo", () => ({ resolvePhotoUrl: vi.fn(async (u: string | null) => (u ? `resolved:${u}` : null)) }));
vi.mock("~/lib/s3.server", () => ({
  getDownloadUrl: vi.fn(async (key: string, opts?: { fileName?: string }) =>
    opts?.fileName ? `save:${key}:${opts.fileName}` : `view:${key}`,
  ),
}));
vi.mock("~/partners/lib/partner-meetings.server", () => ({
  listPartnerProjectMeetings: vi.fn(),
  listPartnerMeetingRequests: vi.fn(),
}));
vi.mock("~/core/lib/milestones.server", () => ({ listShowOnProjectsMilestones: vi.fn(async () => []) }));
vi.mock("~/partners/lib/partner-returns.server", () => ({
  defaultReturnTerm: vi.fn(async () => ({ id: "t27w", code: "27W" })),
  hasOpenReturn: vi.fn(async () => false),
}));
vi.mock("~/partners/lib/partner-survey.server", () => ({ loadSurveyForm: vi.fn(async () => null) }));

vi.mock("~/projects/lib/rollup-status.server", () => ({ loadProjectRollups: vi.fn() }));
vi.mock("~/partners/lib/partner-progress.server", () => ({ loadPartnerProgress: vi.fn() }));

import { prisma } from "~/lib/db.server";
import { loadProjectRollups } from "~/projects/lib/rollup-status.server";
import { loadPartnerProgress } from "~/partners/lib/partner-progress.server";
import { getDownloadUrl } from "~/lib/s3.server";
import { currentTerm } from "~/lib/roles";
import { listPartnerProjectMeetings, listPartnerMeetingRequests } from "~/partners/lib/partner-meetings.server";
import { hasOpenReturn } from "~/partners/lib/partner-returns.server";
import { loadSurveyForm } from "~/partners/lib/partner-survey.server";
import { loadPartnerProjectView, resolvePartnerProjectOrgId } from "../partner-project-view.server";

vi.setSystemTime(new Date("2026-12-25T17:00:00Z"));

const db = prisma as unknown as Record<string, Record<string, ReturnType<typeof vi.fn>>>;

const PROJECT = {
  id: "p1",
  name: "Example Project",
  iconEmoji: null,
  description: "About it",
  status: "Active",
  imageUrl: "img.png",
  deploymentUrl: "https://build.example.com",
  deploymentUrlPartnerVisible: false,
  projectTerms: [
    { termId: "t26s", pi: null, term: { code: "26S", sortKey: 3, startDate: new Date("2026-03-30T00:00:00Z"), endDate: new Date("2026-06-10T00:00:00Z") } },
    { termId: "t26w", pi: null, term: { code: "26W", sortKey: 2, startDate: new Date("2026-01-05T00:00:00Z"), endDate: new Date("2026-03-20T00:00:00Z") } },
  ],
};

function file(over: Record<string, unknown> = {}) {
  return {
    id: "f1",
    title: "Brief",
    folderPageId: null,
    currentVersion: { fileName: "brief-v2.pdf", sizeBytes: 10, s3Key: "uploads/brief", contentType: "application/pdf" },
    ...over,
  };
}

function page(over: Record<string, unknown> = {}) {
  return {
    id: "d1",
    title: "Doc",
    kind: "Doc",
    parentPageId: null,
    partnerVisible: true,
    iconEmoji: null,
    updatedAt: new Date("2026-04-01T00:00:00Z"),
    ...over,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  db.project.findUnique.mockResolvedValue(PROJECT);
  vi.mocked(currentTerm).mockResolvedValue({ id: "t26s", code: "26S" } as never);
  db.projectPartner.findFirst.mockResolvedValue(null);
  db.projectAssignment.findMany.mockResolvedValue([]);
  db.epic.findMany.mockResolvedValue([]);
  vi.mocked(loadProjectRollups).mockResolvedValue({ epics: new Map(), stories: new Map() });
  vi.mocked(loadPartnerProgress).mockResolvedValue(null);
  db.task.findMany.mockResolvedValue([]);
  db.page.findMany.mockResolvedValue([]);
  db.projectFile.findMany.mockResolvedValue([]);
  vi.mocked(listPartnerProjectMeetings).mockResolvedValue({ upcoming: [], past: [] });
  vi.mocked(listPartnerMeetingRequests).mockResolvedValue({ pending: [], declined: [] } as never);
});

describe("resolvePartnerProjectOrgId", () => {
  it("returns null without querying when the account has no orgs", async () => {
    expect(await resolvePartnerProjectOrgId("p1", [])).toBeNull();
    expect(db.projectPartner.findFirst).not.toHaveBeenCalled();
  });

  it("only matches links to the account's own orgs, earliest partnership first", async () => {
    db.projectPartner.findFirst.mockResolvedValue({ partnerOrgId: "org-a" });
    expect(await resolvePartnerProjectOrgId("p1", ["org-a", "org-b"])).toBe("org-a");
    expect(db.projectPartner.findFirst).toHaveBeenCalledWith({
      where: { projectId: "p1", partnerOrgId: { in: ["org-a", "org-b"] } },
      select: { partnerOrgId: true },
      orderBy: { startedAt: "asc" },
    });
  });

  it("returns null when none of the account's orgs is linked to the project", async () => {
    expect(await resolvePartnerProjectOrgId("p1", ["org-z"])).toBeNull();
  });
});

describe("loadPartnerProjectView", () => {
  it("returns null for an unknown project without loading anything else", async () => {
    db.project.findUnique.mockResolvedValue(null);
    expect(await loadPartnerProjectView("nope", "org-a")).toBeNull();
    expect(db.epic.findMany).not.toHaveBeenCalled();
    expect(db.projectFile.findMany).not.toHaveBeenCalled();
  });

  it("reads every collection scoped to this project only", async () => {
    await loadPartnerProjectView("p1", "org-a");
    expect(db.projectPartner.findFirst.mock.calls[0][0].where).toEqual({ projectId: "p1", partnerOrgId: "org-a" });
    expect(db.projectAssignment.findMany.mock.calls[0][0].where).toEqual({ projectId: "p1", termId: "t26s" });
    expect(db.epic.findMany.mock.calls[0][0].where).toEqual({ projectId: "p1", archivedAt: null });
    expect(db.epic.findMany.mock.calls[0][0].select.stories.where).toEqual({ archivedAt: null });
    expect(db.task.findMany.mock.calls[0][0].where).toEqual({ projectId: "p1", archivedAt: null, storyId: { not: null } });
    expect(db.page.findMany.mock.calls[0][0].where).toMatchObject({
      workspaceType: "Project",
      workspaceId: "p1",
      archivedAt: null,
    });
    expect(listPartnerMeetingRequests).toHaveBeenCalledWith({ projectId: "p1" });
  });

  it("only ever asks for partner-visible, unarchived files", async () => {
    await loadPartnerProjectView("p1", "org-a");
    expect(db.projectFile.findMany.mock.calls[0][0].where).toEqual({
      projectId: "p1",
      archivedAt: null,
      partnerVisible: true,
    });
    expect(db.page.findMany.mock.calls[0][0].where.OR).toEqual([{ partnerVisible: true }, { kind: "Folder" }]);
  });

  it("gives the member preview (no org) no partnerSince and skips the partnership lookup", async () => {
    const view = await loadPartnerProjectView("p1", null);
    expect(db.projectPartner.findFirst).not.toHaveBeenCalled();
    expect(view!.partnerSince).toBeNull();
  });

  it("reports the partnership start date for the partner's org", async () => {
    db.projectPartner.findFirst.mockResolvedValue({ startedAt: new Date("2025-09-01T00:00:00Z") });
    const view = await loadPartnerProjectView("p1", "org-a");
    expect(view!.partnerSince).toBe("2025-09-01T00:00:00.000Z");
  });

  it("lists project terms and the timeline terms oldest first with resolved image and current term", async () => {
    const view = await loadPartnerProjectView("p1", "org-a");
    expect(view!.project).toMatchObject({ id: "p1", terms: ["26W", "26S"], imageUrl: "resolved:img.png" });
    expect(view!.timelineTerms.map((t) => t.code)).toEqual(["26W", "26S"]);
    expect(view!.currentTermCode).toBe("26S");
  });

  it("skips the roster query and reports no current term when none is active", async () => {
    vi.mocked(currentTerm).mockResolvedValue(null);
    const view = await loadPartnerProjectView("p1", "org-a");
    expect(db.projectAssignment.findMany).not.toHaveBeenCalled();
    expect(view!.team).toEqual([]);
    expect(view!.currentTermCode).toBeNull();
  });

  it("shows one roster row per person with their domains joined and no levels", async () => {
    const ada = { id: "u1", firstName: "Ada", lastName: "Lovelace", photoUrl: "ada.png" };
    db.projectAssignment.findMany.mockResolvedValue([
      { user: ada, domain: { name: "Engineering" } },
      { user: { id: "u2", firstName: "Grace", lastName: "Hopper", photoUrl: null }, domain: { name: "Design" } },
      { user: ada, domain: { name: "Design" } },
    ]);
    const view = await loadPartnerProjectView("p1", "org-a");
    expect(view!.team).toEqual([
      { name: "Ada Lovelace", domains: ["Design", "Engineering"], photoUrl: "resolved:ada.png" },
      { name: "Grace Hopper", domains: ["Design"], photoUrl: null },
    ]);
  });

  const rollup = (effective: string) => ({ computed: effective, override: null, effective }) as never;

  it("sends a partner only an epic's status, dates, description and story names", async () => {
    db.epic.findMany.mockResolvedValue([
      {
        id: "e1",
        title: "Epic",
        description: "Why",
        startsAt: new Date("2026-04-01T00:00:00Z"),
        endsAt: null,
        stories: [{ id: "s1", title: "Story", notes: "n", startsAt: null, endsAt: null }],
      },
    ]);
    vi.mocked(loadProjectRollups).mockResolvedValue({
      epics: new Map([["e1", rollup("InProgress")]]),
      stories: new Map([["s1", rollup("Todo")]]),
    });
    const view = await loadPartnerProjectView("p1", "org-a");
    expect(view!.epicDetails).toEqual([
      {
        id: "e1",
        title: "Epic",
        description: "Why",
        status: "InProgress",
        startsAt: "2026-04-01T00:00:00.000Z",
        endsAt: null,
        stories: [{ id: "s1", title: "Story", status: "Todo" }],
      },
    ]);
  });

  it("drops cancelled epics, whether pinned or worked out from their tasks", async () => {
    db.epic.findMany.mockResolvedValue([
      { id: "e1", title: "Live", description: null, startsAt: null, endsAt: null, stories: [] },
      { id: "e2", title: "Dropped", description: null, startsAt: null, endsAt: null, stories: [] },
    ]);
    vi.mocked(loadProjectRollups).mockResolvedValue({
      epics: new Map([["e1", rollup("Todo")], ["e2", rollup("Cancelled")]]),
      stories: new Map(),
    });
    const view = await loadPartnerProjectView("p1", "org-a");
    expect(view!.epicDetails.map((e) => e.id)).toEqual(["e1"]);
    expect(view!.timelineEpics.map((e) => e.id)).toEqual(["e1"]);
  });

  it("loads the roadmap progress with no feature flag involved", async () => {
    await loadPartnerProjectView("p1", null, null);
    expect(loadPartnerProgress).toHaveBeenCalledWith("p1", [], expect.objectContaining({ epics: expect.any(Map) }));
  });

  it("places stories by their tasks' dates but never sends tasks to the partner", async () => {
    db.epic.findMany.mockResolvedValue([
      {
        id: "e1",
        title: "Epic",
        description: null,
        startsAt: null,
        endsAt: null,
        stories: [{ id: "s1", title: "Story", notes: null, startsAt: null, endsAt: null }],
      },
    ]);
    db.task.findMany.mockResolvedValue([
      { id: "t1", storyId: "s1", startsAt: new Date("2026-04-06T00:00:00Z"), dueAt: new Date("2026-04-10T00:00:00Z") },
    ]);
    const view = await loadPartnerProjectView("p1", "org-a");
    const story = view!.timelineEpics[0].stories[0];
    expect(story.startsAt).toBe("2026-04-06T00:00:00.000Z");
    expect(story.endsAt).toBe("2026-04-10T00:00:00.000Z");
    expect(story.tasks ?? []).toEqual([]);
    expect(view!.timelineEpics[0].tasks).toEqual([]);
  });

  it("asks for this project's meetings for the signed-in contact, and none for the preview", async () => {
    await loadPartnerProjectView("p1", "org-a", { email: "pat@example.com" });
    expect(listPartnerProjectMeetings).toHaveBeenCalledWith({ projectId: "p1", contactEmail: "pat@example.com" });
    vi.mocked(listPartnerProjectMeetings).mockClear();
    const preview = await loadPartnerProjectView("p1", null, null);
    expect(listPartnerProjectMeetings).not.toHaveBeenCalled();
    expect(preview!.meetings).toEqual({ upcoming: [], past: [] });
  });

  it("passes pending and declined meeting requests through", async () => {
    const pending = [{ id: "r1" }];
    const declined = [{ id: "r2" }];
    vi.mocked(listPartnerMeetingRequests).mockResolvedValue({ pending, declined } as never);
    const view = await loadPartnerProjectView("p1", "org-a");
    expect(view!.pendingMeetingRequests).toBe(pending);
    expect(view!.declinedMeetingRequests).toBe(declined);
  });
});

describe("loadPartnerProjectView drive", () => {
  it("signs a view URL and a save URL named after the title for each shared file", async () => {
    db.projectFile.findMany.mockResolvedValue([file()]);
    const view = await loadPartnerProjectView("p1", "org-a");
    expect(view!.drive.files).toEqual([
      {
        id: "f1",
        title: "Brief",
        fileName: "brief-v2.pdf",
        sizeBytes: 10,
        contentType: "application/pdf",
        downloadUrl: "view:uploads/brief",
        saveUrl: "save:uploads/brief:Brief.pdf",
      },
    ]);
  });

  it("signs the view URL to open inline, typed from the uploaded name when the stored type is generic", async () => {
    db.projectFile.findMany.mockResolvedValue([
      file({ currentVersion: { fileName: "brief.pdf", sizeBytes: 10, s3Key: "uploads/brief", contentType: "application/octet-stream" } }),
    ]);
    await loadPartnerProjectView("p1", "org-a");
    expect(getDownloadUrl).toHaveBeenCalledWith("uploads/brief", { inline: true, contentType: "application/pdf" });
  });

  it("returns null URLs for a file with no current version", async () => {
    db.projectFile.findMany.mockResolvedValue([file({ currentVersion: null })]);
    const view = await loadPartnerProjectView("p1", "org-a");
    expect(view!.drive.files[0]).toMatchObject({ fileName: null, downloadUrl: null, saveUrl: null });
  });

  it("lists shared docs at the root and omits docs that are not partner-visible", async () => {
    db.page.findMany.mockResolvedValue([page(), page({ id: "d2", partnerVisible: false })]);
    const view = await loadPartnerProjectView("p1", "org-a");
    expect(view!.drive.docs.map((d) => d.id)).toEqual(["d1"]);
    expect(view!.drive.docs[0].updatedAt).toBe("2026-04-01T00:00:00.000Z");
  });

  it("shows a folder only because something shared is in it, holding only the shared items", async () => {
    db.page.findMany.mockResolvedValue([
      page({ id: "fold-full", title: "Full", kind: "Folder", partnerVisible: false }),
      page({ id: "fold-empty", title: "Empty", kind: "Folder", partnerVisible: false }),
      page({ id: "d1", parentPageId: "fold-full" }),
      page({ id: "d-private", parentPageId: "fold-full", partnerVisible: false }),
    ]);
    db.projectFile.findMany.mockResolvedValue([file({ folderPageId: "fold-full" })]);
    const view = await loadPartnerProjectView("p1", "org-a");
    expect(view!.drive.folders).toHaveLength(1);
    expect(view!.drive.folders[0]).toMatchObject({ id: "fold-full", title: "Full" });
    expect(view!.drive.folders[0].docs.map((d) => d.id)).toEqual(["d1"]);
    expect(view!.drive.folders[0].files.map((f) => f.id)).toEqual(["f1"]);
    expect(view!.drive.docs).toEqual([]);
    expect(view!.drive.files).toEqual([]);
  });

  it("falls back to the root for items whose folder is no longer in the tree", async () => {
    db.page.findMany.mockResolvedValue([page({ parentPageId: "gone" })]);
    db.projectFile.findMany.mockResolvedValue([file({ folderPageId: "gone" })]);
    const view = await loadPartnerProjectView("p1", "org-a");
    expect(view!.drive.folders).toEqual([]);
    expect(view!.drive.docs.map((d) => d.id)).toEqual(["d1"]);
    expect(view!.drive.files.map((f) => f.id)).toEqual(["f1"]);
  });
});


describe("loadPartnerProjectView partner portal extras", () => {
  const user = (id: string, first: string) => ({ id, firstName: first, lastName: "Example", photoUrl: null, daliEmail: `${first.toLowerCase()}@dali.example` });

  it("hides the build link unless the team marked it partner-visible", async () => {
    expect((await loadPartnerProjectView("p1", "org-a"))!.deploymentUrl).toBeNull();
    db.project.findUnique.mockResolvedValue({ ...PROJECT, deploymentUrlPartnerVisible: true });
    expect((await loadPartnerProjectView("p1", "org-a"))!.deploymentUrl).toBe("https://build.example.com");
  });

  it("lists current-term PM assignments as project managers and no DALI contact", async () => {
    db.projectAssignment.findMany.mockResolvedValue([
      { user: user("u1", "Ada"), domain: { name: "Product", code: "PM" } },
      { user: user("u2", "Grace"), domain: { name: "Engineering", code: "Fullstack" } },
    ]);
    const view = await loadPartnerProjectView("p1", "org-a");
    expect(view!.managers).toEqual([{ name: "Ada Example", email: "ada@dali.example", photoUrl: null }]);
    expect(view!.daliContact).toBeNull();
  });

  it("falls back to the current term's PI when there is no PM", async () => {
    db.project.findUnique.mockResolvedValue({
      ...PROJECT,
      projectTerms: PROJECT.projectTerms.map((pt) =>
        pt.termId === "t26s" ? { ...pt, pi: { firstName: "Pia", lastName: "Example", daliEmail: "pia@dali.example", photoUrl: null } } : pt,
      ),
    });
    const view = await loadPartnerProjectView("p1", "org-a");
    expect(view!.managers).toEqual([]);
    expect(view!.daliContact).toEqual({ name: "Pia Example", email: "pia@dali.example", photoUrl: null });
  });

  it("has no wrap-up for a live project", async () => {
    db.projectPartner.findFirst.mockResolvedValue({ id: "pp1", startedAt: new Date("2026-01-01"), endedAt: null, surveySentAt: null, surveySubmissionId: null });
    const view = await loadPartnerProjectView("p1", "org-a", { email: "pat@example.com" }, { viewerUserId: "u1" });
    expect(view!.wrappedUp).toBe(false);
    expect(view!.wrapUp).toBeNull();
  });

  describe("after the partnership ended", () => {
    const ended = (over: Record<string, unknown> = {}) =>
      db.projectPartner.findFirst.mockResolvedValue({
        id: "pp1",
        startedAt: new Date("2026-01-01"),
        endedAt: new Date("2026-06-10T12:00:00Z"),
        surveySentAt: null,
        surveySubmissionId: null,
        ...over,
      });

    it("says it wrapped up and offers the default return term", async () => {
      ended();
      const view = await loadPartnerProjectView("p1", "org-a", null, { viewerUserId: "u1" });
      expect(view!.wrappedUp).toBe(true);
      expect(view!.contextLine).toBe("Winter 2026 to Spring 2026 · Wrapped up Jun 10");
      expect(view!.wrapUp).toEqual({ projectPartnerId: "pp1", returnTerm: { id: "t27w", code: "27W" }, returnOpen: false, survey: null });
    });

    it("reports an already-open return", async () => {
      ended();
      vi.mocked(hasOpenReturn).mockResolvedValueOnce(true);
      expect((await loadPartnerProjectView("p1", "org-a", null, { viewerUserId: "u1" }))!.wrapUp!.returnOpen).toBe(true);
    });

    it("includes the survey only when it was sent and not yet answered", async () => {
      vi.mocked(loadSurveyForm).mockResolvedValue({ questions: [], description: null, versionUpdatedAt: "v1" } as never);
      ended({ surveySentAt: new Date("2026-06-11") });
      expect((await loadPartnerProjectView("p1", "org-a", null, { viewerUserId: "u1" }))!.wrapUp!.survey).toEqual({
        questions: [],
        description: null,
        versionUpdatedAt: "v1",
      });
      ended({ surveySentAt: new Date("2026-06-11"), surveySubmissionId: "sub1" });
      expect((await loadPartnerProjectView("p1", "org-a", null, { viewerUserId: "u1" }))!.wrapUp!.survey).toBeNull();
      ended({ surveySentAt: null });
      expect((await loadPartnerProjectView("p1", "org-a", null, { viewerUserId: "u1" }))!.wrapUp!.survey).toBeNull();
    });

    it("skips the wrap-up without a viewer (member preview)", async () => {
      ended();
      expect((await loadPartnerProjectView("p1", "org-a"))!.wrapUp).toBeNull();
    });
  });
});
