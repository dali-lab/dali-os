import { describe, expect, it } from "vitest";
import {
  cleanDartmouthMessage,
  formatAwardEnd,
  fusedPtaCandidate,
  glReason,
  glSuggestion,
  grantStatus,
  grantTone,
  isLedgerStatus,
  isLedgerSummary,
  ledgerStatusFor,
  ledgerWarnings,
  type GrantRow,
  type PtaeoSummary,
} from "~/lib/chart-string-ledger";

const NOW = new Date("2026-12-19T15:00:00Z");

const grant = (over: Partial<GrantRow> = {}): GrantRow => ({
  pta: "523069.5000.B04626",
  projectName: "Sample Grant",
  projectStatus: "ACTIVE",
  awardNumber: "B04626",
  awardStatus: "ACTIVE",
  awardEnd: "2027-03-31T04:00:00Z",
  org: "330",
  orgName: "ArtSci DALI Lab",
  sponsor: "Example Sponsor LLC",
  ...over,
});

const ptaeo = (over: Partial<PtaeoSummary> = {}): PtaeoSummary => ({
  kind: "PTAEO",
  found: true,
  grant: grant(),
  payrollOk: true,
  payrollSays: null,
  suggestion: null,
  ...over,
});

describe("grantStatus", () => {
  it.each([
    ["ACTIVE", "ACTIVE", "Active"],
    ["PENDING_CLOSE", "ON_HOLD", "Closing"],
    ["ACTIVE", "ON_HOLD", "On hold"],
    ["ACTIVE", "AT_RISK", "At risk"],
    ["CLOSED", "CLOSED", "Closed"],
    ["ACTIVE", "CLOSED", "Closed"],
  ])("project %s, award %s reads %s", (project, award, expected) => {
    expect(grantStatus(project, award)).toBe(expected);
  });

  it("maps statuses to pill tones", () => {
    expect(grantTone("Active")).toBe("active");
    expect(grantTone("Closed")).toBe("unset");
    expect(grantTone("At risk")).toBe("waiting");
  });
});

describe("formatAwardEnd", () => {
  it("says Ends for a future date and Ended for a past one, with the year only when it differs", () => {
    expect(formatAwardEnd("2027-03-31T04:00:00Z", NOW)).toBe("Ends Mar 31, 2027");
    expect(formatAwardEnd("2026-11-30T05:00:00Z", NOW)).toBe("Ended Nov 30");
  });

  it("returns null for no date or a bad one", () => {
    expect(formatAwardEnd(null, NOW)).toBeNull();
    expect(formatAwardEnd("nope", NOW)).toBeNull();
  });
});

describe("cleanDartmouthMessage", () => {
  it.each([
    ["ORA-20000: This combination is disabled. Please choose another.", "This combination is disabled. Please choose another."],
    ["ORA-20000: This string violates a cross-validation rule. MISC_RULES", "This string violates a cross-validation rule."],
    [
      "PA_EX_PROJECT_DATE, Expenditure item date doesn't fall between  award start date and award end date.",
      "Expenditure item date doesn't fall between award start date and award end date.",
    ],
    ["ORA-20000: This Org value cannot be used in combination with this Entity value.  ENTITY_ORG_COMB", "This Org value cannot be used in combination with this Entity value."],
    ["PTAEO string is not well formed.", "PTAEO string is not well formed."],
  ])("%s", (raw, expected) => {
    expect(cleanDartmouthMessage(raw)).toBe(expected);
  });

  it("returns null for nothing", () => {
    expect(cleanDartmouthMessage(null)).toBeNull();
    expect(cleanDartmouthMessage("ORA-20000: ")).toBeNull();
  });
});

describe("GL reasons and suggestions", () => {
  it("explains the old Magnuson line and suggests the lab line with the same subactivity", () => {
    const segs = "18.722.161028.128512.3000".split(".");
    expect(glReason(segs)).toMatch(/Magnuson Center/);
    expect(glSuggestion(segs)).toBe("20.330.161028.128512.3000");
  });

  it("suggests nothing for other lines", () => {
    const segs = "18.722.284035.111504.5300".split(".");
    expect(glReason(segs)).toMatch(/Magnuson/);
    expect(glSuggestion(segs)).toBeNull();
    expect(glReason("20.401.742127.239572.2690".split("."))).toBeNull();
  });
});

