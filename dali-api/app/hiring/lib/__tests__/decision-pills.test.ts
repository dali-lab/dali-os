import { describe, it, expect } from "vitest";
import {
  summarizeDecisionPills,
  synthesizePrePipelinePill,
  currentDecisionId,
  findFinalizableDraft,
  pendingForHiringLead,
} from "~/hiring/lib/decision-pills";
import type { DecisionStage, DecisionType } from "~/types";

function row(
  type: DecisionType,
  stage: DecisionStage,
  createdAtIso: string,
  extras: { waitlistRank?: number | null } = {},
) {
  return {
    type,
    stage,
    createdAt: new Date(createdAtIso),
    waitlistRank: extras.waitlistRank ?? null,
    interviewRoundId: null as string | null,
    parentDecisionId: stage === "Draft" ? null : "parent",
  };
}

describe("summarizeDecisionPills", () => {
  it("returns empty when there are no decisions", () => {
    expect(summarizeDecisionPills({ decisions: [] })).toEqual([]);
  });

  it("Interview (final): closed initial delibs, not yet released", () => {
    const pills = summarizeDecisionPills({
      decisions: [
        row("InvitedToInterview", "Draft", "2025-01-01T10:00:00Z"),
        row("InvitedToInterview", "Final", "2025-01-02T10:00:00Z"),
      ],
    });
    expect(pills).toEqual([
      expect.objectContaining({ type: "InvitedToInterview", stage: "Final" }),
    ]);
  });

  it("Interview (released): invited, awaiting interview", () => {
    const pills = summarizeDecisionPills({
      decisions: [
        row("InvitedToInterview", "Draft", "2025-01-01T10:00:00Z"),
        row("InvitedToInterview", "Final", "2025-01-02T10:00:00Z"),
        row("InvitedToInterview", "Released", "2025-01-03T10:00:00Z"),
      ],
    });
    expect(pills).toEqual([
      expect.objectContaining({
        type: "InvitedToInterview",
        stage: "Released",
      }),
    ]);
  });

  it("Interview (released), Accept (final): post-interview decision pending release", () => {
    const pills = summarizeDecisionPills({
      decisions: [
        row("InvitedToInterview", "Released", "2025-01-03T10:00:00Z"),
        row("Accepted", "Draft", "2025-02-01T10:00:00Z"),
        row("Accepted", "Final", "2025-02-02T10:00:00Z"),
      ],
    });
    expect(pills).toEqual([
      expect.objectContaining({
        type: "InvitedToInterview",
        stage: "Released",
      }),
      expect.objectContaining({ type: "Accepted", stage: "Final" }),
    ]);
  });

  it("Interview (released), Reject (released): post-interview rejection", () => {
    const pills = summarizeDecisionPills({
      decisions: [
        row("InvitedToInterview", "Released", "2025-01-03T10:00:00Z"),
        row("Rejected", "Draft", "2025-02-01T10:00:00Z"),
        row("Rejected", "Final", "2025-02-02T10:00:00Z"),
        row("Rejected", "Released", "2025-02-03T10:00:00Z"),
      ],
    });
    expect(pills).toEqual([
      expect.objectContaining({
        type: "InvitedToInterview",
        stage: "Released",
      }),
      expect.objectContaining({ type: "Rejected", stage: "Released" }),
    ]);
  });

  it("Interview (released), Waitlist #3 (released): includes waitlistRank", () => {
    const pills = summarizeDecisionPills({
      decisions: [
        row("InvitedToInterview", "Released", "2025-01-03T10:00:00Z"),
        row("Waitlisted", "Released", "2025-02-01T10:00:00Z", {
          waitlistRank: 3,
        }),
      ],
    });
    expect(pills).toEqual([
      expect.objectContaining({
        type: "InvitedToInterview",
        stage: "Released",
      }),
      expect.objectContaining({
        type: "Waitlisted",
        stage: "Released",
        waitlistRank: 3,
      }),
    ]);
  });

  it("ignores a stale Final when a newer Draft of the same type follows (#77 guard)", () => {
    // Per the issue: "the row at the highest stage" wins. A Draft created
    // after a Final does NOT supersede that Final on this view — the Final
    // still represents a real decision the lead made.
    const pills = summarizeDecisionPills({
      decisions: [
        row("InvitedToInterview", "Final", "2025-01-01T10:00:00Z"),
        row("InvitedToInterview", "Draft", "2025-01-02T10:00:00Z"),
      ],
    });
    expect(pills).toEqual([
      expect.objectContaining({
        type: "InvitedToInterview",
        stage: "Final",
      }),
    ]);
  });

  it("at the same stage, picks the newer row", () => {
    const pills = summarizeDecisionPills({
      decisions: [
        row("Waitlisted", "Released", "2025-01-01T10:00:00Z", {
          waitlistRank: 5,
        }),
        row("Waitlisted", "Released", "2025-01-02T10:00:00Z", {
          waitlistRank: 2,
        }),
      ],
    });
    expect(pills).toEqual([
      expect.objectContaining({
        type: "Waitlisted",
        stage: "Released",
        waitlistRank: 2,
      }),
    ]);
  });

  it("orders pills by chosen row's createdAt, oldest first", () => {
    const pills = summarizeDecisionPills({
      decisions: [
        row("Accepted", "Final", "2025-03-01T10:00:00Z"),
        row("InvitedToInterview", "Released", "2025-01-01T10:00:00Z"),
      ],
    });
    expect(pills.map((p) => p.type)).toEqual([
      "InvitedToInterview",
      "Accepted",
    ]);
  });
});

