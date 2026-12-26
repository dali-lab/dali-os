import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  onboardingJourney: {
    findUnique: vi.fn(),
    findUniqueOrThrow: vi.fn(),
    findFirst: vi.fn(),
    findMany: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    updateMany: vi.fn(),
    delete: vi.fn(),
  },
  onboardingJourneyProgress: { upsert: vi.fn(), createMany: vi.fn(), deleteMany: vi.fn(), updateMany: vi.fn(), update: vi.fn(), groupBy: vi.fn(async () => [] as unknown[]) },
  onboardingJourneyVersion: { findFirst: vi.fn(), findMany: vi.fn(), create: vi.fn() },
  onboardingJourneyRevision: { findFirst: vi.fn(), findMany: vi.fn(), create: vi.fn(), update: vi.fn(), deleteMany: vi.fn() },
  onboardingJourneyCollaborator: { findMany: vi.fn(), create: vi.fn(), updateMany: vi.fn(), deleteMany: vi.fn() },
  domainLeadAssignment: { findMany: vi.fn() },
  domain: { findMany: vi.fn(), findUnique: vi.fn() },
  projectAssignment: { findMany: vi.fn() },
  domainEligibility: { findMany: vi.fn() },
  instructorAssignment: { findFirst: vi.fn() },
  educationApplication: { count: vi.fn() },
  educationSession: { findMany: vi.fn(), update: vi.fn() },
  user: { findFirst: vi.fn(), findMany: vi.fn() },
  $transaction: vi.fn(),
}));
const roles = vi.hoisted(() => ({ getUserRoles: vi.fn(), isInstructor: vi.fn(), leadDomainIds: vi.fn() }));
const flags = vi.hoisted(() => ({ isFeatureEnabled: vi.fn() }));
const decks = vi.hoisted(() => ({ copyJourneyDecks: vi.fn(), withLiveDecks: vi.fn() }));

vi.mock("~/lib/db.server", async () => {
  const { Prisma } = await import("~/lib/__mocks__/db.server");
  return { prisma: db, Prisma };
});
vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("~/lib/roles", () => roles);
vi.mock("~/lib/feature-flags.server", () => flags);
vi.mock("../journey-decks.server", () => decks);
vi.mock("~/lib/photo", () => ({ resolvePhotoUrl: vi.fn(async () => null) }));

import { runWithoutElevatedRoles } from "~/lib/elevated-roles.server";
import { emit } from "~/lib/events/emit.server";
import {
  addCollaborator,
  adoptLatestVersion,
  canCreateIn,
    completeSteps,
  createJourney,
  deleteJourney,
  discardDraft,
  duplicateJourney,
  editDraft,
  isLastOwner,
  listRevisions,
  loadJourneyTabs,
  loadMyJourneys,
  moveJourney,
  loadLearnerJourney,
  loadPreviewJourney,
  publishJourney,
  removeCollaborator,
  resetProgress,
  resolveJourneyViewer,
  restoreRevision,
  roleOn,
  saveDraft,
  startJourney,
  setCollaboratorRole,
  unpublishJourney,
  type JourneyViewer,
} from "../journeys.server";
import { createJourneyContent, createLab } from "../journey-edit";
import type { JourneyContent } from "../types";
import { diamond, mod } from "./fixtures";

const diamondContent = () => {
  const { id: _id, ...rest } = diamond();
  return rest;
};
const member: JourneyViewer = { id: "me", isCore: false, isInstructor: false, leadDomainIds: [] };
const core: JourneyViewer = { id: "core", isCore: true, isInstructor: false, leadDomainIds: [] };
const lead: JourneyViewer = { id: "lead", isCore: false, isInstructor: false, leadDomainIds: ["dom-1"] };
const instructor: JourneyViewer = { id: "teach", isCore: false, isInstructor: true, leadDomainIds: [] };
const V1 = "2026-10-01T00:00:00.000Z";
const V2 = "2026-10-02T00:00:00.000Z";

function row(collaborators: { userId: string; role: "Owner" | "Editor" }[], extra: Record<string, unknown> = {}) {
  const { id: _id, ...draft } = diamond();
  return { id: "j1", domainId: "dom-1", draft, published: null, updatedAt: new Date(V1), collaborators, ...extra };
}

beforeEach(() => {
  vi.clearAllMocks();
  db.onboardingJourney.findUniqueOrThrow.mockResolvedValue({ updatedAt: new Date(V2) });
  db.onboardingJourneyRevision.findMany.mockResolvedValue([]);
  db.educationSession.findMany.mockResolvedValue([]);
  db.onboardingJourneyRevision.findFirst.mockResolvedValue(null);
  db.$transaction.mockImplementation(async (fn: (tx: typeof db) => Promise<unknown>) => fn(db));
  db.onboardingJourneyProgress.deleteMany.mockResolvedValue({ count: 1 });
  db.onboardingJourneyProgress.createMany.mockResolvedValue({ count: 1 });
  db.onboardingJourneyCollaborator.deleteMany.mockResolvedValue({ count: 1 });
  db.onboardingJourneyCollaborator.updateMany.mockResolvedValue({ count: 1 });
  decks.copyJourneyDecks.mockImplementation(async (_userId: string, content: JourneyContent) => ({ content, issues: [] }));
  decks.withLiveDecks.mockImplementation(async (_userId: string, content: JourneyContent) => content);
});

describe("who can do what", () => {
  it("lets Core and instructors create anywhere and leads only in their domains", () => {
    expect(canCreateIn(core, "x")).toBe(true);
    expect(canCreateIn(instructor, "x")).toBe(true);
    expect(canCreateIn(lead, "dom-1")).toBe(true);
    expect(canCreateIn(lead, "dom-2")).toBe(false);
    expect(canCreateIn(member, "dom-1")).toBe(false);
  });

  it("uses the collaborator role, and treats Core as owner of everything", () => {
    expect(roleOn(member, [{ userId: "me", role: "Editor" }])).toBe("editor");
    expect(roleOn(member, [{ userId: "x", role: "Owner" }])).toBeNull();
    expect(roleOn(core, [])).toBe("owner");
    expect(roleOn(core, [{ userId: "core", role: "Editor" }])).toBe("editor");
  });

  it("finds the last owner", () => {
    expect(isLastOwner([{ userId: "a", role: "Owner" }, { userId: "b", role: "Editor" }], "a")).toBe(true);
    expect(isLastOwner([{ userId: "a", role: "Owner" }, { userId: "b", role: "Owner" }], "a")).toBe(false);
    expect(isLastOwner([{ userId: "a", role: "Owner" }], "b")).toBe(false);
  });
});

describe("resolveJourneyViewer", () => {
  it("is null for non-members and when the flag is off", async () => {
    roles.getUserRoles.mockResolvedValue({ isLabMember: false });
    expect(await resolveJourneyViewer("u")).toBeNull();
    roles.getUserRoles.mockResolvedValue({ isLabMember: true, isCore: false, isDomainLead: false });
    flags.isFeatureEnabled.mockResolvedValue(false);
    expect(await resolveJourneyViewer("u")).toBeNull();
  });

  it("collects the domains a lead leads", async () => {
    roles.getUserRoles.mockResolvedValue({ isLabMember: true, isCore: false, isInstructor: false, isDomainLead: true });
    flags.isFeatureEnabled.mockResolvedValue(true);
    roles.leadDomainIds.mockResolvedValue(["d1", "d2"]);
    expect(await resolveJourneyViewer("u")).toEqual({ id: "u", isCore: false, isInstructor: false, leadDomainIds: ["d1", "d2"] });
  });

  it("marks instructors", async () => {
    roles.getUserRoles.mockResolvedValue({ isLabMember: true, isCore: false, isInstructor: true, isDomainLead: false });
    flags.isFeatureEnabled.mockResolvedValue(true);
    expect(await resolveJourneyViewer("u")).toEqual({ id: "u", isCore: false, isInstructor: true, leadDomainIds: [] });
  });
});

