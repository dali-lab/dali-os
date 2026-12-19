import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/mcp/registry", () => {
  class McpError extends Error {
    status: number;
    constructor(message: string, status = 400) {
      super(message);
      this.name = "McpError";
      this.status = status;
    }
  }
  class McpNotFoundError extends McpError {
    constructor(message = "Not found") { super(message, 404); this.name = "McpNotFoundError"; }
  }
  class McpForbiddenError extends McpError {
    constructor(message = "Forbidden") { super(message, 403); this.name = "McpForbiddenError"; }
  }
  class McpInvalidError extends McpError {
    constructor(message = "Invalid params") { super(message, 400); this.name = "McpInvalidError"; }
  }
  return { McpError, McpNotFoundError, McpForbiddenError, McpInvalidError };
});
vi.mock("~/lib/db.server");
vi.mock("~/lib/roles", () => ({ isCore: vi.fn().mockResolvedValue(false) }));
vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
}));

import { prisma } from "~/lib/db.server";
import {
  runUpdateProfile,
  UPDATE_PROFILE_DEF,
} from "~/mcp/tools/calendar-extra/update-profile";

const mockPrisma = prisma as unknown as {
  user: { update: ReturnType<typeof vi.fn> };
};

beforeEach(() => {
  vi.clearAllMocks();
  (prisma as any).$transaction = vi.fn((fn: (tx: unknown) => unknown) => fn(prisma));
});

