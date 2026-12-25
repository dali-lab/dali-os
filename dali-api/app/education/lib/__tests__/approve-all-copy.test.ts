import { describe, it, expect } from "vitest";
import { approveAllConfirm } from "../approve-all-copy";

describe("approveAllConfirm", () => {
  it("says applicants beyond capacity stay in review, not waitlisted", () => {
    const c = approveAllConfirm(7);
    expect(c.title).toBe("Accept all 7 applications in review?");
    expect(c.description).toContain("stay in review");
    expect(c.description).not.toMatch(/waitlist/i);
  });
});
