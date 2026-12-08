import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server", () => ({ prisma: {} }));
const viewer = vi.hoisted(() => ({ requireLabViewer: vi.fn() }));
vi.mock("~/lib/lab-viewer.server", () => viewer);
const panel = vi.hoisted(() => ({ loadDeveloperPanel: vi.fn() }));
vi.mock("~/lib/developer-panel.server", () => panel);
const intents = vi.hoisted(() => ({ runDeveloperIntent: vi.fn(), errorResponse: vi.fn() }));
vi.mock("~/lib/developer-intents.server", () => intents);

import { action, loader } from "~/routes/settings.developer";

const args = (request: Request) => ({ request, params: {}, context: {} }) as never;
const get = () => new Request("http://localhost/settings/developer");
const post = (fields: Record<string, string>) =>
  new Request("http://localhost/settings/developer", { method: "POST", body: new URLSearchParams(fields) });

beforeEach(() => {
  vi.clearAllMocks();
  viewer.requireLabViewer.mockResolvedValue({ userId: "u1" });
});

describe("settings.developer access", () => {
  it("asks for members and alumni only, so partners and non-members are turned away", async () => {
    await loader(args(get()));
    const [, options] = viewer.requireLabViewer.mock.calls[0]!;
    expect(options.allow({ isLabMemberOrAlum: true })).toBe(true);
    expect(options.allow({ isLabMemberOrAlum: false })).toBe(false);
  });

  it("does not read or change anything when the viewer is refused", async () => {
    viewer.requireLabViewer.mockRejectedValue(new Response("Not found", { status: 404 }));
    await expect(loader(args(get()))).rejects.toMatchObject({ status: 404 });
    await expect(action(args(post({ intent: "create-key" })))).rejects.toMatchObject({ status: 404 });
    expect(panel.loadDeveloperPanel).not.toHaveBeenCalled();
    expect(intents.runDeveloperIntent).not.toHaveBeenCalled();
  });
});

describe("settings.developer loader", () => {
  it("loads the viewer's own keys and webhooks", async () => {
    panel.loadDeveloperPanel.mockResolvedValue({ keys: [], webhooks: [] });
    expect(await loader(args(get()))).toEqual({ panel: { keys: [], webhooks: [] } });
    expect(panel.loadDeveloperPanel).toHaveBeenCalledWith({ kind: "user", userId: "u1" }, "u1");
  });
});

describe("settings.developer action", () => {
  it("runs the intent against the viewer's own keys", async () => {
    intents.runDeveloperIntent.mockResolvedValue({ revoked: true });
    expect(await action(args(post({ intent: "revoke-key", keyId: "k1" })))).toEqual({ revoked: true });
    const call = intents.runDeveloperIntent.mock.calls[0]![0];
    expect(call.owner).toEqual({ kind: "user", userId: "u1" });
    expect(call.actorUserId).toBe("u1");
    expect(call.form.get("keyId")).toBe("k1");
  });

  it("hands thrown errors to the error mapper", async () => {
    const boom = new Error("nope");
    intents.runDeveloperIntent.mockRejectedValue(boom);
    intents.errorResponse.mockReturnValue({ error: "mapped" });
    expect(await action(args(post({ intent: "create-key" })))).toEqual({ error: "mapped" });
    expect(intents.errorResponse).toHaveBeenCalledWith(boom);
  });
});
