import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/auth", () => ({
  requireAuth: vi.fn(),
  redirectPartnerToPortal: vi.fn(),
  impersonationAllowsWrites: vi.fn(() => false),
  isImpersonating: vi.fn(() => false),
}));
vi.mock("~/lib/roles", () => ({ getUserRoles: vi.fn() }));
vi.mock("~/lib/photo", () => ({ resolvePhotoUrl: vi.fn(async () => null) }));
vi.mock("~/lib/feature-flags.server", () => ({ resolveFeatureFlags: vi.fn(async () => ({})) }));

import { prisma } from "~/lib/db.server";
import { requireAuth, redirectPartnerToPortal } from "~/lib/auth";
import { loader } from "~/routes/applicant-layout";

const userFind = vi.mocked(prisma.user.findUnique);
const run = () =>
  loader({ request: new Request("http://localhost/portal") } as never) as Promise<{ userTimeZone: string }>;

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requireAuth).mockResolvedValue({ ok: true, user: { sub: "u1" } } as never);
  vi.mocked(redirectPartnerToPortal).mockResolvedValue(null);
});

describe("applicant layout loader", () => {
  it("provides the user's stored time zone", async () => {
    userFind.mockResolvedValue({ photoUrl: null, timeZone: "America/Chicago" } as never);
    expect((await run()).userTimeZone).toBe("America/Chicago");
  });

  it("falls back to the lab zone when none is stored", async () => {
    userFind.mockResolvedValue({ photoUrl: null, timeZone: null } as never);
    expect((await run()).userTimeZone).toBe("America/New_York");
  });
});
