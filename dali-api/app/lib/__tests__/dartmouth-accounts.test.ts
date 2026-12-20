import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { getJwt } = vi.hoisted(() => ({ getJwt: vi.fn() }));
vi.mock("~/lib/dartmouth-jwt", () => ({ getDartmouthJwt: getJwt }));

import {
  __resetDartmouthAccountsCacheForTests,
  checkChartStringLedger,
  daliGrants,
  glDescription,
  grantSearchParams,
  labLines,
  searchGrants,
  sortLabLines,
} from "~/lib/dartmouth-accounts.server";

const NOW = new Date("2026-12-19T15:00:00Z");
const fetchMock = vi.fn();

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

const rawGrant = (over: Record<string, unknown> = {}) => ({
  pta_str: "523071.5000.B04628",
  project_name: "Sample  Grant",
  project_status_code: "ACTIVE",
  award_number: "B04628",
  award_status: "ACTIVE",
  award_end_date: "2027-03-31T04:00:00Z",
  org: "330",
  org_desc: "ArtSci DALI Lab",
  sponsor_name: "Example Sponsor LLC",
  ...over,
});

const glBody = (over: Record<string, unknown> = {}) => ({
  is_legal: true,
  is_cc_exists: true,
  account_desc: "School of Arts and Sciences:DALI Lab:Lab Fund:Lab Activity:Projects",
  validation_error_desc: null,
  parse_error_desc: null,
  ...over,
});

function urls(): string[] {
  return fetchMock.mock.calls.map((c) => String(c[0]));
}

