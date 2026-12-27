import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server", () => ({
  prisma: {
    user: { findUniqueOrThrow: vi.fn() },
    term: { findUnique: vi.fn() },
    applicationCycle: { create: vi.fn() },
    $transaction: vi.fn(),
  },
}));
vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("~/lib/auth", () => ({ requireAuth: vi.fn() }));
vi.mock("~/lib/roles");
vi.mock("~/hiring/lib/cycle-applicants.server", () => ({ linkCoreDomain: vi.fn() }));

import { prisma } from "~/lib/db.server";
import { requireAuth } from "~/lib/auth";
import { isAdmin, isCore } from "~/lib/roles";
import { emit } from "~/lib/events/emit.server";
import { action } from "~/hiring/routes/lead";

function create(fields: Record<string, string>) {
  const body = new FormData();
  for (const [k, v] of Object.entries(fields)) body.set(k, v);
  return action({
    request: new Request("http://localhost/hiring/lead", { method: "POST", body }),
    params: {},
    context: {},
  } as never);
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(requireAuth).mockResolvedValue({ ok: true, user: { sub: "u1" } } as never);
  vi.mocked(isCore).mockResolvedValue(true);
  vi.mocked(isAdmin).mockResolvedValue(true);
  vi.mocked(prisma.user.findUniqueOrThrow).mockResolvedValue({ id: "u1" } as never);
  vi.mocked(prisma.applicationCycle.create).mockResolvedValue({ id: "cycle-9" } as never);
  vi.mocked(prisma.$transaction).mockImplementation(((fn: (tx: unknown) => unknown) => fn(prisma)) as never);
});

describe("lead action: cycle create", () => {
  it("emits the new cycle with its name and applicant group", async () => {
    await create({ name: "27W Hiring", applicants: "Students" });

    expect(prisma.applicationCycle.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        name: "27W Hiring",
        applicants: "Students",
        termId: null,
        statusUpdates: { create: { newStatus: "Draft", userId: "u1" } },
      }),
    });
    expect(emit).toHaveBeenCalledExactlyOnceWith(prisma, {
      type: "hiring.cycle.created",
      entityId: "cycle-9",
      actor: { kind: "member", userId: "u1" },
      data: { cycleId: "cycle-9", applicants: "Students", termId: null },
      auditMetadata: { name: "27W Hiring" },
      request: expect.any(Request),
    });
  });

  it("emits nothing without a name or without permission", async () => {
    await create({ name: "  ", applicants: "Students" });
    vi.mocked(isCore).mockResolvedValue(false);
    await create({ name: "27W Hiring", applicants: "Students" });

    expect(prisma.applicationCycle.create).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
  });
});