describe("creating and saving", () => {
  it("refuses to create outside the viewer's domains", async () => {
    expect(await createJourney(member, "dom-1")).toMatchObject({ ok: false, status: 403 });
    expect(db.onboardingJourney.create).not.toHaveBeenCalled();
  });

  it("creates a draft owned by its creator", async () => {
    db.onboardingJourney.create.mockResolvedValue({ id: "new" });
    expect(await createJourney(lead, "dom-1")).toEqual({ ok: true, id: "new" });
    const data = db.onboardingJourney.create.mock.calls[0][0].data;
    expect(data.collaborators).toEqual({ create: { userId: "lead", role: "Owner" } });
    expect(data.draft.modules[0].title).toBe("Welcome");
  });

  it("lets an instructor create a draft in any domain", async () => {
    db.onboardingJourney.create.mockResolvedValue({ id: "new" });
    expect(await createJourney(instructor, "dom-9")).toEqual({ ok: true, id: "new" });
    const data = db.onboardingJourney.create.mock.calls[0][0].data;
    expect(data.domainId).toBe("dom-9");
    expect(data.collaborators).toEqual({ create: { userId: "teach", role: "Owner" } });
  });

  it("emits journey.created without a source", async () => {
    db.onboardingJourney.create.mockResolvedValue({ id: "new" });
    await createJourney(lead, "dom-1");
    expect(emit).toHaveBeenCalledExactlyOnceWith(db, expect.objectContaining({
      type: "journey.created",
      entityId: "new",
      data: { domainId: "dom-1" },
    }));
  });

  it("saves only against the version it was based on", async () => {
    db.onboardingJourney.findUnique.mockResolvedValue(row([{ userId: "me", role: "Editor" }]));
    db.onboardingJourney.updateMany.mockResolvedValue({ count: 1 });
    expect(await saveDraft(member, "j1", createJourneyContent(), V1)).toEqual({ ok: true, version: V2 });
    expect(db.onboardingJourney.updateMany.mock.calls[0][0].where).toEqual({ id: "j1", updatedAt: new Date(V1) });
  });

  it("reports a conflict when someone saved in between", async () => {
    db.onboardingJourney.findUnique.mockResolvedValue(row([{ userId: "me", role: "Editor" }]));
    db.onboardingJourney.updateMany.mockResolvedValue({ count: 0 });
    expect(await saveDraft(member, "j1", createJourneyContent(), V1)).toMatchObject({ ok: false, status: 409 });
  });

  it("merges a stale save into the current draft when the changes don't overlap", async () => {
    const base = createJourneyContent();
    const theirs = { ...base, description: "Theirs" };
    db.onboardingJourney.findUnique.mockResolvedValue(row([{ userId: "me", role: "Editor" }], { draft: theirs, updatedAt: new Date(V2) }));
    db.onboardingJourney.updateMany.mockResolvedValueOnce({ count: 0 }).mockResolvedValueOnce({ count: 1 });
    const result = await saveDraft(member, "j1", { ...base, title: "Mine" }, V1, base);
    expect(result).toMatchObject({ ok: true, merged: { title: "Mine", description: "Theirs" } });
    expect(db.onboardingJourney.updateMany.mock.calls[1][0].where).toEqual({ id: "j1", updatedAt: new Date(V2) });
  });

  it("hands back the conflicts, resolved to theirs, when both sides changed the same thing", async () => {
    const base = createJourneyContent();
    db.onboardingJourney.findUnique.mockResolvedValue(row([{ userId: "me", role: "Editor" }], { draft: { ...base, title: "Theirs" }, updatedAt: new Date(V2) }));
    db.onboardingJourney.updateMany.mockResolvedValue({ count: 0 });
    const result = await saveDraft(member, "j1", { ...base, title: "Mine" }, V1, base);
    expect(result).toMatchObject({
      ok: false,
      status: 409,
      conflict: { version: V2, merged: { title: "Theirs" }, conflicts: [{ id: "journey:title", mine: "Mine", theirs: "Theirs" }] },
    });
    expect(db.onboardingJourney.updateMany).toHaveBeenCalledTimes(1);
  });

  it("hides journeys from people who can't edit them", async () => {
    db.onboardingJourney.findUnique.mockResolvedValue(row([{ userId: "x", role: "Owner" }]));
    expect(await saveDraft(member, "j1", createJourneyContent(), V1)).toMatchObject({ ok: false, status: 404 });
    expect(db.onboardingJourney.updateMany).not.toHaveBeenCalled();
  });

  it("drops undefined fields before writing JSON", async () => {
    db.onboardingJourney.findUnique.mockResolvedValue(row([{ userId: "me", role: "Owner" }]));
    db.onboardingJourney.updateMany.mockResolvedValue({ count: 1 });
    const content = { ...createJourneyContent(), recommended: undefined };
    await saveDraft(member, "j1", content, V1);
    expect("recommended" in db.onboardingJourney.updateMany.mock.calls[0][0].data.draft).toBe(false);
  });
});

describe("publishing", () => {
  it("refuses drafts with issues", async () => {
    db.onboardingJourney.findUnique.mockResolvedValue(row([{ userId: "me", role: "Owner" }]));
    const bad: JourneyContent = { title: "", description: "", modules: [] };
    expect(await publishJourney(member, "j1", bad, V1)).toMatchObject({ ok: false, status: 400 });
  });

  it("writes the draft and the live copy together under the version check, snapshotting a version", async () => {
    db.onboardingJourney.findUnique.mockResolvedValue(row([{ userId: "me", role: "Editor" }]));
    db.onboardingJourney.updateMany.mockResolvedValue({ count: 1 });
    db.onboardingJourneyVersion.findFirst.mockResolvedValue({ number: 2 });
    const draft = createJourneyContent();
    expect(await publishJourney(member, "j1", draft, V1)).toMatchObject({ ok: true, version: V2 });
    const { where, data } = db.onboardingJourney.updateMany.mock.calls[0][0];
    expect(where).toEqual({ id: "j1", updatedAt: new Date(V1) });
    expect(data.draft).toEqual(data.published);
    expect(data.publishedAt).toBeInstanceOf(Date);
    const snapshot = db.onboardingJourneyVersion.create.mock.calls[0][0].data;
    expect(snapshot).toMatchObject({ journeyId: "j1", number: 3 });
    expect(snapshot.content).toEqual(data.published);
  });

  it("copies each linked Drive deck into the draft, the live journey and the version", async () => {
    db.onboardingJourney.findUnique.mockResolvedValue(row([{ userId: "me", role: "Owner" }]));
    db.onboardingJourney.updateMany.mockResolvedValue({ count: 1 });
    db.onboardingJourneyVersion.findFirst.mockResolvedValue(null);
    const draft = createJourneyContent();
    draft.modules[0] = { ...draft.modules[0], deck: { pageId: "p1", title: "Intro" } };
    const copied = { ...draft, modules: [{ ...draft.modules[0], deck: { pageId: "p1", title: "Intro", copy: { themeId: "dali-dark", slides: [] } } }] };
    decks.copyJourneyDecks.mockResolvedValue({ content: copied, issues: [] });
    expect(await publishJourney(member, "j1", draft, V1)).toMatchObject({ ok: true });
    expect(decks.copyJourneyDecks).toHaveBeenCalledWith("me", draft, undefined);
    const { data } = db.onboardingJourney.updateMany.mock.calls[0][0];
    expect(data.draft).toEqual(copied);
    expect(data.published).toEqual(copied);
    expect(db.onboardingJourneyVersion.create.mock.calls[0][0].data.content).toEqual(copied);
  });

  it("refuses to publish when a linked deck can't be copied, and writes nothing", async () => {
    db.onboardingJourney.findUnique.mockResolvedValue(row([{ userId: "me", role: "Owner" }]));
    decks.copyJourneyDecks.mockResolvedValue({ content: createJourneyContent(), issues: ["Setup: the Drive deck has no slides."] });
    expect(await publishJourney(member, "j1", createJourneyContent(), V1)).toEqual({
      ok: false,
      status: 400,
      error: "Setup: the Drive deck has no slides.",
    });
    expect(db.onboardingJourney.updateMany).not.toHaveBeenCalled();
    expect(db.onboardingJourneyVersion.create).not.toHaveBeenCalled();
  });

  it("pins everyone who started to what was live before replacing it, and counts who gets offered the change", async () => {
    const live = { title: "Live", description: "", modules: [mod("a")] };
    const next = createJourneyContent();
    db.onboardingJourney.findUnique.mockResolvedValue(row([{ userId: "me", role: "Owner" }], { published: live }));
    db.onboardingJourney.updateMany.mockResolvedValue({ count: 1 });
    db.onboardingJourneyVersion.findFirst.mockResolvedValue({ id: "v2", number: 2, content: live });
    db.onboardingJourneyVersion.findMany.mockResolvedValue([{ id: "v2", content: live }, { id: "v1", content: next }]);
    db.onboardingJourneyProgress.groupBy.mockResolvedValue([{ versionId: "v2", _count: 7 }, { versionId: "v1", _count: 1 }]);
    expect(await publishJourney(member, "j1", next, V1)).toMatchObject({ ok: true, offered: 7 });
    expect(db.onboardingJourneyProgress.updateMany).toHaveBeenCalledWith({
      where: { journeyId: "j1", versionId: null },
      data: { versionId: "v2" },
    });
    expect(db.onboardingJourneyVersion.create.mock.calls[0][0].data).toMatchObject({ number: 3, content: next });
  });
});

