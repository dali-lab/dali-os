import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/auth", () => ({ requireProjectEditAccess: vi.fn() }));
vi.mock("~/lib/cors", () => ({ withCors: (_r: Request, res: Response) => res, handlePreflight: () => null }));
vi.mock("~/drive/lib/drive-items.server", () => ({
  createItem: vi.fn(),
  failureResponse: (f: { error: string; status: number }) => Response.json({ error: f.error }, { status: f.status }),
}));

import { requireProjectEditAccess } from "~/lib/auth";
import { createItem } from "~/drive/lib/drive-items.server";
import { action } from "../api.projects.$id.documents";

const post = (body: unknown) =>
  action({
    request: new Request("http://x/api/projects/p1/documents", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
    params: { id: "p1" },
  } as any);

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(requireProjectEditAccess).mockResolvedValue({ ok: true, auth: { user: { sub: "u1" } } } as any);
  vi.mocked(createItem).mockResolvedValue({ ok: true, id: "new", title: "Plans" });
});

describe("POST /api/projects/:id/documents", () => {
  it("creates in the project's drive through the item service and reports the stored title", async () => {
    vi.mocked(createItem).mockResolvedValue({ ok: true, id: "new", title: "Plans 2" });
    expect(await (await post({ title: "Plans", parentPageId: "f1" })).json()).toEqual({ id: "new", title: "Plans 2" });
    expect(createItem).toHaveBeenCalledWith({
      kind: "FreeForm",
      title: "Plans",
      folderId: "f1",
      drive: { workspaceType: "Project", workspaceId: "p1" },
      userId: "u1",
      request: expect.any(Request),
    });
  });

  it("stops at the project gate", async () => {
    const denied = new Response("no", { status: 403 });
    vi.mocked(requireProjectEditAccess).mockResolvedValue({ ok: false, response: denied } as any);
    expect(await post({ title: "Plans" })).toBe(denied);
    expect(createItem).not.toHaveBeenCalled();
  });

  it("passes on a refusal with its status", async () => {
    vi.mocked(createItem).mockResolvedValue({ ok: false, status: 400, error: "Folder is too deeply nested" });
    const res = await post({ title: "Plans", parentPageId: "deep" });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "Folder is too deeply nested" });
  });
});
