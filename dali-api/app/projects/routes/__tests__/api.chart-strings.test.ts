import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  requireAuth: vi.fn(),
  getUserRoles: vi.fn(),
  isFeatureEnabled: vi.fn(),
  daliGrants: vi.fn(),
  searchGrants: vi.fn(),
  labLines: vi.fn(),
  checkChartStringLedger: vi.fn(),
}));
vi.mock("~/lib/auth", () => ({ requireAuth: m.requireAuth }));
vi.mock("~/lib/roles", () => ({ getUserRoles: m.getUserRoles }));
vi.mock("~/lib/feature-flags.server", () => ({ isFeatureEnabled: m.isFeatureEnabled }));
vi.mock("~/lib/dartmouth-accounts.server", async (orig) => ({
  DartmouthUnavailableError: (await orig<typeof import("~/lib/dartmouth-accounts.server")>()).DartmouthUnavailableError,
  daliGrants: m.daliGrants,
  searchGrants: m.searchGrants,
  labLines: m.labLines,
  checkChartStringLedger: m.checkChartStringLedger,
}));
vi.mock("~/lib/chart-string-ledger.server", () => ({ LEDGER_FLAG: "chart-string-ledger" }));

import { loader as grants } from "~/projects/routes/api.chart-strings.grants";
import { loader as lines } from "~/projects/routes/api.chart-strings.lab-lines";
import { loader as check } from "~/projects/routes/api.chart-strings.check";
import { DartmouthUnavailableError } from "~/lib/dartmouth-accounts.server";

const call = (loader: (args: never) => Promise<Response>, url: string) =>
  loader({ request: new Request(`http://x${url}`), params: {}, context: {} } as never);

beforeEach(() => {
  vi.clearAllMocks();
  m.requireAuth.mockResolvedValue({ ok: true, user: { sub: "u1" } });
  m.getUserRoles.mockResolvedValue({ isCore: true });
  m.isFeatureEnabled.mockResolvedValue(true);
});

describe("chart string API access", () => {
  it.each([
    ["grants", grants, "/api/chart-strings/grants"],
    ["lab lines", lines, "/api/chart-strings/lab-lines"],
    ["check", check, "/api/chart-strings/check?s=20.330.161028.128512.4000"],
  ])("%s refuses anyone outside Core", async (_n, loader, url) => {
    m.getUserRoles.mockResolvedValue({ isCore: false });
    expect((await call(loader as never, url)).status).toBe(403);
    expect(m.checkChartStringLedger).not.toHaveBeenCalled();
  });

  it("is not found while the flag is off for the caller", async () => {
    m.isFeatureEnabled.mockResolvedValue(false);
    expect((await call(grants as never, "/api/chart-strings/grants")).status).toBe(404);
    expect(m.isFeatureEnabled).toHaveBeenCalledWith("chart-string-ledger", "u1", { isCore: true }, expect.any(Request));
  });

  it("passes the sign-in response through", async () => {
    m.requireAuth.mockResolvedValue({ ok: false, response: new Response(null, { status: 401 }) });
    expect((await call(grants as never, "/api/chart-strings/grants")).status).toBe(401);
  });
});

describe("GET /api/chart-strings/grants", () => {
  it("lists DALI's grants with no query and searches with one", async () => {
    m.daliGrants.mockResolvedValue([{ pta: "A" }]);
    m.searchGrants.mockResolvedValue([{ pta: "B" }]);
    expect(await (await call(grants as never, "/api/chart-strings/grants")).json()).toEqual({ grants: [{ pta: "A" }], scope: "dali" });
    expect(await (await call(grants as never, "/api/chart-strings/grants?q=itiner")).json()).toEqual({
      grants: [{ pta: "B" }],
      scope: "search",
    });
    expect(m.searchGrants).toHaveBeenCalledWith("itiner");
  });

  it("answers with no grants when Dartmouth is down", async () => {
    m.daliGrants.mockRejectedValue(new DartmouthUnavailableError("down"));
    expect(await (await call(grants as never, "/api/chart-strings/grants")).json()).toEqual({ grants: [], unavailable: true });
  });
});

describe("GET /api/chart-strings/lab-lines", () => {
  it("returns the lines, or none when Dartmouth is down", async () => {
    m.labLines.mockResolvedValueOnce([{ code: "4000", name: "Projects" }]);
    expect(await (await call(lines as never, "/api/chart-strings/lab-lines")).json()).toEqual({
      lines: [{ code: "4000", name: "Projects" }],
    });
    m.labLines.mockRejectedValueOnce(new DartmouthUnavailableError("down"));
    expect(await (await call(lines as never, "/api/chart-strings/lab-lines")).json()).toEqual({ lines: [], unavailable: true });
  });
});

describe("GET /api/chart-strings/check", () => {
  it("checks the string it is given", async () => {
    m.checkChartStringLedger.mockResolvedValue({ status: "ok", summary: null, warnings: [] });
    const body = await (await call(check as never, "/api/chart-strings/check?s=20.330.161028.128512.4000")).json();
    expect(m.checkChartStringLedger).toHaveBeenCalledWith("20.330.161028.128512.4000");
    expect(body.check.status).toBe("ok");
  });

  it("ignores an empty or oversized string", async () => {
    expect(await (await call(check as never, "/api/chart-strings/check?s=")).json()).toEqual({ check: null });
    expect(await (await call(check as never, `/api/chart-strings/check?s=${"1".repeat(81)}`)).json()).toEqual({ check: null });
    expect(m.checkChartStringLedger).not.toHaveBeenCalled();
  });
});
