import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/roles", () => ({ nextTerm: vi.fn() }));

import { prisma } from "~/lib/db.server";
import { loadTermFormsNeedsCore } from "~/projects/lib/term-forms-needs-core.server";

const db = prisma as unknown as Record<string, Record<string, ReturnType<typeof vi.fn>>>;

const T26F = { id: "t26f", code: "26F", sortKey: 20264, startDate: new Date("2026-09-14"), endDate: new Date("2026-11-25") };
const T27W = { id: "t27w", code: "27W", sortKey: 20271, startDate: new Date("2027-01-04"), endDate: new Date("2027-03-12") };
const NOW = new Date("2026-12-04T12:00:00Z");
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
  published?: boolean;
  closesAt?: Date | null;
  closedAt?: Date | null;
  expected?: string[];
  mapping?: unknown;
  updatedAt?: string;
}) {
  return {
    id: o.id,
    slot: o.slot,
    staffingCycleId: `cyc-${o.id}`,
    formId: `form-${o.id}`,
    formVersionId: "v2",
    updatedAt: new Date(o.updatedAt ?? "2026-10-01"),
    openedAt: null,
    closedAt: o.closedAt ?? null,
    expectedUserIds: o.expected ?? [],
    otherBidFormIds: [],
    columnMapping: o.mapping ?? null,
    staffingCycle: { term: o.term },
    form: {
      name: o.slot,
      published: o.published ?? false,
      publicToken: "tok",
      opensAt: null,
      closesAt: o.closesAt ?? null,
      versions: [{ id: "v2" }],
    },
  };
}

const subsFor = (map: Record<string, unknown[]>) =>
  db.formSubmission.findMany.mockImplementation(async ({ where }: any) => {
    const cycle = where.staffingCycleId ?? where.OR[0].staffingCycleId;
    return map[typeof cycle === "string" ? cycle : cycle.in[0]] ?? [];
  });

beforeEach(() => {
  vi.resetAllMocks();
  db.domainEligibility.findMany.mockResolvedValue([]);
  db.intentToWork.findMany.mockResolvedValue([]);
  db.domain.findMany.mockImplementation(async ({ where }: any) => (where.id ? [{ id: "dom", displayName: "iOS" }] : []));
  db.user.findMany.mockResolvedValue([{ id: "ada" }, { id: "grace" }, { id: "alan" }]);
});

