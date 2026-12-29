import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/roles", () => ({ currentTerm: vi.fn() }));
vi.mock("~/lib/dartmouth-sections.server", () => ({
  loadTermOfferings: vi.fn(),
  SectionsNotFoundError: class extends Error {
    message = "returned 404";
  },
}));
vi.mock("~/lib/notify.server", () => ({ notify: vi.fn() }));

import { prisma } from "~/lib/db.server";
import { currentTerm } from "~/lib/roles";
import { loadTermOfferings, SectionsNotFoundError } from "~/lib/dartmouth-sections.server";
import { notify } from "~/lib/notify.server";
import { runTimetableSync } from "~/jobs/timetable-sync.server";
import { offeringFingerprint } from "~/lib/class-pending-change.server";

const mockPrisma = prisma as unknown as Record<string, Record<string, ReturnType<typeof vi.fn>>>;
const mockTx = prisma.$transaction as unknown as ReturnType<typeof vi.fn>;
const mockCurrentTerm = currentTerm as unknown as ReturnType<typeof vi.fn>;
const mockLoad = loadTermOfferings as unknown as ReturnType<typeof vi.fn>;
const mockNotify = notify as unknown as ReturnType<typeof vi.fn>;

const ctx = (over: Partial<{ maxTermsPerRun: number; requestSpacingMs: number }> = {}) => ({
  now: new Date("2026-09-05T12:00:00Z"),
  lastSuccessAt: null,
  settings: { maxTermsPerRun: 6, requestSpacingMs: 0, ...over },
});

const session = (over: Record<string, unknown> = {}) => ({
  days: [1, 3, 5],
  startMin: 850,
  endMin: 915,
  isXHour: false,
  building: "Kemeny",
  room: "105",
  startDate: null,
  endDate: null,
  ...over,
});

const row = (over: Record<string, unknown> = {}) => ({
  termId: "t-fall",
  crn: "91932",
  subject: "COSC",
  number: "52",
  title: "Full-Stack Web Development",
  periodCode: "2",
  sessions: [session()],
  ...over,
});

const storedMeeting = { kind: "main", days: [1, 3, 5], startMin: 850, endMin: 915, location: "Kemeny 008" };
const savedClass = (over: Record<string, unknown> = {}) => ({
  id: "mc1",
  userId: "u1",
  title: "COSC 52 — Full-Stack Web Development",
  offeringCrn: "91932",
  meetings: [storedMeeting],
  keptOfferingFingerprint: null,
  ...over,
});

const loaded = (rows: unknown[]) => ({ rows, courseLookupsFailed: 0, nameLookupsFailed: 0 });

