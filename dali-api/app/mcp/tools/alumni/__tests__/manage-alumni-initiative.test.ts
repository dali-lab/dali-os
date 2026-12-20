import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server", () => ({ prisma: {} }));
vi.mock("~/lib/roles", () => ({ isCore: vi.fn() }));
vi.mock("~/alumni/lib/outreach-board.server", () => ({
  getAlumniOutreachProject: vi.fn(),
  loadOutreachExtras: vi.fn(),
}));
vi.mock("~/alumni/lib/outreach-initiatives.server", () => {
  class InitiativeError extends Error {
    constructor(message: string, public status: 400 | 404) {
      super(message);
    }
  }
  return { InitiativeError, parseInitiativeInput: vi.fn(), saveInitiative: vi.fn() };
});

import { isCore } from "~/lib/roles";
import { getAlumniOutreachProject, loadOutreachExtras } from "~/alumni/lib/outreach-board.server";
import { InitiativeError, parseInitiativeInput, saveInitiative } from "~/alumni/lib/outreach-initiatives.server";
import { McpForbiddenError, McpInvalidError } from "../../../errors";
import { audienceAllows, toolAnnotations } from "../../../tool-policy";
import { REGISTRY_TOOLS } from "../../../registry";
import { ALUMNI_TOOLS } from "..";
import { MANAGE_ALUMNI_INITIATIVE_TOOL, runManageAlumniInitiative } from "../manage-alumni-initiative";

const ctx = { user: { id: "u1" }, scopes: ["mcp:write"], request: new Request("http://x") } as never;

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(isCore).mockResolvedValue(true);
  vi.mocked(getAlumniOutreachProject).mockResolvedValue({ id: "p1", name: "Alumni outreach" });
  vi.mocked(parseInitiativeInput).mockImplementation((raw) => raw as never);
  vi.mocked(saveInitiative).mockResolvedValue({ id: "e1" });
});

describe("manage_alumni_initiative registration", () => {
  it("is a write tool with no flag, Core-only and registered", () => {
    expect(MANAGE_ALUMNI_INITIATIVE_TOOL.requiredScope).toBe("mcp:write");
    const tool = ALUMNI_TOOLS.find((t) => t.def.name === "manage_alumni_initiative");
    expect(tool?.featureFlag).toBeUndefined();
    expect(REGISTRY_TOOLS).toContain(tool);
    expect(audienceAllows("manage_alumni_initiative", { isCore: false } as never)).toBe(false);
    expect(audienceAllows("manage_alumni_initiative", { isCore: true } as never)).toBe(true);
    expect(toolAnnotations(MANAGE_ALUMNI_INITIATIVE_TOOL as never).readOnlyHint).toBe(false);
  });
});

