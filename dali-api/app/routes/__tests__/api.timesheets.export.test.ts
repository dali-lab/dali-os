import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

vi.mock("~/lib/auth", () => ({ requireAuth: vi.fn() }));
vi.mock("~/lib/db.server", () => ({
  prisma: {
    timeEntry: { findMany: vi.fn() },
    userAvailabilitySettings: { findUnique: vi.fn() },
    user: { findUnique: vi.fn() },
  },
}));
vi.mock("~/lib/roles", () => ({ describeRole: vi.fn(), getUserRoleInstances: vi.fn(), currentTerm: vi.fn() }));
vi.mock("~/calendar/lib/jobx-extension.server", () => ({ recordExtensionConnected: vi.fn() }));
vi.mock("~/lib/cors", () => ({
  withCors: vi.fn((_req: Request, res: Response) => res),
  handlePreflight: vi.fn(() => null),
}));

import { requireAuth } from "~/lib/auth";
import { prisma } from "~/lib/db.server";
import { currentTerm, describeRole, getUserRoleInstances } from "~/lib/roles";
import { recordExtensionConnected } from "~/calendar/lib/jobx-extension.server";
import { loader } from "~/routes/api.timesheets.export";

const findEntries = prisma.timeEntry.findMany as unknown as ReturnType<typeof vi.fn>;

type Entry = {
  date: Date;
  hours: number;
  note: string | null;
  startTime: Date | null;
  endTime: Date | null;
  assignmentType: string | null;
  roleRefId: string | null;
};

function entry(startIso: string, hours: number, roleRefId: string | null = "pa1", note = "Work"): Entry {
  const startTime = new Date(startIso);
  return {
    date: startTime,
    hours,
    note,
    startTime,
    endTime: new Date(startTime.getTime() + hours * 3_600_000),
    assignmentType: roleRefId ? "Project" : null,
    roleRefId,
  };
}

const T26S = { code: "26S", sortKey: 20262 };
const T26X = { code: "26X", sortKey: 20263 };
const T26F = { code: "26F", sortKey: 20264 };
const ROLES: Record<string, { label: string; term: { code: string; sortKey: number } | null }> = {
  pa1: { label: "DALI OS Fullstack Dev", term: T26F },
  core26s: { label: "Infrastructure Lead", term: T26S },
  core26x: { label: "Infrastructure Lead", term: T26X },
  core26f: { label: "Infrastructure Lead", term: T26F },
  gala: { label: "Technigala", term: null },
};

async function get(query = "") {
  const res = await loader({
    request: new Request(`http://localhost/api/timesheets/export${query}`),
  } as never);
  return { status: res.status, body: await res.json() };
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-09-10T16:00:00Z"));
  vi.mocked(requireAuth).mockResolvedValue({ ok: true, user: { sub: "u1" } } as never);
  vi.mocked(prisma.userAvailabilitySettings.findUnique).mockResolvedValue(
    { timezone: "America/New_York" } as never,
  );
  vi.mocked(prisma.user.findUnique).mockResolvedValue({ timeZone: null } as never);
  vi.mocked(describeRole).mockImplementation(async (_t, id) => ROLES[id] ?? { label: "Core", term: T26X });
  vi.mocked(getUserRoleInstances).mockResolvedValue([]);
  vi.mocked(currentTerm).mockResolvedValue({ code: "26F", sortKey: 20264 } as never);
});

afterEach(() => {
  vi.useRealTimers();
});

