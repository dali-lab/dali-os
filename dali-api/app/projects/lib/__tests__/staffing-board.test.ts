import { describe, it, expect } from "vitest";
import {
  buildBoard,
  countStaffed,
  dedupeLiveAssignments,
  matchesDomainFilter,
  projectFinalizeState,
  projectsInView,
  resolveAssignmentDomains,
  groupWaitlistByUser,
  listNames,
  columnRoster,
  possibleHireNames,
  takeOffConfirm,
  POSSIBLE_HIRE_LEVEL,
  UNASSIGNED,
  waitlistMember,
  waitlistMembersInView,
  type Assignment,
  type BoardWaitlistEntry,
  type MemberInput,
  finalizeStatus,
  restoreColumnOrder,
  restoreMemberRows,
} from "../staffing-board";

function member(overrides: Partial<MemberInput> = {}): MemberInput {
  return {
    userId: "u1",
    firstName: "Alice",
    lastName: "Anderson",
    email: "alice@dali.example",
    photoUrl: null,
    isAdmin: false,
    coreTitles: [],
    preferences: [],
    bidFields: [],
    domainLevels: [],
    ...overrides,
  };
}

describe("buildBoard", () => {
  it("initialises every column even when empty", () => {
    const board = buildBoard({
      projectIds: ["p1", "p2"],
      members: [],
      assignments: [],
    });
    expect(Object.keys(board).sort()).toEqual(["__unassigned__", "p1", "p2"].sort());
    expect(board.p1).toEqual([]);
    expect(board[UNASSIGNED]).toEqual([]);
  });

  it("puts a member with no assignment into Unassigned and tags their top-preference level", () => {
    const board = buildBoard({
      projectIds: ["p1"],
      members: [
        member({
          preferences: [
            { projectId: "p1", domainId: "d1", level: "P2", preferenceRank: 2, notes: null },
            { projectId: "p9", domainId: "d2", level: "P3", preferenceRank: 1, notes: "first pick" },
          ],
        }),
      ],
      assignments: [],
    });
    expect(board[UNASSIGNED]).toHaveLength(1);
    const card = board[UNASSIGNED][0];
    expect(card.level).toBe("P3");
    expect(card.topPreferences.map((p) => p.projectId)).toEqual(["p9", "p1"]);
  });

  it("dedupes same-project same-rank bids into one entry", () => {
    // Gaelle's case: rank-1 bid on "Evergreen" in two domains. The card should
    // show one #1 Evergreen line, not one per bid domain.
    const board = buildBoard({
      projectIds: [],
      members: [
        member({
          preferences: [
            { projectId: "evergreen", domainId: "fullstack", level: "P1", preferenceRank: 1, notes: null },
            { projectId: "evergreen", domainId: "uiux", level: "P1", preferenceRank: 1, notes: null },
            { projectId: "p2", domainId: "fullstack", level: "P1", preferenceRank: 2, notes: null },
          ],
        }),
      ],
      assignments: [],
    });
    const { topPreferences } = board[UNASSIGNED][0];
    expect(topPreferences).toEqual([
      { projectId: "evergreen", rank: 1 },
      { projectId: "p2", rank: 2 },
    ]);
  });

  it("caps topPreferences at 3 distinct (project, rank) entries, not raw rows", () => {
    const board = buildBoard({
      projectIds: [],
      members: [
        member({
          preferences: [
            // Two rows for rank 1 collapse to one entry, leaving room for 2,3,4.
            { projectId: "p1", domainId: "d1", level: "P1", preferenceRank: 1, notes: null },
            { projectId: "p1", domainId: "d2", level: "P1", preferenceRank: 1, notes: null },
            { projectId: "p2", domainId: "d1", level: "P1", preferenceRank: 2, notes: null },
            { projectId: "p3", domainId: "d1", level: "P1", preferenceRank: 3, notes: null },
            { projectId: "p4", domainId: "d1", level: "P1", preferenceRank: 4, notes: null },
          ],
        }),
      ],
      assignments: [],
    });
    expect(board[UNASSIGNED][0].topPreferences.map((p) => p.projectId)).toEqual([
      "p1",
      "p2",
      "p3",
    ]);
  });

  it("puts an assigned member in the project column and uses the assignment's level", () => {
    const board = buildBoard({
      projectIds: ["p1"],
      members: [
        member({
          preferences: [
            { projectId: "p1", domainId: "d1", level: "P2", preferenceRank: 2, notes: null },
          ],
        }),
      ],
      assignments: [
        { userId: "u1", projectId: "p1", domainId: "d1", level: "P3", status: "Proposed" },
      ],
    });
    expect(board.p1).toHaveLength(1);
    expect(board[UNASSIGNED]).toEqual([]);
    expect(board.p1[0].level).toBe("P3");
    expect(board.p1[0].topPreferences.map((p) => p.projectId)).toEqual(["p1"]);
  });

  it("places a member staffed on two projects as a card in BOTH columns", () => {
    const board = buildBoard({
      projectIds: ["p1", "p2"],
      members: [member()],
      assignments: [
        { userId: "u1", projectId: "p1", domainId: "d1", level: "P2", status: "Proposed" },
        { userId: "u1", projectId: "p2", domainId: "d2", level: "P3", status: "Proposed" },
      ],
    });
    expect(board[UNASSIGNED]).toEqual([]);
    expect(board.p1).toHaveLength(1);
    expect(board.p2).toHaveLength(1);
    // Each card carries its own column and only that project's domains/level.
    expect(board.p1[0].columnKey).toBe("p1");
    expect(board.p2[0].columnKey).toBe("p2");
    expect(board.p1[0].assignmentDomainIds).toEqual(["d1"]);
    expect(board.p2[0].assignmentDomainIds).toEqual(["d2"]);
    expect(board.p1[0].level).toBe("P2");
    expect(board.p2[0].level).toBe("P3");
  });

  it("scopes a card's domains + level to that project (multi-domain on one project)", () => {
    const board = buildBoard({
      projectIds: ["p1"],
      members: [member()],
      assignments: [
        { userId: "u1", projectId: "p1", domainId: "d1", level: "P2", status: "Proposed" },
        { userId: "u1", projectId: "p1", domainId: "d2", level: "P3", status: "Proposed" },
      ],
    });
    expect(board.p1).toHaveLength(1);
    expect(board.p1[0].assignmentDomainIds.sort()).toEqual(["d1", "d2"]);
    // Highest level (P3 > P2) among selected domains drives the card badge.
    expect(board.p1[0].level).toBe("P3");
  });

  it("tags an Unassigned card with the UNASSIGNED columnKey", () => {
    const board = buildBoard({
      projectIds: ["p1"],
      members: [member()],
      assignments: [],
    });
    expect(board[UNASSIGNED][0].columnKey).toBe(UNASSIGNED);
  });

  it("falls back to Unassigned if the assignment points at a column we're not rendering", () => {
    const board = buildBoard({
      projectIds: ["p1"],
      members: [member({ preferences: [] })],
      // p9 isn't in projectIds — stale assignment from another term, say.
      assignments: [
        { userId: "u1", projectId: "p9", domainId: "d1", level: "P1", status: "Proposed" },
      ],
    });
    expect(board[UNASSIGNED]).toHaveLength(1);
    expect(board.p1).toEqual([]);
  });

  it("sorts members by lastName then firstName", () => {
    const board = buildBoard({
      projectIds: [],
      members: [
        member({ userId: "u-b", firstName: "Z", lastName: "B" }),
        member({ userId: "u-a", firstName: "A", lastName: "A" }),
        member({ userId: "u-c", firstName: "M", lastName: "B" }),
      ],
      assignments: [],
    });
    expect(board[UNASSIGNED].map((c) => c.userId)).toEqual(["u-a", "u-c", "u-b"]);
  });

  it("defaults unresolvedBid to false for an ordinary member", () => {
    const board = buildBoard({
      projectIds: ["p1"],
      members: [member()],
      assignments: [],
    });
    expect(board[UNASSIGNED][0].unresolvedBid).toBe(false);
  });

  it("carries an unresolved-bid flag through to the Unassigned card", () => {
    // A member who bid but produced no preference: no project picks, flagged.
    const board = buildBoard({
      projectIds: ["p1"],
      members: [member({ preferences: [], unresolvedBid: true })],
      assignments: [],
    });
    expect(board[UNASSIGNED]).toHaveLength(1);
    const card = board[UNASSIGNED][0];
    expect(card.unresolvedBid).toBe(true);
    expect(card.topPreferences).toEqual([]);
    expect(card.level).toBeNull();
  });

  it("carries every domainLevel through to the card", () => {
    const board = buildBoard({
      projectIds: ["p1"],
      members: [
        member({
          domainLevels: [
            { domainId: "eng", domainName: "Engineering", level: "P3" },
            { domainId: "design", domainName: "Design", level: "P1" },
          ],
        }),
      ],
      assignments: [],
    });
    expect(board[UNASSIGNED][0].domainLevels).toEqual([
      { domainId: "eng", domainName: "Engineering", level: "P3" },
      { domainId: "design", domainName: "Design", level: "P1" },
    ]);
  });
});

