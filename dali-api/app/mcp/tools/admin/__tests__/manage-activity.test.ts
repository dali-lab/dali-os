import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server", () => ({
  prisma: {
    activity: { findUnique: vi.fn() },
    activityEvent: { count: vi.fn() },
  },
}));
vi.mock("~/lib/roles", () => ({ isCore: vi.fn() }));
vi.mock("~/lib/activities.server", () => ({
  createActivity: vi.fn(),
  updateActivity: vi.fn(),
  setActivityStatus: vi.fn(),
  deleteActivity: vi.fn(),
}));
vi.mock("~/lib/activities", () => ({
  isActivityKind: vi.fn(),
  DEFAULT_HINT_POLICY: { mode: "free", penalty: 0, delayMinutes: 0 },
}));

import { prisma } from "~/lib/db.server";
import { isCore } from "~/lib/roles";
import {
  createActivity,
  updateActivity,
  setActivityStatus,
  deleteActivity,
} from "~/lib/activities.server";
import { isActivityKind } from "~/lib/activities";
import { runManageActivity, MANAGE_ACTIVITY_TOOL } from "~/mcp/tools/admin/manage-activity";
import type { McpCtx } from "~/mcp/registry";

function makeCtx(userId = "u-core"): McpCtx {
  return {
    user: {
      id: userId,
      daliEmail: null,
      dartmouthEmail: null,
      netId: null,
      firstName: "Core",
      lastName: "Lead",
    },
    scopes: ["mcp:admin"],
    request: new Request("http://localhost/"),
  };
}

const ACTIVITY_ROW = {
  id: "act-1",
  kind: "scavenger_hunt",
  name: "Fall Hunt",
  status: "Draft" as const,
  termId: "term-26F",
  startsAt: new Date("2026-09-01T00:00:00Z"),
  endsAt: new Date("2026-09-08T00:00:00Z"),
  participantCount: 0,
  eventCount: 0,
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(isCore).mockResolvedValue(true);
  vi.mocked(isActivityKind).mockReturnValue(true);
  vi.mocked(createActivity).mockResolvedValue({ id: "act-new" } as any);
  vi.mocked(updateActivity).mockResolvedValue({} as any);
  vi.mocked(setActivityStatus).mockResolvedValue({} as any);
  vi.mocked(deleteActivity).mockResolvedValue(undefined);
  (prisma.activity.findUnique as ReturnType<typeof vi.fn>).mockResolvedValue({
    id: "act-1",
    status: "Draft",
  });
  (prisma.activityEvent.count as ReturnType<typeof vi.fn>).mockResolvedValue(0);
});

