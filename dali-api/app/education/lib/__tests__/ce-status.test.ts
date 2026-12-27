import { describe, expect, it } from "vitest";
import { automaticOutcome, ceStandingLine, ceState, isCeComplete, isCeExempt } from "~/education/lib/ce-status";

describe("ceState", () => {
  const base = { hasCredit: false, reflected: false, completion: null };

  it("is auto with a credit and a reflection", () => {
    expect(ceState({ ...base, hasCredit: true, reflected: true })).toBe("auto");
  });

  it("needs a reflection after earning the credit", () => {
    expect(ceState({ ...base, hasCredit: true })).toBe("reflection_due");
  });

  it("needs a credit when nothing is done, even with a reflection on file", () => {
    expect(ceState(base)).toBe("credit_due");
    expect(ceState({ ...base, reflected: true })).toBe("credit_due");
  });

  it("follows Core's Mark complete regardless of the steps", () => {
    expect(ceState({ ...base, completion: "Complete" })).toBe("override");
  });

  it("follows Core's Mark not complete even when both steps are done", () => {
    expect(ceState({ hasCredit: true, reflected: true, completion: "NotComplete" })).toBe(
      "marked_incomplete",
    );
  });
});

describe("isCeComplete", () => {
  it("counts auto and override only", () => {
    expect(isCeComplete("auto")).toBe(true);
    expect(isCeComplete("override")).toBe(true);
    expect(isCeComplete("marked_incomplete")).toBe(false);
    expect(isCeComplete("reflection_due")).toBe(false);
    expect(isCeComplete("credit_due")).toBe(false);
  });
});

describe("ceStandingLine", () => {
  it("says done for complete states", () => {
    expect(ceStandingLine("auto", "26F")).toBe("Done for 26F.");
    expect(ceStandingLine("override", "26F")).toBe("Done for 26F.");
  });

  it("names the missing step", () => {
    expect(ceStandingLine("reflection_due", "26F")).toMatch(/write a short reflection/);
    expect(ceStandingLine("credit_due", "26F")).toMatch(/Attend a workshop or miniseries/);
    expect(ceStandingLine("marked_incomplete", "26F")).toMatch(/not complete/);
  });
});

describe("automaticOutcome", () => {
  it("explains what Automatic would give", () => {
    expect(automaticOutcome(true, true)).toBe("Automatic would be complete.");
    expect(automaticOutcome(true, false)).toBe("Automatic would be not complete (no reflection yet).");
    expect(automaticOutcome(false, true)).toBe("Automatic would be not complete (no credit yet).");
  });
});

describe("isCeExempt", () => {
  it("exempts staff and alumni", () => {
    expect(isCeExempt({ isStaff: true, isAlum: false })).toBe(true);
    expect(isCeExempt({ isStaff: false, isAlum: true })).toBe(true);
  });

  it("holds everyone else to CE", () => {
    expect(isCeExempt({ isStaff: false, isAlum: false })).toBe(false);
  });
});
