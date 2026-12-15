import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

vi.mock("~/lib/db.server", () => ({
  prisma: { project: { findUnique: vi.fn() }, educationOffering: { findUnique: vi.fn() } },
}));

import { prisma } from "~/lib/db.server";
import { runWithoutElevatedRoles } from "~/lib/elevated-roles.server";
import { isReadOnlySpace, offeringSpaceState, projectSpaceState } from "../space-access.server";

const db = prisma as any;
const DAY = 86_400_000;
const ended = { term: { endDate: new Date(Date.now() - 30 * DAY) } };
const running = { term: { endDate: new Date(Date.now() + 30 * DAY) } };

beforeEach(() => vi.resetAllMocks());
afterEach(() => vi.useRealTimers());

describe("projectSpaceState", () => {
  it("is open for a project that does not exist", async () => {
    db.project.findUnique.mockResolvedValue(null);
    expect(await projectSpaceState("u", "p")).toEqual({ archived: false, earlierOnly: false, pastReader: false });
  });

  it("marks an Archived project", async () => {
    db.project.findUnique.mockResolvedValue({ status: "Archived", assignments: [], projectTerms: [] });
    expect((await projectSpaceState("u", "p")).archived).toBe(true);
    db.project.findUnique.mockResolvedValue({ status: "Paused", assignments: [], projectTerms: [] });
    expect((await projectSpaceState("u", "p")).archived).toBe(false);
  });

  it("treats someone with only ended terms as an earlier-term member who can still read", async () => {
    db.project.findUnique.mockResolvedValue({ status: "Active", assignments: [ended, ended], projectTerms: [] });
    expect(await projectSpaceState("u", "p")).toEqual({ archived: false, earlierOnly: true, pastReader: true });
  });

  it("does not call someone on the current term an earlier-term member", async () => {
    db.project.findUnique.mockResolvedValue({ status: "Active", assignments: [ended, running], projectTerms: [] });
    expect(await projectSpaceState("u", "p")).toEqual({ archived: false, earlierOnly: false, pastReader: true });
  });

  it("lets a PI with no assignment read", async () => {
    db.project.findUnique.mockResolvedValue({ status: "Archived", assignments: [], projectTerms: [{ termId: "t" }] });
    expect(await projectSpaceState("u", "p")).toEqual({ archived: true, earlierOnly: false, pastReader: true });
  });

  it("asks only about the viewer's own rows", async () => {
    db.project.findUnique.mockResolvedValue(null);
    await projectSpaceState("viewer-1", "p-1");
    const select = db.project.findUnique.mock.calls[0][0].select;
    expect(select.assignments.where).toEqual({ userId: "viewer-1" });
    expect(select.projectTerms.where).toEqual({ piUserId: "viewer-1" });
  });

  it("reads once per request", async () => {
    db.project.findUnique.mockResolvedValue(null);
    const request = new Request("http://x.test/");
    await Promise.all([projectSpaceState("u", "p", request), projectSpaceState("u", "p", request)]);
    expect(db.project.findUnique).toHaveBeenCalledTimes(1);
  });
});

describe("offeringSpaceState", () => {
  it("lets instructors and Approved applicants read an Archived course", async () => {
    db.educationOffering.findUnique.mockResolvedValue({ status: "Archived", instructors: [{ id: "i" }], applications: [] });
    expect(await offeringSpaceState("u", "o")).toEqual({ archived: true, instructor: true, pastReader: true });
    db.educationOffering.findUnique.mockResolvedValue({ status: "Archived", instructors: [], applications: [{ id: "a" }] });
    expect(await offeringSpaceState("u", "o")).toEqual({ archived: true, instructor: false, pastReader: true });
  });

  it("only counts Approved applications", async () => {
    db.educationOffering.findUnique.mockResolvedValue(null);
    await offeringSpaceState("u", "o");
    expect(db.educationOffering.findUnique.mock.calls[0][0].select.applications.where).toEqual({
      applicantUserId: "u",
      status: "Approved",
    });
  });

  it("does not count an instructor post for a member-only caller, and keeps the two answers apart in one request", async () => {
    db.educationOffering.findUnique.mockResolvedValue({ status: "Published", instructors: [{ id: "i" }], applications: [] });
    const request = new Request("http://x.test/");
    expect((await offeringSpaceState("u", "o", request)).instructor).toBe(true);
    expect(await runWithoutElevatedRoles(() => offeringSpaceState("u", "o", request))).toEqual({
      archived: false,
      instructor: false,
      pastReader: false,
    });
    expect((await offeringSpaceState("u", "o", request)).instructor).toBe(true);
  });

  it("keeps an Approved applicant's past access for a member-only caller", async () => {
    db.educationOffering.findUnique.mockResolvedValue({ status: "Archived", instructors: [{ id: "i" }], applications: [{ id: "a" }] });
    expect(await runWithoutElevatedRoles(() => offeringSpaceState("u", "o"))).toEqual({
      archived: true,
      instructor: false,
      pastReader: true,
    });
  });

  it("gives someone with neither role no past access", async () => {
    db.educationOffering.findUnique.mockResolvedValue({ status: "Published", instructors: [], applications: [] });
    expect(await offeringSpaceState("u", "o")).toEqual({ archived: false, instructor: false, pastReader: false });
  });
});

describe("isReadOnlySpace", () => {
  it("is true only for ended projects and courses", async () => {
    db.project.findUnique.mockResolvedValue({ status: "Archived", assignments: [], projectTerms: [] });
    db.educationOffering.findUnique.mockResolvedValue({ status: "Archived", instructors: [], applications: [] });
    expect(await isReadOnlySpace("u", "Project", "p")).toBe(true);
    expect(await isReadOnlySpace("u", "EducationOffering", "o")).toBe(true);
    expect(await isReadOnlySpace("u", "Lab", null)).toBe(false);
    expect(await isReadOnlySpace("u", "Project", null)).toBe(false);
  });
});