describe("manage_activity", () => {
  it("requires mcp:admin scope", () => {
    expect(MANAGE_ACTIVITY_TOOL.requiredScope).toBe("mcp:admin");
  });

  it("throws McpForbiddenError when caller is not Core", async () => {
    vi.mocked(isCore).mockResolvedValue(false);
    await expect(
      runManageActivity(makeCtx("u-nobody"), { action: "create", name: "x", kind: "scavenger_hunt" }),
    ).rejects.toMatchObject({ name: "McpForbiddenError", status: 403 });
    expect(createActivity).not.toHaveBeenCalled();
  });

  it("no longer lists", async () => {
    expect((MANAGE_ACTIVITY_TOOL.inputSchema.properties.action as { enum: string[] }).enum).not.toContain("list");
    await expect(runManageActivity(makeCtx(), { action: "list" })).rejects.toMatchObject({ name: "McpInvalidError" });
  });

  describe("action: create", () => {
    it("creates an activity through the owner with the request", async () => {
      const ctx = makeCtx();
      const out = await runManageActivity(ctx, {
        action: "create",
        name: "Spring Hunt",
        kind: "scavenger_hunt",
        termId: "term-26S",
        startsAt: "2026-03-01T00:00:00Z",
        endsAt: "2026-03-08T00:00:00Z",
      });
      expect(out).toEqual({ ok: true, id: "act-new" });
      expect(createActivity).toHaveBeenCalledWith(
        expect.objectContaining({ name: "Spring Hunt", kind: "scavenger_hunt" }),
        "u-core",
        ctx.request,
      );
    });

    it("throws McpInvalidError when name is missing", async () => {
      await expect(
        runManageActivity(makeCtx(), { action: "create", kind: "scavenger_hunt" }),
      ).rejects.toMatchObject({ name: "McpInvalidError", status: 400 });
      expect(createActivity).not.toHaveBeenCalled();
    });

    it("throws McpInvalidError when kind is invalid", async () => {
      vi.mocked(isActivityKind).mockReturnValue(false);
      await expect(
        runManageActivity(makeCtx(), { action: "create", name: "Hunt", kind: "bad_kind" }),
      ).rejects.toMatchObject({ name: "McpInvalidError", status: 400 });
      expect(createActivity).not.toHaveBeenCalled();
    });
  });

  describe("action: update", () => {
    it("updates an activity through the owner with the request", async () => {
      const ctx = makeCtx();
      const out = await runManageActivity(ctx, {
        action: "update",
        activityId: "act-1",
        name: "Renamed Hunt",
      });
      expect(out).toEqual({ ok: true });
      expect(updateActivity).toHaveBeenCalledWith(
        "act-1",
        expect.objectContaining({ name: "Renamed Hunt" }),
        "u-core",
        ctx.request,
      );
    });

    it("throws McpInvalidError when activityId is missing", async () => {
      await expect(
        runManageActivity(makeCtx(), { action: "update", name: "X" }),
      ).rejects.toMatchObject({ name: "McpInvalidError", status: 400 });
    });

    it("throws McpNotFoundError when activity does not exist", async () => {
      (prisma.activity.findUnique as ReturnType<typeof vi.fn>).mockResolvedValue(null);
      await expect(
        runManageActivity(makeCtx(), { action: "update", activityId: "act-missing" }),
      ).rejects.toMatchObject({ name: "McpNotFoundError", status: 404 });
    });
  });

  describe("action: set_status", () => {
    it("transitions status through the owner with the request", async () => {
      const ctx = makeCtx();
      const out = await runManageActivity(ctx, {
        action: "set_status",
        activityId: "act-1",
        status: "Published",
      });
      expect(out).toEqual({ ok: true });
      expect(setActivityStatus).toHaveBeenCalledWith("act-1", "Published", "u-core", ctx.request);
    });

    it("throws McpInvalidError for invalid status", async () => {
      await expect(
        runManageActivity(makeCtx(), {
          action: "set_status",
          activityId: "act-1",
          status: "Deleted",
        }),
      ).rejects.toMatchObject({ name: "McpInvalidError", status: 400 });
    });

    it("throws McpNotFoundError when activity does not exist", async () => {
      (prisma.activity.findUnique as ReturnType<typeof vi.fn>).mockResolvedValue(null);
      await expect(
        runManageActivity(makeCtx(), {
          action: "set_status",
          activityId: "act-missing",
          status: "Published",
        }),
      ).rejects.toMatchObject({ name: "McpNotFoundError", status: 404 });
    });
  });

  describe("action: delete", () => {
    it("deletes a Draft activity with no events", async () => {
      const ctx = makeCtx();
      const out = await runManageActivity(ctx, {
        action: "delete",
        activityId: "act-1",
      });
      expect(out).toEqual({ ok: true });
      expect(deleteActivity).toHaveBeenCalledWith("act-1", "u-core", ctx.request);
    });

    it("throws McpInvalidError when activity has events", async () => {
      (prisma.activityEvent.count as ReturnType<typeof vi.fn>).mockResolvedValue(5);
      await expect(
        runManageActivity(makeCtx(), { action: "delete", activityId: "act-1" }),
      ).rejects.toMatchObject({ name: "McpInvalidError", status: 400 });
      expect(deleteActivity).not.toHaveBeenCalled();
    });

    it("throws McpInvalidError when activity is not Draft", async () => {
      (prisma.activity.findUnique as ReturnType<typeof vi.fn>).mockResolvedValue({
        id: "act-1",
        status: "Published",
      });
      await expect(
        runManageActivity(makeCtx(), { action: "delete", activityId: "act-1" }),
      ).rejects.toMatchObject({ name: "McpInvalidError", status: 400 });
      expect(deleteActivity).not.toHaveBeenCalled();
    });

    it("throws McpNotFoundError when activity does not exist", async () => {
      (prisma.activity.findUnique as ReturnType<typeof vi.fn>).mockResolvedValue(null);
      await expect(
        runManageActivity(makeCtx(), { action: "delete", activityId: "act-missing" }),
      ).rejects.toMatchObject({ name: "McpNotFoundError", status: 404 });
    });

    it("throws McpInvalidError when activityId is missing", async () => {
      await expect(
        runManageActivity(makeCtx(), { action: "delete" }),
      ).rejects.toMatchObject({ name: "McpInvalidError", status: 400 });
    });
  });

  it("throws McpInvalidError for unknown action", async () => {
    await expect(
      runManageActivity(makeCtx(), { action: "explode" }),
    ).rejects.toMatchObject({ name: "McpInvalidError", status: 400 });
  });
});

