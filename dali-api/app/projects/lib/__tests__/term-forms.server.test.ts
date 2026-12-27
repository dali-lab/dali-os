import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/roles", () => ({ nextTerm: vi.fn() }));

import { prisma } from "~/lib/db.server";
import { nextTerm } from "~/lib/roles";
import {
  listOpenSlotForms,
  loadExpectedRoster,
  loadTermFormPage,
  loadTermFormsForTerm,
  resolveFormRoster,
} from "~/projects/lib/term-forms.server";

const db = prisma as unknown as Record<string, Record<string, ReturnType<typeof vi.fn>>>;
const mockNext = nextTerm as unknown as ReturnType<typeof vi.fn>;

const T26F = { id: "t26f", code: "26F", sortKey: 20264, startDate: new Date("2026-09-14"), endDate: new Date("2026-11-25") };
const T27W = { id: "t27w", code: "27W", sortKey: 20271, startDate: new Date("2027-01-04"), endDate: new Date("2027-03-12") };
const T27S = { id: "t27s", code: "27S", sortKey: 20272, startDate: new Date("2027-03-29"), endDate: new Date("2027-06-05") };

const MAPPING = {
  version: 1,
  entries: [
    { role: "target-domain", label: "Domain", source: "question", questionKey: "d" },
    { role: "target-level", label: "Level", source: "question", questionKey: "l" },
  ],
};

function binding(o: {
  id: string;
  slot: string;
  term: typeof T26F;
  formId?: string;
  versionId?: string | null;
  latest?: string;
  updatedAt?: string;
  published?: boolean;
  token?: string | null;
  closesAt?: Date | null;
  opensAt?: Date | null;
  openedAt?: Date | null;
  closedAt?: Date | null;
  expected?: string[];
  mapping?: unknown;
  others?: string[];
}) {
  return {
    id: o.id,
    slot: o.slot,
    staffingCycleId: `cyc-${o.term.id}`,
    formId: o.formId ?? `form-${o.slot}`,
    formVersionId: o.versionId === undefined ? "v2" : o.versionId,
    updatedAt: new Date(o.updatedAt ?? "2026-10-01"),
    openedAt: o.openedAt ?? null,
    closedAt: o.closedAt ?? null,
    expectedUserIds: o.expected ?? [],
    otherBidFormIds: o.others ?? [],
    columnMapping: o.mapping ?? null,
    staffingCycle: { term: o.term },
    form: {
      name: `${o.slot} form`,
      published: o.published ?? false,
      publicToken: o.token === undefined ? "tok" : o.token,
      opensAt: o.opensAt ?? null,
      closesAt: o.closesAt ?? null,
      versions: [{ id: o.latest ?? "v2" }],
    },
  };
}

function setup(
  bindings: ReturnType<typeof binding>[],
  opts: { next?: typeof T27W | null; subs?: unknown[]; roster?: string[]; intents?: { userId: string; status: string }[] } = {},
) {
  db.intentToWork.findMany.mockResolvedValue(opts.intents ?? []);
  db.staffingCycleFormBinding.findMany.mockResolvedValue(bindings);
  db.term.findUnique.mockImplementation(async ({ where, select }: any) => {
    const term = [T26F, T27W, T27S].find((t) => t.id === where.id);
    return term ? Object.fromEntries(Object.entries(term).filter(([k]) => select[k])) : null;
  });
  mockNext.mockResolvedValue(opts.next === undefined ? T27W : opts.next);
  db.formSubmission.findMany.mockResolvedValue(opts.subs ?? []);
  db.user.findMany.mockResolvedValue((opts.roster ?? []).map((id) => ({ id })));
}

const loadTermFormsOverview = async (now: Date) => (await loadTermFormsForTerm(null, now)).rows;
const row = (rows: Awaited<ReturnType<typeof loadTermFormsOverview>>, slot: string) => rows.find((r) => r.slot === slot)!;