describe("unpublishJourney", () => {
  const live = { title: "Live", description: "", modules: [mod("a")] };

  it("pins started learners to the live snapshot and takes the journey down", async () => {
    db.onboardingJourney.findUnique.mockResolvedValue(row([{ userId: "me", role: "Owner" }], { published: live }));
    db.onboardingJourneyVersion.findFirst.mockResolvedValue({ id: "v2", number: 2, content: live });
    expect(await unpublishJourney(member, "j1")).toEqual({ ok: true, version: V2 });
    expect(db.onboardingJourneyVersion.create).not.toHaveBeenCalled();
    expect(db.onboardingJourneyProgress.updateMany).toHaveBeenCalledWith({
      where: { journeyId: "j1", versionId: null },
      data: { versionId: "v2" },
    });
    const update = db.onboardingJourney.update.mock.calls[0][0];
    expect(update.data.publishedAt).toBeNull();
  });

  it("creates the missing snapshot for journeys published before versioning", async () => {
    db.onboardingJourney.findUnique.mockResolvedValue(row([{ userId: "me", role: "Owner" }], { published: live }));
    db.onboardingJourneyVersion.findFirst.mockResolvedValue(null);
    db.onboardingJourneyVersion.create.mockResolvedValue({ id: "v1", number: 1, content: live });
    expect(await unpublishJourney(member, "j1")).toEqual({ ok: true, version: V2 });
    expect(db.onboardingJourneyVersion.create.mock.calls[0][0].data).toMatchObject({ journeyId: "j1", number: 1, content: live });
    expect(db.onboardingJourneyProgress.updateMany.mock.calls[0][0].data).toEqual({ versionId: "v1" });
  });

  it("refuses when the journey isn't published", async () => {
    db.onboardingJourney.findUnique.mockResolvedValue(row([{ userId: "me", role: "Owner" }]));
    expect(await unpublishJourney(member, "j1")).toMatchObject({ ok: false, status: 400 });
  });
});

describe("adoptLatestVersion", () => {
  const live = { title: "Live", description: "", modules: [mod("a")] };

  it("moves the learner to the live content, dropping keys it no longer has", async () => {
    db.onboardingJourney.findUnique.mockResolvedValue({
      published: live,
      progress: [{ id: "p1", completed: ["a", "gone", "gone#lab"], versionId: "v1" }],
    });
    expect(await adoptLatestVersion(member, "j1")).toEqual({ ok: true });
    expect(db.onboardingJourneyProgress.update).toHaveBeenCalledWith({
      where: { id: "p1" },
      data: { versionId: null, completed: ["a"] },
    });
  });

  it("refuses when already on the latest or nothing is live", async () => {
    db.onboardingJourney.findUnique.mockResolvedValue({ published: live, progress: [{ id: "p1", completed: [], versionId: null }] });
    expect(await adoptLatestVersion(member, "j1")).toMatchObject({ ok: false, status: 400 });
    db.onboardingJourney.findUnique.mockResolvedValue({ published: null, progress: [{ id: "p1", completed: [], versionId: "v1" }] });
    expect(await adoptLatestVersion(member, "j1")).toMatchObject({ ok: false, status: 400 });
  });
});

describe("discarding and deleting", () => {
  it("resets a published journey's draft to what's live", async () => {
    const published = { title: "Live", description: "", modules: [mod("a")] };
    db.onboardingJourney.findUnique.mockResolvedValue(row([{ userId: "me", role: "Editor" }], { published }));
    db.onboardingJourney.update.mockResolvedValue({ updatedAt: new Date(V2) });
    expect(await discardDraft(member, "j1")).toEqual({ ok: true, deleted: false, version: V2 });
    expect(db.onboardingJourney.update.mock.calls[0][0].data).toEqual({ draft: published });
  });

  it("deletes a never-published journey, owners only", async () => {
    db.onboardingJourneyVersion.findFirst.mockResolvedValue(null);
    db.onboardingJourney.findUnique.mockResolvedValue(row([{ userId: "me", role: "Editor" }]));
    expect(await discardDraft(member, "j1")).toMatchObject({ ok: false, status: 403 });
    db.onboardingJourney.findUnique.mockResolvedValue(row([{ userId: "me", role: "Owner" }]));
    expect(await discardDraft(member, "j1")).toEqual({ ok: true, deleted: true });
    expect(db.onboardingJourney.delete).toHaveBeenCalledWith({ where: { id: "j1" } });
  });

  it("restores the last snapshot instead of deleting a journey that was published before", async () => {
    const snapshot = { title: "Snap", description: "", modules: [mod("a")] };
    db.onboardingJourney.findUnique.mockResolvedValue(row([{ userId: "me", role: "Editor" }]));
    db.onboardingJourneyVersion.findFirst.mockResolvedValue({ content: snapshot });
    db.onboardingJourney.update.mockResolvedValue({ updatedAt: new Date(V2) });
    expect(await discardDraft(member, "j1")).toEqual({ ok: true, deleted: false, version: V2 });
    expect(db.onboardingJourney.delete).not.toHaveBeenCalled();
    expect(db.onboardingJourney.update.mock.calls[0][0].data).toEqual({ draft: snapshot });
  });

  it("only lets owners delete", async () => {
    db.onboardingJourney.findUnique.mockResolvedValue(row([{ userId: "me", role: "Editor" }]));
    expect(await deleteJourney(member, "j1")).toMatchObject({ ok: false, status: 403 });
    expect(await deleteJourney(core, "j1")).toEqual({ ok: true });
  });
});