describe("term forms Needs Core", () => {
  it("is empty when nothing needs Core", async () => {
    db.staffingCycleFormBinding.findMany.mockResolvedValue([]);
    expect(await loadTermFormsNeedsCore(NOW)).toEqual({ count: 0, items: [] });
  });

  it("counts level up requests with a resolved target that aren't decided, naming the term", async () => {
    db.staffingCycleFormBinding.findMany.mockResolvedValue([
      binding({ id: "lu", slot: "level-up", term: T27W, mapping: MAPPING }),
    ]);
    subsFor({
      "cyc-lu": [
        { userId: "ada", reviewedAt: null, answers: { d: "dom", l: "P2" } },
        { userId: "grace", reviewedAt: new Date(), answers: { d: "dom", l: "P2" } },
        { userId: "linus", reviewedAt: null, answers: { d: "missing", l: "P2" } },
        { userId: "alan", reviewedAt: null, answers: { d: "dom", l: "P3" } },
      ],
    });
    db.domainEligibility.findMany.mockResolvedValue([{ userId: "alan", domainId: "dom", level: "P3" }]);

    const out = await loadTermFormsNeedsCore(NOW);
    expect(out.count).toBe(1);
    expect(out.items[0]).toMatchObject({
      kind: "level-up-undecided",
      slot: "level-up",
      term: { code: "27W" },
      count: 1,
      text: "1 level-up request for 27W to decide",
      href: "/core/term-forms/level-up?term=t27w",
    });
  });

  it("leaves unmapped level up forms out so the badge can't stay lit", async () => {
    db.staffingCycleFormBinding.findMany.mockResolvedValue([binding({ id: "lu", slot: "level-up", term: T27W })]);
    subsFor({ "cyc-lu": [{ userId: "ada", reviewedAt: null, answers: {} }] });
    expect((await loadTermFormsNeedsCore(NOW)).count).toBe(0);
  });

  it("flags an open form closing within 3 days with members missing", async () => {
    db.staffingCycleFormBinding.findMany.mockResolvedValue([
      binding({ id: "bids", slot: "project-bids", term: T27W, published: true, closesAt: new Date("2026-12-06T12:00:00Z") }),
    ]);
    subsFor({ "cyc-bids": [{ userId: "ada" }] });
    const out = await loadTermFormsNeedsCore(NOW);
    expect(out.items).toEqual([
      expect.objectContaining({
        kind: "closing-soon",
        term: { id: "t27w", code: "27W" },
        text: "Project Bids for 27W closes soon with 2 members missing",
      }),
    ]);
  });

  it("ignores an open form closing later, with no close date, or with everyone responded", async () => {
    for (const closesAt of [new Date("2026-12-20T00:00:00Z"), null]) {
      db.staffingCycleFormBinding.findMany.mockResolvedValue([
        binding({ id: "bids", slot: "project-bids", term: T27W, published: true, closesAt }),
      ]);
      subsFor({ "cyc-bids": [] });
      expect((await loadTermFormsNeedsCore(NOW)).count).toBe(0);
    }
    db.staffingCycleFormBinding.findMany.mockResolvedValue([
      binding({ id: "bids", slot: "project-bids", term: T27W, published: true, closesAt: new Date("2026-12-05T00:00:00Z") }),
    ]);
    subsFor({ "cyc-bids": [{ userId: "ada" }, { userId: "grace" }, { userId: "alan" }] });
    expect((await loadTermFormsNeedsCore(NOW)).count).toBe(0);
  });

  it("flags a closed form with members missing from its snapshot while its term hasn't ended", async () => {
    db.staffingCycleFormBinding.findMany.mockResolvedValue([
      binding({ id: "ti", slot: "intent-to-work", term: T27W, closedAt: new Date("2026-11-20"), expected: ["ada", "grace"] }),
    ]);
    subsFor({ "cyc-ti": [{ userId: "ada" }] });
    const out = await loadTermFormsNeedsCore(NOW);
    expect(out.items[0]).toMatchObject({ kind: "closed-missing", text: "Intent to Work for 27W closed with 1 member missing" });
    expect(db.user.findMany).not.toHaveBeenCalled();
  });

  it("drops a closed form once its term is over, and closed terms with no snapshot", async () => {
    db.staffingCycleFormBinding.findMany.mockResolvedValue([
      binding({ id: "old", slot: "intent-to-work", term: T26F, closedAt: new Date("2026-10-20"), expected: ["ada", "grace"] }),
    ]);
    subsFor({});
    expect((await loadTermFormsNeedsCore(NOW)).count).toBe(0);
    db.staffingCycleFormBinding.findMany.mockResolvedValue([binding({ id: "pre", slot: "intent-to-work", term: T27W })]);
    expect((await loadTermFormsNeedsCore(NOW)).count).toBe(0);
  });

  it("totals items across two terms, each naming its term", async () => {
    db.staffingCycleFormBinding.findMany.mockResolvedValue([
      binding({ id: "lu-old", slot: "level-up", term: T26F, mapping: MAPPING }),
      binding({ id: "lu-new", slot: "level-up", term: T27W, mapping: MAPPING, updatedAt: "2026-11-01" }),
    ]);
    const pending = [
      { userId: "ada", reviewedAt: null, answers: { d: "dom", l: "P2" } },
      { userId: "grace", reviewedAt: null, answers: { d: "dom", l: "P2" } },
    ];
    subsFor({ "cyc-lu-old": [pending[0]], "cyc-lu-new": pending });
    const out = await loadTermFormsNeedsCore(NOW);
    expect(out.count).toBe(3);
    expect(out.items.map((i) => i.text)).toEqual([
      "1 level-up request for 26F to decide",
      "2 level-up requests for 27W to decide",
    ]);
  });
});
