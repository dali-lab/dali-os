import { describe, it, expect } from "vitest";
import { memberOnboardingApplies, needsMemberOnboarding } from "../member-onboarding";

describe("needsMemberOnboarding", () => {
  it("asks only active, non-staff members who haven't onboarded", () => {
    expect(needsMemberOnboarding({ onboardedAt: null, membershipStatus: "Active", isStaff: false })).toBe(true);
    expect(needsMemberOnboarding({ onboardedAt: new Date(), membershipStatus: "Active", isStaff: false })).toBe(false);
    expect(needsMemberOnboarding({ onboardedAt: null, membershipStatus: "Active", isStaff: true })).toBe(false);
  });

  it("never asks alumni, whatever their onboarding state", () => {
    expect(needsMemberOnboarding({ onboardedAt: null, membershipStatus: "Alumni", isStaff: false })).toBe(false);
    expect(memberOnboardingApplies({ membershipStatus: "Alumni", isStaff: false })).toBe(false);
  });
});
