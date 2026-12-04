import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/auth", () => ({ requireAuth: vi.fn() }));
vi.mock("~/forms/lib/public-form", () => ({ loadPublicForm: vi.fn() }));
vi.mock("~/forms/components/MemberFormFillView", () => ({ MemberFormFillView: () => null, MemberFormShell: () => null }));
vi.mock("~/members/lib/onboarding-form.server", () => ({ getOnboardingFormBinding: vi.fn().mockResolvedValue(null) }));

import { loader } from "../onboarding";
import { requireAuth } from "~/lib/auth";
import { prisma } from "~/lib/db.server";

const memberFind = vi.mocked(prisma.dALIMember.findUnique);

async function land(member: unknown) {
  memberFind.mockResolvedValue(member as never);
  const res = await loader({ request: new Request("http://localhost/onboarding") } as never);
  return res instanceof Response ? res.headers.get("Location") : null;
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requireAuth).mockResolvedValue({ ok: true, user: { sub: "u1" } } as never);
});

describe("GET /onboarding", () => {
  it("sends an alum who never finished the member onboarding home", async () => {
    expect(await land({ onboardedAt: null, user: { membershipStatus: "Alumni", adminMembership: null } })).toBe("/");
  });

  it("sends onboarded members and staff home", async () => {
    expect(await land({ onboardedAt: new Date(), user: { membershipStatus: "Active", adminMembership: null } })).toBe("/");
    expect(await land({ onboardedAt: null, user: { membershipStatus: "Active", adminMembership: { isStaff: true } } })).toBe("/");
  });

  it("keeps an active member who hasn't onboarded on the page", async () => {
    expect(await land({ onboardedAt: null, user: { membershipStatus: "Active", adminMembership: null } })).toBeNull();
  });

  it("sends people without a member row to the portal", async () => {
    expect(await land(null)).toBe("/portal");
  });
});