describe("revisions", () => {
  const owned = () => row([{ userId: "me", role: "Owner" }]);

  it("records an edit entry on save, and skips one when nothing changed", async () => {
    db.onboardingJourney.findUnique.mockResolvedValue(owned());
    db.onboardingJourney.updateMany.mockResolvedValue({ count: 1 });
    const content = createJourneyContent();
    await saveDraft(member, "j1", content, V1);
    expect(db.onboardingJourneyRevision.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ journeyId: "j1", authorId: "me", kind: "edit", versionNumber: null }),
    });
    db.onboardingJourneyRevision.create.mockClear();
    db.onboardingJourneyRevision.findFirst.mockResolvedValue({ id: "r1", kind: "edit", authorId: "me", createdAt: new Date(), content });
    await saveDraft(member, "j1", content, V1);
    expect(db.onboardingJourneyRevision.create).not.toHaveBeenCalled();
    expect(db.onboardingJourneyRevision.update).not.toHaveBeenCalled();
  });

  it("folds one person's edits close together into the same entry", async () => {
    db.onboardingJourney.findUnique.mockResolvedValue(owned());
    db.onboardingJourney.updateMany.mockResolvedValue({ count: 1 });
    db.onboardingJourneyRevision.findFirst.mockResolvedValue({ id: "r1", kind: "edit", authorId: "me", createdAt: new Date(), content: createJourneyContent() });
    await saveDraft(member, "j1", { ...createJourneyContent(), title: "Changed" }, V1);
    expect(db.onboardingJourneyRevision.update).toHaveBeenCalledWith({ where: { id: "r1" }, data: expect.objectContaining({ createdAt: expect.any(Date) }) });
    expect(db.onboardingJourneyRevision.create).not.toHaveBeenCalled();
  });

  it("starts a new entry for another author, or once the window has passed", async () => {
    db.onboardingJourney.findUnique.mockResolvedValue(owned());
    db.onboardingJourney.updateMany.mockResolvedValue({ count: 1 });
    const changed = { ...createJourneyContent(), title: "Changed" };
    db.onboardingJourneyRevision.findFirst.mockResolvedValue({ id: "r1", kind: "edit", authorId: "someone", createdAt: new Date(), content: createJourneyContent() });
    await saveDraft(member, "j1", changed, V1);
    db.onboardingJourneyRevision.findFirst.mockResolvedValue({ id: "r1", kind: "edit", authorId: "me", createdAt: new Date(Date.now() - 3_600_000), content: createJourneyContent() });
    await saveDraft(member, "j1", changed, V1);
    expect(db.onboardingJourneyRevision.create).toHaveBeenCalledTimes(2);
  });

  it("lists entries newest first, each with what it changed from the one before", async () => {
    db.onboardingJourney.findUnique.mockResolvedValue(owned());
    const before = createJourneyContent();
    const after = { ...before, title: "Renamed" };
    db.onboardingJourneyRevision.findMany.mockResolvedValue([
      { id: "r2", createdAt: new Date(V2), kind: "edit", versionNumber: null, content: after, author: { firstName: "Ada", lastName: "Byte", photoUrl: null } },
      { id: "r1", createdAt: new Date(V1), kind: "edit", versionNumber: null, content: before, author: null },
    ]);
    const result = await listRevisions(member, "j1");
    expect(result).toMatchObject({ ok: true, revisions: [{ id: "r2", author: { name: "Ada Byte" }, changes: ["Renamed the journey to “Renamed”"] }, { id: "r1", author: null, changes: [] }] });
  });

  it("doesn't list history to people who can't edit", async () => {
    db.onboardingJourney.findUnique.mockResolvedValue(row([{ userId: "x", role: "Owner" }]));
    expect(await listRevisions(member, "j1")).toMatchObject({ ok: false, status: 404 });
  });

  it("restores an earlier state as the draft and records it", async () => {
    db.onboardingJourney.findUnique.mockResolvedValue(owned());
    db.onboardingJourney.update.mockResolvedValue({ updatedAt: new Date(V2) });
    const earlier = { ...createJourneyContent(), title: "Earlier" };
    db.onboardingJourneyRevision.findFirst.mockResolvedValueOnce({ content: earlier });
    expect(await restoreRevision(member, "j1", "r1")).toEqual({ ok: true, version: V2 });
    expect(db.onboardingJourneyRevision.findFirst.mock.calls[0][0].where).toEqual({ id: "r1", journeyId: "j1" });
    expect(db.onboardingJourney.update.mock.calls[0][0].data.draft).toMatchObject({ title: "Earlier" });
    expect(db.onboardingJourneyRevision.create).toHaveBeenCalledWith({ data: expect.objectContaining({ kind: "restore", authorId: "me" }) });
  });

  it("won't restore a version that isn't this journey's", async () => {
    db.onboardingJourney.findUnique.mockResolvedValue(owned());
    db.onboardingJourneyRevision.findFirst.mockResolvedValue(null);
    expect(await restoreRevision(member, "j1", "other")).toMatchObject({ ok: false, status: 404 });
    expect(db.onboardingJourney.update).not.toHaveBeenCalled();
  });

  it("notes a publish with its version number", async () => {
    db.onboardingJourney.findUnique.mockResolvedValue(owned());
    db.onboardingJourney.updateMany.mockResolvedValue({ count: 1 });
    db.onboardingJourneyVersion.findFirst.mockResolvedValue({ number: 2 });
    await publishJourney(member, "j1", diamondContent(), V1);
    expect(db.onboardingJourneyRevision.create).toHaveBeenCalledWith({ data: expect.objectContaining({ kind: "publish", versionNumber: 3 }) });
  });
});

describe("moveJourney", () => {
  const request = new Request("http://os.test/journeys/web");
  const owned = () => row([{ userId: "me", role: "Owner" }]);
  const actor = (userId: string) => ({ kind: "member", userId });

  it("moves an owned journey into a domain the viewer can start journeys in, and records it", async () => {
    db.onboardingJourney.findUnique.mockResolvedValue(owned());
    db.domain.findUnique.mockResolvedValue({ id: "dom-2" });
    const viewer = { ...member, leadDomainIds: ["dom-2"] };
    expect(await moveJourney(viewer, "j1", "dom-2", request)).toEqual({ ok: true, domainId: "dom-2" });
    expect(db.onboardingJourney.update).toHaveBeenCalledWith({ where: { id: "j1" }, data: { domainId: "dom-2" } });
    expect(emit).toHaveBeenCalledExactlyOnceWith(db, {
      type: "journey.moved", entityId: "j1", actor: actor("me"), data: { fromDomainId: "dom-1", toDomainId: "dom-2" }, request,
    });
  });

  it("only lets owners move", async () => {
    db.onboardingJourney.findUnique.mockResolvedValue(row([{ userId: "me", role: "Editor" }]));
    expect(await moveJourney({ ...member, leadDomainIds: ["dom-2"] }, "j1", "dom-2")).toMatchObject({ ok: false, status: 403 });
    expect(db.onboardingJourney.update).not.toHaveBeenCalled();
  });

  it("refuses a domain the viewer can't start journeys in", async () => {
    db.onboardingJourney.findUnique.mockResolvedValue(owned());
    expect(await moveJourney(member, "j1", "dom-2")).toMatchObject({ ok: false, status: 403 });
    expect(db.onboardingJourney.update).not.toHaveBeenCalled();
  });

  it("refuses the domain it is already in and a domain that doesn't exist", async () => {
    db.onboardingJourney.findUnique.mockResolvedValue(owned());
    expect(await moveJourney(core, "j1", "dom-1")).toMatchObject({ ok: false, status: 400 });
    db.domain.findUnique.mockResolvedValue(null);
    expect(await moveJourney(core, "j1", "nope")).toMatchObject({ ok: false, status: 404 });
    expect(db.onboardingJourney.update).not.toHaveBeenCalled();
  });

  it("404s for a journey the viewer can't edit", async () => {
    db.onboardingJourney.findUnique.mockResolvedValue(row([{ userId: "someone", role: "Owner" }]));
    expect(await moveJourney(member, "j1", "dom-2")).toMatchObject({ ok: false, status: 404 });
  });
});

