import { beforeEach, describe, expect, it, vi } from "vitest";

const loadAlumni = vi.hoisted(() => vi.fn());
vi.mock("../alumni-invite-batch.server", async (orig) => ({
  ...(await orig<typeof import("../alumni-invite-batch.server")>()),
  loadAlumni,
}));
vi.mock("~/lib/db.server", () => ({ prisma: {} }));

import { buildRosterRow, loadRosterRows } from "../alumni-roster.server";
import type { AlumRecord } from "../alumni-invite-batch.server";

const day = (d: string) => new Date(`${d}T12:00:00Z`);

function alum(over: Partial<AlumRecord> = {}): AlumRecord {
  return {
    id: "u1",
    firstName: "Ada",
    lastName: "Lovelace",
    email: "ada@dartmouth.edu",
    daliEmail: "ada@dali.dartmouth.edu",
    personalEmail: "ada@example.edu",
    classYear: 2024,
    alumniOnboardedAt: null,
    lastActiveAt: null,
    invites: [],
    stage: "notInvited",
    ...over,
  };
}

const invite = (over: Record<string, unknown> = {}) => ({
  createdAt: day("2026-11-10"),
  usedAt: null,
  expiresAt: day("2026-12-10"),
  batch: "2026-11",
  sentTo: "ada@example.edu",
  ...over,
});

beforeEach(() => vi.resetAllMocks());

describe("buildRosterRow", () => {
  it("shows a not-yet-invited alum at their personal address", () => {
    expect(buildRosterRow(alum())).toMatchObject({
      id: "u1",
      name: "Ada Lovelace",
      classYear: 2024,
      stage: "notInvited",
      contactEmail: "ada@example.edu",
      dartmouthOnly: false,
      batch: null,
      inviteSentAt: null,
      lastActiveAt: null,
    });
  });

  it("carries the alum's current city", () => {
    expect(buildRosterRow(alum({ currentLocationCity: "Boston" })).city).toBe("Boston");
    expect(buildRosterRow(alum()).city).toBeNull();
  });

  it("flags an alum whose only address is a Dartmouth one", () => {
    const row = buildRosterRow(alum({ personalEmail: null }));
    expect(row.contactEmail).toBe("ada@dali.dartmouth.edu");
    expect(row.dartmouthOnly).toBe(true);
    expect(buildRosterRow(alum({ personalEmail: null, daliEmail: null })).dartmouthOnly).toBe(true);
  });

  it("reads the login email once an invite was used, since redeeming makes it their contact address", () => {
    const row = buildRosterRow(alum({ email: "ada@home.example", invites: [invite({ usedAt: day("2026-11-12") })], stage: "signedIn" }));
    expect(row.contactEmail).toBe("ada@home.example");
    expect(row.dartmouthOnly).toBe(false);
  });

  it("flags an onboarded alum whose chosen address is still a Dartmouth one", () => {
    expect(buildRosterRow(alum({ alumniOnboardedAt: day("2026-11-12"), stage: "onboarded" })).dartmouthOnly).toBe(true);
  });

  it("reports the latest invite's batch and dates", () => {
    const row = buildRosterRow(
      alum({
        stage: "invited",
        invites: [invite({ batch: "old", createdAt: day("2026-10-01") }), invite({ usedAt: day("2026-11-12") })],
      }),
    );
    expect(row).toMatchObject({
      batch: "2026-11",
      inviteSentAt: "2026-11-10T12:00:00.000Z",
      inviteUsedAt: "2026-11-12T12:00:00.000Z",
      inviteExpiresAt: "2026-12-10T12:00:00.000Z",
    });
  });

  it("shows last sign-in whatever the alum's activity privacy setting", () => {
    const row = buildRosterRow({ ...alum({ lastActiveAt: day("2026-11-30") }), hideActivity: true } as AlumRecord);
    expect(row.lastActiveAt).toBe("2026-11-30T12:00:00.000Z");
  });
});

describe("loadRosterRows", () => {
  it("builds one row per alum", async () => {
    loadAlumni.mockResolvedValue([alum(), alum({ id: "u2", firstName: "Grace" })]);
    const rows = await loadRosterRows(day("2026-12-01"));
    expect(rows.map((r) => r.id)).toEqual(["u1", "u2"]);
    expect(loadAlumni).toHaveBeenCalledWith({ now: day("2026-12-01") });
  });
});
