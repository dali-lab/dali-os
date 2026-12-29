import { describe, expect, it } from "vitest";
import { joinedLab } from "../joined-lab";

const IMPORTED = new Date("2026-10-15T14:00:00Z");
const ONBOARDED = new Date("2026-11-02T14:00:00Z");
const FIRST_TERM = new Date("2018-09-10T00:00:00Z");

describe("joinedLab", () => {
  it("knows only the term for someone who joined before DALI OS, even if they onboarded later", () => {
    expect(joinedLab({ createdAt: FIRST_TERM, onboardedAt: null })).toEqual({ at: FIRST_TERM, termOnly: true });
    expect(joinedLab({ createdAt: FIRST_TERM, onboardedAt: ONBOARDED })).toEqual({ at: FIRST_TERM, termOnly: true });
  });

  it("uses the onboarding day for someone who joined on DALI OS", () => {
    expect(joinedLab({ createdAt: IMPORTED, onboardedAt: ONBOARDED })).toEqual({ at: ONBOARDED, termOnly: false });
  });

  it("is unknown for an imported record with no history, and for non-members", () => {
    expect(joinedLab({ createdAt: IMPORTED, onboardedAt: null })).toBeNull();
    expect(joinedLab(null)).toBeNull();
  });
});