describe("editDraft", () => {
  it("applies the edit to the latest draft and saves it", async () => {
    db.onboardingJourney.findUnique.mockResolvedValue(row([{ userId: "me", role: "Owner" }]));
    db.onboardingJourney.updateMany.mockResolvedValue({ count: 1 });
    const result = await editDraft(member, "j1", (d) => ({ ...d, title: "Renamed" }));
    expect(result).toMatchObject({ ok: true, version: V2, draft: { id: "j1", title: "Renamed" } });
  });

  it("retries once when someone saved in between, then gives up", async () => {
    db.onboardingJourney.findUnique.mockResolvedValue(row([{ userId: "me", role: "Owner" }]));
    db.onboardingJourney.updateMany.mockResolvedValueOnce({ count: 0 }).mockResolvedValueOnce({ count: 1 });
    expect(await editDraft(member, "j1", (d) => d)).toMatchObject({ ok: true });
    db.onboardingJourney.updateMany.mockResolvedValue({ count: 0 });
    expect(await editDraft(member, "j1", (d) => d)).toMatchObject({ ok: false, status: 409 });
  });

  it("refuses an edit that breaks the content shape", async () => {
    db.onboardingJourney.findUnique.mockResolvedValue(row([{ userId: "me", role: "Owner" }]));
    expect(await editDraft(member, "j1", (d) => ({ ...d, modules: [mod("a"), mod("a")] }))).toMatchObject({ ok: false, status: 400 });
  });
});

describe("completeSteps", () => {
  const withLab = { title: "J", description: "", modules: [mod("a", [], { lab: createLab() }), mod("b", ["a"])] };
  const progressRow = (completed: string[] | null) => ({
    published: withLab,
    progress: completed ? [{ completed }] : [],
  });

  it("records a lab and then its module in one request", async () => {
    db.onboardingJourney.findUnique.mockResolvedValue(progressRow(null));
    expect(await completeSteps(member, "j1", ["a#lab", "a"])).toEqual({ ok: true, completed: ["a#lab", "a"] });
    expect(db.onboardingJourneyProgress.upsert).toHaveBeenCalledOnce();
  });

  it("won't finish a module before its lab", async () => {
    db.onboardingJourney.findUnique.mockResolvedValue(progressRow([]));
    expect(await completeSteps(member, "j1", ["a"])).toMatchObject({ ok: false, error: "Finish the lab first." });
  });

  it("won't record a locked module or an unknown key", async () => {
    db.onboardingJourney.findUnique.mockResolvedValue(progressRow([]));
    expect(await completeSteps(member, "j1", ["b"])).toMatchObject({ ok: false, status: 400 });
    expect(await completeSteps(member, "j1", ["a#quiz"])).toMatchObject({ ok: false, status: 400 });
    expect(db.onboardingJourneyProgress.upsert).not.toHaveBeenCalled();
  });

  it("doesn't write again when nothing changed", async () => {
    db.onboardingJourney.findUnique.mockResolvedValue(progressRow(["a#lab"]));
    expect(await completeSteps(member, "j1", ["a#lab"])).toEqual({ ok: true, completed: ["a#lab"] });
    expect(db.onboardingJourneyProgress.upsert).not.toHaveBeenCalled();
  });

  it("only works on published journeys", async () => {
    db.onboardingJourney.findUnique.mockResolvedValue({ published: null, progress: [] });
    expect(await completeSteps(member, "j1", ["a"])).toMatchObject({ ok: false, status: 404 });
  });

  it("validates a pinned learner against their snapshot, even after an unpublish", async () => {
    const snapshot = { title: "Old", description: "", modules: [mod("old")] };
    db.onboardingJourney.findUnique.mockResolvedValue({
      published: null,
      progress: [{ completed: [], version: { content: snapshot } }],
    });
    expect(await completeSteps(member, "j1", ["old"])).toEqual({ ok: true, completed: ["old"] });
    expect(await completeSteps(member, "j1", ["a"])).toMatchObject({ ok: false, status: 400 });
  });
});

describe("loadPreviewJourney", () => {
  const live = { title: "Live", description: "", modules: [mod("a")] };
  const previewRow = (collaborators: { userId: string; role: "Owner" | "Editor" }[]) => ({
    ...row(collaborators, { published: live }),
    createdBy: { firstName: "Ada", lastName: "Lovelace" },
  });

  it("shows editors the saved draft, not the live version, with empty progress", async () => {
    db.onboardingJourney.findFirst.mockResolvedValue(previewRow([{ userId: "me", role: "Editor" }]));
    const found = await loadPreviewJourney(member, "dom-1", "j1");
    expect(found).toMatchObject({
      role: "editor",
      started: true,
      completed: [],
      preview: true,
      creator: { name: "Ada Lovelace", photoUrl: null },
    });
    expect(found?.journey.id).toBe("j1");
    expect(found?.journey.modules.map((m) => m.id)).toEqual(["a", "b", "c", "d"]);
    expect(db.onboardingJourney.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: "j1", domainId: "dom-1" } }),
    );
  });

  it("shows each linked Drive deck as it is now, read as the viewer", async () => {
    db.onboardingJourney.findFirst.mockResolvedValue(previewRow([{ userId: "me", role: "Editor" }]));
    decks.withLiveDecks.mockImplementation(async (_userId: string, content: JourneyContent) => ({ ...content, title: "With live decks" }));
    const found = await loadPreviewJourney(member, "dom-1", "j1");
    expect(found?.journey.title).toBe("With live decks");
    expect(decks.withLiveDecks).toHaveBeenCalledWith("me", expect.objectContaining({ modules: expect.any(Array) }));
  });

  it("doesn't read decks for someone who can't edit the journey", async () => {
    db.onboardingJourney.findFirst.mockResolvedValue(previewRow([{ userId: "someone", role: "Owner" }]));
    expect(await loadPreviewJourney(member, "dom-1", "j1")).toBeNull();
    expect(decks.withLiveDecks).not.toHaveBeenCalled();
  });

  it("works for drafts that were never published", async () => {
    db.onboardingJourney.findFirst.mockResolvedValue({ ...previewRow([{ userId: "me", role: "Owner" }]), published: null });
    expect(await loadPreviewJourney(member, "dom-1", "j1")).toMatchObject({ role: "owner", preview: true });
  });

  it("lets Core preview any journey", async () => {
    db.onboardingJourney.findFirst.mockResolvedValue(previewRow([]));
    expect(await loadPreviewJourney(core, "dom-1", "j1")).toMatchObject({ role: "owner", preview: true });
  });

  it("refuses people who can't edit the journey", async () => {
    db.onboardingJourney.findFirst.mockResolvedValue(previewRow([{ userId: "someone", role: "Owner" }]));
    expect(await loadPreviewJourney(member, "dom-1", "j1")).toBeNull();
  });

  it("returns null for a journey outside the domain", async () => {
    db.onboardingJourney.findFirst.mockResolvedValue(null);
    expect(await loadPreviewJourney(core, "dom-2", "j1")).toBeNull();
  });

  it("never reads or writes the previewer's progress", async () => {
    db.onboardingJourney.findFirst.mockResolvedValue(previewRow([{ userId: "me", role: "Editor" }]));
    await loadPreviewJourney(member, "dom-1", "j1");
    expect(db.onboardingJourney.findFirst.mock.calls[0][0].select).not.toHaveProperty("progress");
    expect(db.onboardingJourneyProgress.upsert).not.toHaveBeenCalled();
  });

  it("is distinguishable from the learner view", async () => {
    db.onboardingJourney.findFirst.mockResolvedValue({ ...previewRow([]), progress: [] });
    expect(await loadLearnerJourney(member, "dom-1", "j1")).toMatchObject({ preview: false, role: null });
  });
});

