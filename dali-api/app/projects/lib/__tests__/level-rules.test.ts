import { describe, expect, it } from "vitest";
import { LEVEL_RANK, isDemotion, isLevelAdvance, levelChangeBlock, promotionConfirm } from "../level-rules";

describe("LEVEL_RANK", () => {
  it("orders P1 < P2 < P3", () => {
    expect(LEVEL_RANK).toEqual({ P1: 1, P2: 2, P3: 3 });
  });
});

describe("isDemotion", () => {
  it("is true only when the target ranks lower", () => {
    expect(isDemotion("P3", "P2")).toBe(true);
    expect(isDemotion("P3", "P1")).toBe(true);
    expect(isDemotion("P2", "P1")).toBe(true);
    expect(isDemotion("P1", "P2")).toBe(false);
    expect(isDemotion("P1", "P3")).toBe(false);
    expect(isDemotion("P2", "P3")).toBe(false);
    expect(isDemotion("P2", "P2")).toBe(false);
  });
});

describe("levelChangeBlock", () => {
  const base = { from: "P2", to: "P1", ceiling: "P3", activeMenteeCount: 0 } as const;

  it("does not block a move to the current level", () => {
    expect(levelChangeBlock({ ...base, from: "P2", to: "P2", ceiling: null, activeMenteeCount: 3 })).toBeNull();
  });

  it("blocks any move when there is no eligibility", () => {
    expect(levelChangeBlock({ ...base, ceiling: null })).toBe("ceiling");
    expect(levelChangeBlock({ ...base, ceiling: undefined })).toBe("ceiling");
  });

  it("blocks a target above the ceiling", () => {
    expect(levelChangeBlock({ ...base, from: "P1", to: "P2", ceiling: "P1" })).toBe("ceiling");
    expect(levelChangeBlock({ ...base, from: "P1", to: "P3", ceiling: "P2" })).toBe("ceiling");
    expect(levelChangeBlock({ ...base, from: "P2", to: "P3", ceiling: "P1" })).toBe("ceiling");
  });

  it("allows a target at or below the ceiling", () => {
    expect(levelChangeBlock({ ...base, from: "P1", to: "P2", ceiling: "P2" })).toBeNull();
    expect(levelChangeBlock({ ...base, from: "P1", to: "P3", ceiling: "P3" })).toBeNull();
    expect(levelChangeBlock({ ...base, from: "P3", to: "P2", ceiling: "P3" })).toBeNull();
  });

  it("blocks a demotion while the member has active mentees", () => {
    expect(levelChangeBlock({ ...base, from: "P3", to: "P2", activeMenteeCount: 1 })).toBe("mentees");
    expect(levelChangeBlock({ ...base, from: "P2", to: "P1", activeMenteeCount: 4 })).toBe("mentees");
  });

  it("allows a promotion while the member has active mentees", () => {
    expect(levelChangeBlock({ ...base, from: "P1", to: "P2", activeMenteeCount: 2 })).toBeNull();
  });

  it("reports the ceiling before the mentees when both apply", () => {
    expect(levelChangeBlock({ ...base, ceiling: null, activeMenteeCount: 2 })).toBe("ceiling");
  });
});

describe("isLevelAdvance", () => {
  it("is true only for a step up from an existing level", () => {
    expect(isLevelAdvance("P1", "P2")).toBe(true);
    expect(isLevelAdvance("P1", "P3")).toBe(true);
    expect(isLevelAdvance("P2", "P2")).toBe(false);
    expect(isLevelAdvance("P3", "P1")).toBe(false);
    expect(isLevelAdvance(null, "P3")).toBe(false);
  });
});

describe("promotionConfirm", () => {
  const base = { name: "Ada Lovelace", domainName: "Fullstack Dev" };

  it("asks before a promotion, naming the member, domain and both levels", () => {
    expect(promotionConfirm({ ...base, from: "P1", to: "P2" })).toEqual({
      title: "Promote Ada Lovelace to P2 in Fullstack Dev?",
      description: "This changes their level from P1 to P2 now, not at finalize. Admins get a notice.",
      confirmLabel: "Promote",
    });
  });

  it("does not ask for a lower level, the same level or a first grant", () => {
    expect(promotionConfirm({ ...base, from: "P3", to: "P1" })).toBeNull();
    expect(promotionConfirm({ ...base, from: "P2", to: "P2" })).toBeNull();
    expect(promotionConfirm({ ...base, from: null, to: "P3" })).toBeNull();
  });
});
