import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/hiring/lib/cycle-update.server", () => ({ updateCycle: vi.fn() }));

import { prisma } from "~/lib/db.server";
import { updateCycle } from "~/hiring/lib/cycle-update.server";
import { reflowStartTermsForTermChange, setCycleStartTerms } from "~/hiring/lib/start-terms.server";

const db = prisma as any;
const by = { actorId: "u1", request: new Request("http://x") };

beforeEach(() => {
  vi.clearAllMocks();
  db.term = {
    findMany: vi.fn().mockResolvedValue([
      { id: "t-26s", code: "26S", sortKey: 20262 },
      { id: "t-26f", code: "26F", sortKey: 20264 },
    ]),
  };
  db.application = { updateMany: vi.fn().mockResolvedValue({ count: 0 }) };
});

describe("setCycleStartTerms", () => {
  it("stores the floored set through the cycle owner as the actor", async () => {
    db.applicationCycle = { findUnique: vi.fn().mockResolvedValue({ term: { sortKey: 20264 } }) };
    expect(await setCycleStartTerms("c1", ["t-26s", "t-26f"], by)).toEqual(["t-26f"]);
    expect(updateCycle).toHaveBeenCalledWith({ cycleId: "c1", data: { startTermIds: ["t-26f"] }, ...by });
  });

  it("writes nothing for a missing cycle", async () => {
    db.applicationCycle = { findUnique: vi.fn().mockResolvedValue(null) };
    expect(await setCycleStartTerms("c1", ["t-26f"], by)).toEqual([]);
    expect(updateCycle).not.toHaveBeenCalled();
  });
});

describe("reflowStartTermsForTermChange", () => {
  it("drops options below the new floor through the cycle owner", async () => {
    db.applicationCycle = {
      findUnique: vi.fn().mockResolvedValue({ startTermIds: ["t-26s", "t-26f"], term: { sortKey: 20264 } }),
    };
    expect(await reflowStartTermsForTermChange("c1", by)).toEqual({ droppedOptions: 1, clearedPicks: 0 });
    expect(updateCycle).toHaveBeenCalledWith({ cycleId: "c1", data: { startTermIds: ["t-26f"] }, ...by });
  });

  it("writes nothing when every option survives", async () => {
    db.applicationCycle = {
      findUnique: vi.fn().mockResolvedValue({ startTermIds: ["t-26f"], term: { sortKey: 20262 } }),
    };
    await reflowStartTermsForTermChange("c1", by);
    expect(updateCycle).not.toHaveBeenCalled();
  });
});