describe("loadLearnerJourney versions and offering scoping", () => {
  const live = { title: "Live", description: "", modules: [mod("a")] };
  const snapshot = { title: "Old", description: "", modules: [mod("old")] };
  const base = (extra: Record<string, unknown> = {}) => ({
    ...row([], { published: live }),
    createdBy: null,
    publicizedAt: null,
    offering: null,
    progress: [],
    ...extra,
  });

  it("serves a pinned learner their snapshot and offers the live version", async () => {
    db.onboardingJourney.findFirst.mockResolvedValue(base({ progress: [{ completed: ["old"], version: { content: snapshot } }] }));
    const found = await loadLearnerJourney(member, "dom-1", "j1");
    expect(found?.journey.modules.map((m) => m.id)).toEqual(["old"]);
    expect(found?.updateAvailable).toBe(true);
    expect(found?.isLive).toBe(true);
  });

  it("keeps serving the snapshot after an unpublish, with no update offered", async () => {
    db.onboardingJourney.findFirst.mockResolvedValue(
      base({ published: null, progress: [{ completed: [], version: { content: snapshot } }] }),
    );
    const found = await loadLearnerJourney(member, "dom-1", "j1");
    expect(found?.journey.title).toBe("Old");
    expect(found?.updateAvailable).toBe(false);
    expect(found?.isLive).toBe(false);
  });

  it("hides an unpublished journey from learners who never started", async () => {
    db.onboardingJourney.findFirst.mockResolvedValue(base({ published: null }));
    expect(await loadLearnerJourney(member, "dom-1", "j1")).toBeNull();
  });

  it("gates an offering-scoped journey to enrollees and instructors", async () => {
    db.onboardingJourney.findFirst.mockResolvedValue(base({ offering: { id: "off1" } }));
    db.instructorAssignment.findFirst.mockResolvedValue(null);
    db.educationApplication.count.mockResolvedValue(0);
    expect(await loadLearnerJourney(member, "dom-1", "j1")).toBeNull();
    db.educationApplication.count.mockResolvedValue(1);
    expect(await loadLearnerJourney(member, "dom-1", "j1")).toMatchObject({ role: null });
    expect(db.educationApplication.count).toHaveBeenCalledWith({
      where: { offeringId: "off1", applicantUserId: "me", status: "Approved" },
    });
  });

  it("opens a publicized paired journey to everyone", async () => {
    db.onboardingJourney.findFirst.mockResolvedValue(base({ offering: { id: "off1" }, publicizedAt: new Date() }));
    expect(await loadLearnerJourney(member, "dom-1", "j1")).not.toBeNull();
    expect(db.educationApplication.count).not.toHaveBeenCalled();
  });

  it("lets collaborators open a scoped journey without enrollment", async () => {
    db.onboardingJourney.findFirst.mockResolvedValue({
      ...base({ offering: { id: "off1" } }),
      collaborators: [{ userId: "me", role: "Editor" }],
    });
    expect(await loadLearnerJourney(member, "dom-1", "j1")).toMatchObject({ role: "editor" });
    expect(db.educationApplication.count).not.toHaveBeenCalled();
  });
});

describe("access", () => {
  const owners = (...ids: string[]) => ids.map((userId) => ({ userId, role: "Owner" as const }));

  it("only lets owners and Core change access", async () => {
    db.onboardingJourneyCollaborator.findMany.mockResolvedValue([{ userId: "me", role: "Editor" }]);
    expect(await addCollaborator(member, "j1", "u2", "editor")).toMatchObject({ ok: false, status: 403 });
    expect(await addCollaborator(core, "j1", "me", "editor")).toEqual({ ok: true });
  });

  it("only adds current lab members", async () => {
    db.onboardingJourneyCollaborator.findMany.mockResolvedValue(owners("me"));
    db.user.findFirst.mockResolvedValue(null);
    expect(await addCollaborator(member, "j1", "alum", "editor")).toMatchObject({ ok: false, status: 400 });
    db.user.findFirst.mockResolvedValue({ id: "u2" });
    expect(await addCollaborator(member, "j1", "u2", "owner")).toEqual({ ok: true });
    expect(db.onboardingJourneyCollaborator.create).toHaveBeenCalledWith({ data: { journeyId: "j1", userId: "u2", role: "Owner" } });
  });

  it("keeps at least one owner", async () => {
    db.onboardingJourneyCollaborator.findMany.mockResolvedValue(owners("me"));
    expect(await setCollaboratorRole(member, "j1", "me", "editor")).toMatchObject({ ok: false, status: 400 });
    expect(await removeCollaborator(member, "j1", "me")).toMatchObject({ ok: false, status: 400 });
    db.onboardingJourneyCollaborator.findMany.mockResolvedValue(owners("me", "u2"));
    expect(await removeCollaborator(member, "j1", "me")).toEqual({ ok: true });
  });
});

describe("loadMyJourneys", () => {
  it("lists journeys the viewer owns or edits in every domain, newest first", async () => {
    db.onboardingJourney.findMany.mockResolvedValue([
      { id: "j2", draft: { title: "Figma basics" }, published: null, domain: { code: "Design", displayName: "Design" }, collaborators: [{ role: "Editor" }] },
      { id: "j1", draft: { title: "Git" }, published: { title: "Git" }, domain: { code: "Dev", displayName: "Development" }, collaborators: [{ role: "Owner" }] },
    ]);
    expect(await loadMyJourneys(member)).toEqual([
      { id: "j2", title: "Figma basics", domain: { slug: "design", name: "Design" }, role: "editor", isPublished: false },
      { id: "j1", title: "Git", domain: { slug: "dev", name: "Development" }, role: "owner", isPublished: true },
    ]);
    const args = db.onboardingJourney.findMany.mock.calls[0][0];
    expect(args.where).toEqual({ collaborators: { some: { userId: "me" } } });
    expect(args.where).not.toHaveProperty("domainId");
    expect(args.orderBy).toEqual({ updatedAt: "desc" });
  });

  it("leaves out journeys Core can manage but was never added to", async () => {
    db.onboardingJourney.findMany.mockResolvedValue([]);
    expect(await loadMyJourneys(core)).toEqual([]);
    expect(db.onboardingJourney.findMany.mock.calls[0][0].where).toEqual({ collaborators: { some: { userId: "core" } } });
  });
});

describe("loadJourneyTabs", () => {
  beforeEach(() => {
    db.projectAssignment.findMany.mockResolvedValue([]);
    db.domainEligibility.findMany.mockResolvedValue([]);
  });

  it("includes intern program domains", async () => {
    const early = { id: "dom-eb", code: "EarlyBuilders", displayName: "Early builders" };
    db.domain.findMany.mockResolvedValue([early]);
    db.onboardingJourney.findMany.mockResolvedValue([{ domainId: "dom-eb" }]);
    expect(await loadJourneyTabs(member)).toEqual({ tabs: [early], defaultDomain: early });
    expect(db.domain.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { active: true, isSystem: false } }));
  });

  it("shows a member only domains with journeys they can see or that they belong to", async () => {
    const a = { id: "dom-a", code: "a", displayName: "A" };
    const b = { id: "dom-b", code: "b", displayName: "B" };
    const c = { id: "dom-c", code: "c", displayName: "C" };
    db.domain.findMany.mockResolvedValue([a, b, c]);
    db.onboardingJourney.findMany.mockResolvedValue([{ domainId: "dom-a" }]);
    db.domainEligibility.findMany.mockResolvedValue([{ domainId: "dom-b" }]);
    expect(await loadJourneyTabs(member)).toEqual({ tabs: [a, b], defaultDomain: b });
  });

  it("shows Core and instructors every domain", async () => {
    const a = { id: "dom-a", code: "a", displayName: "A" };
    const b = { id: "dom-b", code: "b", displayName: "B" };
    db.domain.findMany.mockResolvedValue([a, b]);
    db.onboardingJourney.findMany.mockResolvedValue([]);
    expect(await loadJourneyTabs(core)).toEqual({ tabs: [a, b], defaultDomain: a });
    expect(await loadJourneyTabs(instructor)).toEqual({ tabs: [a, b], defaultDomain: a });
  });
});