describe("fusedPtaCandidate", () => {
  it("splits the first two segments a tel: autolink fused", () => {
    expect(fusedPtaCandidate("5226935000.B04560.XXXXX.722")).toBe("522693.5000.B04560");
    expect(fusedPtaCandidate("TEL:5226935000.B04560.XXXXX.722")).toBe("522693.5000.B04560");
  });

  it("ignores strings that aren't fused", () => {
    expect(fusedPtaCandidate("522693.5000.B04560.XXXXX.722")).toBeNull();
    expect(fusedPtaCandidate("20.330.161028.128512.4000")).toBeNull();
  });
});

describe("ledgerWarnings and ledgerStatusFor", () => {
  it("a legal GL is ok with no warnings", () => {
    const s = { kind: "GL" as const, legal: true, description: "x", dartmouthSays: null, reason: null, suggestion: null };
    expect(ledgerWarnings(s, NOW)).toEqual([]);
    expect(ledgerStatusFor(s, NOW)).toBe("ok");
  });

  it("an illegal GL warns with our reason first, then Dartmouth's", () => {
    const s = {
      kind: "GL" as const,
      legal: false,
      description: null,
      dartmouthSays: "This combination is disabled.",
      reason: null,
      suggestion: null,
    };
    expect(ledgerWarnings(s, NOW)[0]!.message).toBe("Dartmouth's ledger has turned this line off. This combination is disabled.");
    expect(ledgerWarnings({ ...s, reason: "Old line." }, NOW)[0]!.message).toBe("Dartmouth's ledger has turned this line off. Old line.");
    expect(ledgerStatusFor(s, NOW)).toBe("warning");
  });

  it("an active grant that takes payroll is ok", () => {
    expect(ledgerStatusFor(ptaeo(), NOW)).toBe("ok");
  });

  it("a grant past its award end warns that payroll isn't accepted", () => {
    const s = ptaeo({ grant: grant({ awardEnd: "2026-11-30T05:00:00Z" }), payrollOk: false, payrollSays: "x" });
    expect(ledgerWarnings(s, NOW).map((w) => w.message)).toEqual([
      "Dartmouth isn't accepting payroll on this grant. The award has ended.",
    ]);
    expect(ledgerStatusFor(s, NOW)).toBe("warning");
  });

  it("a grant not yet ended but refused passes Dartmouth's reason through", () => {
    const s = ptaeo({ payrollOk: false, payrollSays: "Task is not chargeable." });
    expect(ledgerWarnings(s, NOW)[0]!.message).toBe("Dartmouth isn't accepting payroll on this grant. Task is not chargeable.");
  });

  it("an on-hold or closed grant warns with its status", () => {
    expect(ledgerWarnings(ptaeo({ grant: grant({ awardStatus: "ON_HOLD" }) }), NOW)[0]!.message).toBe(
      "Dartmouth shows this grant as on hold.",
    );
    expect(ledgerWarnings(ptaeo({ grant: grant({ projectStatus: "CLOSED" }) }), NOW)[0]!.message).toBe(
      "Dartmouth shows this grant as closed.",
    );
  });

  it("a grant Dartmouth doesn't have is not_found, with a calm warning", () => {
    const s = ptaeo({ found: false, grant: null, payrollOk: null });
    expect(ledgerStatusFor(s, NOW)).toBe("not_found");
    expect(ledgerWarnings(s, NOW)[0]!.code).toBe("ledger_not_found");
  });
});

describe("guards", () => {
  it("recognizes stored statuses and summaries", () => {
    expect(isLedgerStatus("ok")).toBe(true);
    expect(isLedgerStatus("bogus")).toBe(false);
    expect(isLedgerSummary({ kind: "GL" })).toBe(true);
    expect(isLedgerSummary({ kind: "X" })).toBe(false);
    expect(isLedgerSummary(null)).toBe(false);
  });
});
