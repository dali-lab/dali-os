import { describe, expect, it } from "vitest";
import { domainRemoval } from "~/components/portal/apply/domain-removal";

describe("domainRemoval", () => {
  it("blocks removing the last domain once a draft exists", () => {
    expect(domainRemoval({ hasDraft: true, remainingCount: 0, submitted: false })).toBe("blocked");
    expect(domainRemoval({ hasDraft: true, remainingCount: 0, submitted: true })).toBe("blocked");
  });

  it("lets the applicant clear every pick before starting", () => {
    expect(domainRemoval({ hasDraft: false, remainingCount: 0, submitted: false })).toBe("allowed");
  });

  it("asks before pulling a submitted domain out of review", () => {
    expect(domainRemoval({ hasDraft: true, remainingCount: 1, submitted: true })).toBe("confirm");
  });

  it("removes a domain that was never submitted without asking", () => {
    expect(domainRemoval({ hasDraft: true, remainingCount: 1, submitted: false })).toBe("allowed");
  });
});
