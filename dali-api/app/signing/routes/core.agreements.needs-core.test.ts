import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server", () => ({ prisma: {} }));
vi.mock("~/lib/auth", () => ({ requireAuth: vi.fn() }));
vi.mock("~/lib/login-next", () => ({ redirectToLogin: () => new Response(null, { status: 302, headers: { Location: "/login" } }) }));
vi.mock("~/lib/roles", () => ({ getUserRoles: vi.fn(), isCore: vi.fn() }));
vi.mock("~/lib/feature-flags.server", () => ({ isFeatureEnabled: vi.fn() }));
vi.mock("~/lib/audit", () => ({ logAuditEvent: vi.fn() }));
vi.mock("~/core/coreNav", () => ({ coreHandle: () => ({}) }));
vi.mock("~/drive/lib/drive-receivers.server", () => ({ resolveFilingFolder: vi.fn(), singletonSlot: vi.fn() }));
vi.mock("~/drive/lib/drive-roots.server", () => ({ editableFolderInRoot: vi.fn() }));
vi.mock("~/signing/lib/console.server", () => ({ getAgreementsOverview: vi.fn() }));
vi.mock("~/signing/lib/needs-core.server", () => ({ loadAgreementsNeedsCore: vi.fn() }));
vi.mock("~/lib/terms", () => ({ resolveTermFilter: vi.fn() }));
vi.mock("~/signing/lib/activate.server", () => ({ activateVersion: vi.fn() }));
vi.mock("~/signing/lib/notify.server", () => ({ notifySignRequest: vi.fn() }));
vi.mock("~/signing/components/AgreementsConsole", () => ({ AgreementsConsole: () => null }));

import { requireAuth } from "~/lib/auth";
import { getUserRoles } from "~/lib/roles";
import { isFeatureEnabled } from "~/lib/feature-flags.server";
import { getAgreementsOverview } from "~/signing/lib/console.server";
import { loadAgreementsNeedsCore } from "~/signing/lib/needs-core.server";
import { resolveTermFilter } from "~/lib/terms";
import { loader } from "./core.agreements";

const load = () => loader({ request: new Request("http://os.test/core/agreements") } as never) as Promise<Record<string, unknown> | Response>;

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(requireAuth).mockResolvedValue({ ok: true, user: { sub: "u1" } } as never);
  vi.mocked(getUserRoles).mockResolvedValue({ isCore: true, isAdmin: false } as never);
  vi.mocked(resolveTermFilter).mockResolvedValue({ terms: [], selected: "t1", termId: "t1" } as never);
  vi.mocked(getAgreementsOverview).mockResolvedValue({ agreements: [] } as never);
});

describe("Agreements Needs Core", () => {
  it("is for Core only", async () => {
    vi.mocked(getUserRoles).mockResolvedValue({ isCore: false } as never);
    expect(((await load()) as Response).headers.get("Location")).toBe("/");
    expect(loadAgreementsNeedsCore).not.toHaveBeenCalled();
  });

  it("adds the section with core-term-forms on", async () => {
    vi.mocked(isFeatureEnabled).mockResolvedValue(true);
    const needsCore = { count: 1, items: [{ kind: "not-set-up", documentId: "d1", documentName: "Member agreement", term: { id: "t1", code: "27W" }, count: 1, text: "Member agreement isn't set up for 27W" }] };
    vi.mocked(loadAgreementsNeedsCore).mockResolvedValue(needsCore as never);
    expect(await load()).toMatchObject({ needsCore });
  });

  it("leaves the page as it was with the flag off", async () => {
    vi.mocked(isFeatureEnabled).mockResolvedValue(false);
    expect(await load()).toMatchObject({ needsCore: null });
    expect(loadAgreementsNeedsCore).not.toHaveBeenCalled();
  });
});