beforeEach(() => {
  vi.resetAllMocks();
  db.domainEligibility.findMany.mockResolvedValue([]);
  db.domain.findMany.mockResolvedValue([]);
});

describe("row term", () => {
  it("mid-term, a closed form for a started term rolls to the next term with nothing open", async () => {
    setup([binding({ id: "b1", slot: "intent-to-work", term: T26F, closedAt: new Date("2026-10-20") })]);
    const r = row(await loadTermFormsOverview(new Date("2026-11-01")), "intent-to-work");
    expect(r.term).toEqual({ id: "t27w", code: "27W" });
    expect(r.state).toBe("not-open");
    expect(r.binding).toBeNull();
  });

  it("in the break, bids open for the term about to start keep that term, and a closed level up for it stays too", async () => {
    setup([
      binding({ id: "b1", slot: "project-bids", term: T27W, published: true, closesAt: new Date("2026-12-13") }),
      binding({ id: "b2", slot: "level-up", term: T27W, closedAt: new Date("2026-11-25") }),
      binding({ id: "b3", slot: "intent-to-work", term: T26F, closedAt: new Date("2026-10-20") }),
    ]);
    const rows = await loadTermFormsOverview(new Date("2026-12-04"));
    expect(row(rows, "project-bids")).toMatchObject({ term: { code: "27W" }, state: "open" });
    expect(row(rows, "level-up")).toMatchObject({ term: { code: "27W" }, state: "closed" });
    expect(row(rows, "intent-to-work")).toMatchObject({ term: { code: "27W" }, state: "not-open" });
  });

  it("at term start a closed form moves to the following term", async () => {
    setup([binding({ id: "b2", slot: "level-up", term: T27W, closedAt: new Date("2026-11-25") })], { next: T27S as never });
    const r = row(await loadTermFormsOverview(new Date("2027-01-10")), "level-up");
    expect(r.term).toEqual({ id: "t27s", code: "27S" });
    expect(r.state).toBe("not-open");
  });

  it("a still-open form with no close date never rolls once its term has started", async () => {
    setup([binding({ id: "b2", slot: "level-up", term: T27W, published: true })], { next: T27S as never });
    const r = row(await loadTermFormsOverview(new Date("2027-01-10")), "level-up");
    expect(r).toMatchObject({ term: { code: "27W" }, state: "open", stillOpen: true });
  });

  it("an open form with a close date is not 'still open'", async () => {
    setup([binding({ id: "b2", slot: "level-up", term: T27W, published: true, closesAt: new Date("2027-02-01") })]);
    const r = row(await loadTermFormsOverview(new Date("2027-01-10")), "level-up");
    expect(r.stillOpen).toBe(false);
  });

  it("moves on once the close date has passed even before the job unpublishes it", async () => {
    setup([binding({ id: "b2", slot: "level-up", term: T27W, published: true, closesAt: new Date("2027-01-05") })], { next: T27S as never });
    const r = row(await loadTermFormsOverview(new Date("2027-01-10")), "level-up");
    expect(r).toMatchObject({ state: "not-open", term: { code: "27S" } });
  });

  it("says the next term isn't set up when there is none, and offers no fallback term", async () => {
    setup([], { next: null });
    const rows = await loadTermFormsOverview(new Date("2027-05-01"));
    for (const r of rows) expect(r).toMatchObject({ term: null, nextTermMissing: true, state: "not-open", binding: null });
  });

  it("different slots can sit on different terms at once", async () => {
    setup([
      binding({ id: "b1", slot: "intent-to-work", term: T27W, published: true }),
      binding({ id: "b2", slot: "project-bids", term: T27S, published: true, closesAt: new Date("2027-04-10") }),
    ]);
    const rows = await loadTermFormsOverview(new Date("2026-12-04"));
    expect(row(rows, "intent-to-work").term?.code).toBe("27W");
    expect(row(rows, "project-bids").term?.code).toBe("27S");
  });

  it("never creates a cycle or writes anything", async () => {
    setup([]);
    await loadTermFormsOverview(new Date("2026-12-04"));
    expect(db.staffingCycle.findUnique).not.toHaveBeenCalled();
    expect(db.staffingCycleFormBinding.create).not.toHaveBeenCalled();
  });
});

