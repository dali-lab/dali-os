import { describe, expect, it } from "vitest";
import {
  ROSTER_STAGES,
  deriveRosterStage,
  rosterNoMatchTitle,
  stageCanBeInvited,
  stageCounts,
  stageNeedsNewLink,
  type StageInvite,
} from "../roster-stage";

const NOW = new Date("2026-12-01T12:00:00Z");
const day = (d: string) => new Date(`${d}T12:00:00Z`);

const invite = (over: Partial<StageInvite> = {}): StageInvite => ({
  createdAt: day("2026-11-10"),
  usedAt: null,
  expiresAt: day("2026-12-10"),
  ...over,
});

const stage = (over: Partial<Parameters<typeof deriveRosterStage>[0]> = {}) =>
  deriveRosterStage({ alumniOnboardedAt: null, lastActiveAt: null, invites: [], now: NOW, ...over });

describe("deriveRosterStage", () => {
  it("is Not invited with no invite, whatever the last activity says", () => {
    expect(stage()).toBe("notInvited");
    expect(stage({ lastActiveAt: day("2026-11-30") })).toBe("notInvited");
  });

  it("is Invited while the latest invite is unused and unexpired", () => {
    expect(stage({ invites: [invite()] })).toBe("invited");
  });

  it("is Link expired once the latest unused invite is past its expiry", () => {
    expect(stage({ invites: [invite({ expiresAt: day("2026-11-20") })] })).toBe("linkExpired");
    expect(stage({ invites: [invite({ expiresAt: NOW })] })).toBe("linkExpired");
  });

  it("judges expiry on the latest invite, so a fresh link brings an expired row back to Invited", () => {
    const stale = invite({ createdAt: day("2026-10-01"), expiresAt: day("2026-10-10") });
    const fresh = invite({ createdAt: day("2026-11-25"), expiresAt: day("2026-12-25") });
    expect(stage({ invites: [stale, fresh] })).toBe("invited");
    expect(stage({ invites: [fresh, stale] })).toBe("invited");
  });

  it("is Signed in when any invite was used and the alum has not onboarded", () => {
    expect(stage({ invites: [invite({ usedAt: day("2026-11-12") })] })).toBe("signedIn");
    expect(stage({ invites: [invite({ usedAt: day("2026-11-12"), expiresAt: day("2026-11-13") })] })).toBe("signedIn");
  });

  it("is Signed in when the alum was active after their first invite was created", () => {
    expect(stage({ invites: [invite()], lastActiveAt: day("2026-11-11") })).toBe("signedIn");
    const later = invite({ createdAt: day("2026-11-25") });
    expect(stage({ invites: [invite(), later], lastActiveAt: day("2026-11-11") })).toBe("signedIn");
  });

  it("is not Signed in when the alum was active only before any invite and has used none", () => {
    expect(stage({ invites: [invite()], lastActiveAt: day("2026-09-15") })).toBe("invited");
    expect(stage({ invites: [invite({ expiresAt: day("2026-11-20") })], lastActiveAt: day("2026-09-15") })).toBe("linkExpired");
    expect(stage({ invites: [invite()], lastActiveAt: day("2026-11-10") })).toBe("invited");
  });

  it("is Onboarded whenever onboarding finished, ahead of every other signal", () => {
    expect(stage({ alumniOnboardedAt: day("2026-11-15") })).toBe("onboarded");
    expect(stage({ alumniOnboardedAt: day("2026-11-15"), invites: [invite({ usedAt: day("2026-11-12") })] })).toBe("onboarded");
  });
});

describe("stage helpers", () => {
  it("offers a first invite only to Not invited rows", () => {
    expect(ROSTER_STAGES.filter(stageCanBeInvited)).toEqual(["notInvited"]);
  });

  it("offers a new link to expired and used-but-not-onboarded rows", () => {
    expect(ROSTER_STAGES.filter(stageNeedsNewLink)).toEqual(["linkExpired", "signedIn"]);
  });

  it("counts every stage, including empty ones", () => {
    expect(stageCounts(["invited", "invited", "onboarded"])).toEqual({
      notInvited: 0,
      invited: 2,
      linkExpired: 0,
      signedIn: 0,
      onboarded: 1,
    });
  });
});

describe("rosterNoMatchTitle", () => {
  const cases: [Parameters<typeof rosterNoMatchTitle>[0], string, string][] = [
    ["notInvited", "No alumni who haven't been invited", "No alumni who haven't been invited match “sri”"],
    ["invited", "No invited alumni", "No invited alumni match “sri”"],
    ["linkExpired", "No alumni with expired links", "No alumni with expired links match “sri”"],
    ["signedIn", "No alumni who signed in", "No alumni who signed in match “sri”"],
    ["onboarded", "No onboarded alumni", "No onboarded alumni match “sri”"],
  ];

  it.each(cases)("words %s with and without a query", (stage, bare, withQuery) => {
    expect(rosterNoMatchTitle(stage, "")).toBe(bare);
    expect(rosterNoMatchTitle(stage, " sri ")).toBe(withQuery);
  });

  it("names only the query without a stage, and the filters with neither", () => {
    expect(rosterNoMatchTitle(null, "sri")).toBe("No alumni match “sri”");
    expect(rosterNoMatchTitle(null, "")).toBe("No alumni match these filters");
  });
});