describe("GET /api/timesheets/export", () => {
  it("records that the member's extension connected, even with no hours yet", async () => {
    findEntries.mockResolvedValue([]);
    expect((await get()).status).toBe(200);
    expect(recordExtensionConnected).toHaveBeenCalledWith("u1", expect.any(Request));
  });

  it("records nothing for someone signed out", async () => {
    vi.mocked(requireAuth).mockResolvedValue({ ok: false, response: Response.json({}, { status: 401 }) } as never);
    expect((await get()).status).toBe(401);
    expect(recordExtensionConnected).not.toHaveBeenCalled();
  });

  it("lists the role's pay periods newest first and exports the latest", async () => {
    findEntries.mockResolvedValue([
      // Aug 16 – Aug 29 period
      entry("2026-08-18T18:00:00Z", 2),
      // Aug 30 – Sep 12 period (current)
      entry("2026-09-01T18:00:00Z", 1.5),
      entry("2026-09-02T13:30:00Z", 3),
    ]);

    const { status, body } = await get();

    expect(status).toBe(200);
    expect(body.hireKey).toBe("pa1");
    expect(body.periods).toEqual([
      expect.objectContaining({ key: "2026-08-30", end: "2026-09-12", hours: 4.5, entryCount: 2, current: true }),
      expect.objectContaining({ key: "2026-08-16", end: "2026-08-29", hours: 2, entryCount: 1, current: false }),
    ]);
    expect(body.periodKey).toBe("2026-08-30");
    expect(body.entries).toHaveLength(2);
  });

  it("emits wall-clock times in the timesheet zone, not UTC", async () => {
    findEntries.mockResolvedValue([entry("2026-09-01T18:00:00Z", 2)]);

    const { body } = await get();

    expect(body.entries[0]).toEqual({
      date: "2026-09-01",
      start: "14:00",
      end: "16:00",
      hours: 2,
      description: "Work",
    });
  });

  it("places a date-only entry at 9:00 on the day clocks fall back", async () => {
    vi.setSystemTime(new Date("2026-11-03T16:00:00Z"));
    findEntries.mockResolvedValue([
      { ...entry("2026-11-01T00:00:00Z", 2), startTime: null, endTime: null },
    ]);

    const { body } = await get();

    expect(body.entries[0]).toMatchObject({ date: "2026-11-01", start: "09:00", end: "11:00" });
  });

  it("files a late-evening entry under its local day's period", async () => {
    // Sat Aug 29, 10pm ET = Sun Aug 30 02:00Z — belongs to the Aug 16 period.
    findEntries.mockResolvedValue([entry("2026-08-30T02:00:00Z", 1)]);

    const { body } = await get();

    expect(body.periods.map((p: { key: string }) => p.key)).toEqual(["2026-08-16"]);
    expect(body.entries[0]).toMatchObject({ date: "2026-08-29", start: "22:00" });
  });

  it("selects the period containing ?period, listing it even when empty", async () => {
    findEntries.mockResolvedValue([entry("2026-08-18T18:00:00Z", 2)]);

    const { body } = await get("?period=2026-09-03");

    expect(body.periodKey).toBe("2026-08-30");
    expect(body.periods.map((p: { key: string }) => p.key)).toEqual(["2026-08-30", "2026-08-16"]);
    expect(body.entries).toEqual([]);
  });

  it("scopes periods and entries to the chosen ?hire", async () => {
    findEntries.mockResolvedValue([
      entry("2026-09-01T18:00:00Z", 2, "pa1"),
      entry("2026-08-18T18:00:00Z", 1, "ca1", "Core sync"),
    ]);

    const { body } = await get("?hire=ca1");

    expect(body.hireLabel).toBe("Core · 26X");
    expect(body.availableHires.map((h: { key: string }) => h.key)).toEqual(["pa1", "ca1"]);
    expect(body.periods.map((p: { key: string }) => p.key)).toEqual(["2026-08-16"]);
    expect(body.entries).toEqual([expect.objectContaining({ description: "Core sync" })]);
  });

  it("returns an empty picker instead of a 404 when nothing is logged", async () => {
    findEntries.mockResolvedValue([]);
    vi.mocked(getUserRoleInstances).mockResolvedValue([
      { assignmentType: "Project", roleRefId: "pa9", label: "New Project Fullstack Dev" } as never,
    ]);

    const { status, body } = await get();

    expect(status).toBe(200);
    expect(body.availableHires).toEqual([{ key: "pa9", label: "New Project Fullstack Dev · 26F", recent: true }]);
    expect(body.periods).toEqual([]);
    expect(body.periodKey).toBeNull();
    expect(body.entries).toEqual([]);
  });
  it("starts a role's entry a minute late when another role's entry ends as it begins", async () => {
    // Sep 1, 1-2pm on one role then 2-3pm on another: JobX rejects the shared 2:00.
    findEntries.mockResolvedValue([
      entry("2026-09-01T17:00:00Z", 1, "pa1", "Dev"),
      entry("2026-09-01T18:00:00Z", 1, "core1", "Core"),
    ]);

    const first = await get("?hire=pa1");
    const second = await get("?hire=core1");

    expect(first.body.entries).toEqual([expect.objectContaining({ start: "13:00", end: "14:00" })]);
    expect(second.body.entries).toEqual([expect.objectContaining({ start: "14:01", end: "15:01", hours: 1 })]);
  });

  it("splits an entry past midnight into one entry per day with the same description", async () => {
    // Mon Aug 31, 11pm to Tue Sep 1, 1am ET.
    findEntries.mockResolvedValue([entry("2026-09-01T03:00:00Z", 2, "pa1", "Deploy")]);

    const { body } = await get();

    expect(body.entries).toEqual([
      { date: "2026-08-31", start: "23:00", end: "23:59", hours: 1, description: "Deploy" },
      { date: "2026-09-01", start: "00:00", end: "01:00", hours: 1, description: "Deploy" },
    ]);
    expect(body.periods[0]).toMatchObject({ hours: 2, entryCount: 2 });
  });

  it("files each half of an overnight entry under its own day's pay period", async () => {
    // Sat Aug 29, 11pm to Sun Aug 30, 1am ET crosses the Aug 16 / Aug 30 boundary.
    findEntries.mockResolvedValue([entry("2026-08-30T03:00:00Z", 2)]);

    const earlier = await get("?period=2026-08-29");
    const later = await get("?period=2026-08-30");

    expect(earlier.body.entries).toEqual([expect.objectContaining({ date: "2026-08-29", start: "23:00", end: "23:59" })]);
    expect(later.body.entries).toEqual([expect.objectContaining({ date: "2026-08-30", start: "00:00", end: "01:00" })]);
  });

  describe("role picker", () => {
    it("names each role with its term, current roles first, then newest term, and no role last", async () => {
      findEntries.mockResolvedValue([
        entry("2026-05-01T18:00:00Z", 1, null),
        entry("2026-05-04T18:00:00Z", 1, "core26s"),
        entry("2026-07-20T18:00:00Z", 1, "core26x"),
        entry("2026-08-18T18:00:00Z", 1, "gala"),
        entry("2026-09-01T18:00:00Z", 1, "core26f"),
      ]);
      vi.mocked(getUserRoleInstances).mockResolvedValue([
        { assignmentType: "Core", roleRefId: "core26f", label: "Infrastructure Lead" } as never,
        { assignmentType: "Custom", roleRefId: "gala", label: "Technigala" } as never,
      ]);

      const { body } = await get();

      expect(body.availableHires).toEqual([
        { key: "core26f", label: "Infrastructure Lead · 26F", recent: true },
        { key: "gala", label: "Technigala", recent: true },
        { key: "core26x", label: "Infrastructure Lead · 26X", recent: false },
        { key: "core26s", label: "Infrastructure Lead · 26S", recent: false },
        { key: "unassigned", label: "No role", recent: false },
      ]);
    });

    it("marks a past-term role recent when it has hours in the requested period", async () => {
      findEntries.mockResolvedValue([
        entry("2026-07-20T18:00:00Z", 1, "core26x"),
        entry("2026-05-04T18:00:00Z", 1, "core26s"),
      ]);

      const { body } = await get("?period=2026-07-20");

      expect(body.availableHires).toEqual([
        { key: "core26x", label: "Infrastructure Lead · 26X", recent: true },
        { key: "core26s", label: "Infrastructure Lead · 26S", recent: false },
      ]);
    });

    it("keeps the chosen role visible even when it is from a past term", async () => {
      findEntries.mockResolvedValue([entry("2026-05-04T18:00:00Z", 1, "core26s")]);
      vi.mocked(getUserRoleInstances).mockResolvedValue([
        { assignmentType: "Core", roleRefId: "core26f", label: "Infrastructure Lead" } as never,
      ]);

      const { body } = await get("?hire=core26s");

      expect(body.hireLabel).toBe("Infrastructure Lead · 26S");
      expect(body.availableHires).toContainEqual({ key: "core26s", label: "Infrastructure Lead · 26S", recent: true });
    });

    it("defaults to the role with hours in the requested period over unassigned hours logged first", async () => {
      findEntries.mockResolvedValue([
        entry("2026-08-18T18:00:00Z", 1, null),
        entry("2026-09-01T18:00:00Z", 1, "core26x"),
        entry("2026-09-02T18:00:00Z", 1, null),
      ]);

      const { body } = await get("?period=2026-09-01");

      expect(body.hireKey).toBe("core26x");
    });

    it("falls back to unassigned hours when no role has hours in the period", async () => {
      findEntries.mockResolvedValue([entry("2026-09-01T18:00:00Z", 1, null)]);

      const { body } = await get();

      expect(body.hireKey).toBe("unassigned");
      expect(body.hireLabel).toBe("No role");
    });

    it("labels a held role with no hours yet with the current term", async () => {
      findEntries.mockResolvedValue([]);
      vi.mocked(getUserRoleInstances).mockResolvedValue([
        { assignmentType: "Core", roleRefId: "core27w", label: "Infrastructure Lead" } as never,
      ]);
      vi.mocked(currentTerm).mockResolvedValue({ code: "27W", sortKey: 20271 } as never);

      const { body } = await get();

      expect(body.availableHires).toEqual([{ key: "core27w", label: "Infrastructure Lead · 27W", recent: true }]);
    });
  });
});
