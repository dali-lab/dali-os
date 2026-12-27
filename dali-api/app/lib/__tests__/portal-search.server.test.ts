import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server");

import { prisma } from "~/lib/db.server";
import { PER_CATEGORY_CAP } from "~/lib/search";
import { runPortalSearch } from "~/lib/portal-search.server";

const db = prisma as unknown as Record<string, Record<string, ReturnType<typeof vi.fn>>>;
const USER = "student-1";
const like = (w: string) => ({ contains: w, mode: "insensitive" });
const at = (iso: string) => new Date(iso);

function application(over: {
  id?: string;
  cycleId?: string;
  cycleName?: string;
  cycleStatus?: string;
  updates?: string[];
  roles?: string[];
}) {
  return {
    id: over.id ?? "app-1",
    updatedAt: at("2026-10-01T00:00:00Z"),
    statusUpdates: (over.updates ?? []).map((newStatus, i) => ({
      newStatus,
      createdAt: new Date(Date.UTC(2026, 9, 1 + i)),
    })),
    applicationCycle: {
      id: over.cycleId ?? "cyc-1",
      name: over.cycleName ?? "Fall 2026",
      closeDate: null,
      statusUpdates: [{ newStatus: over.cycleStatus ?? "Open" }],
      domains: [],
    },
    domainApplications: (over.roles ?? []).map((name) => ({ domain: { name } })),
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  for (const model of ["application", "educationOffering", "educationApplication", "page", "projectFile", "educationAssignment"]) {
    db[model].findMany.mockResolvedValue([]);
  }
});

