import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("~/lib/auth", () => ({
  requireAuth: vi.fn(),
}));
vi.mock("~/lib/roles");
vi.mock("~/hiring/lib/cycles");

import { prisma } from "~/lib/db.server";
import { emit } from "~/lib/events/emit.server";
import { requireAuth } from "~/lib/auth";
import { isCycleAdmin } from "~/lib/roles";
import { autoCloseIfExpired } from "~/hiring/lib/cycles";
import { action } from "~/hiring/routes/api.cycles.$cycleId.status";

const HIRING_LEAD_ID = "hiring-lead-1";
const CYCLE_ID = "cycle-1";

const mockPrisma = prisma as unknown as {
  applicationCycle: { findUniqueOrThrow: ReturnType<typeof vi.fn> };
  applicationCycleStatusUpdate: { create: ReturnType<typeof vi.fn> };
  challengeVersion: { findMany: ReturnType<typeof vi.fn> };
  interview: { count: ReturnType<typeof vi.fn> };
  domainApplication: { count: ReturnType<typeof vi.fn> };
};

beforeEach(() => {
  vi.clearAllMocks();
  (mockPrisma as any).applicationCycle = { findUniqueOrThrow: vi.fn() };
  (mockPrisma as any).applicationCycleStatusUpdate = {
    create: vi.fn().mockResolvedValue({ id: "update-1" }),
  };
  (mockPrisma as any).challengeVersion = { findMany: vi.fn() };
  (mockPrisma as any).interview = { count: vi.fn() };
  (mockPrisma as any).domainApplication = { count: vi.fn() };
  // Pass-through $transaction so inner calls hit the same mocks.
  (mockPrisma as any).$transaction = vi.fn(async (fn: any) => fn(mockPrisma));
  vi.mocked(requireAuth).mockResolvedValue({
    ok: true,
    user: { sub: HIRING_LEAD_ID, email: "lead@x.com", type: "user" },
  } as any);
  vi.mocked(isCycleAdmin).mockResolvedValue(true);
  vi.mocked(autoCloseIfExpired).mockResolvedValue(undefined as any);
});

function makeOpenRequest() {
  return new Request(`http://localhost/api/cycles/${CYCLE_ID}/status`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ newStatus: "Open" }),
  });
}

function setupCycle({
  domains,
  challengeVersionDomainIds,
  closeDate = new Date("2099-01-01"),
  overrides = {},
}: {
  domains: Array<{ domainId: string; isReady: boolean }>;
  challengeVersionDomainIds: (string | null)[];
  closeDate?: Date | null;
  overrides?: Record<string, unknown>;
}) {
  mockPrisma.applicationCycle.findUniqueOrThrow.mockResolvedValue({
    id: CYCLE_ID,
    closeDate,
    applicants: "Students",
    hasChallenges: false,
    applicationFormId: "form-1",
    statusUpdates: [{ newStatus: "Draft" }],
    domains,
    challengeVersions: challengeVersionDomainIds.map((domainId, i) => ({
      challengeVersionId: `cv-${i}`,
      challengeVersion: { domainId },
    })),
    ...overrides,
  });
  mockPrisma.challengeVersion.findMany.mockResolvedValue(
    challengeVersionDomainIds
      .filter((d): d is string => d !== null)
      .map((domainId) => ({ domainId })),
  );
}

describe("POST /api/hiring/cycles/:cycleId/status — Draft → Open all-domains-ready guard", () => {
  it("opens successfully when every domain is marked ready", async () => {
    setupCycle({
      domains: [
        { domainId: "d-1", isReady: true },
        { domainId: "d-2", isReady: true },
      ],
      challengeVersionDomainIds: ["d-1", "d-2", null],
    });

    const res = await action({
      request: makeOpenRequest(),
      params: { cycleId: CYCLE_ID },
      context: {},
    } as any);

    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.currentStatus).toBe("Open");
    expect(mockPrisma.applicationCycleStatusUpdate.create).toHaveBeenCalledTimes(1);
    expect(emit).toHaveBeenCalledExactlyOnceWith(mockPrisma, {
      type: "hiring.cycle.status_changed",
      entityId: CYCLE_ID,
      actor: { kind: "member", userId: HIRING_LEAD_ID },
      data: { cycleId: CYCLE_ID, newStatus: "Open" },
      auditMetadata: { force: false },
      request: expect.any(Request),
    });
  });

  it("returns 400 and does not transition when at least one domain is not ready", async () => {
    setupCycle({
      domains: [
        { domainId: "d-1", isReady: true },
        { domainId: "d-2", isReady: false },
      ],
      challengeVersionDomainIds: ["d-1", "d-2", null],
    });

    const res = await action({
      request: makeOpenRequest(),
      params: { cycleId: CYCLE_ID },
      context: {},
    } as any);

    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.error).toMatch(/marked ready/i);
    expect(mockPrisma.applicationCycleStatusUpdate.create).not.toHaveBeenCalled();
  });

  it("returns 400 when a cycle has no domains", async () => {
    setupCycle({
      domains: [],
      challengeVersionDomainIds: [null],
    });

    const res = await action({
      request: makeOpenRequest(),
      params: { cycleId: CYCLE_ID },
      context: {},
    } as any);

    expect(res.status).toBe(400);
    expect(mockPrisma.applicationCycleStatusUpdate.create).not.toHaveBeenCalled();
  });
});

describe("POST /api/hiring/cycles/:cycleId/status — Draft → Open stage checks", () => {
  const readyDomains = [{ domainId: "d-1", isReady: true }];
  const open = () =>
    action({ request: makeOpenRequest(), params: { cycleId: CYCLE_ID }, context: {} } as any);

  it("requires a challenge per domain when the cycle has challenges", async () => {
    setupCycle({ domains: readyDomains, challengeVersionDomainIds: [], overrides: { hasChallenges: true } });
    (mockPrisma as any).cycleDomainForm = { findMany: vi.fn().mockResolvedValue([]) };

    const res = await open();
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/challenge/);
  });

  it("requires the application form when the cycle has no challenges", async () => {
    setupCycle({ domains: readyDomains, challengeVersionDomainIds: [], overrides: { applicationFormId: null } });

    const res = await open();
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/application form/);
  });
});
