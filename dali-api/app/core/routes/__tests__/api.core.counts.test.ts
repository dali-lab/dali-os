import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  requireAuth: vi.fn(),
  getUserRoles: vi.fn(),
  isFeatureEnabled: vi.fn(),
  termForms: vi.fn(),
  agreements: vi.fn(),
}));

vi.mock("~/lib/auth", () => ({ requireAuth: m.requireAuth }));
vi.mock("~/lib/roles", () => ({ getUserRoles: m.getUserRoles }));
vi.mock("~/lib/feature-flags.server", () => ({ isFeatureEnabled: m.isFeatureEnabled }));
vi.mock("~/projects/lib/term-forms-needs-core.server", () => ({ loadTermFormsNeedsCore: m.termForms }));
vi.mock("~/signing/lib/needs-core.server", () => ({ loadAgreementsNeedsCore: m.agreements }));

import { loader as termFormsCount } from "../api.core.term-forms.count";
import { loader as agreementsCount } from "~/signing/routes/api.core.agreements.count";

const call = async (loader: unknown, path: string) =>
  (await (loader as (a: unknown) => Promise<Response>)({ request: new Request(`https://os.example${path}`) })) as Response;

beforeEach(() => {
  vi.resetAllMocks();
  m.requireAuth.mockResolvedValue({ ok: true, user: { sub: "core" } });
  m.getUserRoles.mockResolvedValue({ canViewStaffing: true });
  m.isFeatureEnabled.mockResolvedValue(true);
  m.termForms.mockResolvedValue({ count: 5, items: [] });
  m.agreements.mockResolvedValue({ count: 2, items: [] });
});

describe.each([
  ["term forms", termFormsCount, "/api/core/term-forms/count", () => m.termForms, 5],
  ["agreements", agreementsCount, "/api/core/agreements/count", () => m.agreements, 2],
] as const)("%s count route", (_name, loader, path, fn, total) => {
  it("returns the number for Core", async () => {
    expect(await (await call(loader, path)).json()).toEqual({ count: total });
  });

  it("is 401 signed out", async () => {
    m.requireAuth.mockResolvedValue({ ok: false, response: new Response(null, { status: 401 }) });
    expect((await call(loader, path)).status).toBe(401);
    expect(fn()).not.toHaveBeenCalled();
  });

  it("is zero for non-Core without counting", async () => {
    m.getUserRoles.mockResolvedValue({ canViewStaffing: false });
    expect(await (await call(loader, path)).json()).toEqual({ count: 0 });
    expect(fn()).not.toHaveBeenCalled();
  });

  it("is zero with the flag off", async () => {
    m.isFeatureEnabled.mockResolvedValue(false);
    expect(await (await call(loader, path)).json()).toEqual({ count: 0 });
    expect(m.isFeatureEnabled).toHaveBeenCalledWith("core-term-forms", "core", expect.anything(), expect.any(Request));
    expect(fn()).not.toHaveBeenCalled();
  });
});