describe("update_profile", () => {
  it("requires the mcp:write scope", () => {
    expect(UPDATE_PROFILE_DEF.requiredScope).toBe("mcp:write");
  });

  // ── Validation ────────────────────────────────────────────────────────────

  it("throws McpInvalidError when only firstName provided without lastName", async () => {
    await expect(
      runUpdateProfile("u1", { firstName: "Alice", lastName: "" }),
    ).rejects.toMatchObject({ name: "McpInvalidError" });
  });

  it("throws McpInvalidError for an unrecognized timezone", async () => {
    await expect(
      runUpdateProfile("u1", { timezone: "Not/A/Zone" }),
    ).rejects.toMatchObject({ name: "McpInvalidError" });
  });

  it("throws McpInvalidError for malformed personalEmail (no @)", async () => {
    await expect(
      runUpdateProfile("u1", { personalEmail: "notanemail" }),
    ).rejects.toMatchObject({ name: "McpInvalidError" });
  });

  it("throws McpInvalidError for malformed birthday", async () => {
    await expect(
      runUpdateProfile("u1", { birthday: "not-a-date" }),
    ).rejects.toMatchObject({ name: "McpInvalidError" });
  });

  it("throws McpInvalidError on handle conflict (P2002)", async () => {
    mockPrisma.user.update.mockRejectedValue({
      code: "P2002",
      meta: { target: ["handle"] },
    });
    await expect(
      runUpdateProfile("u1", { handle: "taken" }),
    ).rejects.toMatchObject({ name: "McpInvalidError", message: "That handle is already taken" });
  });

  it("names a taken handle when the pg adapter reports only the constraint index", async () => {
    mockPrisma.user.update.mockRejectedValue({
      code: "P2002",
      meta: { modelName: "User", driverAdapterError: { cause: { constraint: { index: "User_handle_key" } } } },
    });
    await expect(
      runUpdateProfile("u1", { handle: "taken" }),
    ).rejects.toMatchObject({ name: "McpInvalidError", message: "That handle is already taken" });
  });

  it("never writes a netId even if one is passed", async () => {
    mockPrisma.user.update.mockResolvedValue({});
    const out = await runUpdateProfile("u1", { hometown: "Hanover", netId: "f00ada" } as never);
    expect(out.updated).toEqual({ hometown: "Hanover" });
    expect(prisma.user.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { hometown: "Hanover" } }),
    );
  });

  // ── Happy path: original fields ───────────────────────────────────────────

  it("updates fields including the display timezone", async () => {
    mockPrisma.user.update.mockResolvedValue({});
    const out = await runUpdateProfile("u1", {
      firstName: "Alice",
      lastName: "Smith",
      timezone: "America/New_York",
      handle: "alice",
    });

    expect(out.ok).toBe(true);
    expect(out.updated).toMatchObject({
      firstName: "Alice",
      lastName: "Smith",
      timezone: "America/New_York",
    });
    expect(prisma.user.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "u1" },
        data: expect.objectContaining({ firstName: "Alice", timeZone: "America/New_York" }),
      }),
    );
  });

  it("returns empty updated when no fields provided", async () => {
    const out = await runUpdateProfile("u1", {});
    expect(out).toEqual({ ok: true, updated: {} });
    expect(prisma.user.update).not.toHaveBeenCalled();
  });

  // ── Happy path: new extended fields ──────────────────────────────────────

  it("updates nullable text fields (linkedin, github, hometown, etc.) and the majors list", async () => {
    mockPrisma.user.update.mockResolvedValue({});
    const out = await runUpdateProfile("u1", {
      linkedinUrl: "https://linkedin.com/in/alice",
      githubUsername: "alice-gh",
      majors: ["CS"],
      hometown: "Hanover, NH",
      dietaryRestrictions: "Vegan",
      phoneNumber: "+16035550100",
      personalSite: "https://alice.dev",
    });
    expect(out.ok).toBe(true);
    expect(out.updated).toMatchObject({
      linkedinUrl: "https://www.linkedin.com/in/alice/",
      githubUsername: "alice-gh",
      majors: ["CS"],
    });
    expect(prisma.user.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          githubUsername: "alice-gh",
          majors: ["CS"],
          major: "CS",
          hometown: "Hanover, NH",
        }),
      }),
    );
  });

  it("clears a nullable field when empty string is passed", async () => {
    mockPrisma.user.update.mockResolvedValue({});
    const out = await runUpdateProfile("u1", { githubUsername: "" });
    expect(out.ok).toBe(true);
    expect(out.updated.githubUsername).toBeNull();
    expect(prisma.user.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ githubUsername: null }) }),
    );
  });

  it("refuses a class year that would turn an alum back into a current member", async () => {
    (prisma.user.findUnique as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      classYear: 2020,
      netId: null,
      membershipStatus: "Alumni",
    });
    await expect(runUpdateProfile("u1", { classYear: 2099 })).rejects.toThrow(/Ask Core/);
    expect(prisma.user.update).not.toHaveBeenCalled();
  });

  it("updates classYear as integer", async () => {
    mockPrisma.user.update.mockResolvedValue({});
    const out = await runUpdateProfile("u1", { classYear: 2027 });
    expect(out.ok).toBe(true);
    expect(out.updated.classYear).toBe(2027);
    expect(prisma.user.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ classYear: 2027 }) }),
    );
  });

  it("accepts a valid personalEmail", async () => {
    mockPrisma.user.update.mockResolvedValue({});
    const out = await runUpdateProfile("u1", { personalEmail: "alice@personal.com" });
    expect(out.ok).toBe(true);
    expect(out.updated.personalEmail).toBe("alice@personal.com");
  });

  it("clears personalEmail when empty string", async () => {
    mockPrisma.user.update.mockResolvedValue({});
    const out = await runUpdateProfile("u1", { personalEmail: "" });
    expect(out.ok).toBe(true);
    expect(out.updated.personalEmail).toBeNull();
  });

  it("accepts a valid YYYY-MM-DD birthday", async () => {
    mockPrisma.user.update.mockResolvedValue({});
    const out = await runUpdateProfile("u1", { birthday: "1990-05-15" });
    expect(out.ok).toBe(true);
    expect(out.updated.birthday).toBe("1990-05-15");
    expect(prisma.user.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ birthday: expect.any(Date) }) }),
    );
  });

  it("clears birthday when empty string", async () => {
    mockPrisma.user.update.mockResolvedValue({});
    const out = await runUpdateProfile("u1", { birthday: "" });
    expect(out.ok).toBe(true);
    expect(out.updated.birthday).toBeNull();
  });

  // ── hideActivity (formerly set_activity_visibility) ─────────────────────

  it("sets only hideActivity without touching other profile fields", async () => {
    mockPrisma.user.update.mockResolvedValue({});
    const out = await runUpdateProfile("u-alice", { hideActivity: true });
    expect(out).toEqual({ ok: true, updated: { hideActivity: true } });
    expect(mockPrisma.user.update).toHaveBeenCalledTimes(1);
    expect(mockPrisma.user.update).toHaveBeenCalledWith({
      where: { id: "u-alice" },
      data: { hideActivity: true },
    });
  });

  it("shows activity again when hideActivity is false", async () => {
    mockPrisma.user.update.mockResolvedValue({});
    const out = await runUpdateProfile("u-alice", { hideActivity: false });
    expect(out.updated).toEqual({ hideActivity: false });
  });

  it("updates profile fields and hideActivity together", async () => {
    mockPrisma.user.update.mockResolvedValue({});
    const out = await runUpdateProfile("u1", { hometown: "Hanover", hideActivity: true });
    expect(out.updated).toMatchObject({ hometown: "Hanover", hideActivity: true });
    expect(mockPrisma.user.update).toHaveBeenCalledWith({ where: { id: "u1" }, data: { hideActivity: true } });
  });

  it("rejects a bad profile field before changing hideActivity", async () => {
    await expect(
      runUpdateProfile("u1", { firstName: "Alice", lastName: "", hideActivity: true }),
    ).rejects.toMatchObject({ name: "McpInvalidError" });
    expect(mockPrisma.user.update).not.toHaveBeenCalledWith({ where: { id: "u1" }, data: { hideActivity: true } });
  });

  it("exposes hideActivity as a boolean property", () => {
    expect(UPDATE_PROFILE_DEF.inputSchema.properties.hideActivity).toMatchObject({ type: "boolean" });
  });
});
