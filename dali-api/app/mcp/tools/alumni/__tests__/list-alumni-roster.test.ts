import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server", () => ({ prisma: {} }));
vi.mock("~/lib/roles", () => ({ isCore: vi.fn() }));
vi.mock("~/alumni/lib/alumni-roster.server", () => ({ loadRosterRows: vi.fn() }));

import { isCore } from "~/lib/roles";
import { loadRosterRows } from "~/alumni/lib/alumni-roster.server";
import type { RosterRow } from "~/alumni/lib/roster-rows";
import { McpForbiddenError, McpInvalidError } from "../../../errors";
import { audienceAllows } from "../../../tool-policy";
import { ALUMNI_TOOLS } from "..";
import { LIST_ALUMNI_ROSTER_TOOL, runListAlumniRoster } from "../list-alumni-roster";

const ctx = { user: { id: "u1" }, scopes: ["mcp:read"], request: new Request("http://x") } as never;

const row = (id: string, over: Partial<RosterRow> = {}): RosterRow => ({
  id,
  name: `Alum ${id}`,
  classYear: 2024,
  city: null,
  stage: "notInvited",
  contactEmail: `${id}@example.edu`,
  dartmouthOnly: false,
  batch: null,
  inviteSentAt: null,
  inviteUsedAt: null,
  inviteExpiresAt: null,
  lastActiveAt: null,
  ...over,
});

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(isCore).mockResolvedValue(true);
  vi.mocked(loadRosterRows).mockResolvedValue([
    row("a", { classYear: 2022, stage: "onboarded", batch: "b1" }),
    row("b", { classYear: 2024, stage: "invited", batch: "b2", inviteSentAt: "2026-11-10T00:00:00.000Z", lastActiveAt: "2026-11-12T00:00:00.000Z" }),
    row("c", { classYear: 2024, stage: "invited", batch: "b1" }),
  ]);
});

describe("list_alumni_roster", () => {
  it("is a read tool behind the alumni-outreach flag and Core-only in the audience policy", () => {
    expect(LIST_ALUMNI_ROSTER_TOOL.requiredScope).toBe("mcp:read");
    expect(ALUMNI_TOOLS[0]!.featureFlag).toBe("alumni-outreach");
    expect(audienceAllows("list_alumni_roster", { isCore: false } as never)).toBe(false);
    expect(audienceAllows("list_alumni_roster", { isCore: true } as never)).toBe(true);
  });

  it("refuses a caller who is not Core without reading the roster", async () => {
    vi.mocked(isCore).mockResolvedValue(false);
    await expect(runListAlumniRoster(ctx, {})).rejects.toBeInstanceOf(McpForbiddenError);
    expect(loadRosterRows).not.toHaveBeenCalled();
  });

  it("returns stage, class year, invite dates and last sign-in, with no addresses by default", async () => {
    const out = await runListAlumniRoster(ctx, {});
    expect(out.alumni).toHaveLength(3);
    expect(out.alumni[1]).toEqual({
      id: "b",
      name: "Alum b",
      classYear: 2024,
      stage: "invited",
      batch: "b2",
      inviteSentAt: "2026-11-10T00:00:00.000Z",
      inviteUsedAt: null,
      inviteExpiresAt: null,
      lastSignIn: "2026-11-12T00:00:00.000Z",
    });
    expect(JSON.stringify(out)).not.toContain("@example.edu");
  });

  it("adds each contact address only when includeEmails is set", async () => {
    const out = await runListAlumniRoster(ctx, { includeEmails: true });
    expect(out.alumni.map((a) => (a as { contactEmail: string }).contactEmail)).toEqual(["a@example.edu", "b@example.edu", "c@example.edu"]);
  });

  it("filters by stage, class year and batch together, with counts covering the whole roster", async () => {
    const out = await runListAlumniRoster(ctx, { stage: "invited", classYear: 2024, batch: "b1" });
    expect(out.alumni.map((a) => a.id)).toEqual(["c"]);
    expect(out.stageCounts).toMatchObject({ onboarded: 1, invited: 2, notInvited: 0 });
  });

  it("rejects an unknown stage", async () => {
    await expect(runListAlumniRoster(ctx, { stage: "nope" })).rejects.toBeInstanceOf(McpInvalidError);
  });

  it("pages the result", async () => {
    const out = await runListAlumniRoster(ctx, { limit: 2 });
    expect(out.alumni).toHaveLength(2);
    expect(out.page).toMatchObject({ hasMore: true, total: 3, limit: 2 });
    const next = await runListAlumniRoster(ctx, { limit: 2, cursor: out.page.nextCursor! });
    expect(next.alumni.map((a) => a.id)).toEqual(["c"]);
  });
});