describe("manage_activity: hunt codes", () => {
  const findUnique = () => prisma.activity.findUnique as ReturnType<typeof vi.fn>;
  const EXISTING = {
    id: "act-1",
    kind: "scavenger_hunt",
    config: {
      codes: [{ id: "keep-me", value: "SMILE", label: "Old", points: 1, hint: "", spot: "gallery-react" }],
      leaderboard: "public",
      hintPolicy: { mode: "free", penalty: 0, delayMinutes: 0 },
    },
  };
  const sentConfig = () => vi.mocked(updateActivity).mock.calls[0][1].config as any;

  beforeEach(() => findUnique().mockResolvedValue(EXISTING));

  it("replaces the code list, keeping an existing code's id by value", async () => {
    await runManageActivity(makeCtx(), {
      action: "update",
      activityId: "act-1",
      codes: [
        { value: "smile", label: "Gallery", description: "Every picture deserves a reaction.", spot: "gallery-react", points: 2 },
        { value: "SUDIKOFF", label: "Stories", hint: "Read the lore." },
      ],
    });
    const cfg = sentConfig();
    expect(cfg.codes).toHaveLength(2);
    expect(cfg.codes[0]).toMatchObject({
      id: "keep-me",
      value: "smile",
      label: "Gallery",
      description: "Every picture deserves a reaction.",
      points: 2,
      spot: "gallery-react",
    });
    expect(cfg.codes[1]).toMatchObject({ value: "SUDIKOFF", hint: "Read the lore.", points: 1 });
    expect(cfg.codes[1].id).not.toBe("keep-me");
    expect(cfg.codes[1].spot).toBeUndefined();
    expect(cfg.leaderboard).toBe("public");
  });

  it("keeps a check-in code's meeting, read from a link, and drops it elsewhere", async () => {
    await runManageActivity(makeCtx(), {
      action: "update",
      activityId: "act-1",
      codes: [
        { value: "HERE", spot: "calendar-checkin", targetId: "https://os.example/calendar/meeting/mtg123456" },
        { value: "STAR", spot: "drive-star", targetId: "mtg123456" },
      ],
    });
    const [checkin, star] = sentConfig().codes;
    expect(checkin.targetId).toBe("mtg123456");
    expect(star).not.toHaveProperty("targetId");
  });

  it("keeps an existing code's id when the caller passes it", async () => {
    await runManageActivity(makeCtx(), {
      action: "update",
      activityId: "act-1",
      codes: [{ id: "keep-me", value: "NEWVALUE" }],
    });
    expect(sentConfig().codes[0]).toMatchObject({ id: "keep-me", value: "NEWVALUE" });
  });

  it("sets the hint policy and leaderboard without touching codes", async () => {
    await runManageActivity(makeCtx(), {
      action: "update",
      activityId: "act-1",
      hintMode: "points",
      hintPenalty: 2,
      leaderboard: "core",
      instructionsUrl: "https://docs.example/clues",
    });
    const cfg = sentConfig();
    expect(cfg.codes).toEqual(EXISTING.config.codes);
    expect(cfg.hintPolicy).toEqual({ mode: "points", penalty: 2, delayMinutes: 0 });
    expect(cfg.leaderboard).toBe("core");
    expect(cfg.instructionsUrl).toBe("https://docs.example/clues");
  });

  it("leaves config alone on a plain rename", async () => {
    await runManageActivity(makeCtx(), { action: "update", activityId: "act-1", name: "New name" });
    expect(vi.mocked(updateActivity).mock.calls[0][1]).not.toHaveProperty("config");
  });

  it.each([
    ["an unknown spot", [{ value: "X", spot: "nowhere" }], /Unknown spot "nowhere"/],
    ["a blank value", [{ value: "  " }], /needs a value/],
    ["duplicate values", [{ value: "A" }, { value: "a" }], /same value/],
  ])("rejects %s", async (_label, codes, message) => {
    await expect(
      runManageActivity(makeCtx(), { action: "update", activityId: "act-1", codes: codes as any }),
    ).rejects.toMatchObject({ name: "McpInvalidError", message: expect.stringMatching(message) });
    expect(updateActivity).not.toHaveBeenCalled();
  });

  it("refuses hunt settings on an activity that isn't a hunt", async () => {
    findUnique().mockResolvedValue({ ...EXISTING, kind: "theme" });
    await expect(
      runManageActivity(makeCtx(), { action: "update", activityId: "act-1", leaderboard: "off" }),
    ).rejects.toMatchObject({ name: "McpInvalidError" });
    expect(updateActivity).not.toHaveBeenCalled();
  });
});