describe("buildBoard cardOrder", () => {
  const m = (userId: string, lastName: string) =>
    member({ userId, firstName: userId.toUpperCase(), lastName });

  it("falls back to last-name sort when no order is given", () => {
    const board = buildBoard({
      projectIds: [],
      members: [m("c", "Carter"), m("a", "Adams"), m("b", "Baker")],
      assignments: [],
    });
    expect(board[UNASSIGNED].map((c) => c.userId)).toEqual(["a", "b", "c"]);
  });

  it("orders cards in a column by their sortKey when present", () => {
    const board = buildBoard({
      projectIds: [],
      members: [m("a", "Adams"), m("b", "Baker"), m("c", "Carter")],
      assignments: [],
      cardOrder: [
        { userId: "c", columnKey: UNASSIGNED, sortKey: 0 },
        { userId: "a", columnKey: UNASSIGNED, sortKey: 1 },
        { userId: "b", columnKey: UNASSIGNED, sortKey: 2 },
      ],
    });
    expect(board[UNASSIGNED].map((c) => c.userId)).toEqual(["c", "a", "b"]);
  });

  it("places ordered cards ahead of unordered ones (which keep name order)", () => {
    const board = buildBoard({
      projectIds: [],
      members: [m("a", "Adams"), m("b", "Baker"), m("c", "Carter")],
      assignments: [],
      // Only c has an explicit position.
      cardOrder: [{ userId: "c", columnKey: UNASSIGNED, sortKey: 0 }],
    });
    expect(board[UNASSIGNED].map((c) => c.userId)).toEqual(["c", "a", "b"]);
  });

  it("ignores an order row whose columnKey doesn't match the card's column", () => {
    // 'a' is assigned to p1, but its saved order is for Unassigned — stale, so
    // it must NOT apply in p1; p1 falls back to name order.
    const board = buildBoard({
      projectIds: ["p1"],
      members: [
        member({
          userId: "a",
          lastName: "Zimmer",
          preferences: [{ projectId: "p1", domainId: "d1", level: "P1", preferenceRank: 1, notes: null }],
        }),
        member({
          userId: "b",
          lastName: "Adams",
          preferences: [{ projectId: "p1", domainId: "d1", level: "P1", preferenceRank: 1, notes: null }],
        }),
      ],
      assignments: [
        { userId: "a", projectId: "p1", domainId: "d1", level: "P1", status: "Proposed" },
        { userId: "b", projectId: "p1", domainId: "d1", level: "P1", status: "Proposed" },
      ],
      cardOrder: [{ userId: "a", columnKey: UNASSIGNED, sortKey: 0 }],
    });
    // Name order (Adams before Zimmer) since the order row is for a stale column.
    expect(board.p1.map((c) => c.userId)).toEqual(["b", "a"]);
  });
});
describe("resolveAssignmentDomains", () => {
  it("returns every bid domain for the target project", () => {
    const out = resolveAssignmentDomains(
      member({
        preferences: [
          { projectId: "p1", domainId: "d1", level: "P1", preferenceRank: 1, notes: null },
          { projectId: "p1", domainId: "d2", level: "P2", preferenceRank: 1, notes: null },
        ],
      }),
      "p1",
    );
    expect(out).toEqual([
      { domainId: "d1", level: "P1" },
      { domainId: "d2", level: "P2" },
    ]);
  });
});