beforeEach(() => {
  vi.stubEnv("DARTMOUTH_API_KEY", "test-key");
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockReset();
  getJwt.mockReset().mockResolvedValue("jwt");
  __resetDartmouthAccountsCacheForTests();
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("checkChartStringLedger", () => {
  it("returns null without an API key and never calls Dartmouth", async () => {
    vi.stubEnv("DARTMOUTH_API_KEY", "");
    expect(await checkChartStringLedger("20.330.161028.128512.4000", NOW)).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("a legal GL is ok, with the entity, org and line as its description", async () => {
    fetchMock.mockResolvedValueOnce(json(glBody()));
    const check = await checkChartStringLedger("20.330.161028.128512.4000", NOW);
    expect(check).toEqual({
      status: "ok",
      summary: {
        kind: "GL",
        legal: true,
        description: "School of Arts and Sciences · DALI Lab · Projects",
        dartmouthSays: null,
        reason: null,
        suggestion: null,
      },
      warnings: [],
    });
    expect(urls()[0]).toBe("https://api.dartmouth.edu/api/general_ledger/accounts/20.330.161028.128512.4000");
    expect(fetchMock.mock.calls[0]![1].headers.Authorization).toBe("Bearer jwt");
  });

  it("a legal GL that no charge has opened yet is still ok", async () => {
    fetchMock.mockResolvedValueOnce(json(glBody({ is_cc_exists: false, is_cc_enabled: false })));
    expect((await checkChartStringLedger("20.330.161028.128512.3300", NOW))?.status).toBe("ok");
  });

  it("an illegal old Magnuson line warns with the reason, Dartmouth's words and the lab line", async () => {
    fetchMock.mockResolvedValueOnce(
      json(glBody({ is_legal: false, validation_error_desc: "ORA-20000: This combination is disabled. Please choose another." })),
    );
    const check = await checkChartStringLedger("18.722.161028.128512.3000", NOW);
    expect(check?.status).toBe("warning");
    expect(check?.summary).toMatchObject({
      kind: "GL",
      legal: false,
      dartmouthSays: "This combination is disabled. Please choose another.",
      suggestion: "20.330.161028.128512.3000",
    });
    expect(check?.warnings[0]!.code).toBe("ledger_gl_off");
  });

  it("checks a PTAEO by searching the PTA, then runs the payroll check with 6262A", async () => {
    fetchMock.mockResolvedValueOnce(json([rawGrant()])).mockResolvedValueOnce(json({ is_legal: true }));
    const check = await checkChartStringLedger("523071.5000.B04628.XXXXX.330", NOW);
    expect(urls()).toEqual([
      "https://api.dartmouth.edu/api/grants_accounting/accounts?pagesize=25&pta_str=523071.5000.B04628",
      "https://api.dartmouth.edu/api/grants_accounting/accounts/523071.5000.B04628.6262A.330",
    ]);
    expect(check?.status).toBe("ok");
    expect(check?.summary).toMatchObject({
      kind: "PTAEO",
      found: true,
      payrollOk: true,
      grant: { projectName: "Sample Grant", sponsor: "Example Sponsor LLC", awardEnd: "2027-03-31T04:00:00Z" },
    });
  });

  it("a grant past its award end warns that payroll isn't accepted", async () => {
    fetchMock
      .mockResolvedValueOnce(json([rawGrant({ award_end_date: "2026-11-30T05:00:00Z" })]))
      .mockResolvedValueOnce(
        json({
          is_legal: false,
          validation_error_desc:
            "PA_EX_PROJECT_DATE, Expenditure item date doesn't fall between  award start date and award end date.",
        }),
      );
    const check = await checkChartStringLedger("523071.5000.B04628.XXXXX.330", NOW);
    expect(check?.status).toBe("warning");
    expect(check?.warnings.map((w) => w.code)).toEqual(["ledger_payroll"]);
  });

  it("a grant Dartmouth doesn't list is not_found and skips the payroll check", async () => {
    fetchMock.mockResolvedValueOnce(json([]));
    const check = await checkChartStringLedger("523310.5000.B04790.XXXXX.330", NOW);
    expect(check?.status).toBe("not_found");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("offers the real string for a row a tel: autolink fused", async () => {
    fetchMock.mockResolvedValueOnce(json([rawGrant({ pta_str: "522693.5000.B04560", project_name: "Old Grant" })]));
    const check = await checkChartStringLedger("5226935000.B04560.XXXXX.722", NOW);
    expect(check?.status).toBe("warning");
    expect(check?.summary).toMatchObject({ kind: "PTAEO", suggestion: "522693.5000.B04560.XXXXX.722" });
  });

  it("returns null for a string that can't be parsed and isn't a fused PTA", async () => {
    expect(await checkChartStringLedger("hello", NOW)).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([
    ["a 500", () => fetchMock.mockResolvedValueOnce(json({ message: "down" }, 500))],
    ["a timeout", () => fetchMock.mockRejectedValueOnce(new DOMException("timed out", "TimeoutError"))],
    ["a failed token exchange", () => getJwt.mockRejectedValueOnce(new Error("exchange failed"))],
  ])("comes back unavailable on %s", async (_label, arrange) => {
    arrange();
    expect(await checkChartStringLedger("20.330.161028.128512.4000", NOW)).toEqual({
      status: "unavailable",
      summary: null,
      warnings: [],
    });
  });
});

describe("grant search", () => {
  it.each([
    ["523069", { pta_str: "523069*" }],
    ["523069.5000", { pta_str: "523069.5000*" }],
    ["b04626", { award_number: "B04626*" }],
    ["itiner", { project_name: "*itiner*" }],
    ["a", null],
    ["*|", null],
  ])("%s searches with %j", (q, expected) => {
    expect(grantSearchParams(q)).toEqual(expected);
  });

  it("puts closed grants last and the latest end date first", async () => {
    fetchMock.mockResolvedValueOnce(
      json([
        rawGrant({ pta_str: "A", project_status_code: "CLOSED", award_end_date: "2027-12-31T00:00:00Z" }),
        rawGrant({ pta_str: "B", award_end_date: "2026-11-30T00:00:00Z" }),
        rawGrant({ pta_str: "C", award_end_date: "2027-03-31T00:00:00Z" }),
      ]),
    );
    expect((await searchGrants("sample")).map((g) => g.pta)).toEqual(["C", "B", "A"]);
  });

  it("caches DALI's grants for the day", async () => {
    fetchMock.mockResolvedValueOnce(json([rawGrant()]));
    await daliGrants();
    await daliGrants();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(urls()[0]).toContain("org=330");
  });
});

describe("lab lines", () => {
  it("lists Projects first, then the 3000s up, then the rest down", () => {
    const codes = ["0000", "1000", "1500", "2000", "3000", "3100", "3200", "4000"].map((code) => ({ code, name: code }));
    expect(sortLabLines(codes).map((l) => l.code)).toEqual(["4000", "3000", "3100", "3200", "2000", "1500", "1000", "0000"]);
  });

  it("loads the lab activity's subactivities once a day", async () => {
    fetchMock.mockResolvedValueOnce(
      json([
        { subactivity: "3200", subactivity_description: "Technigala" },
        { subactivity: "4000", subactivity_description: "Projects" },
        { subactivity: "", subactivity_description: "skip" },
      ]),
    );
    expect(await labLines()).toEqual([
      { code: "4000", name: "Projects" },
      { code: "3200", name: "Technigala" },
    ]);
    await labLines();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(urls()[0]).toContain("activity=128512");
  });
});

describe("glDescription", () => {
  it("returns null when Dartmouth sends too little", () => {
    expect(glDescription({ account_desc: "::::" }, 5)).toBeNull();
  });
});