beforeEach(() => {
  vi.clearAllMocks();
  mockCurrentTerm.mockResolvedValue({ id: "t-fall", code: "26F", sortKey: 20264 });
  mockPrisma.term.findMany.mockResolvedValue([{ id: "t-fall", code: "26F" }]);
  mockPrisma.courseOffering.groupBy.mockResolvedValue([]);
  mockPrisma.courseOffering.findMany.mockResolvedValue([]);
  mockPrisma.memberClass.findMany.mockResolvedValue([]);
  mockTx.mockResolvedValue([]);
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("runTimetableSync", () => {
  it("replaces a term's catalog atomically", async () => {
    mockLoad.mockResolvedValue(loaded([row()]));

    const result = await runTimetableSync(ctx());

    expect(mockLoad).toHaveBeenCalledWith("t-fall", "202609", expect.any(Date), expect.anything());
    expect(mockPrisma.courseOffering.deleteMany).toHaveBeenCalledWith({ where: { termId: "t-fall" } });
    expect(mockPrisma.courseOffering.createMany.mock.calls[0][0].data).toHaveLength(1);
    expect(result.items).toBe(1);
  });

  it("seeds known names and course data from the term's existing rows", async () => {
    mockPrisma.courseOffering.findMany.mockResolvedValue([
      {
        courseId: "C.1",
        courseSyncedAt: new Date("2026-09-01T00:00:00Z"),
        title: "Full",
        shortTitle: "Short",
        description: "D",
        prerequisites: null,
        distributives: ["QDS"],
        worldCulture: null,
        instructors: [{ netid: "a1", name: "Ada", isPrimary: true }],
      },
    ]);
    mockLoad.mockResolvedValue(loaded([row()]));

    await runTimetableSync(ctx());

    const known = mockLoad.mock.calls[0][3];
    expect(known.names.get("a1")).toBe("Ada");
    expect(known.courses.get("C.1").info).toMatchObject({ fullTitle: "Full", description: "D", distributives: ["QDS"] });
  });

  it("respects the per-run term cap and reports the rest as deferred", async () => {
    mockPrisma.term.findMany.mockResolvedValue([
      { id: "t-fall", code: "26F" },
      { id: "t-winter", code: "27W" },
      { id: "t-spring", code: "27S" },
    ]);
    mockLoad.mockResolvedValue(loaded([row()]));

    const result = await runTimetableSync(ctx({ maxTermsPerRun: 2 }));

    expect(mockLoad).toHaveBeenCalledTimes(2);
    expect(result.note).toContain("1 deferred");
  });

  it("throws, keeping existing rows, when the only term returns nothing", async () => {
    mockLoad.mockResolvedValue(loaded([]));

    await expect(runTimetableSync(ctx())).rejects.toThrow("Timetable sync failed: term 26F: 202609 returned no rows");
    expect(mockTx).not.toHaveBeenCalled();
  });

  it("throws when every term fails", async () => {
    mockPrisma.term.findMany.mockResolvedValue([
      { id: "t-fall", code: "26F" },
      { id: "t-winter", code: "27W" },
    ]);
    mockLoad.mockRejectedValue(new Error("api down"));

    await expect(runTimetableSync(ctx())).rejects.toThrow(/sync failed: term 26F: api down.*term 27W: api down/);
    expect(mockTx).not.toHaveBeenCalled();
  });

  it("keeps the failed term's rows and reports it when another term syncs", async () => {
    mockPrisma.term.findMany.mockResolvedValue([
      { id: "t-fall", code: "26F" },
      { id: "t-winter", code: "27W" },
    ]);
    mockLoad.mockRejectedValueOnce(new Error("api down")).mockResolvedValueOnce(loaded([row({ termId: "t-winter" })]));

    const result = await runTimetableSync(ctx());

    expect(mockTx).toHaveBeenCalledTimes(1);
    expect(mockPrisma.courseOffering.deleteMany).toHaveBeenCalledWith({ where: { termId: "t-winter" } });
    expect(result).toMatchObject({ items: 1, failed: 1, errors: ["term 26F: api down"] });
    expect(result.note).toContain("1/2 terms synced");
  });

  it("reports course lookups that failed without failing the term", async () => {
    mockLoad.mockResolvedValue({ rows: [row()], courseLookupsFailed: 3, nameLookupsFailed: 0 });
    const result = await runTimetableSync(ctx());
    expect(result).toMatchObject({ items: 1, failed: 0 });
    expect(result.note).toContain("3 course lookups failed");
  });

  it("keeps a completed sync and counts the alert lookup failing on its own", async () => {
    mockLoad.mockResolvedValue(loaded([row()]));
    mockPrisma.memberClass.findMany.mockRejectedValue(new Error("db blip"));

    const result = await runTimetableSync(ctx());

    expect(mockTx).toHaveBeenCalledTimes(1);
    expect(result).toMatchObject({ items: 1, failed: 1, errors: ["term 26F change alerts: db blip"] });
    expect(result.note).toContain("1/1 term synced");
  });

  it("syncs the current term first even when upcoming terms have never synced", async () => {
    mockPrisma.term.findMany.mockResolvedValue([
      { id: "t-fall", code: "26F" },
      { id: "t-winter", code: "27W" },
      { id: "t-spring", code: "27S" },
      { id: "t-summer", code: "27X" },
    ]);
    mockPrisma.courseOffering.groupBy.mockResolvedValue([{ termId: "t-fall", _max: { syncedAt: new Date("2026-09-05T00:00:00Z") } }]);
    mockLoad.mockResolvedValue(loaded([row()]));

    const result = await runTimetableSync(ctx({ maxTermsPerRun: 2 }));

    expect(mockLoad.mock.calls.map((c) => c[0])).toEqual(["t-fall", "t-winter"]);
    expect(result.note).toContain("2 deferred");
  });

  it("orders upcoming terms stalest first after the current term", async () => {
    mockPrisma.term.findMany.mockResolvedValue([
      { id: "t-fall", code: "26F" },
      { id: "t-winter", code: "27W" },
      { id: "t-spring", code: "27S" },
    ]);
    mockPrisma.courseOffering.groupBy.mockResolvedValue([
      { termId: "t-winter", _max: { syncedAt: new Date("2026-09-04T00:00:00Z") } },
      { termId: "t-spring", _max: { syncedAt: new Date("2026-09-01T00:00:00Z") } },
    ]);
    mockLoad.mockResolvedValue(loaded([row()]));

    await runTimetableSync(ctx());

    expect(mockLoad.mock.calls.map((c) => c[0])).toEqual(["t-fall", "t-spring", "t-winter"]);
  });

  it("notes upcoming terms with no sections as not published, without failing", async () => {
    mockPrisma.term.findMany.mockResolvedValue([
      { id: "t-fall", code: "26F" },
      { id: "t-winter", code: "27W" },
      { id: "t-spring", code: "27S" },
    ]);
    mockLoad.mockResolvedValueOnce(loaded([row()])).mockResolvedValue(loaded([]));

    const result = await runTimetableSync(ctx());

    expect(mockTx).toHaveBeenCalledTimes(1);
    expect(result).toMatchObject({ items: 1, failed: 0 });
    expect(result.note).toContain("1/3 terms synced, not published yet: 27W, 27S");
  });

  it("notes a 404 on a never-synced upcoming term as not published, without failing", async () => {
    mockPrisma.term.findMany.mockResolvedValue([
      { id: "t-fall", code: "26F" },
      { id: "t-winter", code: "27W" },
    ]);
    mockLoad.mockResolvedValueOnce(loaded([row()])).mockRejectedValue(new SectionsNotFoundError());

    const result = await runTimetableSync(ctx());

    expect(mockTx).toHaveBeenCalledTimes(1);
    expect(result).toMatchObject({ items: 1, failed: 0, errors: [] });
    expect(result.note).toContain("1/2 terms synced, not published yet: 27W");
  });

  it("still fails an upcoming term that 404s after it has synced before", async () => {
    mockPrisma.term.findMany.mockResolvedValue([
      { id: "t-fall", code: "26F" },
      { id: "t-winter", code: "27W" },
    ]);
    mockPrisma.courseOffering.findMany.mockResolvedValue([
      { courseId: null, courseSyncedAt: null, title: "T", instructors: [] },
    ]);
    mockLoad.mockResolvedValueOnce(loaded([row()])).mockRejectedValue(new SectionsNotFoundError());

    const result = await runTimetableSync(ctx());

    expect(mockTx).toHaveBeenCalledTimes(1);
    expect(result).toMatchObject({ failed: 1, errors: ["term 27W: returned 404"] });
  });

  it("still fails when the current term 404s, even if it has never synced", async () => {
    mockLoad.mockRejectedValue(new SectionsNotFoundError());

    await expect(runTimetableSync(ctx())).rejects.toThrow("term 26F: returned 404");
  });

  it("succeeds with a note when only unpublished upcoming terms are in the term list", async () => {
    mockCurrentTerm.mockResolvedValue({ id: "t-fall", code: "26F", sortKey: 20264 });
    mockPrisma.term.findMany.mockResolvedValue([{ id: "t-winter", code: "27W" }]);
    mockLoad.mockResolvedValue(loaded([]));

    const result = await runTimetableSync(ctx());

    expect(result).toMatchObject({ items: 0, failed: 0 });
    expect(result.note).toContain("not published yet: 27W");
  });

  it("still fails when the current term is empty, even if upcoming terms are unpublished", async () => {
    mockPrisma.term.findMany.mockResolvedValue([
      { id: "t-fall", code: "26F" },
      { id: "t-winter", code: "27W" },
    ]);
    mockLoad.mockResolvedValue(loaded([]));

    await expect(runTimetableSync(ctx())).rejects.toThrow("Timetable sync failed: term 26F: 202609 returned no rows");
    expect(mockTx).not.toHaveBeenCalled();
  });

  it("no-ops without a current term", async () => {
    mockCurrentTerm.mockResolvedValue(null);
    expect(await runTimetableSync(ctx())).toEqual({ items: 0, note: "no current term" });
    expect(mockLoad).not.toHaveBeenCalled();
  });
});

describe("class change alerts", () => {
  const newFingerprint = offeringFingerprint([session()]);

  beforeEach(() => {
    mockLoad.mockResolvedValue(loaded([row()]));
  });

  it("alerts a member whose stored room differs from the synced section", async () => {
    mockPrisma.memberClass.findMany.mockResolvedValue([savedClass()]);

    const result = await runTimetableSync(ctx());

    expect(mockNotify).toHaveBeenCalledTimes(1);
    const arg = mockNotify.mock.calls[0][0];
    expect(arg).toMatchObject({
      eventType: "class.schedule_changed",
      recipients: [{ userId: "u1" }],
      message: {
        vars: {
          itemTitle: "COSC 52 Full-Stack Web Development",
          itemDetail: "Room is now Kemeny 105 (was Kemeny 008).",
        },
        link: "/calendar?settings=classes",
        dedupKey: `class-change:mc1:${newFingerprint}`,
      },
    });
    expect(result.note).toContain("1 change alert");
  });

  it("alerts on a time change", async () => {
    mockPrisma.memberClass.findMany.mockResolvedValue([
      savedClass({ meetings: [{ ...storedMeeting, location: "Kemeny 105", days: [2, 4], startMin: 625, endMin: 675 }] }),
    ]);

    await runTimetableSync(ctx());

    expect(mockNotify.mock.calls[0][0].message.vars.itemDetail).toBe(
      "Time is now Mon, Wed, Fri 2:10 to 3:15 pm (was Tue, Thu 10:25 to 11:15 am).",
    );
  });

  it("does not alert when the stored class already matches", async () => {
    mockPrisma.memberClass.findMany.mockResolvedValue([
      savedClass({ meetings: [{ ...storedMeeting, location: "Kemeny 105" }] }),
    ]);
    await runTimetableSync(ctx());
    expect(mockNotify).not.toHaveBeenCalled();
  });

  it("does not alert when the member kept their version", async () => {
    mockPrisma.memberClass.findMany.mockResolvedValue([savedClass({ keptOfferingFingerprint: newFingerprint })]);
    await runTimetableSync(ctx());
    expect(mockNotify).not.toHaveBeenCalled();
  });

  it("alerts again when Dartmouth changes after the member kept a version", async () => {
    mockPrisma.memberClass.findMany.mockResolvedValue([savedClass({ keptOfferingFingerprint: "olderversion" })]);
    await runTimetableSync(ctx());
    expect(mockNotify).toHaveBeenCalledTimes(1);
  });

  it("uses one dedup key per distinct section version", async () => {
    mockPrisma.memberClass.findMany.mockResolvedValue([savedClass()]);
    await runTimetableSync(ctx());
    mockLoad.mockResolvedValue(loaded([row({ sessions: [session({ room: "200" })] })]));
    await runTimetableSync(ctx());

    const keys = mockNotify.mock.calls.map((c) => c[0].message.dedupKey);
    expect(new Set(keys).size).toBe(2);
    expect(keys[0]).toBe(`class-change:mc1:${newFingerprint}`);
  });

  it("does not alert a class that is not from the timetable section list", async () => {
    mockPrisma.memberClass.findMany.mockResolvedValue([savedClass({ offeringCrn: "00000" })]);
    await runTimetableSync(ctx());
    expect(mockNotify).not.toHaveBeenCalled();
  });

  it("counts one failed alert and still sends the others", async () => {
    mockPrisma.memberClass.findMany.mockResolvedValue([savedClass(), savedClass({ id: "mc2", userId: "u2" })]);
    mockNotify.mockRejectedValueOnce(new Error("notify down")).mockResolvedValueOnce({ inApp: 1, emailed: 0, slackDmed: 0 });

    const result = await runTimetableSync(ctx());

    expect(mockNotify).toHaveBeenCalledTimes(2);
    expect(result).toMatchObject({ items: 1, failed: 1, errors: ["class mc1 change alert: notify down"] });
    expect(result.note).toContain("1 change alert");
  });
});