// Regression: the filter used to accept a matching bid domain too. Because
// bid-validation hands every ranked project a domainId whether or not the
// bidder is eligible there, that let a member through any domain they'd
// happened to bid near — with a few bids each, the filter stopped narrowing
// anything.
describe("matchesDomainFilter", () => {
  const none = new Set<string>();
  const design = { domainId: "d-design", domainName: "Design", level: "P2" as const };

  it("keeps a member hired in the domain", () => {
    expect(
      matchesDomainFilter(member({ domainLevels: [design] }), "d-design", none),
    ).toBe(true);
  });

  it("drops a member hired in another domain", () => {
    expect(
      matchesDomainFilter(member({ domainLevels: [design] }), "d-dev", none),
    ).toBe(false);
  });

  it("ignores the domain a bid happened to land in", () => {
    const bidder = member({
      domainLevels: [design],
      preferences: [
        { projectId: "p1", domainId: "d-dev", level: "P1", preferenceRank: 1, notes: null },
      ],
    });
    expect(matchesDomainFilter(bidder, "d-dev", none)).toBe(false);
  });

  it("keeps a member staffed in the domain even without the eligibility", () => {
    expect(
      matchesDomainFilter(member(), "d-dev", new Set(["u1"])),
    ).toBe(true);
  });
});

