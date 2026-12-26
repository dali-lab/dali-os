import { describe, it, expect, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/auth", () => ({
  requireAuth: vi.fn(),
}));

import { applicationNote } from "~/routes/portal.applications";

vi.setSystemTime(new Date("2026-12-25T17:00:00Z"));

const note = (over: Partial<Parameters<typeof applicationNote>[0]> = {}) =>
  applicationNote({ applicationStatus: "Submitted", submittedAt: "2026-12-20T17:00:00Z", domains: [], closeDate: null, ...over });
const left = (closeDate: string | null, open = true) => ({ status: "ApplicationOpen", open, closeDate });

describe("applicationNote", () => {
  it("says when it was submitted", () => {
    expect(note({ domains: [{ status: "Pending", open: false, closeDate: "2027-01-06T12:00:00Z" }] })).toBe("Submitted Dec 20");
  });

  it("adds the close date while a domain is still unfinished", () => {
    expect(note({ domains: [left("2027-01-06T12:00:00Z")] })).toBe("Submitted Dec 20. Closes Jan 6");
    expect(note({ domains: [left("2026-12-22T12:00:00Z", false)] })).toBe("Submitted Dec 20");
  });

  it("never gives a coming close date once nothing can be sent", () => {
    const draft = { applicationStatus: "Draft", submittedAt: null };
    expect(note({ ...draft, domains: [left("2027-01-06T12:00:00Z", false)] })).toBe("Not submitted. Closed");
    expect(note({ ...draft, closeDate: "2027-01-06T12:00:00Z", cycleOpen: false })).toBe("Not submitted. Closed");
  });

  it("says when a draft closes or closed", () => {
    const draft = { applicationStatus: "Draft", submittedAt: null };
    expect(note({ ...draft, domains: [left("2027-01-09T12:00:00Z"), left("2027-01-06T12:00:00Z")] })).toBe("Not submitted. Closes Jan 6");
    expect(note({ ...draft, domains: [left("2026-12-22T12:00:00Z", false)] })).toBe("Not submitted. Closed Dec 22");
    expect(note({ ...draft, closeDate: "2027-01-06T12:00:00Z" })).toBe("Not submitted. Closes Jan 6");
    expect(note(draft)).toBe("Not submitted");
  });

  it("says withdrawn", () => {
    expect(note({ applicationStatus: "Withdrawn" })).toBe("Withdrawn");
  });
});
