import { describe, expect, it, vi } from "vitest";
import {
  applicationByline,
  applicationStatusPhrase,
  currentCardTerm,
  endedLine,
  formatCents,
  formatShortDay,
  milestoneLine,
  nextMilestone,
  sowAgreementLabel,
  termWeekLabel,
} from "../partner-home";

vi.setSystemTime(new Date("2026-12-20T16:00:00Z"));

const base = { stage: "New", sowState: "Draft", resultingProjectId: null, nextMeetingAt: null } as const;

describe("applicationStatusPhrase", () => {
  it.each([
    [{}, "Received"],
    [{ stage: "Interview" }, "Meeting being arranged"],
    [{ stage: "Deciding" }, "In review"],
    [{ stage: "Accepted" }, "Accepted"],
    [{ stage: "Rejected" }, "Not selected"],
    [{ stage: "Accepted", sowState: "Shared" }, "Statement of work ready"],
    [{ stage: "Accepted", sowState: "Accepted" }, "Statement of work approved"],
    [{ stage: "Accepted", resultingProjectId: "p1" }, "Project started"],
  ] as const)("%j reads %s", (over, phrase) => {
    expect(applicationStatusPhrase({ ...base, ...over })).toBe(phrase);
  });

  it("names the next meeting in Eastern time", () => {
    expect(applicationStatusPhrase({ ...base, stage: "Interview", nextMeetingAt: "2026-12-10T19:30:00Z" })).toBe(
      "Meeting Thu, Dec 10, 2:30 PM ET",
    );
  });

  it("puts a statement of work waiting on the partner ahead of a meeting", () => {
    expect(
      applicationStatusPhrase({ ...base, stage: "Accepted", sowState: "Shared", nextMeetingAt: "2026-12-10T19:30:00Z" }),
    ).toBe("Statement of work ready");
  });

  it("does not call a rejected application a project", () => {
    expect(applicationStatusPhrase({ ...base, stage: "Rejected", resultingProjectId: "p1" })).toBe("Not selected");
  });
});

describe("applicationByline", () => {
  it("lists submitter, date and spelled-out terms", () => {
    expect(applicationByline({ submittedBy: "Ada Lovelace", createdAt: "2026-11-03T15:00:00Z", termCodes: ["27W", "27S"] })).toBe(
      "Submitted by Ada Lovelace on Nov 3 · for Winter 2027, Spring 2027",
    );
  });

  it("omits the terms when none were chosen", () => {
    expect(applicationByline({ submittedBy: "Ada", createdAt: "2026-11-03T15:00:00Z", termCodes: [] })).toBe(
      "Submitted by Ada on Nov 3",
    );
  });
});

describe("term and milestone lines", () => {
  const term = { code: "26F", startMs: Date.UTC(2026, 8, 14), endMs: Date.UTC(2026, 10, 25) };

  it("finds the term that contains today", () => {
    const other = { code: "27W", startMs: Date.UTC(2027, 0, 5), endMs: Date.UTC(2027, 2, 10) };
    expect(currentCardTerm([other, term], new Date("2026-10-20T12:00:00Z"))).toBe(term);
    expect(currentCardTerm([other, term], new Date("2026-12-20T12:00:00Z"))).toBeNull();
  });

  it("labels the lab week out of the term's weeks", () => {
    expect(termWeekLabel(term, new Date("2026-10-20T12:00:00Z"))).toBe("Fall 2026 · Week 6 of 10");
  });

  it("falls back to the term name in the pre-week-1 stub", () => {
    expect(termWeekLabel({ ...term, startMs: Date.UTC(2026, 8, 12) }, new Date("2026-09-12T12:00:00Z"))).toBe("Fall 2026");
  });

  it("picks the earliest milestone that has not passed", () => {
    const ms = [
      { title: "Kickoff", startsOn: Date.UTC(2026, 8, 14), endsOn: Date.UTC(2026, 8, 20) },
      { title: "Final demo", startsOn: Date.UTC(2026, 10, 16), endsOn: Date.UTC(2026, 10, 22) },
      { title: "Midterm", startsOn: Date.UTC(2026, 9, 19), endsOn: Date.UTC(2026, 9, 25) },
    ];
    const now = new Date("2026-10-10T12:00:00Z");
    expect(nextMilestone(ms, now)?.title).toBe("Midterm");
    expect(milestoneLine(nextMilestone(ms, now), now)).toBe("Next: Midterm on Oct 19");
    expect(nextMilestone(ms, new Date("2026-12-01T12:00:00Z"))).toBeNull();
  });

  it("says this week for a milestone already under way, and nothing without one", () => {
    const now = new Date("2026-10-21T12:00:00Z");
    expect(milestoneLine({ title: "Midterm", startsOn: Date.UTC(2026, 9, 19) }, now)).toBe("Next: Midterm this week");
    expect(milestoneLine(null, now)).toBeNull();
  });
});

describe("endedLine", () => {
  it("spans the first and last term", () => {
    expect(endedLine({ termCodes: ["26S", "26F"], endedAt: "2026-11-25T15:00:00Z" })).toBe(
      "Spring 2026 to Fall 2026 · ended Nov 25",
    );
  });

  it("names a single term once", () => {
    expect(endedLine({ termCodes: ["26S"], endedAt: "2026-06-09T15:00:00Z" })).toBe("Spring 2026 · ended Jun 9");
  });

  it("still reads without terms", () => {
    expect(endedLine({ termCodes: [], endedAt: "2026-06-09T15:00:00Z" })).toBe("Ended Jun 9");
  });
});

describe("agreements and money", () => {
  it("labels the statement of work by state and hides drafts", () => {
    expect(sowAgreementLabel("Draft", false)).toBeNull();
    expect(sowAgreementLabel("Shared", false)).toBe("In review");
    expect(sowAgreementLabel("Accepted", false)).toBe("Approved");
    expect(sowAgreementLabel("Accepted", true)).toBe("Changed since approval");
  });

  it("formats cents as dollars", () => {
    expect(formatCents(123450)).toBe("$1,234.50");
  });
});

describe("formatShortDay", () => {
  it("keeps a calendar day on its own date and shows an instant in Eastern time", () => {
    expect(formatShortDay(new Date(Date.UTC(2026, 9, 19)))).toBe("Oct 19");
    expect(formatShortDay("2026-10-20T02:00:00Z")).toBe("Oct 19");
  });
});
