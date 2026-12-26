import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  applicationSteps,
  missingAnswersNote,
  type ApplicationStepsInput,
} from "~/hiring/lib/applicant-status";
import type { Question } from "~/types";

beforeAll(() => void vi.useFakeTimers({ now: new Date("2026-02-10T12:00:00Z"), toFake: ["Date"] }));
afterAll(() => void vi.useRealTimers());

const base: ApplicationStepsInput = {
  status: "Pending",
  open: false,
  closeDate: "2026-01-25T04:59:00Z",
  submittedAt: "2026-01-22T21:10:00Z",
  hasInterviews: true,
  emailsUpdates: true,
};
const read = (over: Partial<ApplicationStepsInput>) =>
  applicationSteps({ ...base, ...over })!.map((s) => [s.label, s.state, s.note ?? ""].join("|"));

describe("applicationSteps", () => {
  it("waits for the deadline before review starts", () => {
    expect(read({ open: true })).toEqual([
      "Submitted|done|Jan 22",
      "In review|upcoming|Starts after Jan 24",
      "Interview|upcoming|",
      "Decision|upcoming|",
    ]);
  });

  it("is in review once the window closes", () => {
    expect(read({})[1]).toBe("In review|current|We email you when it moves");
    expect(read({ emailsUpdates: false })[1]).toBe("In review|current|");
  });

  it("leaves Interview out of a cycle without interviews", () => {
    expect(read({ hasInterviews: false }).map((s) => s.split("|")[0])).toEqual(["Submitted", "In review", "Decision"]);
  });

  it("asks an invited applicant to pick a time", () => {
    expect(read({ status: "InvitedToInterview", invitedAt: "2026-01-30T17:00:00Z" }).slice(1, 3)).toEqual([
      "In review|done|Jan 30",
      "Interview|current|Pick a time",
    ]);
  });

  it("gives a booked interview its Eastern time", () => {
    expect(read({ status: "InterviewScheduled", interviewAt: "2026-02-06T19:00:00Z" })[2]).toBe(
      "Interview|current|Fri, Feb 6, 2:00 PM ET",
    );
  });

  it("moves to the decision after the interview", () => {
    expect(read({ status: "PostInterviewPending", interviewAt: "2026-02-06T19:00:00Z" }).slice(2)).toEqual([
      "Interview|done|Feb 6",
      "Decision|current|We email you when it moves",
    ]);
  });

  it("skips an interview that never happened once a decision is out", () => {
    expect(read({ status: "Rejected", decidedAt: "2026-02-08T17:00:00Z" })).toEqual([
      "Submitted|done|Jan 22",
      "In review|done|",
      "Decision|done|Feb 8",
    ]);
  });

  it("starts an unsent domain at Submit, and closes it when its window has passed", () => {
    expect(read({ status: "ApplicationOpen", open: true, missing: "2 answers missing" })[0]).toBe("Submit|current|2 answers missing");
    expect(read({ status: "ApplicationOpen", open: true })[0]).toBe("Submit|current|Ready to submit");
    expect(read({ status: "ApplicationOpen", submittedAt: null })[0]).toBe("Submit|upcoming|Closed Jan 24");
  });

  it("gives no date for a domain that closed ahead of its own", () => {
    const closeDate = new Date(Date.now() + 86_400_000).toISOString();
    expect(read({ status: "ApplicationOpen", submittedAt: null, closeDate })[0]).toBe("Submit|upcoming|Closed");
  });

  it("asks a reopened application to send a closed domain back", () => {
    expect(read({ status: "ApplicationOpen" })[0]).toBe("Submit|current|Submit again to send it back");
  });

  it.each(["Withdrawn", "AcceptedElsewhere"] as const)("has no steps for %s", (status) => {
    expect(applicationSteps({ ...base, status })).toBeNull();
  });
});

describe("missingAnswersNote", () => {
  const q = (key: string, label: string, required = true) =>
    ({ key, type: "short_text", required, data: { label } }) as unknown as Question;

  it("names one short question, and counts the rest", () => {
    expect(missingAnswersNote([q("a", "Portfolio link")], {})).toBe("Portfolio link is missing");
    expect(missingAnswersNote([q("a", "Why do you want to join?")], {})).toBe("1 answer missing");
    expect(missingAnswersNote([q("a", "A"), q("b", "B")], {})).toBe("2 answers missing");
  });

  it("ignores optional and answered questions", () => {
    expect(missingAnswersNote([q("a", "A"), q("b", "B", false)], { a: "x" })).toBeNull();
  });
});