describe("dedupeLiveAssignments", () => {
  const row = (
    userId: string,
    status: "Proposed" | "Confirmed",
    projectId: string,
    domainId = "d1",
  ) => ({
    userId,
    status,
    projectId,
    domainId,
  });

  it("keeps a lone Confirmed row so a finalized roster stays on the board", () => {
    const out = dedupeLiveAssignments([row("u1", "Confirmed", "p1")]);
    expect(out).toEqual([row("u1", "Confirmed", "p1")]);
  });

  it("prefers Proposed over Confirmed for the same user+project+domain (re-edit wins)", () => {
    // User was confirmed on p1, then re-edited on p1 (fresh Proposed row).
    const out = dedupeLiveAssignments([
      row("u1", "Confirmed", "p1"),
      row("u1", "Proposed", "p1"),
    ]);
    expect(out).toEqual([row("u1", "Proposed", "p1")]);
  });

  it("prefers Proposed regardless of input order", () => {
    const out = dedupeLiveAssignments([
      row("u1", "Proposed", "p1"),
      row("u1", "Confirmed", "p1"),
    ]);
    expect(out).toEqual([row("u1", "Proposed", "p1")]);
  });

  it("keeps a Confirmed row on one project when the user has a Proposed row on ANOTHER (multi-project)", () => {
    // A member staffed on p1 (finalized) and then added to p2: both are live.
    const out = dedupeLiveAssignments([
      row("u1", "Confirmed", "p1"),
      row("u1", "Proposed", "p2"),
    ]);
    expect(out).toHaveLength(2);
    expect(Object.fromEntries(out.map((r) => [r.projectId, r.status]))).toEqual({
      p1: "Confirmed",
      p2: "Proposed",
    });
  });

  it("keeps multiple Proposed domains for the same user on one project", () => {
    const out = dedupeLiveAssignments([
      row("u1", "Proposed", "p1", "d1"),
      row("u1", "Proposed", "p1", "d2"),
    ]);
    expect(out).toHaveLength(2);
    expect(out.map((r) => r.domainId).sort()).toEqual(["d1", "d2"]);
  });

  it("drops leftover Confirmed domains on a project once that project has any Proposed row", () => {
    const out = dedupeLiveAssignments([
      row("u1", "Confirmed", "p1", "d1"),
      row("u1", "Confirmed", "p1", "d2"),
      row("u1", "Proposed", "p1", "d1"),
    ]);
    expect(out).toEqual([row("u1", "Proposed", "p1", "d1")]);
  });

  it("returns live rows across a mixed set (one per user+domain)", () => {
    const out = dedupeLiveAssignments([
      row("u1", "Confirmed", "p1"),
      row("u2", "Proposed", "p1"),
      row("u2", "Confirmed", "p1"),
      row("u3", "Proposed", "p2"),
    ]);
    expect(out).toHaveLength(3);
    expect(out.map((r) => r.userId).sort()).toEqual(["u1", "u2", "u3"]);
    expect(out.find((r) => r.userId === "u2")?.status).toBe("Proposed");
  });
});

