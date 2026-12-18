import { beforeEach, describe, expect, it, vi } from "vitest";

const server = vi.hoisted(() => ({ requireJourneyViewer: vi.fn() }));
const decks = vi.hoisted(() => ({ searchDecks: vi.fn() }));
vi.mock("~/journeys/lib/journeys.server", () => server);
vi.mock("~/journeys/lib/journey-decks.server", () => decks);

import { loader } from "../journeys.decks";

const viewer = { id: "me", isCore: false, isInstructor: false, leadDomainIds: [] };
const load = (url: string) => loader({ request: new Request(url), params: {} } as never) as Promise<Response>;

beforeEach(() => {
  vi.resetAllMocks();
  server.requireJourneyViewer.mockResolvedValue(viewer);
});

describe("journey deck search", () => {
  it("searches the decks the viewer can open for the query", async () => {
    decks.searchDecks.mockResolvedValue([{ id: "d1", title: "Intro", updatedAt: "2026-12-01T00:00:00.000Z" }]);
    const res = await load("http://os.test/journeys/decks?q=intro");
    expect(await res.json()).toEqual({ decks: [{ id: "d1", title: "Intro", updatedAt: "2026-12-01T00:00:00.000Z" }] });
    expect(decks.searchDecks).toHaveBeenCalledWith("me", "intro", expect.any(Request));
  });

  it("lists recent decks when there's no query", async () => {
    decks.searchDecks.mockResolvedValue([]);
    await load("http://os.test/journeys/decks");
    expect(decks.searchDecks).toHaveBeenCalledWith("me", "", expect.any(Request));
  });

  it("is closed to anyone who can't use journeys", async () => {
    server.requireJourneyViewer.mockRejectedValue(new Response("Not found", { status: 404 }));
    await expect(load("http://os.test/journeys/decks?q=x")).rejects.toMatchObject({ status: 404 });
    expect(decks.searchDecks).not.toHaveBeenCalled();
  });
});
