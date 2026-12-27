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
import { dismissedTimeZoneCookie } from "~/lib/tz-prompt";

const userFind = vi.mocked(prisma.user.findUnique);
const run = () =>
  loader({ request: new Request("http://localhost/portal", { headers: { cookie: cookieHeader } }) } as never) as Promise<{
    userTimeZone: string;
    userTimeZoneIsExplicit: boolean;
    tzDismissedZone: string | null;
  }>;
let cookieHeader = "";

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requireAuth).mockResolvedValue({ ok: true, user: { sub: "u1" } } as never);
  vi.mocked(redirectPartnerToPortal).mockResolvedValue(null);
  cookieHeader = "";
});

describe("applicant layout loader", () => {
  it("provides the user's stored time zone", async () => {
    userFind.mockResolvedValue({ photoUrl: null, timeZone: "America/Chicago" } as never);
    expect(await run()).toMatchObject({ userTimeZone: "America/Chicago", userTimeZoneIsExplicit: true });
  });

  it("passes the zone the user chose to keep to the time zone prompt", async () => {
    userFind.mockResolvedValue({ photoUrl: null, timeZone: "America/Chicago" } as never);
    cookieHeader = dismissedTimeZoneCookie("Europe/London").split(";")[0];
    expect((await run()).tzDismissedZone).toBe("Europe/London");
  });

  it("falls back to the lab zone when none is stored", async () => {
    userFind.mockResolvedValue({ photoUrl: null, timeZone: null } as never);
    expect(await run()).toMatchObject({ userTimeZone: "America/New_York", userTimeZoneIsExplicit: false });
  });
});