describe("projectFinalizeState", () => {
  const assignment = (
    userId: string,
    status: "Proposed" | "Confirmed",
    domainId = "d1",
    projectId = "p1",
  ): Assignment => ({ userId, projectId, domainId, level: "P1", status });

  it("returns none when the project has no assignment rows", () => {
    expect(projectFinalizeState([], "p1")).toEqual({ state: "none", pending: 0 });
  });

  it("ignores rows on other projects when computing none", () => {
    const assignments = [assignment("u1", "Confirmed", "d1", "p2")];
    expect(projectFinalizeState(assignments, "p1")).toEqual({ state: "none", pending: 0 });
  });

  it("returns unfinalized when every row is Proposed", () => {
    const assignments = [
      assignment("u1", "Proposed"),
      assignment("u2", "Proposed"),
    ];
    expect(projectFinalizeState(assignments, "p1")).toEqual({
      state: "unfinalized",
      pending: 2,
    });
  });

  it("returns finalized when every row is Confirmed", () => {
    const assignments = [
      assignment("u1", "Confirmed"),
      assignment("u2", "Confirmed"),
    ];
    expect(projectFinalizeState(assignments, "p1")).toEqual({
      state: "finalized",
      pending: 0,
    });
  });

  it("returns drifted when the project mixes Confirmed and Proposed rows", () => {
    const assignments = [
      assignment("u1", "Confirmed"),
      assignment("u2", "Proposed"),
    ];
    expect(projectFinalizeState(assignments, "p1")).toEqual({
      state: "drifted",
      pending: 1,
    });
  });

  it("counts distinct members, not rows, for pending (a two-domain member is one pending member)", () => {
    const assignments = [
      assignment("u1", "Confirmed"),
      assignment("u2", "Proposed", "d1"),
      assignment("u2", "Proposed", "d2"),
    ];
    const result = projectFinalizeState(assignments, "p1");
    expect(result.state).toBe("drifted");
    expect(result.pending).toBe(1);
  });
});

describe("projectsInView", () => {
  const projects = [{ id: "p1" }, { id: "p2" }];

  it("keeps every project with no filter", () => {
    expect(projectsInView(projects, null)).toEqual(projects);
  });

  it("keeps only the filtered project", () => {
    expect(projectsInView(projects, "p2")).toEqual([{ id: "p2" }]);
  });

  it("falls back to every project when the id is not on the board", () => {
    expect(projectsInView(projects, "gone")).toEqual(projects);
  });
});

describe("countStaffed", () => {
  it("counts each person once per project, across domains and statuses", () => {
    expect(
      countStaffed([
        { userId: "u1", projectId: "p1" },
        { userId: "u1", projectId: "p1" },
        { userId: "u2", projectId: "p1" },
        { userId: "u1", projectId: "p2" },
      ]),
    ).toEqual({ p1: 2, p2: 1 });
  });

  it("leaves projects with nobody out", () => {
    expect(countStaffed([])).toEqual({});
  });
});

function wl(over: Partial<BoardWaitlistEntry> = {}): BoardWaitlistEntry {
  return {
    domainApplicationId: "da1",
    userId: "u-ada",
    firstName: "Ada",
    lastName: "Lovelace",
    email: "ada@example.edu",
    photoUrl: null,
    domainId: "d1",
    domainName: "Development",
    rank: 3,
    cycleName: "26F Students",
    ...over,
  };
}

describe("waitlistMember", () => {
  it("builds a P1 member per waitlisted domain with entries sorted by rank", () => {
    const m = waitlistMember(
      [
        wl({ domainApplicationId: "a", domainId: "d2", domainName: "Design", rank: 5 }),
        wl({ domainApplicationId: "b", domainId: "d1", domainName: "Development", rank: 1 }),
      ],
      ["d9"],
    );
    expect(POSSIBLE_HIRE_LEVEL).toBe("P1");
    expect(m).toMatchObject({ userId: "u-ada", firstName: "Ada", isAdmin: false, preferences: [], photoUrl: null });
    expect(m.domainLevels).toEqual([
      { domainId: "d2", domainName: "Design", level: "P1" },
      { domainId: "d1", domainName: "Development", level: "P1" },
    ]);
    expect(m.possibleHire?.entries.map((e) => e.domainApplicationId)).toEqual(["b", "a"]);
    expect(m.possibleHire?.staleDomainIds).toEqual(["d9"]);
  });
});

