import { beforeEach, describe, expect, it, vi } from "vitest";

const server = vi.hoisted(() => ({
  requireJourneyViewer: vi.fn(),
  findDomain: vi.fn(),
  toDomain: (d: { code: string; displayName: string }) => ({ slug: d.code.toLowerCase(), name: d.displayName }),
  loadEditorJourney: vi.fn(),
  loadLearnerJourney: vi.fn(),
  canDuplicateIn: vi.fn(),
  duplicateJourney: vi.fn(),
  deleteJourney: vi.fn(),
  discardDraft: vi.fn(),
  publishJourney: vi.fn(),
  saveDraft: vi.fn(),
  unpublishJourney: vi.fn(),
}));
const viewer = { id: "me", isCore: false, leadDomainIds: [] };

vi.mock("~/journeys/lib/journeys.server", () => server);
vi.mock("~/journeys/lib/progress-action.server", () => ({ progressAction: vi.fn() }));

import { action as editAction, loader as editLoader } from "../journeys.$domain.$journeyId.edit";
import { loader as pageLoader } from "../journeys.$domain.$journeyId";

const params = { domain: "web", journeyId: "src" };
const post = (body: unknown) =>
  editAction({
    request: new Request("http://os.test/journeys/web/src/edit", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
    params,
  } as never);
const load = (fn: typeof editLoader | typeof pageLoader) =>
  fn({ request: new Request("http://os.test/journeys/web/src"), params } as never);

beforeEach(() => {
  vi.resetAllMocks();
  server.requireJourneyViewer.mockResolvedValue(viewer);
  server.findDomain.mockResolvedValue({ id: "dom-1", code: "WEB", displayName: "Web" });
  server.canDuplicateIn.mockResolvedValue(true);
});

describe("duplicate action", () => {
  it("duplicates as the viewer and opens the copy's editor", async () => {
    server.duplicateJourney.mockResolvedValue({ ok: true, id: "copy" });
    const thrown = await post({ intent: "duplicate" }).catch((e: unknown) => e);
    expect(server.duplicateJourney).toHaveBeenCalledWith(viewer, "src", expect.any(Request));
    expect(thrown).toBeInstanceOf(Response);
    expect((thrown as Response).headers.get("Location")).toBe("/journeys/web/copy/edit");
  });

  it("returns the refusal with its status", async () => {
    server.duplicateJourney.mockResolvedValue({ ok: false, status: 403, error: "No" });
    const out = (await post({ intent: "duplicate" })) as { data: unknown; init: { status: number } };
    expect(out.data).toEqual({ ok: false, status: 403, error: "No" });
    expect(out.init.status).toBe(403);
  });
});

describe("editor loader", () => {
  it("says whether the viewer may duplicate", async () => {
    server.loadEditorJourney.mockResolvedValue({ role: null, id: "src", title: "T", owners: [], isPublished: true });
    expect((await load(editLoader)).canDuplicate).toBe(true);
    expect(server.canDuplicateIn).toHaveBeenCalledWith(viewer, "dom-1");
    server.canDuplicateIn.mockResolvedValue(false);
    expect((await load(editLoader)).canDuplicate).toBe(false);
  });
});

describe("journey page loader", () => {
  const found = (extra: Record<string, unknown> = {}) => ({ role: null, preview: false, isLive: true, ...extra });

  it("offers Duplicate to people who can't edit a live journey", async () => {
    server.loadLearnerJourney.mockResolvedValue(found());
    expect((await load(pageLoader)).canDuplicate).toBe(true);
  });

  it("leaves it to the editor for people who edit it", async () => {
    server.loadLearnerJourney.mockResolvedValue(found({ role: "editor" }));
    expect((await load(pageLoader)).canDuplicate).toBe(false);
    expect(server.canDuplicateIn).not.toHaveBeenCalled();
  });

  it("hides it on an unpublished snapshot and for people who may not duplicate", async () => {
    server.loadLearnerJourney.mockResolvedValue(found({ isLive: false }));
    expect((await load(pageLoader)).canDuplicate).toBe(false);
    server.loadLearnerJourney.mockResolvedValue(found());
    server.canDuplicateIn.mockResolvedValue(false);
    expect((await load(pageLoader)).canDuplicate).toBe(false);
  });
});
