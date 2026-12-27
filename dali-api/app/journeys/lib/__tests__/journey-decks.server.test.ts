import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({ page: { findMany: vi.fn() } }));
const decks = vi.hoisted(() => ({ deckAccess: vi.fn(), readDeckModel: vi.fn() }));
const access = vi.hoisted(() => ({ getPageAccessBulk: vi.fn(), PAGE_ACCESS_SELECT: { id: true } }));
const render = vi.hoisted(() => ({ toRenderDeck: vi.fn() }));

vi.mock("~/lib/db.server", () => ({ prisma: db }));
vi.mock("~/lib/slide-decks.server", () => decks);
vi.mock("~/lib/pageAccess.server", () => access);
vi.mock("~/collab/read-deck.server", () => render);

import { copyDeck, copyJourneyDecks, DECK_RESULTS, searchDecks, withLiveDecks } from "../journey-decks.server";
import type { JourneyContent } from "../types";
import { mod } from "./fixtures";

const slide = (id: string, skipped = false) => ({ id, pos: 0, layoutId: "title", elements: [], ...(skipped ? { skipped: true } : {}) });
const opens = (title = "Onboarding deck") => ({ ok: true, page: { id: "deck-1", title, iconEmoji: null }, canEdit: false, canComment: false });

function journey(...modules: JourneyContent["modules"]): JourneyContent {
  return { title: "J", description: "", modules };
}

beforeEach(() => {
  vi.clearAllMocks();
  decks.readDeckModel.mockResolvedValue({ read: true });
  render.toRenderDeck.mockReturnValue({ themeId: "dali-dark", slides: [slide("s1"), slide("s2", true), slide("s3")] });
});

describe("copyDeck", () => {
  it("copies the deck's shown slides and theme as the viewer can see them", async () => {
    decks.deckAccess.mockResolvedValue(opens());
    expect(await copyDeck("me", "deck-1")).toEqual({
      ok: true,
      title: "Onboarding deck",
      copy: { themeId: "dali-dark", slides: [slide("s1"), slide("s3")] },
    });
    expect(decks.deckAccess).toHaveBeenCalledWith("me", "deck-1", undefined);
  });

  it("reports a deck the viewer can't open without reading it", async () => {
    decks.deckAccess.mockResolvedValue({ ok: false, status: 404, error: "Slide deck not found." });
    expect(await copyDeck("me", "deck-1")).toEqual({ ok: false, reason: "missing" });
    expect(decks.readDeckModel).not.toHaveBeenCalled();
  });

  it("reports a deck whose slides are all skipped as empty", async () => {
    decks.deckAccess.mockResolvedValue(opens());
    render.toRenderDeck.mockReturnValue({ themeId: "dali-dark", slides: [slide("s1", true)] });
    expect(await copyDeck("me", "deck-1")).toEqual({ ok: false, reason: "empty" });
  });
});

describe("copyJourneyDecks", () => {
  it("copies each linked deck and takes its current title, leaving other modules alone", async () => {
    decks.deckAccess.mockResolvedValue(opens("Renamed in Drive"));
    const plain = mod("a");
    const linked = mod("b", [], { deck: { pageId: "deck-1", title: "Old title" } });
    const out = await copyJourneyDecks("me", journey(plain, linked));
    expect(out.issues).toEqual([]);
    expect(out.content.modules[0]).toBe(plain);
    expect(out.content.modules[1].deck).toEqual({
      pageId: "deck-1",
      title: "Renamed in Drive",
      copy: { themeId: "dali-dark", slides: [slide("s1"), slide("s3")] },
    });
  });

  it("lists every deck that can't be copied, by module", async () => {
    decks.deckAccess.mockImplementation(async (_u: string, id: string) =>
      id === "gone" ? { ok: false, status: 404, error: "x" } : opens(),
    );
    render.toRenderDeck.mockReturnValue({ themeId: "dali-dark", slides: [] });
    const out = await copyJourneyDecks(
      "me",
      journey(
        mod("a", [], { title: "Setup", deck: { pageId: "gone", title: "x" } }),
        mod("b", [], { title: "Git", deck: { pageId: "empty", title: "y" } }),
      ),
    );
    expect(out.issues).toEqual([
      "Setup: the Drive deck was deleted or you can't open it.",
      "Git: the Drive deck has no slides.",
    ]);
  });
});

describe("withLiveDecks", () => {
  it("shows editors each deck as it is now", async () => {
    decks.deckAccess.mockResolvedValue(opens());
    const out = await withLiveDecks("me", journey(mod("a", [], { deck: { pageId: "deck-1", title: "Deck" } })));
    expect(out.modules[0].deck?.copy?.slides.map((s) => s.id)).toEqual(["s1", "s3"]);
  });

  it("drops a stale copy when the deck can't be read now", async () => {
    decks.deckAccess.mockResolvedValue({ ok: false, status: 404, error: "x" });
    const stale = { themeId: "dali-dark", slides: [slide("old")] };
    const out = await withLiveDecks("me", journey(mod("a", [], { deck: { pageId: "deck-1", title: "Deck", copy: stale } })));
    expect(out.modules[0].deck).toEqual({ pageId: "deck-1", title: "Deck" });
  });
});

describe("searchDecks", () => {
  const row = (id: string, title = id) => ({ id, title, updatedAt: new Date("2026-12-01T00:00:00Z") });

  it("returns only decks the viewer can open, newest first, excluding archived decks and templates", async () => {
    db.page.findMany.mockResolvedValue([row("a", "Alpha"), row("b", "Beta"), row("c", "Gamma")]);
    access.getPageAccessBulk.mockResolvedValue(new Map([["a", { canView: true }], ["b", { canView: false }], ["c", { canView: true }]]));
    expect(await searchDecks("me", "  ")).toEqual([
      { id: "a", title: "Alpha", updatedAt: "2026-12-01T00:00:00.000Z" },
      { id: "c", title: "Gamma", updatedAt: "2026-12-01T00:00:00.000Z" },
    ]);
    const args = db.page.findMany.mock.calls[0][0];
    expect(args.where).toEqual({ kind: "Slides", archivedAt: null, isTemplate: false });
    expect(args.orderBy).toEqual({ updatedAt: "desc" });
  });

  it("matches the title, ignoring case", async () => {
    db.page.findMany.mockResolvedValue([]);
    access.getPageAccessBulk.mockResolvedValue(new Map());
    await searchDecks("me", " Onboard ");
    expect(db.page.findMany.mock.calls[0][0].where.title).toEqual({ contains: "Onboard", mode: "insensitive" });
  });

  it("returns at most a page of results", async () => {
    const rows = Array.from({ length: DECK_RESULTS + 5 }, (_, i) => row(`d${i}`));
    db.page.findMany.mockResolvedValue(rows);
    access.getPageAccessBulk.mockResolvedValue(new Map(rows.map((r) => [r.id, { canView: true }])));
    expect(await searchDecks("me", "")).toHaveLength(DECK_RESULTS);
  });
});
