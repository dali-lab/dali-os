import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("../console.server", () => ({ getAgreementsOverview: vi.fn() }));

import { prisma } from "~/lib/db.server";
import { getAgreementsOverview } from "../console.server";
import { loadAgreementsNeedsCore } from "../needs-core.server";

const db = prisma as unknown as Record<string, Record<string, ReturnType<typeof vi.fn>>>;
const overview = vi.mocked(getAgreementsOverview);

const T27W = { id: "t27w", code: "27W", startDate: new Date("2027-01-04") };

function agreement(over: Record<string, unknown> = {}) {
  return {
    id: "a1",
    name: "Member agreement",
    cadence: "PerTerm",
    publishedCount: 1,
    needsActivation: false,
    bindings: [] as unknown[],
    ...over,
  };
}
const binding = (over: Record<string, unknown> = {}) => ({
  bindingId: "b1",
  termId: "t27w",
  signedCount: 10,
  total: 10,
  ...over,
});
const serve = (agreements: unknown[]) => overview.mockResolvedValue({ agreements } as never);

beforeEach(() => {
  vi.resetAllMocks();
  db.term.findMany.mockResolvedValue([T27W]);
});

describe("agreements Needs Core", () => {
  it("looks at terms that start within two weeks or are running", async () => {
    serve([]);
    const now = new Date("2026-12-28T12:00:00Z");
    await loadAgreementsNeedsCore(now);
    expect(db.term.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { startDate: { lte: new Date("2027-01-11T12:00:00Z") }, endDate: { gte: now } },
      }),
    );
    expect(overview).toHaveBeenCalledWith({ termId: "t27w" });
  });

  it("flags a per-term agreement with no binding for the term, naming it and the term", async () => {
    serve([agreement(), agreement({ id: "a2", name: "Mentor agreement" })]);
    const out = await loadAgreementsNeedsCore(new Date("2026-12-28"));
    expect(out.count).toBe(2);
    expect(out.items.map((i) => i.text)).toEqual([
      "Member agreement isn't set up for 27W",
      "Mentor agreement isn't set up for 27W",
    ]);
    expect(out.items[0]).toMatchObject({ kind: "not-set-up", documentId: "a1", term: { code: "27W" } });
  });

  it("flags one that needs activation even with another term's binding", async () => {
    serve([agreement({ needsActivation: true, bindings: [binding({ termId: "t26f" })] })]);
    expect((await loadAgreementsNeedsCore(new Date("2026-12-28"))).count).toBe(1);
  });

  it("doesn't flag one that is set up, or a document with nothing published to send", async () => {
    serve([agreement({ bindings: [binding()] }), agreement({ id: "a2", publishedCount: 0 })]);
    expect((await loadAgreementsNeedsCore(new Date("2026-12-28"))).count).toBe(0);
  });

  it("ignores Once and PerCycle documents entirely", async () => {
    serve([
      agreement({ id: "a1", cadence: "Once" }),
      agreement({ id: "a2", cadence: "PerCycle", bindings: [binding({ signedCount: 0, total: 5 })] }),
    ]);
    expect((await loadAgreementsNeedsCore(new Date("2027-02-01"))).count).toBe(0);
  });

  it("flags unsigned signers two weeks after the term starts, not before", async () => {
    serve([agreement({ bindings: [binding({ signedCount: 7, total: 10 })] })]);
    const early = await loadAgreementsNeedsCore(new Date("2027-01-17T12:00:00Z"));
    expect(early.count).toBe(0);
    const late = await loadAgreementsNeedsCore(new Date("2027-01-18T12:00:00Z"));
    expect(late.items).toEqual([
      expect.objectContaining({ kind: "unsigned", text: "Member agreement has 3 unsigned for 27W" }),
    ]);
  });

  it("ignores a fully signed binding and an audience that can't be counted", async () => {
    serve([
      agreement({ bindings: [binding()] }),
      agreement({ id: "a2", bindings: [binding({ total: null, signedCount: 4 })] }),
    ]);
    expect((await loadAgreementsNeedsCore(new Date("2027-02-01"))).count).toBe(0);
  });
});