describe("events", () => {
  const request = new Request("http://x");
  const actor = (userId: string) => ({ kind: "member", userId });

  it("createJourney emits journey.created with the domain", async () => {
    db.onboardingJourney.create.mockResolvedValue({ id: "new" });
    await createJourney(lead, "dom-1", request);
    expect(emit).toHaveBeenCalledExactlyOnceWith(db, {
      type: "journey.created", entityId: "new", actor: actor("lead"), data: { domainId: "dom-1" }, request,
    });
  });

  it("createJourney emits nothing when refused or when the insert throws", async () => {
    await createJourney(member, "dom-1");
    db.onboardingJourney.create.mockRejectedValueOnce(new Error("db"));
    await expect(createJourney(lead, "dom-1")).rejects.toThrow("db");
    expect(emit).not.toHaveBeenCalled();
  });

  it("createJourney uses a passed tx instead of opening one", async () => {
    const tx = { onboardingJourney: { create: vi.fn().mockResolvedValue({ id: "t" }) } };
    await createJourney(lead, "dom-1", undefined, tx as never);
    expect(db.$transaction).not.toHaveBeenCalled();
    expect(emit).toHaveBeenCalledWith(tx, expect.objectContaining({ type: "journey.created", entityId: "t" }));
  });

  it("publishJourney emits journey.published with the new version number", async () => {
    db.onboardingJourney.findUnique.mockResolvedValue(row([{ userId: "me", role: "Editor" }]));
    db.onboardingJourney.updateMany.mockResolvedValue({ count: 1 });
    db.onboardingJourneyVersion.findFirst.mockResolvedValue({ number: 2 });
    await publishJourney(member, "j1", createJourneyContent(), V1, request);
    expect(emit).toHaveBeenCalledExactlyOnceWith(db, {
      type: "journey.published", entityId: "j1", actor: actor("me"), data: { domainId: "dom-1", versionNumber: 3 }, request,
    });
  });

  it("publishJourney emits nothing on a version conflict", async () => {
    db.onboardingJourney.findUnique.mockResolvedValue(row([{ userId: "me", role: "Editor" }]));
    db.onboardingJourney.updateMany.mockResolvedValue({ count: 0 });
    expect(await publishJourney(member, "j1", createJourneyContent(), V1)).toMatchObject({ ok: false, status: 409 });
    expect(emit).not.toHaveBeenCalled();
  });

  it("unpublishJourney emits journey.unpublished and nothing if the write throws", async () => {
    const live = { title: "Live", description: "", modules: [mod("a")] };
    db.onboardingJourney.findUnique.mockResolvedValue(row([{ userId: "me", role: "Owner" }], { published: live }));
    db.onboardingJourneyVersion.findFirst.mockResolvedValue({ id: "v2", number: 2, content: live });
    await unpublishJourney(member, "j1", request);
    expect(emit).toHaveBeenCalledExactlyOnceWith(db, {
      type: "journey.unpublished", entityId: "j1", actor: actor("me"), data: { domainId: "dom-1", versionNumber: 2 }, request,
    });
    vi.mocked(emit).mockClear();
    db.onboardingJourney.update.mockRejectedValueOnce(new Error("db"));
    await expect(unpublishJourney(member, "j1")).rejects.toThrow("db");
    expect(emit).not.toHaveBeenCalled();
  });

  it("deleteJourney and discardDraft's delete path both emit journey.deleted", async () => {
    db.onboardingJourney.findUnique.mockResolvedValue(row([{ userId: "me", role: "Owner" }]));
    await deleteJourney(member, "j1", request);
    expect(emit).toHaveBeenCalledExactlyOnceWith(db, {
      type: "journey.deleted", entityId: "j1", actor: actor("me"), data: { domainId: "dom-1" }, request,
    });
    vi.mocked(emit).mockClear();
    db.onboardingJourneyVersion.findFirst.mockResolvedValue(null);
    await discardDraft(member, "j1", request);
    expect(emit).toHaveBeenCalledExactlyOnceWith(db, expect.objectContaining({ type: "journey.deleted", entityId: "j1" }));
  });

  it("deleteJourney emits nothing for a non-owner or a failed delete", async () => {
    db.onboardingJourney.findUnique.mockResolvedValue(row([{ userId: "me", role: "Editor" }]));
    await deleteJourney(member, "j1");
    db.onboardingJourney.findUnique.mockResolvedValue(row([{ userId: "me", role: "Owner" }]));
    db.onboardingJourney.delete.mockRejectedValueOnce(new Error("db"));
    await expect(deleteJourney(member, "j1")).rejects.toThrow("db");
    expect(emit).not.toHaveBeenCalled();
  });

  it("startJourney emits journey.progress.started once, and not for an existing learner", async () => {
    db.onboardingJourney.findUnique.mockResolvedValue({ published: { title: "x" }, progress: [] });
    await startJourney(member, "j1", request);
    expect(emit).toHaveBeenCalledExactlyOnceWith(db, {
      type: "journey.progress.started", entityId: "j1", actor: actor("me"), data: {}, request,
    });
    vi.mocked(emit).mockClear();
    db.onboardingJourney.findUnique.mockResolvedValue({ published: { title: "x" }, progress: [{ id: "p" }] });
    await startJourney(member, "j1");
    db.onboardingJourney.findUnique.mockResolvedValue({ published: null, progress: [] });
    await startJourney(member, "j1");
    expect(emit).not.toHaveBeenCalled();
  });

  it("startJourney does not emit when a concurrent start already created the row", async () => {
    db.onboardingJourney.findUnique.mockResolvedValue({ published: { title: "x" }, progress: [] });
    db.onboardingJourneyProgress.createMany.mockResolvedValue({ count: 0 });
    await startJourney(member, "j1");
    expect(emit).not.toHaveBeenCalled();
  });

  it("completeSteps emits only the newly completed keys", async () => {
    const withLab = { title: "J", description: "", modules: [mod("a", [], { lab: createLab() }), mod("b", ["a"])] };
    db.onboardingJourney.findUnique.mockResolvedValue({ published: withLab, progress: [{ completed: ["a#lab"] }] });
    await completeSteps(member, "j1", ["a#lab", "a"], request);
    expect(emit).toHaveBeenCalledExactlyOnceWith(db, {
      type: "journey.progress.step_completed", entityId: "j1", actor: actor("me"), data: { keys: ["a"] }, request,
    });
  });

  it("completeSteps emits nothing when nothing changed or the write throws", async () => {
    const withLab = { title: "J", description: "", modules: [mod("a", [], { lab: createLab() })] };
    db.onboardingJourney.findUnique.mockResolvedValue({ published: withLab, progress: [{ completed: ["a#lab"] }] });
    await completeSteps(member, "j1", ["a#lab"]);
    db.onboardingJourneyProgress.upsert.mockRejectedValueOnce(new Error("db"));
    await expect(completeSteps(member, "j1", ["a"])).rejects.toThrow("db");
    expect(emit).not.toHaveBeenCalled();
  });

  it("resetProgress emits only when a row was deleted", async () => {
    await resetProgress(member, "j1", request);
    expect(emit).toHaveBeenCalledExactlyOnceWith(db, {
      type: "journey.progress.reset", entityId: "j1", actor: actor("me"), data: {}, request,
    });
    vi.mocked(emit).mockClear();
    db.onboardingJourneyProgress.deleteMany.mockResolvedValue({ count: 0 });
    await resetProgress(member, "j1");
    expect(emit).not.toHaveBeenCalled();
  });

  describe("access", () => {
    const owners = (...ids: string[]) => ids.map((userId) => ({ userId, role: "Owner" as const }));

    it("addCollaborator emits journey.access.granted and skips existing collaborators", async () => {
      db.onboardingJourneyCollaborator.findMany.mockResolvedValue(owners("me"));
      db.user.findFirst.mockResolvedValue({ id: "u2" });
      await addCollaborator(member, "j1", "u2", "editor", request);
      expect(emit).toHaveBeenCalledExactlyOnceWith(db, {
        type: "journey.access.granted", entityId: "j1", actor: actor("me"), data: { userId: "u2", role: "Editor" }, request,
      });
      vi.mocked(emit).mockClear();
      await addCollaborator(member, "j1", "me", "editor");
      expect(emit).not.toHaveBeenCalled();
    });

    it("setCollaboratorRole emits journey.access.role_changed with from and to", async () => {
      db.onboardingJourneyCollaborator.findMany.mockResolvedValue(owners("me", "u2"));
      await setCollaboratorRole(member, "j1", "u2", "editor", request);
      expect(emit).toHaveBeenCalledExactlyOnceWith(db, {
        type: "journey.access.role_changed", entityId: "j1", actor: actor("me"),
        data: { userId: "u2", from: "Owner", to: "Editor" }, request,
      });
    });

    it("setCollaboratorRole emits nothing when the role is unchanged or the user has no row", async () => {
      db.onboardingJourneyCollaborator.findMany.mockResolvedValue(owners("me", "u2"));
      await setCollaboratorRole(member, "j1", "u2", "owner");
      db.onboardingJourneyCollaborator.updateMany.mockResolvedValue({ count: 0 });
      await setCollaboratorRole(member, "j1", "ghost", "editor");
      expect(emit).not.toHaveBeenCalled();
    });

    it("removeCollaborator emits journey.access.removed only when a row was removed", async () => {
      db.onboardingJourneyCollaborator.findMany.mockResolvedValue(owners("me", "u2"));
      await removeCollaborator(member, "j1", "u2", request);
      expect(emit).toHaveBeenCalledExactlyOnceWith(db, {
        type: "journey.access.removed", entityId: "j1", actor: actor("me"), data: { userId: "u2" }, request,
      });
      vi.mocked(emit).mockClear();
      db.onboardingJourneyCollaborator.deleteMany.mockResolvedValue({ count: 0 });
      await removeCollaborator(member, "j1", "ghost");
      expect(emit).not.toHaveBeenCalled();
    });
  });
});

