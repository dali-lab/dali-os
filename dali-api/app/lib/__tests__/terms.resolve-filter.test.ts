import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/reference-cache.server", () => ({ cachedTerms: vi.fn() }));
vi.mock("~/lib/roles", () => ({ currentTerm: vi.fn() }));

import { cachedTerms } from "~/lib/reference-cache.server";
import { currentTerm } from "~/lib/roles";
import { resolveTermFilter } from "~/lib/terms";

const term = (code: string, sortKey: number, start: string) => ({
  id: `t-${code}`,
  code,
  sortKey,
  startDate: new Date(start),
  endDate: new Date(start),
});
const t27W = term("27W", 271, "2027-01-05T00:00:00Z");
const t26F = term("26F", 264, "2026-09-14T00:00:00Z");
const t26X = term("26X", 263, "2026-06-25T00:00:00Z");

const req = (q = "") => new Request(`http://x/page${q}`);

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(cachedTerms).mockResolvedValue([t27W, t26F, t26X] as never);
  vi.mocked(currentTerm).mockResolvedValue(t27W as never);
});

describe("resolveTermFilter default: started", () => {
  it("picks the term that just ended during a break, not the upcoming current term", async () => {
    const r = await resolveTermFilter(req(), { default: "started", now: new Date("2026-12-07T00:00:00Z") });
    expect(r).toMatchObject({ termId: "t-26F", selected: "t-26F", termIds: ["t-26F"] });
  });

  it("picks the running term once it has started", async () => {
    const r = await resolveTermFilter(req(), { default: "started", now: new Date("2027-01-10T00:00:00Z") });
    expect(r.termId).toBe("t-27W");
  });

  it("keeps the ended term on the evening before the next term starts in lab time", async () => {
    const r = await resolveTermFilter(req(), { default: "started", now: new Date("2027-01-05T01:00:00Z") });
    expect(r.termId).toBe("t-26F");
  });

  it("switches to the new term at the start of its first day in lab time", async () => {
    const r = await resolveTermFilter(req(), { default: "started", now: new Date("2027-01-05T05:00:00Z") });
    expect(r.termId).toBe("t-27W");
  });

  it("falls back to the current term when no term has started yet", async () => {
    const r = await resolveTermFilter(req(), { default: "started", now: new Date("2020-01-01T00:00:00Z") });
    expect(r.termId).toBe("t-27W");
  });

  it("still honors an explicit term param", async () => {
    const r = await resolveTermFilter(req("?term=t-26X"), { default: "started", now: new Date("2026-12-07T00:00:00Z") });
    expect(r.termId).toBe("t-26X");
  });

  it("leaves the plain default on the current term", async () => {
    const r = await resolveTermFilter(req());
    expect(r.termId).toBe("t-27W");
  });
});
