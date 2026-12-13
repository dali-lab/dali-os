import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/auth", () => ({ requireLabMemberSession: vi.fn() }));
vi.mock("~/lib/audit", () => ({ logAuditEvent: vi.fn() }));
vi.mock("~/lib/cors", () => ({
  withCors: (_req: unknown, res: unknown) => res,
  handlePreflight: () => null,
}));
vi.mock("~/calendar/lib/series-offer.server", () => ({ seriesOfferAfterMove: vi.fn(async () => null) }));
vi.mock("~/calendar/lib/notebooks.server", () => {
  class NotebookError extends Error {
    constructor(
      message: string,
      public status: number,
    ) {
      super(message);
    }
  }
  return {
    NotebookError,
    notebookErrorResponse: (err: unknown) => {
      if (err instanceof NotebookError) return Response.json({ error: err.message }, { status: err.status });
      throw err;
    },
    addToNotebook: vi.fn(),
    createBlankNote: vi.fn(),
    dissolveNotebook: vi.fn(),
    getNotebook: vi.fn(),
    mergeNotebooks: vi.fn(),
    setNotebookTemplate: vi.fn(),
    trashNote: vi.fn(),
    trashNotebook: vi.fn(),
  };
});

import { requireLabMemberSession } from "~/lib/auth";
import * as lib from "~/calendar/lib/notebooks.server";
import { logAuditEvent } from "~/lib/audit";
import { seriesOfferAfterMove } from "~/calendar/lib/series-offer.server";
import { action, loader } from "~/routes/api.notebooks.$id";

const NotebookError = lib.NotebookError;

function post(body: unknown, method = "POST") {
  return action({
    request: new Request("http://os.test/api/notebooks/nb1", {
      method,
      headers: { "Content-Type": "application/json" },
      body: method === "POST" ? JSON.stringify(body) : undefined,
    }),
    params: { id: "nb1" },
  } as never) as Promise<Response>;
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(requireLabMemberSession).mockResolvedValue({ ok: true, auth: { user: { sub: "u1" } } } as never);
});

describe("GET /api/notebooks/:id", () => {
  it("returns the notebook with its tabs", async () => {
    vi.mocked(lib.getNotebook).mockResolvedValue({ id: "nb1", tabs: [] } as never);
    const res = (await loader({ request: new Request("http://os.test/api/notebooks/nb1"), params: { id: "nb1" } } as never)) as Response;
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ id: "nb1", tabs: [] });
    expect(lib.getNotebook).toHaveBeenCalledWith("nb1", "u1");
  });

  it("gates on membership and maps a hidden notebook to 404", async () => {
    vi.mocked(requireLabMemberSession).mockResolvedValueOnce({
      ok: false,
      response: new Response("no", { status: 403 }),
    } as never);
    const request = new Request("http://os.test/api/notebooks/nb1");
    expect(((await loader({ request, params: { id: "nb1" } } as never)) as Response).status).toBe(403);

    vi.mocked(lib.getNotebook).mockRejectedValue(new NotebookError("Notebook not found", 404));
    expect(((await loader({ request, params: { id: "nb1" } } as never)) as Response).status).toBe(404);
  });
});

