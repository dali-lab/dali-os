import { beforeEach, describe, expect, it, vi } from "vitest";

const server = vi.hoisted(() => ({
  requireJourneyViewer: vi.fn(),
  findDomain: vi.fn(),
  toDomain: (d: { code: string; displayName: string }) => ({ slug: d.code.toLowerCase(), name: d.displayName }),
  canCreateIn: vi.fn(),
  createJourney: vi.fn(),
  duplicateJourney: vi.fn(),
  deleteJourney: vi.fn(),
  moveJourney: vi.fn(),
  loadDomainJourneys: vi.fn(),
  loadJourneyTabs: vi.fn(),
  loadMyJourneys: vi.fn(),
}));
const viewer = { id: "me", isCore: false, isInstructor: false, leadDomainIds: [] };

vi.mock("~/journeys/lib/journeys.server", () => server);
vi.mock("~/journeys/lib/studio.server", () => ({ countWaitingReviews: vi.fn(), isJourneyMentor: vi.fn(async () => false) }));

import { action, loader } from "../journeys.$domain";

const params = { domain: "web" };
const post = (fields: Record<string, string>) =>
  action({
    request: new Request("http://os.test/journeys/web", { method: "POST", body: new URLSearchParams(fields) }),
    params,
  } as never);

beforeEach(() => {
  vi.resetAllMocks();
  server.requireJourneyViewer.mockResolvedValue(viewer);
  server.findDomain.mockResolvedValue({ id: "dom-1", code: "WEB", displayName: "Web" });
});

describe("domain journeys actions", () => {
  it("duplicates as the viewer and opens the copy's editor", async () => {
    server.duplicateJourney.mockResolvedValue({ ok: true, id: "copy" });
    const thrown = await post({ intent: "duplicate", journeyId: "src" }).catch((e: unknown) => e);
    expect(server.duplicateJourney).toHaveBeenCalledWith(viewer, "src", expect.any(Request));
    expect((thrown as Response).headers.get("Location")).toBe("/journeys/web/copy/edit");
  });

  it("deletes the journey as the viewer", async () => {
    server.deleteJourney.mockResolvedValue({ ok: true });
    expect(await post({ intent: "delete", journeyId: "src" })).toEqual({ ok: true });
    expect(server.deleteJourney).toHaveBeenCalledWith(viewer, "src", expect.any(Request));
  });

  it("moves the journey to the chosen domain", async () => {
    server.moveJourney.mockResolvedValue({ ok: true, domainId: "dom-2" });
    expect(await post({ intent: "move", journeyId: "src", domainId: "dom-2" })).toEqual({ ok: true });
    expect(server.moveJourney).toHaveBeenCalledWith(viewer, "src", "dom-2", expect.any(Request));
  });

  it("returns a refusal with its status", async () => {
    server.moveJourney.mockResolvedValue({ ok: false, status: 403, error: "No" });
    const out = (await post({ intent: "move", journeyId: "src", domainId: "dom-2" })) as { data: unknown; init: { status: number } };
    expect(out.data).toEqual({ error: "No" });
    expect(out.init.status).toBe(403);
  });

  it("rejects an unknown intent and a row action with no journey", async () => {
    const a = (await post({ intent: "explode", journeyId: "src" })) as { init: { status: number } };
    const b = (await post({ intent: "delete" })) as { init: { status: number } };
    expect(a.init.status).toBe(400);
    expect(b.init.status).toBe(400);
    expect(server.deleteJourney).not.toHaveBeenCalled();
  });
});

describe("domain journeys loader", () => {
  it("offers only the other domains the viewer can start journeys in as move targets", async () => {
    const rows = [
      { id: "dom-1", code: "WEB", displayName: "Web" },
      { id: "dom-2", code: "IOS", displayName: "iOS" },
      { id: "dom-3", code: "AI", displayName: "AI" },
    ];
    server.loadJourneyTabs.mockResolvedValue({ tabs: rows });
    server.loadDomainJourneys.mockResolvedValue({ published: [], drafts: [], progress: {} });
    server.canCreateIn.mockImplementation((_v: unknown, id: string) => id !== "dom-3");
    const out = await loader({ request: new Request("http://os.test/journeys/web"), params } as never);
    expect(out.moveTargets).toEqual([{ id: "dom-2", slug: "ios", name: "iOS" }]);
    expect(out.canDuplicate).toBe(true);
  });

  it("loads the viewer's own journeys across every domain", async () => {
    const mine = [{ id: "j9", title: "Swift", domain: { slug: "ios", name: "iOS" }, role: "editor", isPublished: true }];
    server.loadJourneyTabs.mockResolvedValue({ tabs: [{ id: "dom-1", code: "WEB", displayName: "Web" }] });
    server.loadDomainJourneys.mockResolvedValue({ published: [], drafts: [], progress: {} });
    server.loadMyJourneys.mockResolvedValue(mine);
    const out = await loader({ request: new Request("http://os.test/journeys/web"), params } as never);
    expect(server.loadMyJourneys).toHaveBeenCalledWith(viewer);
    expect(out.myJourneys).toEqual(mine);
  });
});
