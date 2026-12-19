import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/admin/lib/domains.server", () => ({ createDomain: vi.fn() }));
vi.mock("~/lib/auth", () => ({
  requireAuth: vi.fn(),
}));
vi.mock("~/lib/roles");
vi.mock("~/lib/cors", () => ({
  handlePreflight: () => null,
  withCors: (_req: Request, res: Response) => res,
}));

import { prisma } from "~/lib/db.server";
import { requireAuth } from "~/lib/auth";
import { isAdmin, isCore, isDomainLead } from "~/lib/roles";
import { createDomain } from "~/admin/lib/domains.server";
import { action, loader } from "~/admin/routes/api.domains";

const ADMIN_ID = "admin-1";

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(createDomain).mockResolvedValue({ id: "new", name: "Design" } as never);
  vi.mocked(requireAuth).mockResolvedValue({
    ok: true,
    user: { sub: ADMIN_ID, email: "a@x.com", type: "user" },
  } as any);
  vi.mocked(isAdmin).mockResolvedValue(true);
});

function makeRequest(body: unknown) {
  return new Request("http://localhost/api/domains", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("POST /api/domains — name validation", () => {
  it("accepts a normal name and trims it", async () => {
    const res = await action({
      request: makeRequest({ name: "  Design  " }),
      context: {},
    } as any);
    expect(res.status).toBe(201);
    expect(createDomain).toHaveBeenCalledWith({ name: "Design", actorId: ADMIN_ID, request: expect.any(Request) });
  });

  it("rejects an empty name", async () => {
    const res = await action({
      request: makeRequest({ name: "" }),
      context: {},
    } as any);
    expect(res.status).toBe(400);
    expect(createDomain).not.toHaveBeenCalled();
  });

  it("rejects a whitespace-only name", async () => {
    const res = await action({
      request: makeRequest({ name: "   " }),
      context: {},
    } as any);
    expect(res.status).toBe(400);
    expect(createDomain).not.toHaveBeenCalled();
  });

  it("rejects a name longer than 100 characters", async () => {
    const res = await action({
      request: makeRequest({ name: "x".repeat(101) }),
      context: {},
    } as any);
    expect(res.status).toBe(400);
    expect(createDomain).not.toHaveBeenCalled();
  });
});

describe("GET /api/domains", () => {
  it("names each domain lead without sending their private user fields", async () => {
    vi.mocked(isCore).mockResolvedValue(false);
    vi.mocked(isDomainLead).mockResolvedValue(false);
    vi.mocked(prisma.domain.findMany).mockResolvedValue([] as never);
    await loader({ request: new Request("http://localhost/api/domains"), params: {}, context: {} } as any);
    const include = vi.mocked(prisma.domain.findMany).mock.calls[0][0]!.include as any;
    expect(include.domainLeadAssignments.include.user).toEqual({
      select: { id: true, firstName: true, lastName: true, daliEmail: true },
    });
  });
});