describe("POST /api/notebooks/:id", () => {
  it("new-note creates a blank note for the actor and returns its id", async () => {
    vi.mocked(lib.createBlankNote).mockResolvedValue({ id: "note9" });
    const res = await post({ intent: "new-note" });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, id: "note9" });
    expect(lib.createBlankNote).toHaveBeenCalledWith("nb1", "u1");
  });

  it("set-template", async () => {
    expect((await post({ intent: "set-template", templatePageId: "t1" })).status).toBe(200);
    expect(lib.setNotebookTemplate).toHaveBeenCalledWith("nb1", "t1", "u1");
  });

  it("set-template clears with null", async () => {
    await post({ intent: "set-template", templatePageId: null });
    expect(lib.setNotebookTemplate).toHaveBeenCalledWith("nb1", null, "u1");
  });

  it("add-page", async () => {
    expect((await post({ intent: "add-page", pageId: "d1" })).status).toBe(200);
    expect(lib.addToNotebook).toHaveBeenCalledWith("d1", "nb1", "u1");
  });

  it("add-page leaves the body as it was when there is no series offer", async () => {
    expect(await (await post({ intent: "add-page", pageId: "d1" })).json()).toEqual({ ok: true });
  });

  it("add-page carries the series offer for a repeating meeting note", async () => {
    const offer = { meetingId: "m1", meetingTitle: "Sync", notebookId: "nb1", notebookTitle: "Notes", occurrenceStart: null };
    vi.mocked(seriesOfferAfterMove).mockResolvedValueOnce(offer);
    const body = await (await post({ intent: "add-page", pageId: "d1" })).json();
    expect(body).toEqual({ ok: true, seriesOffer: offer });
    expect(seriesOfferAfterMove).toHaveBeenCalledWith("d1", "nb1", "u1", expect.any(Request));
  });

  it("merge-into reports how many tabs moved", async () => {
    vi.mocked(lib.mergeNotebooks).mockResolvedValue({ moved: 3 });
    const res = await post({ intent: "merge-into", targetId: "nb2" });
    expect(await res.json()).toEqual({ ok: true, moved: 3 });
    expect(lib.mergeNotebooks).toHaveBeenCalledWith("nb1", "nb2", "u1", expect.any(Request));
  });

  it("dissolve", async () => {
    vi.mocked(lib.dissolveNotebook).mockResolvedValue({ moved: 2 });
    expect(await (await post({ intent: "dissolve" })).json()).toEqual({ ok: true, moved: 2 });
    expect(lib.dissolveNotebook).toHaveBeenCalledWith("nb1", "u1", expect.any(Request));
  });

  it("trash", async () => {
    expect((await post({ intent: "trash" })).status).toBe(200);
    expect(lib.trashNotebook).toHaveBeenCalledWith("nb1", "u1", expect.any(Request));
  });

  it("trash-note trashes that note of this notebook as the caller", async () => {
    vi.mocked(lib.trashNote).mockResolvedValue({ notebookTrashed: false });
    const res = await post({ intent: "trash-note", pageId: "doc1" });
    expect(await res.json()).toEqual({ ok: true, notebookTrashed: false });
    expect(lib.trashNote).toHaveBeenCalledWith("doc1", "u1", "nb1", expect.any(Request));
    expect(logAuditEvent).not.toHaveBeenCalled();
  });

  it("trash-note reports when the notebook went with its last note", async () => {
    vi.mocked(lib.trashNote).mockResolvedValue({ notebookTrashed: true });
    expect(await (await post({ intent: "trash-note", pageId: "doc1" })).json()).toEqual({ ok: true, notebookTrashed: true });
  });

  it("trash-note returns the refusal", async () => {
    vi.mocked(lib.trashNote).mockRejectedValue(new NotebookError("Only the note's owner can delete it", 403));
    const res = await post({ intent: "trash-note", pageId: "doc1" });
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: "Only the note's owner can delete it" });
  });

  it("trash-note needs a pageId", async () => {
    expect((await post({ intent: "trash-note" })).status).toBe(400);
    expect(lib.trashNote).not.toHaveBeenCalled();
  });

  it("leaves the merge and dissolve audit rows to the owners", async () => {
    vi.mocked(lib.mergeNotebooks).mockResolvedValue({ moved: 3 });
    vi.mocked(lib.dissolveNotebook).mockResolvedValue({ moved: 2 });
    await post({ intent: "merge-into", targetId: "nb2" });
    await post({ intent: "dissolve" });
    await post({ intent: "trash" });
    expect(logAuditEvent).not.toHaveBeenCalled();
  });

  it("logs nothing when the notebook change fails or is not an audited intent", async () => {
    vi.mocked(lib.trashNotebook).mockRejectedValue(new NotebookError("Nope", 403));
    vi.mocked(lib.mergeNotebooks).mockRejectedValue(new NotebookError("Nope", 400));
    await post({ intent: "trash" });
    await post({ intent: "merge-into", targetId: "nb2" });
    await post({ intent: "new-note" });
    await post({ intent: "set-template", templatePageId: "t1" });
    expect(logAuditEvent).not.toHaveBeenCalled();
  });

  it("returns the session gate's response when not a member", async () => {
    vi.mocked(requireLabMemberSession).mockResolvedValue({
      ok: false,
      response: new Response("no", { status: 403 }),
    } as never);
    expect((await post({ intent: "trash" })).status).toBe(403);
    expect(lib.trashNotebook).not.toHaveBeenCalled();
  });

  it("400s an unknown intent or a missing field", async () => {
    expect((await post({ intent: "explode" })).status).toBe(400);
    expect((await post({ intent: "add-page" })).status).toBe(400);
    expect((await post({ intent: "merge-into" })).status).toBe(400);
  });

  it("405s anything but POST", async () => {
    expect((await post(null, "PUT")).status).toBe(405);
  });

  it.each([
    ["new-note", { intent: "new-note" }, "createBlankNote"],
    ["set-template", { intent: "set-template", templatePageId: "t1" }, "setNotebookTemplate"],
    ["add-page", { intent: "add-page", pageId: "d1" }, "addToNotebook"],
    ["merge-into", { intent: "merge-into", targetId: "nb2" }, "mergeNotebooks"],
    ["dissolve", { intent: "dissolve" }, "dissolveNotebook"],
    ["trash", { intent: "trash" }, "trashNotebook"],
  ] as const)("maps a %s refusal to its status", async (_name, body, fn) => {
    (lib[fn] as unknown as ReturnType<typeof vi.fn>).mockRejectedValue(new NotebookError("You can't edit this notebook", 403));
    const res = await post(body);
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: "You can't edit this notebook" });
  });
});