describe("picking a term", () => {
  const now = new Date("2027-01-10");
  const past = () =>
    setup(
      [
        binding({ id: "b1", slot: "intent-to-work", term: T26F, closedAt: new Date("2026-10-20") }),
        binding({ id: "b2", slot: "intent-to-work", term: T27W, closedAt: new Date("2026-11-20") }),
        binding({ id: "b3", slot: "level-up", term: T27W, published: true }),
      ],
      { next: T27S as never },
    );

  it("shows all three forms for that term, newest term first in the picker with the next one on top", async () => {
    past();
    const { rows, terms, termId } = await loadTermFormsForTerm("t27w", now);
    expect(termId).toBe("t27w");
    expect(terms.map((t) => t.code)).toEqual(["27S", "27W", "26F"]);
    expect(rows.map((r) => [r.term?.code, r.state])).toEqual([["27W", "closed"], ["27W", "open"], ["27W", "not-open"]]);
  });

  it("marks a form that never ran as too late once the term is over or a later term has it", async () => {
    past();
    const byTerm = async (id: string) => Object.fromEntries((await loadTermFormsForTerm(id, now)).rows.map((r) => [r.slot, r.tooLate]));
    expect(await byTerm("t26f")).toEqual({ "intent-to-work": false, "level-up": true, "project-bids": true });
    expect(await byTerm("t27w")).toEqual({ "intent-to-work": false, "level-up": false, "project-bids": false });
    expect(await byTerm("t27s")).toEqual({ "intent-to-work": false, "level-up": false, "project-bids": false });
  });

  it("falls back to each form's own round for no term or one that isn't there", async () => {
    past();
    const { rows, termId } = await loadTermFormsForTerm("nope", now);
    expect(termId).toBeNull();
    expect(rows).toEqual(await loadTermFormsOverview(now));
  });
});

