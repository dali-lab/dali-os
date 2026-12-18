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
vi.mock("~/hiring/lib/cycle-access.server", () => ({ canManageCycle: vi.fn() }));
vi.mock("~/hiring/lib/confidentiality", async (importOriginal) => ({
  // Keep the pure access helpers real; only the DB-backed state is stubbed.
  ...(await importOriginal<typeof import("~/hiring/lib/confidentiality")>()),
  getCycleConfidentialityState: vi.fn(),
}));

import { prisma } from "~/lib/db.server";
import { canManageCycle } from "~/hiring/lib/cycle-access.server";
import { getCycleConfidentialityState } from "~/hiring/lib/confidentiality";
import { GET_DELIBS_SESSION_TOOL, runGetDelibsSession } from "../get-delibs-session";

const mockPrisma = prisma as unknown as {
  delibsSession: { findUnique: ReturnType<typeof vi.fn> };
  cycleReviewer: { findFirst: ReturnType<typeof vi.fn> };
};

const fakeSession = {
  id: "ds1",
  applicationCycleId: "cy1",
  domainId: "dom1",
  domain: { id: "dom1", name: "design", displayName: "Design" },
  roundId: "first",
  applicationCycle: { timeline: null }, // the standard timeline
  status: "Active",
  columnOrder: { "No Decision": ["da1"], Interview: [], Reject: [] },
  createdAt: new Date("2026-10-05"),
  updatedAt: new Date("2026-10-06"),
};

beforeEach(() => vi.clearAllMocks());

describe("get_delibs_session", () => {
  it("requires mcp:read scope", () => {
    expect(GET_DELIBS_SESSION_TOOL.requiredScope).toBe("mcp:read");
  });

  it("throws 404 when session not found", async () => {
    mockPrisma.delibsSession.findUnique.mockResolvedValue(null);
    await expect(
      runGetDelibsSession("u1", { delibsSessionId: "nope" }),
    ).rejects.toMatchObject({ status: 404 });
  });

  const signed = () =>
    vi.mocked(getCycleConfidentialityState).mockResolvedValue({
      status: "signed",
      activeVersionId: "v1",
      exempt: false,
    });

  it("refuses a caller who neither manages the session nor reviews its domain", async () => {
    mockPrisma.delibsSession.findUnique.mockResolvedValue(fakeSession);
    vi.mocked(canManageCycle).mockResolvedValue(false);
    mockPrisma.cycleReviewer.findFirst.mockResolvedValue(null);
    signed();
    await expect(
      runGetDelibsSession("u1", { delibsSessionId: "ds1" }),
    ).rejects.toMatchObject({ status: 403 });
    expect(canManageCycle).toHaveBeenCalledWith("u1", "cy1", "dom1");
    expect(mockPrisma.cycleReviewer.findFirst).toHaveBeenCalledWith({
      where: { userId: "u1", applicationCycleId: "cy1", domainId: "dom1" },
      select: { id: true },
    });
  });

  it("lets a reviewer of the session's domain read the active board", async () => {
    mockPrisma.delibsSession.findUnique.mockResolvedValue(fakeSession);
    vi.mocked(canManageCycle).mockResolvedValue(false);
    mockPrisma.cycleReviewer.findFirst.mockResolvedValue({ id: "cr1" });
    signed();
    await expect(runGetDelibsSession("u1", { delibsSessionId: "ds1" })).resolves.toMatchObject({ id: "ds1" });
  });

  it("refuses a domain reviewer once the session is closed", async () => {
    mockPrisma.delibsSession.findUnique.mockResolvedValue({ ...fakeSession, status: "Closed" });
    vi.mocked(canManageCycle).mockResolvedValue(false);
    mockPrisma.cycleReviewer.findFirst.mockResolvedValue({ id: "cr1" });
    signed();
    await expect(
      runGetDelibsSession("u1", { delibsSessionId: "ds1" }),
    ).rejects.toMatchObject({ status: 403 });
  });

  it("lets a cycle manager read a closed session", async () => {
    mockPrisma.delibsSession.findUnique.mockResolvedValue({ ...fakeSession, status: "Closed" });
    vi.mocked(canManageCycle).mockResolvedValue(true);
    signed();
    await expect(runGetDelibsSession("u1", { delibsSessionId: "ds1" })).resolves.toMatchObject({ status: "Closed" });
    expect(mockPrisma.cycleReviewer.findFirst).not.toHaveBeenCalled();
  });

  it("throws forbidden when confidentiality not signed", async () => {
    mockPrisma.delibsSession.findUnique.mockResolvedValue(fakeSession);
    vi.mocked(canManageCycle).mockResolvedValue(true);
    vi.mocked(getCycleConfidentialityState).mockResolvedValue({
      status: "no_agreement",
      activeVersionId: null,
      exempt: false,
    });
    await expect(
      runGetDelibsSession("u1", { delibsSessionId: "ds1" }),
    ).rejects.toMatchObject({ status: 403 });
  });

  it("returns session board state for a signed cycle manager", async () => {
    mockPrisma.delibsSession.findUnique.mockResolvedValue(fakeSession);
    vi.mocked(canManageCycle).mockResolvedValue(true);
    vi.mocked(getCycleConfidentialityState).mockResolvedValue({
      status: "signed",
      activeVersionId: "v1",
      exempt: false,
    });

    const result = await runGetDelibsSession("u1", { delibsSessionId: "ds1" }) as any;
    expect(result).toMatchObject({
      id: "ds1",
      cycleId: "cy1",
      round: { id: "first", label: "First delib", isFinal: false },
      status: "Active",
      domain: { id: "dom1", name: "Design" },
      columnOrder: { "No Decision": ["da1"] },
    });
  });
});