describe("groupWaitlistByUser", () => {
  it("groups entries by user", () => {
    const g = groupWaitlistByUser([wl(), wl({ domainApplicationId: "x" }), wl({ userId: "u-alan" })]);
    expect(g.get("u-ada")).toHaveLength(2);
    expect(g.get("u-alan")).toHaveLength(1);
  });
});

describe("waitlistMembersInView", () => {
  const entries = [
    wl(),
    wl({ domainApplicationId: "t", userId: "u-alan", firstName: "Alan", lastName: "Turing", domainId: "d2", domainName: "Design" }),
  ];
  const none = new Set<string>();

  it("shows nobody without a domain or search", () => {
    expect(waitlistMembersInView(entries, { domainId: null, query: "  ", onBoardUserIds: none })).toEqual([]);
  });

  it("filters by domain", () => {
    const out = waitlistMembersInView(entries, { domainId: "d2", query: "", onBoardUserIds: none });
    expect(out.map((m) => m.userId)).toEqual(["u-alan"]);
  });

  it("filters by search across all domains", () => {
    const out = waitlistMembersInView(entries, { domainId: null, query: "lovelace", onBoardUserIds: none });
    expect(out.map((m) => m.userId)).toEqual(["u-ada"]);
  });

  it("combines domain and search", () => {
    expect(waitlistMembersInView(entries, { domainId: "d2", query: "lovelace", onBoardUserIds: none })).toEqual([]);
  });

  it("leaves out people already on the board", () => {
    const out = waitlistMembersInView(entries, { domainId: "d1", query: "", onBoardUserIds: new Set(["u-ada"]) });
    expect(out).toEqual([]);
  });
});

describe("possibleHireNames", () => {
  const members = [
    { userId: "u1", firstName: "Alan", lastName: "Turing", possibleHire: { entries: [], staleDomainIds: [] } },
    { userId: "u2", firstName: "Ada", lastName: "Lovelace", possibleHire: { entries: [], staleDomainIds: [] } },
    { userId: "u3", firstName: "Grace", lastName: "Hopper" },
  ];

  it("names possible hires on the project, sorted", () => {
    const assignments = [
      { userId: "u1", projectId: "p1" },
      { userId: "u2", projectId: "p1" },
      { userId: "u3", projectId: "p1" },
    ];
    expect(possibleHireNames(members, assignments, "p1")).toEqual(["Ada Lovelace", "Alan Turing"]);
  });

  it("ignores assignments on other projects", () => {
    expect(possibleHireNames(members, [{ userId: "u1", projectId: "p2" }], "p1")).toEqual([]);
  });
});

describe("buildBoard possible hires", () => {
  it("sorts possible hires first in Unassigned by lowest waitlist rank", () => {
    const hire = (userId: string, lastName: string, ranks: number[]) =>
      waitlistMember(ranks.map((rank, i) => wl({ userId, lastName, domainApplicationId: `${userId}${i}`, domainId: `d${i}`, rank })));
    const board = buildBoard({
      projectIds: [],
      members: [member({ userId: "m", lastName: "Aaron" }), hire("h2", "Zed", [4, 2]), hire("h1", "Yan", [1])],
      assignments: [],
    });
    expect(board[UNASSIGNED].map((c) => c.userId)).toEqual(["h1", "h2", "m"]);
    expect(board[UNASSIGNED][0].possibleHire).toBeDefined();
    expect(board[UNASSIGNED][2].possibleHire).toBeUndefined();
  });
});

describe("listNames", () => {
  it.each([
    [[], ""],
    [["Ada Lovelace"], "Ada Lovelace"],
    [["Ada Lovelace", "Alan Turing"], "Ada Lovelace and Alan Turing"],
    [["Ada Lovelace", "Alan Turing", "Grace Hopper"], "Ada Lovelace, Alan Turing and Grace Hopper"],
  ])("formats %j", (names, expected) => {
    expect(listNames(names)).toBe(expected);
  });
});