describe("open state", () => {
  it("is open only when published, tokened, and the close date is not past", async () => {
    const now = new Date("2026-12-04");
    for (const [over, state] of [
      [{ published: true }, "open"],
      [{ published: true, closesAt: new Date("2026-12-10") }, "open"],
      [{ published: true, closesAt: new Date("2026-12-01") }, "closed"],
      [{ published: true, token: null }, "closed"],
      [{ published: false }, "closed"],
    ] as const) {
      setup([binding({ id: "b", slot: "project-bids", term: T27W, ...over })]);
      expect(row(await loadTermFormsOverview(now), "project-bids").state).toBe(state);
    }
  });

  it("reads scheduled before its open date", async () => {
    setup([binding({ id: "b", slot: "project-bids", term: T27W, opensAt: new Date("2026-12-10") })]);
    expect(row(await loadTermFormsOverview(new Date("2026-12-04")), "project-bids").state).toBe("scheduled");
  });

  it("a past term pinned to an old version reads closed while the next term is open", async () => {
    setup([
      binding({ id: "old", slot: "intent-to-work", term: T26F, formId: "f", versionId: "v1", latest: "v2", published: true, updatedAt: "2026-09-01" }),
      binding({ id: "new", slot: "intent-to-work", term: T27W, formId: "f", versionId: "v2", latest: "v2", published: true, updatedAt: "2026-10-01" }),
    ]);
    const page = await loadTermFormPage("intent-to-work", "t26f", new Date("2026-10-15"));
    expect(page!.row).toMatchObject({ state: "closed", collecting: false });
    const next = await loadTermFormPage("intent-to-work", "t27w", new Date("2026-10-15"));
    expect(next!.row).toMatchObject({ state: "open", collecting: true });
  });

  it("the newest binding on the form's latest version is the one collecting", async () => {
    setup([
      binding({ id: "a", slot: "intent-to-work", term: T26F, updatedAt: "2026-09-01", published: true }),
      binding({ id: "b", slot: "intent-to-work", term: T27W, updatedAt: "2026-10-01", published: true }),
    ]);
    const rows = await loadTermFormsOverview(new Date("2026-12-04"));
    expect(row(rows, "intent-to-work")).toMatchObject({ term: { code: "27W" }, collecting: true });
  });

  it("stays open and collecting after its form is edited past the bound version", async () => {
    setup([
      binding({ id: "b27w", slot: "project-bids", term: T27W, formId: "main27w", versionId: "v1", latest: "v5", published: true, closesAt: new Date("2026-12-13"), updatedAt: "2026-12-03" }),
      binding({ id: "b26f", slot: "project-bids", term: T26F, formId: "main26f", versionId: "w1", latest: "w1", updatedAt: "2026-08-21" }),
    ]);
    const now = new Date("2026-12-08");
    const page = await loadTermFormPage("project-bids", "t27w", now);
    expect(page!.row).toMatchObject({ state: "open", collecting: true });
    expect((await listOpenSlotForms(now)).map((f) => f.slot)).toContain("project-bids");
  });

  it("the newest term collects even after an older term's link is edited", async () => {
    setup([
      binding({ id: "old", slot: "level-up", term: T26F, formId: "f", versionId: "v2", latest: "v3", published: true, updatedAt: "2026-12-15" }),
      binding({ id: "new", slot: "level-up", term: T27W, formId: "f", versionId: "v3", latest: "v3", published: true, updatedAt: "2026-11-20" }),
    ]);
    const now = new Date("2026-12-15T12:00:00Z");
    const past = await loadTermFormPage("level-up", "t26f", now);
    expect(past!.row).toMatchObject({ collecting: false, state: "closed" });
    const next = await loadTermFormPage("level-up", "t27w", now);
    expect(next!.row).toMatchObject({ collecting: true, state: "open" });
    const defaulted = await loadTermFormPage("level-up", null, now);
    expect(defaulted!.row.term).toMatchObject({ code: "27W" });
  });

  it("carries the per-term dates from the binding", async () => {
    setup([
      binding({ id: "b", slot: "project-bids", term: T27W, openedAt: new Date("2026-12-02"), closedAt: new Date("2026-12-13"), closesAt: new Date("2026-12-13") }),
    ]);
    const r = row(await loadTermFormsOverview(new Date("2026-12-14")), "project-bids");
    expect(r.binding).toMatchObject({
      openedAt: "2026-12-02T00:00:00.000Z",
      closedAt: "2026-12-13T00:00:00.000Z",
      closesAt: "2026-12-13T00:00:00.000Z",
    });
  });
});