describe("runPortalSearch", () => {
  it("returns nothing and reads nothing for a query under two characters", async () => {
    expect(await runPortalSearch({ userId: USER, q: " a " })).toEqual([]);
    for (const model of ["application", "educationOffering", "educationApplication"]) {
      expect(db[model].findMany).not.toHaveBeenCalled();
    }
  });

  describe("hiring applications", () => {
    it("reads only the caller's own student-cycle applications", async () => {
      await runPortalSearch({ userId: USER, q: "fall" });
      const args = db.application.findMany.mock.calls[0][0];
      expect(args.where).toEqual({ userId: USER, applicationCycle: { applicants: "Students" } });
      expect(args.take).toBeGreaterThan(0);
    });

    it("matches the cycle name and links a submitted application to the tracker", async () => {
      db.application.findMany.mockResolvedValue([
        application({ updates: ["Submitted"], roles: ["Design", "Fullstack Development"] }),
        application({ id: "app-2", cycleId: "cyc-2", cycleName: "Winter 2027" }),
      ]);
      const results = await runPortalSearch({ userId: USER, q: "fall" });
      expect(results).toEqual([
        {
          type: "cycle",
          id: "app-1",
          title: "Fall 2026",
          subtitle: "Application submitted · Design · Fullstack Development",
          url: "/portal/hiring?cycle=cyc-1",
          changedAt: "2026-10-01T00:00:00.000Z",
        },
      ]);
    });

    it("matches a role name", async () => {
      db.application.findMany.mockResolvedValue([application({ updates: ["Submitted"], roles: ["Design"] })]);
      const results = await runPortalSearch({ userId: USER, q: "design" });
      expect(results.map((r) => r.id)).toEqual(["app-1"]);
    });

    it("opens the form for a draft in an open cycle", async () => {
      db.application.findMany.mockResolvedValue([application({})]);
      const [r] = await runPortalSearch({ userId: USER, q: "fall" });
      expect(r.url).toBe("/portal/apply/cyc-1");
      expect(r.subtitle).toBe("Application draft");
    });

    it("links a draft in a closed cycle to the tracker", async () => {
      db.application.findMany.mockResolvedValue([application({ cycleStatus: "UnderReview" })]);
      const [r] = await runPortalSearch({ userId: USER, q: "fall" });
      expect(r.url).toBe("/portal/hiring?cycle=cyc-1");
    });

    it("shows a withdrawal as the latest status", async () => {
      db.application.findMany.mockResolvedValue([application({ updates: ["Submitted", "Withdrawn"] })]);
      const [r] = await runPortalSearch({ userId: USER, q: "fall" });
      expect(r.subtitle).toBe("Application withdrawn");
    });

    it("caps the results", async () => {
      db.application.findMany.mockResolvedValue(
        Array.from({ length: 9 }, (_, i) => application({ id: `app-${i}`, cycleName: `Fall ${2020 + i}` })),
      );
      const results = await runPortalSearch({ userId: USER, q: "fall" });
      expect(results).toHaveLength(PER_CATEGORY_CAP);
    });
  });

  describe("education offerings", () => {
    it("only reads published or past offerings, or ones the caller applied to", async () => {
      await runPortalSearch({ userId: USER, q: "intro figma" });
      const args = db.educationOffering.findMany.mock.calls[0][0];
      expect(args.where).toEqual({
        AND: [{ OR: [{ title: like("intro") }] }, { OR: [{ title: like("figma") }] }],
        OR: [
          { status: { in: ["Published", "Archived"] } },
          { applications: { some: { applicantUserId: USER } } },
        ],
      });
      expect(args.take).toBeGreaterThan(0);
    });

    it("links to the portal offering page", async () => {
      db.educationOffering.findMany.mockResolvedValue([
        { id: "off-1", title: "Intro to Figma", type: "Workshop", iconEmoji: null, status: "Published", createdAt: at("2026-09-01") },
        { id: "off-2", title: "Figma basics", type: "Miniseries", iconEmoji: "🎨", status: "Archived", createdAt: at("2025-09-01") },
      ]);
      const results = await runPortalSearch({ userId: USER, q: "figma" });
      expect(results).toEqual([
        { type: "education", id: "off-2", title: "Figma basics", subtitle: "Miniseries · Past", url: "/portal/education/off-2", iconEmoji: "🎨" },
        { type: "education", id: "off-1", title: "Intro to Figma", subtitle: "Workshop", url: "/portal/education/off-1", iconEmoji: null },
      ]);
    });
  });

  describe("enrolled course content", () => {
    it("skips course content when the caller is enrolled in nothing", async () => {
      await runPortalSearch({ userId: USER, q: "week" });
      expect(db.educationApplication.findMany.mock.calls[0][0].where).toEqual({ applicantUserId: USER, status: "Approved" });
      expect(db.page.findMany).not.toHaveBeenCalled();
      expect(db.projectFile.findMany).not.toHaveBeenCalled();
      expect(db.educationAssignment.findMany).not.toHaveBeenCalled();
    });

    it("searches only the enrolled courses' pages, files and assignments", async () => {
      db.educationApplication.findMany.mockResolvedValue([{ offering: { id: "off-1", title: "Intro to Figma" } }]);
      db.page.findMany.mockResolvedValue([
        { id: "pg-1", title: "Week 1 notes", workspaceId: "off-1", iconEmoji: null, updatedAt: at("2026-10-02") },
      ]);
      db.projectFile.findMany.mockResolvedValue([
        { id: "f-1", title: "Week 1 slides.pdf", workspaceId: "off-1", updatedAt: at("2026-10-01") },
      ]);
      db.educationAssignment.findMany.mockResolvedValue([
        { id: "as-1", title: "Week 1 mockup", dueAt: at("2026-10-03"), offeringId: null, session: { offeringId: "off-1" } },
        { id: "as-x", title: "Week 1 elsewhere", dueAt: null, offeringId: "off-9", session: null },
      ]);

      const results = await runPortalSearch({ userId: USER, q: "week 1" });

      const scope = { workspaceType: "EducationOffering", workspaceId: { in: ["off-1"] }, archivedAt: null };
      expect(db.page.findMany.mock.calls[0][0].where).toMatchObject({ ...scope, kind: { not: "Folder" } });
      expect(db.projectFile.findMany.mock.calls[0][0].where).toMatchObject(scope);
      expect(db.educationAssignment.findMany.mock.calls[0][0].where.OR).toEqual([
        { offeringId: { in: ["off-1"] } },
        { session: { offeringId: { in: ["off-1"] } } },
      ]);
      expect(results).toEqual([
        { type: "education", id: "as-1", title: "Week 1 mockup", subtitle: "Assignment · Intro to Figma", url: "/portal/education/off-1/assignments/as-1", iconEmoji: undefined },
        { type: "education", id: "pg-1", title: "Week 1 notes", subtitle: "Page · Intro to Figma", url: "/portal/education/off-1/page/pg-1", iconEmoji: null },
        { type: "education", id: "f-1", title: "Week 1 slides.pdf", subtitle: "File · Intro to Figma", url: "/portal/education/off-1/file/f-1", iconEmoji: undefined },
      ]);
    });

    it("caps course content across pages, files and assignments", async () => {
      db.educationApplication.findMany.mockResolvedValue([{ offering: { id: "off-1", title: "Course" } }]);
      db.page.findMany.mockResolvedValue(
        Array.from({ length: 4 }, (_, i) => ({ id: `pg-${i}`, title: `Week ${i}`, workspaceId: "off-1", iconEmoji: null, updatedAt: at("2026-10-01") })),
      );
      db.projectFile.findMany.mockResolvedValue(
        Array.from({ length: 4 }, (_, i) => ({ id: `f-${i}`, title: `Week ${i}.pdf`, workspaceId: "off-1", updatedAt: at("2026-10-01") })),
      );
      const results = await runPortalSearch({ userId: USER, q: "week" });
      expect(results).toHaveLength(PER_CATEGORY_CAP);
      for (const model of ["page", "projectFile", "educationAssignment"]) {
        expect(db[model].findMany.mock.calls[0][0].take).toBeGreaterThan(0);
      }
    });
  });

  it("returns every category together", async () => {
    db.application.findMany.mockResolvedValue([application({ cycleName: "Design cycle" })]);
    db.educationOffering.findMany.mockResolvedValue([
      { id: "off-1", title: "Design sprint", type: "Workshop", iconEmoji: null, status: "Published", createdAt: at("2026-09-01") },
    ]);
    const results = await runPortalSearch({ userId: USER, q: "design" });
    expect(results.map((r) => `${r.type}:${r.id}`)).toEqual(["cycle:app-1", "education:off-1"]);
  });
});
