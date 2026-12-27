import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server");

import { prisma } from "~/lib/db.server";
import { loadMyLabSite, renderLabSitePage, saveMyLabSite } from "../lab-site.server";
import type { JourneyViewer } from "../journeys.server";
import { mod } from "./fixtures";

const db = prisma as unknown as Record<string, Record<string, ReturnType<typeof vi.fn>>>;
const viewer: JourneyViewer = { id: "u1", isCore: false, isInstructor: false, leadDomainIds: [] };
const lab = { title: "Lab", intro: "", files: {}, steps: [] };
const content = (extra: object) => ({ title: "J", description: "", modules: [mod("m1", [], extra)] });
const where = { journeyId_moduleId_userId: { journeyId: "j1", moduleId: "m1", userId: "u1" } };

beforeEach(() => {
  vi.resetAllMocks();
  db.onboardingJourney.findUnique.mockResolvedValue({ published: content({ lab }), progress: [] });
  db.onboardingLabSite.upsert.mockResolvedValue({ id: "s1" });
});

describe("saveMyLabSite", () => {
  it("saves the viewer's files and returns the site's id", async () => {
    const files = { "index.html": "hi" };
    expect(await saveMyLabSite(viewer, "j1", "m1", files)).toEqual({ ok: true, siteId: "s1" });
    expect(db.onboardingLabSite.upsert).toHaveBeenCalledWith(
      expect.objectContaining({ where, create: { journeyId: "j1", moduleId: "m1", userId: "u1", files }, update: { files } }),
    );
  });
  it("uses the version a learner is pinned to", async () => {
    db.onboardingJourney.findUnique.mockResolvedValue({ published: null, progress: [{ version: { content: content({ lab }) } }] });
    expect(await saveMyLabSite(viewer, "j1", "m1", {})).toMatchObject({ ok: true });
  });
  it.each([
    ["the journey is missing", null],
    ["it isn't published", { published: null, progress: [] }],
    ["the module has no code lab", { published: content({}), progress: [] }],
  ])("refuses when %s", async (_, row) => {
    db.onboardingJourney.findUnique.mockResolvedValue(row);
    expect(await saveMyLabSite(viewer, "j1", "m1", {})).toMatchObject({ ok: false, status: 404 });
    expect(db.onboardingLabSite.upsert).not.toHaveBeenCalled();
  });
  it("refuses files that are too big", async () => {
    expect(await saveMyLabSite(viewer, "j1", "m1", { "a.js": "x".repeat(1_000_001) })).toMatchObject({ ok: false, status: 413 });
    expect(db.onboardingLabSite.upsert).not.toHaveBeenCalled();
  });
});

describe("loadMyLabSite", () => {
  it("reads only the viewer's own row", async () => {
    db.onboardingLabSite.findUnique.mockResolvedValue(null);
    expect(await loadMyLabSite(viewer, "j1", "m1")).toBeNull();
    expect(db.onboardingLabSite.findUnique).toHaveBeenCalledWith(expect.objectContaining({ where }));
  });
});

describe("renderLabSitePage", () => {
  beforeEach(() => {
    db.onboardingLabSite.findFirst.mockResolvedValue({ files: { "index.html": "<p>home</p>", "about.html": "<p>about</p>", "a.js": "1" } });
  });
  it("looks the site up by its owner", async () => {
    db.onboardingLabSite.findFirst.mockResolvedValue(null);
    expect(await renderLabSitePage("u2", "s1", "")).toBeNull();
    expect(db.onboardingLabSite.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { id: "s1", userId: "u2" } }));
  });
  it("serves index.html and other pages", async () => {
    expect(await renderLabSitePage("u1", "s1", "")).toContain("home");
    expect(await renderLabSitePage("u1", "s1", "about.html")).toContain("about");
  });
  it.each(["missing.html", "a.js", "constructor", "../index.html"])("has no page at %s", async (path) => {
    expect(await renderLabSitePage("u1", "s1", path)).toBeNull();
  });
});