describe("expected roster", () => {
  it("is active lab members who aren't staff", async () => {
    db.user.findMany.mockResolvedValue([{ id: "ada" }]);
    expect(await loadExpectedRoster()).toEqual(["ada"]);
    expect(db.user.findMany).toHaveBeenCalledWith({
      where: {
        daliMember: { isNot: null },
        membershipStatus: "Active",
        OR: [{ adminMembership: { is: null } }, { adminMembership: { isStaff: false } }],
      },
      select: { id: true },
    });
  });

  it("counts missing as the roster minus submitters for one cycle", async () => {
    setup([binding({ id: "b", slot: "project-bids", term: T27W, published: true })], {
      roster: ["ada", "grace", "alan"],
      subs: [{ userId: "ada", reviewedAt: null }],
    });
    const r = row(await loadTermFormsOverview(new Date("2026-12-04")), "project-bids");
    expect(r.counts).toMatchObject({ responded: 1, expected: 3, missing: 2, missingUserIds: ["grace", "alan"] });
    expect(db.formSubmission.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { staffingCycleId: "cyc-t27w", slot: "project-bids" } }),
    );
  });

  it("reads the snapshot for a closed term, not today's roster", async () => {
    setup([binding({ id: "b", slot: "project-bids", term: T27W, closedAt: new Date("2026-12-13"), expected: ["ada", "grace"] })], {
      roster: ["ada", "grace", "newcomer"],
      subs: [{ userId: "ada", reviewedAt: null }],
    });
    const r = row(await loadTermFormsOverview(new Date("2026-12-14")), "project-bids");
    expect(r.counts).toMatchObject({ responded: 1, expected: 2, missing: 1, missingUserIds: ["grace"] });
    expect(db.user.findMany).not.toHaveBeenCalled();
  });

  it("shows responses only for a term closed before snapshots existed", async () => {
    setup([binding({ id: "b", slot: "project-bids", term: T27W })], { subs: [{ userId: "ada", reviewedAt: null }] });
    const r = row(await loadTermFormsOverview(new Date("2026-12-14")), "project-bids");
    expect(r.counts).toMatchObject({ responded: 1, expected: null, missing: null, missingUserIds: [] });
  });

  it("has no expected roster for level up", async () => {
    setup([binding({ id: "b", slot: "level-up", term: T27W, published: true })], { subs: [] });
    const r = row(await loadTermFormsOverview(new Date("2026-12-04")), "level-up");
    expect(r.counts).toMatchObject({ expected: null, missing: null });
    expect(db.user.findMany).not.toHaveBeenCalled();
  });
});

describe("project bids against intent", () => {
  const bidSubs = (bound: string[], other: string[]) =>
    db.formSubmission.findMany.mockImplementation(async ({ where }: any) => {
      if (where.OR) {
        const otherClause = where.OR.find((c: any) => c.formId);
        return [...bound, ...(otherClause ? other : [])].map((userId) => ({ userId }));
      }
      return bound.map((userId) => ({ userId, reviewedAt: null }));
    });

  it("expects the roster plus anyone who said yes or unsure, and counts bids on other bid forms", async () => {
    setup([binding({ id: "b", slot: "project-bids", term: T27W, published: true, others: ["engs"] })], {
      roster: ["ada", "grace"],
      intents: [
        { userId: "ada", status: "Returning" },
        { userId: "core-kim", status: "Returning" },
        { userId: "lin", status: "Unsure" },
        { userId: "off-ola", status: "Off" },
        { userId: "eng-eve", status: "Returning" },
      ],
    });
    bidSubs(["grace"], ["eng-eve"]);
    const r = row(await loadTermFormsOverview(new Date("2026-12-04")), "project-bids");
    expect(r.counts?.responded).toBe(1);
    expect(r.counts?.expected).toBe(5);
    expect([...r.counts!.missingUserIds].sort()).toEqual(["ada", "core-kim", "lin"]);
    expect(db.intentToWork.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { termId: "t27w" } }));
  });

  it("only counts other-form responses that no term claimed, and asks for none without other forms", async () => {
    setup([binding({ id: "b", slot: "project-bids", term: T27W, published: true, others: ["engs"] })], { roster: ["ada"] });
    bidSubs([], []);
    await loadTermFormsOverview(new Date("2026-12-04"));
    expect(db.formSubmission.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          userId: { not: null },
          OR: [{ staffingCycleId: "cyc-t27w", slot: "project-bids" }, { formId: { in: ["engs"] }, staffingCycleId: null }],
        },
      }),
    );

    vi.clearAllMocks();
    setup([binding({ id: "b", slot: "project-bids", term: T27W, published: true })], { roster: ["ada"] });
    bidSubs([], []);
    await loadTermFormsOverview(new Date("2026-12-04"));
    expect(db.formSubmission.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { userId: { not: null }, OR: [{ staffingCycleId: "cyc-t27w", slot: "project-bids" }] } }),
    );
  });

  it("uses intent alone for a term closed before roster snapshots existed", async () => {
    setup([binding({ id: "b", slot: "project-bids", term: T27W })], {
      intents: [{ userId: "ada", status: "Returning" }, { userId: "grace", status: "Returning" }],
    });
    bidSubs(["ada"], []);
    const r = row(await loadTermFormsOverview(new Date("2026-12-14")), "project-bids");
    expect(r.counts).toMatchObject({ expected: 2, missing: 1, missingUserIds: ["grace"] });
  });

  it("the latest intent wins when a term was asked about in more than one cycle", async () => {
    setup([binding({ id: "b", slot: "project-bids", term: T27W, published: true })], {
      intents: [{ userId: "ada", status: "Returning" }, { userId: "ada", status: "Off" }],
    });
    bidSubs([], []);
    const r = row(await loadTermFormsOverview(new Date("2026-12-04")), "project-bids");
    expect(r.counts).toMatchObject({ expected: 0, missingUserIds: [] });
    expect(db.intentToWork.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ orderBy: [{ updatedAt: "asc" }, { id: "asc" }] }),
    );
  });

  it("the reminder roster treats other-form bidders as responded", async () => {
    setup([binding({ id: "b", slot: "project-bids", term: T27W, formId: "main", published: true, others: ["engs"] })], {
      roster: ["ada"],
      intents: [{ userId: "eng-eve", status: "Returning" }],
    });
    bidSubs([], ["eng-eve"]);
    const roster = await resolveFormRoster("main");
    expect(roster).toMatchObject({ slot: "project-bids", userIds: ["ada", "eng-eve"] });
    expect([...roster!.respondedIds]).toEqual(["eng-eve"]);
  });
});