describe("synthesizePrePipelinePill", () => {
  it("returns null when any decision exists (caller is supposed to gate, but be safe)", () => {
    expect(
      synthesizePrePipelinePill({
        application: { statusUpdates: [{ newStatus: "Submitted" }] },
        interviews: [],
        decisions: [{}],
      }),
    ).toBe(null);
  });

  it("returns null for a domain the applicant withdrew from", () => {
    expect(
      synthesizePrePipelinePill({
        closureReason: "WithdrawnByApplicant",
        application: { statusUpdates: [{ newStatus: "Submitted" }] },
        interviews: [],
        decisions: [],
      }),
    ).toBe(null);
  });

  it("Reviewing: submitted, no decisions, no interview", () => {
    expect(
      synthesizePrePipelinePill({
        application: { statusUpdates: [{ newStatus: "Submitted" }] },
        interviews: [],
        decisions: [],
      }),
    ).toBe("Reviewing");
  });

  it("InterviewScheduled: any Scheduled interview row", () => {
    expect(
      synthesizePrePipelinePill({
        application: { statusUpdates: [{ newStatus: "Submitted" }] },
        interviews: [{ status: "Scheduled" }],
        decisions: [],
      }),
    ).toBe("InterviewScheduled");
  });

  it("PostInterview: Completed interview, no decisions", () => {
    expect(
      synthesizePrePipelinePill({
        application: { statusUpdates: [{ newStatus: "Submitted" }] },
        interviews: [{ status: "Completed" }],
        decisions: [],
      }),
    ).toBe("PostInterview");
  });

  it("Scheduled wins over Completed when both present", () => {
    expect(
      synthesizePrePipelinePill({
        application: { statusUpdates: [{ newStatus: "Submitted" }] },
        interviews: [{ status: "Completed" }, { status: "Scheduled" }],
        decisions: [],
      }),
    ).toBe("InterviewScheduled");
  });

  it("returns null when no submission and no interview", () => {
    expect(
      synthesizePrePipelinePill({
        application: { statusUpdates: [] },
        interviews: [],
        decisions: [],
      }),
    ).toBe(null);
  });

  it("returns null when applicant has withdrawn (even if Submitted is also present)", () => {
    expect(
      synthesizePrePipelinePill({
        application: {
          statusUpdates: [
            { newStatus: "Submitted" },
            { newStatus: "Withdrawn" },
          ],
        },
        interviews: [],
        decisions: [],
      }),
    ).toBe(null);
  });

  it("returns null when withdrawn even if an interview was Scheduled before the withdrawal", () => {
    expect(
      synthesizePrePipelinePill({
        application: {
          statusUpdates: [
            { newStatus: "Submitted" },
            { newStatus: "Withdrawn" },
          ],
        },
        interviews: [{ status: "Scheduled" }],
        decisions: [],
      }),
    ).toBe(null);
  });

  it.each([
    [null, ["Submitted", "Withdrawn", "Draft"]],
    ["Reviewing", ["Submitted", "Withdrawn", "Draft", "Submitted"]],
  ])("returns %s after %j", (expected, statuses) => {
    const statusUpdates = statuses.map((newStatus, i) => ({ newStatus, createdAt: new Date(Date.UTC(2026, 0, i + 1)) }));
    expect(synthesizePrePipelinePill({ application: { statusUpdates }, interviews: [], decisions: [] })).toBe(expected);
  });
});

describe("currentDecisionId", () => {
  it("returns null when there are no decisions", () => {
    expect(currentDecisionId([])).toBeNull();
  });

  it("picks the highest stage across types", () => {
    expect(
      currentDecisionId([
        { id: "draft-interview", ...row("InvitedToInterview", "Draft", "2025-01-01T10:00:00Z") },
        { id: "final-reject", ...row("Rejected", "Final", "2025-01-02T10:00:00Z") },
        { id: "draft-accept", ...row("Accepted", "Draft", "2025-01-03T10:00:00Z") },
      ]),
    ).toBe("final-reject");
  });

  it("breaks ties on stage by newest createdAt", () => {
    expect(
      currentDecisionId([
        { id: "early-draft", ...row("InvitedToInterview", "Draft", "2025-01-01T10:00:00Z") },
        { id: "late-draft", ...row("Rejected", "Draft", "2025-01-05T10:00:00Z") },
      ]),
    ).toBe("late-draft");
  });

  it("released beats final beats draft", () => {
    expect(
      currentDecisionId([
        { id: "rel", ...row("Accepted", "Released", "2025-01-01T10:00:00Z") },
        { id: "fin", ...row("Rejected", "Final", "2025-02-01T10:00:00Z") },
      ]),
    ).toBe("rel");
  });
});

