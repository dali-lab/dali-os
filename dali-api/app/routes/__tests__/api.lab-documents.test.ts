import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/auth", () => ({ requireLabMemberSession: vi.fn() }));
vi.mock("~/lib/cors", () => ({ withCors: (_r: Request, res: Response) => res, handlePreflight: () => null }));
vi.mock("~/drive/lib/drive-items.server", () => ({
  createItem: vi.fn(),
  failureResponse: (f: { error: string; status: number }) => Response.json({ error: f.error }, { status: f.status }),
}));

import { requireLabMemberSession } from "~/lib/auth";
import { createItem } from "~/drive/lib/drive-items.server";
import { action } from "../api.lab-documents";

const post = (body: unknown, method = "POST") =>
  action({
    request: new Request("http://x/api/lab-documents", {
      method,
      ...(method === "POST"
        ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }
        : {}),
    }),
  } as any);

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(requireLabMemberSession).mockResolvedValue({ ok: true, auth: { user: { sub: "u1" } } } as any);
  vi.mocked(createItem).mockResolvedValue({ ok: true, id: "new", title: "Plans" });
});

describe("POST /api/lab-documents", () => {
  it("creates in the lab drive through the item service and reports the stored title", async () => {
    vi.mocked(createItem).mockResolvedValue({ ok: true, id: "new", title: "Plans 2" });
    const res = await post({ title: "Plans", kind: "Folder", parentPageId: "f1" });
    expect(await res.json()).toEqual({ id: "new", title: "Plans 2" });
    expect(createItem).toHaveBeenCalledWith({
      kind: "Folder",
      title: "Plans",
      folderId: "f1",
      drive: null,
      userId: "u1",
      request: expect.any(Request),
    });
  });

  it("defaults to a Lab document at the top level, and lets a folder's own drive decide otherwise", async () => {
    await post({ title: "Plans" });
    expect(vi.mocked(createItem).mock.calls[0][0]).toMatchObject({
      kind: "FreeForm",
      folderId: null,
      drive: { workspaceType: "Lab", workspaceId: null },
    });
  });

  it("passes on a refusal, such as an alum, with its status", async () => {
    vi.mocked(createItem).mockResolvedValue({ ok: false, status: 403, error: "Alumni can't add to the lab Drive" });
    const res = await post({ title: "Plans" });
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: "Alumni can't add to the lab Drive" });
  });

  it("rejects other methods, a signed-out caller and a blank title without creating anything", async () => {
    expect((await post({}, "GET")).status).toBe(405);
    vi.mocked(requireLabMemberSession).mockResolvedValue({ ok: false, response: new Response("no", { status: 401 }) } as any);
    expect((await post({ title: "Plans" })).status).toBe(401);
    vi.mocked(requireLabMemberSession).mockResolvedValue({ ok: true, auth: { user: { sub: "u1" } } } as any);
    expect((await post({ title: "  " })).status).toBe(400);
    expect(createItem).not.toHaveBeenCalled();
  });
});
