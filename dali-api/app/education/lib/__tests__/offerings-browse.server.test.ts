import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/terms", () => ({ resolveTermFilter: vi.fn(), termWindows: vi.fn() }));
vi.mock("~/education/lib/offerings.server", () => ({
  listCatalog: vi.fn(),
  registrationOpen: vi.fn((o: { open: boolean }) => o.open),
}));

import { resolveTermFilter, termWindows } from "~/lib/terms";
import { listCatalog } from "~/education/lib/offerings.server";
import { browseOfferings } from "~/education/lib/offerings-browse.server";

const fall = { id: "t-26F", code: "26F", startDate: new Date("2026-09-01"), endDate: new Date("2026-11-30") };
const spring = { id: "t-26S", code: "26S", startDate: new Date("2026-03-25"), endDate: new Date("2026-06-10") };
const terms = [
  { id: "t-26F", code: "26F", isCurrent: true },
  { id: "t-26S", code: "26S", isCurrent: false },
];

const termOf = (d: string | null) =>
  d ? ([fall, spring].find((w) => w.startDate <= new Date(d) && new Date(d) <= w.endDate)?.code ?? null) : null;

const row = (id: string, startsAt: string | null, over: Record<string, unknown> = {}) => ({
  id,
  termCode: termOf(startsAt),
  title: id,
  type: "Workshop",
  coverSrc: null,
  startsAt: startsAt ? new Date(startsAt) : null,
  endsAt: null,
  sessionCount: 1,
  locations: [],
  open: false,
  myStatus: null,
  instructors: [] as { userId: string }[],
  ...over,
});

const req = new Request("http://x/education/offerings");

function scope(termIds: string[] | null, selected = termIds?.[0] ?? "all", isUpcoming = false) {
  vi.mocked(resolveTermFilter).mockResolvedValue({
    terms,
    selected,
    termId: termIds?.[0] ?? null,
    termIds,
    isAll: termIds === null,
    isUpcoming,
  });
}

beforeEach(() => {
  vi.mocked(termWindows).mockResolvedValue([fall, spring]);
  vi.mocked(listCatalog).mockResolvedValue([
    row("fall-closed", "2026-09-10"),
    row("fall-open", "2026-10-01", { open: true }),
    row("spring", "2026-04-20"),
    row("undated", null),
  ] as never);
});

describe("browseOfferings", () => {
  it("loads archived offerings and lists the selected term only, open sign-ups first", async () => {
    scope(["t-26F"]);
    const out = await browseOfferings(req, { userId: "u1", isCore: false });
    expect(listCatalog).toHaveBeenCalledWith("u1", { includeArchived: true });
    expect(out.offerings.map((o) => o.id)).toEqual(["fall-open", "fall-closed"]);
    expect(out.defaultTerm).toBe("upcoming");
  });

  it("defaults to current and upcoming", async () => {
    scope(["t-26F"], "upcoming", true);
    await browseOfferings(req, { userId: "u1", isCore: false });
    expect(resolveTermFilter).toHaveBeenCalledWith(req, { default: "upcoming" });
  });

  it("shows the current term, later offerings past any seeded term, and undated ones for Current & upcoming", async () => {
    scope(["t-26F"], "upcoming", true);
    vi.mocked(listCatalog).mockResolvedValue([
      row("spring", "2026-04-20"),
      row("fall", "2026-10-01"),
      row("next-year", "2027-06-02", { open: true }),
      row("undated", null),
    ] as never);
    const out = await browseOfferings(req, { userId: "u1", isCore: false });
    expect(out.offerings.map((o) => o.id)).toEqual(["next-year", "fall", "undated"]);
  });

  it("shows a past term's offerings", async () => {
    scope(["t-26S"]);
    const out = await browseOfferings(req, { userId: "u1", isCore: false });
    expect(out.offerings.map((o) => o.id)).toEqual(["spring"]);
  });

  it("lists an offering starting in the break before a term under that term, as its tag says", async () => {
    vi.mocked(listCatalog).mockResolvedValue([
      row("early", "2026-08-25", { termCode: "26F" }),
      row("spring", "2026-04-20"),
    ] as never);
    scope(["t-26F"]);
    const out = await browseOfferings(req, { userId: "u1", isCore: false });
    expect(out.offerings.map((o) => [o.id, o.termCode])).toEqual([["early", "26F"]]);
    scope(["t-26F"], "upcoming", true);
    const upcoming = await browseOfferings(req, { userId: "u1", isCore: false });
    expect(upcoming.offerings.map((o) => o.id)).toEqual(["early"]);
  });

  it("lists everything, undated last, for All terms", async () => {
    scope(null, "all");
    const out = await browseOfferings(req, { userId: "u1", isCore: false });
    expect(out.offerings.map((o) => o.id)).toEqual(["fall-open", "spring", "fall-closed", "undated"]);
  });

  it("lets Core manage everything and an instructor only their own", async () => {
    scope(null, "all");
    vi.mocked(listCatalog).mockResolvedValue([
      row("mine", "2026-09-10", { instructors: [{ userId: "u1" }] }),
      row("theirs", "2026-09-11"),
    ] as never);
    const core = await browseOfferings(req, { userId: "c1", isCore: true });
    expect(core.offerings.every((o) => o.canManage)).toBe(true);
    const instructor = await browseOfferings(req, { userId: "u1", isCore: false });
    expect(instructor.offerings.map((o) => [o.id, o.canManage])).toEqual([
      ["mine", true],
      ["theirs", false],
    ]);
    const external = await browseOfferings(req, { userId: "u1", isCore: false, onlyManaged: true });
    expect(external.offerings.map((o) => o.id)).toEqual(["mine"]);
  });

  it("marks signed up for submitted, approved and waitlisted only", async () => {
    scope(null, "all");
    vi.mocked(listCatalog).mockResolvedValue(
      ["Submitted", "Approved", "Waitlisted", "Rejected", "Withdrawn"].map((s, i) =>
        row(s, `2026-09-1${i}`, { myStatus: s }),
      ) as never,
    );
    const out = await browseOfferings(req, { userId: "u1", isCore: false });
    expect(Object.fromEntries(out.offerings.map((o) => [o.id, o.signedUp]))).toEqual({
      Submitted: true,
      Approved: true,
      Waitlisted: true,
      Rejected: false,
      Withdrawn: false,
    });
  });

  it("passes the viewer's status through and when a published course opens, if it hasn't yet", async () => {
    scope(null, "all");
    const later = new Date(Date.now() + 7 * 86_400_000);
    const earlier = new Date(Date.now() - 86_400_000);
    vi.mocked(listCatalog).mockResolvedValue([
      row("soon", "2026-09-10", { status: "Published", registrationOpensAt: later, myStatus: "Submitted" }),
      row("opened", "2026-09-11", { status: "Published", registrationOpensAt: earlier }),
      row("archived", "2026-09-12", { status: "Archived", registrationOpensAt: later }),
    ] as never);
    const out = await browseOfferings(req, { userId: "u1", isCore: false });
    const byId = Object.fromEntries(out.offerings.map((o) => [o.id, o]));
    expect(byId.soon.myStatus).toBe("Submitted");
    expect(byId.soon.opensAt).toEqual(later);
    expect(byId.opened.opensAt).toBeNull();
    expect(byId.archived.opensAt).toBeNull();
  });
});