describe("findFinalizableDraft with more than one open draft", () => {
  const open = (type: DecisionType, id: string, createdAt: string) => ({ ...row(type, "Draft", createdAt), id });
  const rejected = open("Rejected", "old", "2026-01-01T00:00:00Z");
  const accepted = open("Accepted", "new", "2026-01-05T00:00:00Z");

  it.each([
    ["oldest first", [rejected, accepted]],
    ["newest first", [accepted, rejected]],
  ])("returns the newest when the rows come %s", (_order, rows) => {
    expect(findFinalizableDraft(rows)?.id).toBe("new");
  });
});

describe("findFinalizableDraft", () => {
  it("doesn't offer an older Draft when a newer decision is already final", () => {
    const rows = [
      { ...row("Rejected", "Draft", "2026-01-01T00:00:00Z"), id: "old" },
      { ...row("Accepted", "Draft", "2026-01-02T00:00:00Z"), id: "new" },
      { ...row("Accepted", "Final", "2026-01-03T00:00:00Z"), id: "final" },
    ];
    expect(findFinalizableDraft(rows)).toBeNull();
  });

  const draft = (type: DecisionType, id: string) => ({
    ...row(type, "Draft", "2026-01-01T00:00:00Z"),
    id,
  });
  const at = (type: DecisionType, stage: DecisionStage, id: string) => ({
    ...row(type, stage, "2026-01-02T00:00:00Z"),
    id,
  });

  it("returns nothing when there are no decisions", () => {
    expect(findFinalizableDraft([])).toBeNull();
  });

  it("finds a Draft with no Final or Released sibling of its type", () => {
    expect(findFinalizableDraft([draft("Accepted", "d1")])?.id).toBe("d1");
  });

  it("ignores a Draft already promoted to Final", () => {
    expect(
      findFinalizableDraft([draft("Accepted", "d1"), at("Accepted", "Final", "f1")]),
    ).toBeNull();
  });

  it("ignores a Draft already released", () => {
    expect(
      findFinalizableDraft([draft("Accepted", "d1"), at("Accepted", "Released", "r1")]),
    ).toBeNull();
  });

  // Siblings are matched per type: an applicant invited to interview already
  // carries a Released InvitedToInterview, which must not mask the Accepted
  // Draft that comes out of final delibs.
  it("finds an Accepted Draft beside a Released InvitedToInterview", () => {
    expect(
      findFinalizableDraft([
        at("InvitedToInterview", "Released", "r1"),
        draft("Accepted", "d1"),
      ])?.id,
    ).toBe("d1");
  });

  it("finds a second-round invite Draft beside the released first-round invite", () => {
    expect(
      findFinalizableDraft([
        { ...at("InvitedToInterview", "Released", "r1"), interviewRoundId: "interviews" },
        { ...draft("InvitedToInterview", "d2"), interviewRoundId: "iv2" },
      ])?.id,
    ).toBe("d2");
  });

  it("ignores an invite Draft whose own round is already finalized", () => {
    expect(
      findFinalizableDraft([
        { ...at("InvitedToInterview", "Final", "f2"), interviewRoundId: "iv2" },
        { ...draft("InvitedToInterview", "d2"), interviewRoundId: "iv2" },
      ]),
    ).toBeNull();
  });
});