describe("duplicating", () => {
  const copier: JourneyViewer = { ...instructor, id: "me" };
  const live = { title: "Miniseries 25F", description: "Live", recommended: true, modules: [mod("a")] };
  const draft = { title: "Miniseries 25F", description: "Draft", recommended: true, modules: [mod("a"), mod("b")] };
  const source = (extra: Record<string, unknown> = {}) => ({
    domainId: "dom-1",
    draft,
    published: live,
    publicizedAt: null,
    offering: null,
    collaborators: [{ userId: "owner", role: "Owner" }],
    ...extra,
  });

  beforeEach(() => {
    db.onboardingJourney.findUnique.mockResolvedValue(source());
    db.onboardingJourney.create.mockResolvedValue({ id: "copy" });
  });

  it("copies the live version into a new draft the viewer owns", async () => {
    const request = new Request("http://x");
    expect(await duplicateJourney(copier, "src", request)).toEqual({ ok: true, id: "copy" });
    expect(db.onboardingJourney.create).toHaveBeenCalledWith({
      data: {
        domainId: "dom-1",
        draft: { title: "Miniseries 25F (copy)", description: "Live", modules: JSON.parse(JSON.stringify([mod("a")])) },
        createdById: "me",
        collaborators: { create: { userId: "me", role: "Owner" } },
      },
      select: { id: true },
    });
    expect(emit).toHaveBeenCalledExactlyOnceWith(db, {
      type: "journey.created",
      entityId: "copy",
      actor: { kind: "member", userId: "me" },
      data: { domainId: "dom-1", copiedFromId: "src" },
      request,
    });
  });

  it("copies the draft for someone who edits the original", async () => {
    db.onboardingJourney.findUnique.mockResolvedValue(source({ collaborators: [{ userId: "me", role: "Editor" }] }));
    await duplicateJourney(copier, "src");
    const copied = db.onboardingJourney.create.mock.calls[0][0].data.draft;
    expect(copied.description).toBe("Draft");
    expect(copied.modules.map((m: { id: string }) => m.id)).toEqual(["a", "b"]);
  });

  it("names an untitled journey and never carries over recommended", async () => {
    db.onboardingJourney.findUnique.mockResolvedValue(source({ published: { ...live, title: "  " } }));
    await duplicateJourney(copier, "src");
    const copied = db.onboardingJourney.create.mock.calls[0][0].data.draft;
    expect(copied.title).toBe("Untitled journey (copy)");
    expect(copied).not.toHaveProperty("recommended");
  });

  it("hides an unpublished journey the viewer doesn't edit", async () => {
    db.onboardingJourney.findUnique.mockResolvedValue(source({ published: null }));
    expect(await duplicateJourney(copier, "src")).toEqual({ ok: false, status: 404, error: "Journey not found." });
    db.onboardingJourney.findUnique.mockResolvedValue(null);
    expect(await duplicateJourney(copier, "src")).toMatchObject({ ok: false, status: 404 });
    expect(db.onboardingJourney.create).not.toHaveBeenCalled();
  });

  it("lets only the course's people copy a course-only journey", async () => {
    db.onboardingJourney.findUnique.mockResolvedValue(source({ offering: { id: "off1" } }));
    db.instructorAssignment.findFirst.mockResolvedValue(null);
    db.educationApplication.count.mockResolvedValue(0);
    expect(await duplicateJourney(copier, "src")).toMatchObject({ ok: false, status: 404 });
    db.instructorAssignment.findFirst.mockResolvedValue({ id: "ia" });
    expect(await runWithoutElevatedRoles(() => duplicateJourney(copier, "src"))).toMatchObject({ ok: false, status: 404 });
    expect(await duplicateJourney(copier, "src")).toEqual({ ok: true, id: "copy" });
  });

  it("copies a course journey that is also listed in Journeys", async () => {
    db.onboardingJourney.findUnique.mockResolvedValue(source({ offering: { id: "off1" }, publicizedAt: new Date() }));
    expect(await duplicateJourney(copier, "src")).toEqual({ ok: true, id: "copy" });
    expect(db.instructorAssignment.findFirst).not.toHaveBeenCalled();
  });

  it("refuses members who aren't Core, a lead or an instructor", async () => {
    expect(await duplicateJourney(member, "src")).toEqual({
      ok: false,
      status: 403,
      error: "You can't duplicate journeys in this domain.",
    });
    expect(db.onboardingJourney.create).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
  });

  it("emits nothing when the insert fails", async () => {
    db.onboardingJourney.create.mockRejectedValueOnce(new Error("db"));
    await expect(duplicateJourney(copier, "src")).rejects.toThrow("db");
    expect(emit).not.toHaveBeenCalled();
  });
});