describe("columnRoster", () => {
  const hire = { userId: "h1", firstName: "Ada", lastName: "Lovelace", possibleHire: { entries: [], staleDomainIds: [] } };
  const assignments = [
    { userId: "u1", projectId: "p1" },
    { userId: "u1", projectId: "p1" },
    { userId: "u2", projectId: "p1" },
    { userId: "h1", projectId: "p1" },
    { userId: "u3", projectId: "p2" },
  ];

  it("counts each person once and leaves possible hires out of the assigned count", () => {
    expect(columnRoster([hire], assignments, "p1")).toEqual({ assigned: 2, possibleHires: ["Ada Lovelace"] });
  });

  it("names a possible hire once when they come from both the loader and the board", () => {
    expect(columnRoster([hire, { ...hire }], assignments, "p1")).toEqual({ assigned: 2, possibleHires: ["Ada Lovelace"] });
  });

  it("is zero for a project with no one on it", () => {
    expect(columnRoster([hire], assignments, "p3")).toEqual({ assigned: 0, possibleHires: [] });
  });
});

describe("takeOffConfirm", () => {
  const base = { name: "Ada Lovelace", projectName: "Atlas", toProjectName: null, finalized: false };

  it("says a finalized person comes off now and what to clean up by hand", () => {
    const c = takeOffConfirm({ ...base, finalized: true });
    expect(c.title).toBe("Take Ada Lovelace off Atlas?");
    expect(c.description).toMatch(/come off its roster now.*Slack channel, GitHub team or email group/);
    expect(c.confirmLabel).toBe("Remove");
  });

  it("names both projects for a move", () => {
    const c = takeOffConfirm({ ...base, toProjectName: "Beacon", finalized: true });
    expect(c.title).toBe("Move Ada Lovelace from Atlas to Beacon?");
    expect(c.confirmLabel).toBe("Move");
  });

  it("doesn't mention outside systems for someone only proposed", () => {
    expect(takeOffConfirm(base).description).not.toContain("Slack");
  });
});

describe("finalizeStatus", () => {
  const at = (status: "Proposed" | "Confirmed", userId = "u1") => ({
    userId,
    projectId: "p1",
    domainId: "d1",
    level: "P1" as const,
    status,
  });

  it.each([
    ["nobody placed", [], { label: "Not finalized", dot: "neutral", due: false, finalized: false }],
    ["proposed", [at("Proposed")], { label: "Not finalized", dot: "neutral", due: true, finalized: false }],
    ["finalized", [at("Confirmed")], { label: "Finalized", dot: "success", due: false, finalized: true }],
    [
      "changed since",
      [at("Confirmed"), at("Proposed", "u2")],
      { label: "1 change to finalize", dot: "warning", due: true, finalized: false },
    ],
  ])("%s", (_name, assignments, expected) => {
    expect(finalizeStatus(assignments, "p1", [])).toEqual({ ...expected, blocked: null });
  });

  it("is blocked by a possible hire, whatever else is placed", () => {
    expect(finalizeStatus([at("Confirmed")], "p1", ["Ada Lovelace", "Alan Turing"])).toEqual({
      label: "2 possible hires",
      dot: "warning",
      blocked: "Accept or remove Ada Lovelace and Alan Turing to finalize",
      due: false,
      finalized: false,
    });
  });
});

describe("undoing a failed save", () => {
  it("puts back only that member's rows on the projects involved", () => {
    const r = (userId: string, projectId: string) => ({ userId, projectId });
    const before = [r("u1", "p1"), r("u1", "p3")];
    const current = [r("u1", "p2"), r("u1", "p3"), r("u2", "p2")];
    expect(restoreMemberRows(current, before, "u1", ["p1", "p2", null])).toEqual([
      r("u1", "p3"),
      r("u2", "p2"),
      r("u1", "p1"),
    ]);
  });

  it("puts back the order of the target column and the member's old spot", () => {
    const o = (userId: string, columnKey: string, sortKey: number) => ({ userId, columnKey, sortKey });
    const before = [o("u1", "p1", 0), o("u2", "p2", 0)];
    const current = [o("u3", "p1", 1), o("u1", "p2", 0), o("u2", "p2", 1)];
    expect(restoreColumnOrder(current, before, "u1", "p1", "p2")).toEqual([
      o("u3", "p1", 1),
      o("u1", "p1", 0),
      o("u2", "p2", 0),
    ]);
  });
});