describe("manage_alumni_initiative", () => {
  it("refuses a caller who is not Core", async () => {
    vi.mocked(isCore).mockResolvedValue(false);
    await expect(runManageAlumniInitiative(ctx, { action: "list" })).rejects.toBeInstanceOf(McpForbiddenError);
    await expect(runManageAlumniInitiative(ctx, { action: "create", title: "x" })).rejects.toBeInstanceOf(McpForbiddenError);
    expect(saveInitiative).not.toHaveBeenCalled();
  });

  it("rejects an unknown action and missing fields", async () => {
    await expect(runManageAlumniInitiative(ctx, { action: "delete" })).rejects.toBeInstanceOf(McpInvalidError);
    await expect(runManageAlumniInitiative(ctx, { action: "create" })).rejects.toThrow(/title/);
    await expect(runManageAlumniInitiative(ctx, { action: "update", title: "x" })).rejects.toThrow(/initiativeId/);
  });

  it("lists initiatives with slots, filled count and open slots", async () => {
    vi.mocked(loadOutreachExtras).mockResolvedValue({
      initiatives: [
        {
          id: "e1",
          title: "Spring panel",
          startsAt: "2027-01-27T00:00:00.000Z",
          endsAt: null,
          ownerId: "u2",
          ownerName: "Grace Hopper",
          communityEventId: "ev1",
          scheduledMeetingId: null,
          linkLabel: null,
          roles: [
            { id: "s1", epicId: "e1", title: "Panelist", slots: 3, done: 1, checklist: null },
            { id: "s2", epicId: "e1", title: "Host", slots: null, done: 2, checklist: null },
          ],
        },
      ],
      declines: [],
      eventOptions: [],
      meetingOptions: [],
    });
    const out = await runManageAlumniInitiative(ctx, { action: "list" });
    expect(loadOutreachExtras).toHaveBeenCalledWith("p1");
    expect(out).toEqual({
      initiatives: [
        {
          id: "e1",
          title: "Spring panel",
          startsAt: "2027-01-27T00:00:00.000Z",
          endsAt: null,
          owner: { id: "u2", name: "Grace Hopper" },
          communityEventId: "ev1",
          scheduledMeetingId: null,
          roles: [
            { id: "s1", title: "Panelist", slots: 3, filled: 1, openSlots: 2 },
            { id: "s2", title: "Host", slots: 1, filled: 2, openSlots: 0 },
          ],
        },
      ],
    });
  });

  it("leaves archived initiatives and roles out of the list", async () => {
    const base = {
      startsAt: null,
      endsAt: null,
      ownerId: null,
      ownerName: null,
      communityEventId: null,
      scheduledMeetingId: null,
      linkLabel: null,
    };
    vi.mocked(loadOutreachExtras).mockResolvedValue({
      initiatives: [
        {
          ...base,
          id: "e1",
          title: "Live",
          archived: false,
          roles: [
            { id: "s1", epicId: "e1", title: "Panelist", slots: 1, done: 0, checklist: null, archived: false },
            { id: "s2", epicId: "e1", title: "Shelved", slots: 1, done: 0, checklist: null, archived: true },
          ],
        },
        { ...base, id: "e2", title: "Old", archived: true, roles: [] },
      ],
      declines: [],
      eventOptions: [],
      meetingOptions: [],
    });
    const out = (await runManageAlumniInitiative(ctx, { action: "list" })) as {
      initiatives: { id: string; roles: { id: string }[] }[];
    };
    expect(out.initiatives.map((i) => [i.id, i.roles.map((r) => r.id)])).toEqual([["e1", ["s1"]]]);
  });

  it("creates an initiative from the fields without an id", async () => {
    const out = await runManageAlumniInitiative(ctx, {
      action: "create",
      title: "Spring panel",
      startsAt: "2027-01-27",
      roles: [{ title: "Panelist", slots: 3 }],
      initiativeId: "ignored",
    });
    expect(vi.mocked(parseInitiativeInput).mock.calls[0]![0]).toMatchObject({
      id: undefined,
      title: "Spring panel",
      startsAt: "2027-01-27",
      roles: [{ title: "Panelist", slots: 3 }],
    });
    expect(out).toEqual({ ok: true, initiativeId: "e1" });
  });

  it("updates the named initiative and passes role ids through", async () => {
    await runManageAlumniInitiative(ctx, {
      action: "update",
      initiativeId: "e1",
      title: "Spring panel",
      roles: [{ id: "s1", title: "Panelist", slots: 4 }],
    });
    expect(vi.mocked(parseInitiativeInput).mock.calls[0]![0]).toMatchObject({
      id: "e1",
      roles: [{ id: "s1", title: "Panelist", slots: 4 }],
    });
    expect(saveInitiative).toHaveBeenCalledTimes(1);
  });

  it("maps validation and not-found errors from the initiative module to MCP errors", async () => {
    vi.mocked(parseInitiativeInput).mockImplementation(() => {
      throw new InitiativeError("The end date is before the start date", 400);
    });
    await expect(runManageAlumniInitiative(ctx, { action: "create", title: "x" })).rejects.toMatchObject({
      status: 400,
      message: "The end date is before the start date",
    });
    vi.mocked(parseInitiativeInput).mockImplementation((raw) => raw as never);
    vi.mocked(saveInitiative).mockRejectedValue(new InitiativeError("Initiative not found", 404));
    await expect(runManageAlumniInitiative(ctx, { action: "update", initiativeId: "zz", title: "x" })).rejects.toMatchObject({ status: 404 });
  });

  it("lets unexpected errors through", async () => {
    vi.mocked(saveInitiative).mockRejectedValue(new Error("db down"));
    await expect(runManageAlumniInitiative(ctx, { action: "create", title: "x" })).rejects.toThrow("db down");
  });
});
