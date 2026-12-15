import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/auth", () => ({ requireLabMemberSession: vi.fn() }));
vi.mock("~/lib/cors", () => ({
  withCors: (_req: unknown, res: unknown) => res,
  handlePreflight: () => null,
}));
vi.mock("~/calendar/lib/notebook-listing.server", () => ({ listNotebooks: vi.fn() }));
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
    createNotebook: vi.fn(),
  };
});

import { requireLabMemberSession } from "~/lib/auth";
import { NotebookError, createNotebook } from "~/calendar/lib/notebooks.server";
import { listNotebooks } from "~/calendar/lib/notebook-listing.server";
import { action, loader } from "~/routes/api.notebooks";

function post(body: unknown, method = "POST") {
  return action({
    request: new Request("http://os.test/api/notebooks", {
      method,
      headers: { "Content-Type": "application/json" },
      body: method === "POST" ? JSON.stringify(body) : undefined,
    }),
  } as never) as Promise<Response>;
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(requireLabMemberSession).mockResolvedValue({ ok: true, auth: { user: { sub: "u1" } } } as never);
  vi.mocked(createNotebook).mockResolvedValue({ id: "nb1" });
});

describe("POST /api/notebooks", () => {
  it("creates a notebook for the signed-in member", async () => {
    const res = await post({ title: "Standups", workspaceType: "Lab", parentPageId: "f1", templatePageId: "t1" });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ id: "nb1" });
    expect(createNotebook).toHaveBeenCalledWith({
      title: "Standups",
      workspaceType: "Lab",
      workspaceId: null,
      parentPageId: "f1",
      templatePageId: "t1",
      actorId: "u1",
    });
  });

  it("returns the session gate's response when not a member", async () => {
    vi.mocked(requireLabMemberSession).mockResolvedValue({
      ok: false,
      response: new Response("no", { status: 403 }),
    } as never);
    expect((await post({ title: "x", workspaceType: "Lab" })).status).toBe(403);
    expect(createNotebook).not.toHaveBeenCalled();
  });

  it("400s a body without a title or with an unknown workspace", async () => {
    expect((await post({ workspaceType: "Lab" })).status).toBe(400);
    expect((await post({ title: "x", workspaceType: "Member" })).status).toBe(400);
    expect(createNotebook).not.toHaveBeenCalled();
  });

  it("405s anything but POST", async () => {
    expect((await post(null, "PUT")).status).toBe(405);
  });

  it("maps a library refusal to its status", async () => {
    vi.mocked(createNotebook).mockRejectedValue(new NotebookError("You can't put things in that folder", 403));
    const res = await post({ title: "x", workspaceType: "Lab", parentPageId: "f1" });
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: "You can't put things in that folder" });
  });
});

function get(query = "") {
  return loader({ request: new Request(`http://os.test/api/notebooks${query}`) } as never) as Promise<Response>;
}

describe("GET /api/notebooks", () => {
  const listed = [
    { id: "nb1", title: "Weekly", path: "Lab ▸ Meetings", workspaceType: "Lab", workspaceId: null, parentPageId: null, tabCount: 3, lastNoteAt: "2026-09-10T15:00:00.000Z", suggested: true, who: "lab" as const },
  ];

  beforeEach(() => {
    vi.mocked(listNotebooks).mockResolvedValue(listed);
  });

  it("lists the notebooks for the signed-in member", async () => {
    const res = await get();

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ notebooks: listed });
    expect(listNotebooks).toHaveBeenCalledWith(
      expect.objectContaining({ actorId: "u1", q: null, projectId: null, meetingId: null }),
    );
  });

  it("passes the search, project and meeting through", async () => {
    await get("?q=week&projectId=p1&meetingId=m1");

    expect(listNotebooks).toHaveBeenCalledWith(
      expect.objectContaining({ actorId: "u1", q: "week", projectId: "p1", meetingId: "m1" }),
    );
  });

  it("asks for only notebooks the viewer can share when fileable=1", async () => {
    await get("?fileable=1");
    expect(listNotebooks).toHaveBeenLastCalledWith(expect.objectContaining({ fileable: true }));
    await get("");
    expect(listNotebooks).toHaveBeenLastCalledWith(expect.objectContaining({ fileable: false }));
  });

  it("passes the workspace through", async () => {
    await get("?workspaceType=Project&workspaceId=p1");

    expect(listNotebooks).toHaveBeenCalledWith(
      expect.objectContaining({ space: { workspaceType: "Project", workspaceId: "p1" } }),
    );
  });

  it("passes the Lab and Core workspaces through, and ignores a project without an id", async () => {
    await get("?workspaceType=Core&workspaceId=ignored");
    expect(listNotebooks).toHaveBeenLastCalledWith(expect.objectContaining({ space: { workspaceType: "Core", workspaceId: null } }));
    await get("?workspaceType=Lab");
    expect(listNotebooks).toHaveBeenLastCalledWith(expect.objectContaining({ space: { workspaceType: "Lab", workspaceId: null } }));
    await get("?workspaceType=Project");
    expect(listNotebooks).toHaveBeenLastCalledWith(expect.objectContaining({ space: undefined }));
  });

  it("returns the session gate's response when not a member, and lists nothing", async () => {
    vi.mocked(requireLabMemberSession).mockResolvedValue({
      ok: false,
      response: new Response("no", { status: 403 }),
    } as never);

    expect((await get()).status).toBe(403);
    expect(listNotebooks).not.toHaveBeenCalled();
  });
});

describe("GET /api/notebooks space params", () => {
  const list = (query: string) =>
    loader({ request: new Request(`http://os.test/api/notebooks${query}`) } as never) as Promise<Response>;

  beforeEach(() => {
    vi.mocked(listNotebooks).mockResolvedValue([]);
  });

  it("passes a project space through", async () => {
    await list("?workspaceType=Project&workspaceId=p1");
    expect(listNotebooks).toHaveBeenCalledWith(
      expect.objectContaining({ space: { workspaceType: "Project", workspaceId: "p1" } }),
    );
  });

  it("passes the Lab space with a null workspace, whatever id is sent", async () => {
    await list("?workspaceType=Lab&workspaceId=p1");
    expect(listNotebooks).toHaveBeenCalledWith(expect.objectContaining({ space: { workspaceType: "Lab", workspaceId: null } }));
  });

  it("ignores a project space without an id, and an unknown type", async () => {
    await list("?workspaceType=Project");
    await list("?workspaceType=Member&workspaceId=u1");
    for (const call of vi.mocked(listNotebooks).mock.calls) expect(call[0].space).toBeUndefined();
  });
});
