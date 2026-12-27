import { describe, it, expect } from "vitest";
import {
  applicationState,
  domainApplicationState,
  inReviewDomainApplicationFilter,
  isInReviewPipeline,
  isReopenedDraft,
  isWithdrawn,
  submittedDomainApplicationFilter,
} from "~/hiring/lib/application-pipeline-filter";

const log = (...statuses: string[]) =>
  statuses.map((newStatus, i) => ({ newStatus, createdAt: new Date(Date.UTC(2026, 0, i + 1)) }));

describe("submittedDomainApplicationFilter", () => {
  it("requires the DomainApplication's own submittedAt to be set", () => {
    expect(submittedDomainApplicationFilter).toEqual({ submittedAt: { not: null } });
  });
});

describe("inReviewDomainApplicationFilter", () => {
  it("also leaves out a domain that was withdrawn or closed by an acceptance", () => {
    expect(inReviewDomainApplicationFilter).toEqual({ submittedAt: { not: null }, closureReason: null });
  });
});

describe("domainApplicationState", () => {
  const sent = new Date("2026-01-02");
  it.each([
    ["Submitted", sent, null, ["Submitted"]],
    ["Draft", null, null, ["Submitted"]],
    ["Withdrawn", sent, "WithdrawnByApplicant", ["Submitted"]],
    ["Submitted", sent, "AcceptedElsewhere", ["Submitted"]],
    ["Withdrawn", sent, null, ["Submitted", "Withdrawn"]],
    ["Draft", sent, null, ["Submitted", "Withdrawn", "Draft"]],
  ])("is %s with submittedAt %s, closed as %s, after %j", (state, submittedAt, closureReason, statuses) => {
    expect(domainApplicationState({ submittedAt, closureReason, statusUpdates: log(...statuses) })).toBe(state);
  });
});

describe("applicationState", () => {
  it.each([
    ["Draft", []],
    ["Draft", ["Draft"]],
    ["Submitted", ["Draft", "Submitted"]],
    ["Withdrawn", ["Draft", "Submitted", "Withdrawn"]],
    ["Draft", ["Draft", "Submitted", "Withdrawn", "Draft"]],
    ["Submitted", ["Draft", "Submitted", "Withdrawn", "Draft", "Submitted"]],
    ["Withdrawn", ["Draft", "Submitted", "Withdrawn", "Draft", "Withdrawn"]],
    ["Withdrawn", ["Draft", "Submitted", "Withdrawn", "Draft", "Submitted", "Withdrawn"]],
  ])("is %s after %j, in whatever order the rows come", (state, statuses) => {
    const rows = log(...statuses);
    expect(applicationState(rows)).toBe(state);
    expect(applicationState([...rows].reverse())).toBe(state);
    expect(isWithdrawn(rows)).toBe(state === "Withdrawn");
    expect(isInReviewPipeline(rows)).toBe(state === "Submitted");
  });

  it("reads dates sent as text", () => {
    const rows = log("Submitted", "Withdrawn", "Draft", "Submitted").map((u) => ({ ...u, createdAt: u.createdAt.toISOString() }));
    expect(applicationState(rows)).toBe("Submitted");
  });

  it("stays withdrawn when the rows carry no dates", () => {
    expect(applicationState([{ newStatus: "Draft" }, { newStatus: "Submitted" }, { newStatus: "Withdrawn" }])).toBe("Withdrawn");
  });
});

describe("isReopenedDraft", () => {
  it.each([
    [false, ["Draft"]],
    [false, ["Submitted", "Withdrawn"]],
    [true, ["Submitted", "Withdrawn", "Draft"]],
    [false, ["Submitted", "Withdrawn", "Draft", "Submitted"]],
  ])("is %s after %j", (expected, statuses) => {
    expect(isReopenedDraft(log(...statuses))).toBe(expected);
  });
});