describe("level up decided", () => {
  const answers = (domain: string, level: string) => ({ d: domain, l: level });
  it("counts promoted or dismissed as decided, and leaves unmapped targets out of pending", async () => {
    setup([binding({ id: "b", slot: "level-up", term: T27W, published: true, mapping: MAPPING })], {
      subs: [
        { userId: "ada", reviewedAt: null, answers: answers("dom-ios", "P2") },
        { userId: "grace", reviewedAt: new Date("2026-12-01"), answers: answers("dom-ios", "P2") },
        { userId: "alan", reviewedAt: null, answers: answers("dom-ios", "P2") },
        { userId: "linus", reviewedAt: null, answers: answers("nowhere", "P2") },
      ],
    });
    db.domain.findMany.mockImplementation(async ({ where }: any) =>
      where.id ? [{ id: "dom-ios", displayName: "iOS" }] : [],
    );
    db.domainEligibility.findMany.mockResolvedValue([{ userId: "alan", domainId: "dom-ios", level: "P3" }]);

    const r = row(await loadTermFormsOverview(new Date("2026-12-04")), "level-up");
    expect(r.counts).toMatchObject({ responded: 4, levelUp: { decided: 2, pending: 1, unmapped: 1 } });
  });

  it("treats every request as unmapped until the target columns are mapped", async () => {
    setup([binding({ id: "b", slot: "level-up", term: T27W, published: true })], {
      subs: [{ userId: "ada", reviewedAt: null, answers: {} }],
    });
    const r = row(await loadTermFormsOverview(new Date("2026-12-04")), "level-up");
    expect(r.counts?.levelUp).toEqual({ decided: 0, pending: 0, unmapped: 1 });
  });
});