describe("pendingForHiringLead", () => {
  const dec = (id: string, da: string, type: DecisionType, stage: DecisionStage, at: string) => ({
    id,
    domainApplicationId: da,
    type,
    stage,
    parentDecisionId: stage === "Draft" ? null : "parent",
    createdAt: new Date(at),
  });
  const ids = (rows: { id: string }[]) => rows.map((r) => r.id);

  it("keeps a lone Draft and a lone Final", () => {
    const rows = [
      dec("d", "da1", "InvitedToInterview", "Draft", "2026-10-01"),
      dec("f", "da2", "Accepted", "Final", "2026-10-02"),
    ];
    expect(ids(pendingForHiringLead(rows))).toEqual(["d", "f"]);
  });

  it("retires a Draft once a Final of the same type exists, keeping the Final", () => {
    const rows = [
      dec("f", "da1", "InvitedToInterview", "Final", "2026-10-02"),
      dec("d", "da1", "InvitedToInterview", "Draft", "2026-10-01"),
    ];
    expect(ids(pendingForHiringLead(rows))).toEqual(["f"]);
  });

  it("retires a Draft re-created after the Final (delibs closed again)", () => {
    const rows = [
      dec("d2", "da1", "InvitedToInterview", "Draft", "2026-10-03"),
      dec("f", "da1", "InvitedToInterview", "Final", "2026-10-02"),
      dec("d1", "da1", "InvitedToInterview", "Draft", "2026-10-01"),
    ];
    expect(ids(pendingForHiringLead(rows))).toEqual(["f"]);
  });

  it("drops the whole lineage once released", () => {
    const rows = [
      dec("r", "da1", "Accepted", "Released", "2026-10-03"),
      dec("f", "da1", "Accepted", "Final", "2026-10-02"),
      dec("d", "da1", "Accepted", "Draft", "2026-10-01"),
    ];
    expect(pendingForHiringLead(rows)).toEqual([]);
  });

  it("keeps only the newest of two Drafts of the same type", () => {
    const rows = [
      dec("d2", "da1", "Rejected", "Draft", "2026-10-02"),
      dec("d1", "da1", "Rejected", "Draft", "2026-10-01"),
    ];
    expect(ids(pendingForHiringLead(rows))).toEqual(["d2"]);
  });

  it("tracks types independently on one application", () => {
    const rows = [
      dec("rej", "da1", "Rejected", "Draft", "2026-10-03"),
      dec("inv-r", "da1", "InvitedToInterview", "Released", "2026-10-02"),
      dec("inv-f", "da1", "InvitedToInterview", "Final", "2026-10-01"),
    ];
    expect(ids(pendingForHiringLead(rows))).toEqual(["rej"]);
  });

  it("tracks each Interviews round's invite independently", () => {
    const rows = [
      { ...dec("inv2", "da1", "InvitedToInterview", "Draft", "2026-10-05"), interviewRoundId: "iv2" },
      { ...dec("inv1-r", "da1", "InvitedToInterview", "Released", "2026-10-02"), interviewRoundId: "interviews" },
      { ...dec("inv1-f", "da1", "InvitedToInterview", "Final", "2026-10-01"), interviewRoundId: "interviews" },
    ];
    expect(ids(pendingForHiringLead(rows))).toEqual(["inv2"]);
  });

  it("keeps only the newest decision when an older one was never released", () => {
    const rows = [
      dec("acc", "da1", "Accepted", "Draft", "2026-10-03"),
      dec("rej-f", "da1", "Rejected", "Final", "2026-10-02"),
      dec("rej-d", "da1", "Rejected", "Draft", "2026-10-01"),
      dec("other", "da2", "Rejected", "Draft", "2026-10-01"),
    ];
    expect(ids(pendingForHiringLead(rows))).toEqual(["acc", "other"]);
  });

  it("doesn't count finalizing an older decision late as making it newer", () => {
    const rows = [
      dec("rej-f", "da1", "Rejected", "Final", "2026-10-04"),
      dec("acc", "da1", "Accepted", "Draft", "2026-10-03"),
      dec("rej-d", "da1", "Rejected", "Draft", "2026-10-01"),
    ];
    expect(ids(pendingForHiringLead(rows))).toEqual(["acc"]);
  });

  it("brings back an earlier Final when the board goes back to it", () => {
    const rows = [
      dec("acc-d2", "da1", "Accepted", "Draft", "2026-10-05"),
      dec("rej-d", "da1", "Rejected", "Draft", "2026-10-03"),
      dec("acc-f", "da1", "Accepted", "Final", "2026-10-02"),
      dec("acc-d1", "da1", "Accepted", "Draft", "2026-10-01"),
    ];
    expect(ids(pendingForHiringLead(rows))).toEqual(["acc-f"]);
  });

  it.each(["Accepted", "Rejected"] as const)("leaves nothing to release once %s is out", (type) => {
    const other = type === "Accepted" ? "Rejected" : "Accepted";
    const rows = [
      dec("late", "da1", other, "Draft", "2026-10-05"),
      dec("out", "da1", type, "Released", "2026-10-03"),
      dec("d", "da1", type, "Draft", "2026-10-01"),
    ];
    expect(pendingForHiringLead(rows)).toEqual([]);
    expect(findFinalizableDraft(rows)).toBeNull();
  });

  it.each(["Accepted", "Rejected"] as const)("still offers %s after a released waitlist spot", (type) => {
    const rows = [
      dec("next", "da1", type, "Draft", "2026-10-05"),
      dec("w-r", "da1", "Waitlisted", "Released", "2026-10-03"),
      dec("w-d", "da1", "Waitlisted", "Draft", "2026-10-01"),
    ];
    expect(ids(pendingForHiringLead(rows))).toEqual(["next"]);
  });
});
