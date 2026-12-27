import { beforeEach, describe, expect, it, vi } from "vitest";

const requireAuth = vi.fn();
const redirectPartnerToPortal = vi.fn();
const getUserRoles = vi.fn();

vi.mock("~/lib/auth", () => ({
  requireAuth: (...a: unknown[]) => requireAuth(...a),
  redirectPartnerToPortal: (...a: unknown[]) => redirectPartnerToPortal(...a),
}));
vi.mock("~/lib/roles", () => ({ getUserRoles: (...a: unknown[]) => getUserRoles(...a) }));
vi.mock("~/lib/feature-flags.server", () => ({ isFeatureEnabled: vi.fn() }));

import { requireFeedbackViewer } from "../feedback.server";

const request = new Request("https://os.example/feedback");
const user = { sub: "u1", email: "ada@example.edu" };

beforeEach(() => {
  vi.clearAllMocks();
  requireAuth.mockResolvedValue({ ok: true, user });
  redirectPartnerToPortal.mockResolvedValue(null);
  getUserRoles.mockResolvedValue({ isLabMember: true, isCore: false, hasAlumniView: false });
});

describe("requireFeedbackViewer", () => {
  it("lets a lab member in", async () => {
    expect(await requireFeedbackViewer(request)).toEqual({ user, core: false, alumni: false });
  });

  it("lets an alum in and marks them as one", async () => {
    getUserRoles.mockResolvedValue({ isLabMember: true, isCore: false, hasAlumniView: true });
    expect(await requireFeedbackViewer(request)).toEqual({ user, core: false, alumni: true });
  });

  it("flags Core members", async () => {
    getUserRoles.mockResolvedValue({ isLabMember: true, isCore: true, hasAlumniView: false });
    expect(await requireFeedbackViewer(request)).toEqual({ user, core: true, alumni: false });
  });

  it("sends a signed-in user without a member row to /portal", async () => {
    getUserRoles.mockResolvedValue({ isLabMember: false, isCore: false });
    const thrown = await requireFeedbackViewer(request).catch((e) => e);
    expect(thrown).toBeInstanceOf(Response);
    expect((thrown as Response).headers.get("Location")).toBe("/portal");
  });
});