describe("term picker and form page", () => {
  it("lists collected terms newest first with counts, and one upcoming term when it has no binding", async () => {
    setup([
      binding({ id: "a", slot: "project-bids", term: T26F, closedAt: new Date("2026-06-01"), updatedAt: "2026-06-01" }),
      binding({ id: "b", slot: "project-bids", term: T27W, published: true, updatedAt: "2026-11-01" }),
    ], { next: T27S as never, roster: [] });
    const page = await loadTermFormPage("project-bids", null, new Date("2026-12-04"));
    expect(page!.picker.collected.map((c) => c.term.code)).toEqual(["27W", "26F"]);
    expect(page!.picker.upcoming).toEqual(T27S);
    expect(page!.row.term?.code).toBe("27W");
  });

  it("offers no upcoming term once it already has a binding", async () => {
    setup([binding({ id: "b", slot: "project-bids", term: T27W, published: true })], { next: T27W });
    const page = await loadTermFormPage("project-bids", null, new Date("2026-12-04"));
    expect(page!.picker.upcoming).toBeNull();
  });

  it("picking a term with no cycle shows not-open and creates nothing", async () => {
    setup([binding({ id: "b", slot: "project-bids", term: T27W, published: true })]);
    const page = await loadTermFormPage("project-bids", "t27s", new Date("2026-12-04"));
    expect(page!.row).toMatchObject({ term: { code: "27S" }, state: "not-open", binding: null, counts: null });
    expect(db.staffingCycleFormBinding.create).not.toHaveBeenCalled();
    expect(db.staffingCycle.findUnique).not.toHaveBeenCalled();
  });

  it("is too late for a term that's over, or once a later term has the form", async () => {
    setup([]);
    expect((await loadTermFormPage("project-bids", "t26f", new Date("2026-12-04")))!.row.tooLate).toBe(true);
    expect((await loadTermFormPage("project-bids", "t27w", new Date("2026-12-04")))!.row.tooLate).toBe(false);
    setup([binding({ id: "b1", slot: "project-bids", term: T27S })]);
    expect((await loadTermFormPage("project-bids", "t27w", new Date("2026-12-04")))!.row.tooLate).toBe(true);
  });

  it("is null for an unknown term id", async () => {
    setup([]);
    expect(await loadTermFormPage("project-bids", "nope")).toBeNull();
  });
});

describe("what members can open", () => {
  it("lists only open forms on each slot's row term, the same rows Core sees", async () => {
    setup([
      binding({ id: "b1", slot: "project-bids", term: T27W, published: true, closesAt: new Date("2026-12-13") }),
      binding({ id: "b2", slot: "level-up", term: T27W, closedAt: new Date("2026-11-25") }),
      binding({ id: "b3", slot: "intent-to-work", term: T26F, published: true, closesAt: new Date("2026-12-10") }),
    ]);
    const open = await listOpenSlotForms(new Date("2026-12-04"));
    expect(open.map((f) => f.slot)).toEqual(["intent-to-work", "project-bids"]);
    expect(open[1]).toMatchObject({ publicToken: "tok", closesAt: "2026-12-13T00:00:00.000Z", cycleId: "cyc-t27w" });
  });

  it("skips an unpublished form and one without a link", async () => {
    setup([
      binding({ id: "b1", slot: "project-bids", term: T27W, published: false }),
      binding({ id: "b2", slot: "level-up", term: T27W, published: true, token: null }),
    ]);
    expect(await listOpenSlotForms(new Date("2026-12-04"))).toEqual([]);
  });
});

describe("resolveFormRoster from only a form id", () => {
  it("resolves the collecting binding's cycle roster and who responded", async () => {
    setup([binding({ id: "b", slot: "project-bids", term: T27W, formId: "f1", published: true })], {
      roster: ["ada", "grace"],
      subs: [{ userId: "ada" }],
    });
    const out = await resolveFormRoster("f1");
    expect(out).toMatchObject({ slot: "project-bids", cycleId: "cyc-t27w", userIds: ["ada", "grace"] });
    expect([...out!.respondedIds]).toEqual(["ada"]);
  });

  it("is null for level up forms and for forms with no staffing binding", async () => {
    setup([binding({ id: "b", slot: "level-up", term: T27W, formId: "f1", published: true })]);
    expect(await resolveFormRoster("f1")).toBeNull();
    expect(await resolveFormRoster("other")).toBeNull();
  });
});
