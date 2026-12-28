import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ requireAuth: vi.fn(), isCore: vi.fn(), info: vi.fn(), find: vi.fn(), upsert: vi.fn() }));
vi.mock("~/lib/auth", () => ({ requireAuth: h.requireAuth }));
vi.mock("~/lib/login-next", () => ({ redirectToLogin: () => new Response(null, { status: 302, headers: { Location: "/login" } }) }));
vi.mock("~/lib/roles", () => ({ isCore: h.isCore }));
vi.mock("~/slack/lib/slack-client", () => ({ conversationInfo: h.info }));
vi.mock("~/lib/db.server", () => ({ prisma: { coreSettings: { findUnique: h.find, upsert: h.upsert } } }));

vi.mock("~/components/drive/DriveReceivers", () => ({ DriveReceivers: () => null }));

import { isPrivateCoreChannel, parseChannelId } from "~/core/lib/core-channel.server";
import { action, loader } from "../core.settings";

const load = () => loader({ request: new Request("http://os.test/core/settings") } as never) as Promise<Response>;
const save = async (channel: string) => {
  const res = await action({
    request: new Request("http://os.test/core/settings", { method: "POST", body: new URLSearchParams({ channel }) }),
  } as never);
  return { status: res.status, body: (await res.json()) as { ok: boolean; error?: string } };
};

beforeEach(() => {
  vi.resetAllMocks();
  h.requireAuth.mockResolvedValue({ ok: true, user: { sub: "u1" } });
  h.isCore.mockResolvedValue(true);
  h.info.mockResolvedValue({ isPrivate: true, isShared: false });
  h.find.mockResolvedValue({ slackChannelId: "C0123ABCD" });
});

describe("access", () => {
  it("is for Core only, to read and to save", async () => {
    expect(await load()).toEqual({ channelId: "C0123ABCD" });
    h.isCore.mockResolvedValue(false);
    expect((await load()).headers.get("Location")).toBe("/");
    expect((await save("C0123ABCD")).status).toBe(403);
    h.requireAuth.mockResolvedValue({ ok: false });
    expect((await load()).headers.get("Location")).toBe("/login");
    expect((await save("C0123ABCD")).status).toBe(401);
    expect(h.upsert).not.toHaveBeenCalled();
  });
});

describe("saving the channel", () => {
  it("takes a link or an ID, and clears it when empty", async () => {
    for (const [input, stored] of [
      ["https://lab.slack.com/archives/C0123ABCD", "C0123ABCD"],
      [" G0123ABCD ", "G0123ABCD"],
      ["", null],
    ] as const) {
      expect((await save(input)).body).toEqual({ ok: true });
      expect(h.upsert).toHaveBeenLastCalledWith(expect.objectContaining({ update: { slackChannelId: stored } }));
    }
  });

  it.each([
    ["isn't a channel", "#core", undefined, /link or ID/],
    ["the app can't see", "C0123ABCD", null, /can't see/],
    ["is public", "C0123ABCD", { isPrivate: false, isShared: false }, /public/],
    ["is shared with another organization", "C0123ABCD", { isPrivate: true, isShared: true }, /shared/],
  ])("refuses one that %s", async (_, input, info, message) => {
    if (info !== undefined) h.info.mockResolvedValue(info);
    const { status, body } = await save(input);
    expect(status).toBe(400);
    expect(body.error).toMatch(message);
    expect(h.upsert).not.toHaveBeenCalled();
  });
});

describe("isPrivateCoreChannel", () => {
  it("matches only the saved channel, and only while it is still private and internal", async () => {
    expect(await isPrivateCoreChannel("C0123ABCD")).toBe(true);
    expect(await isPrivateCoreChannel("C9999ZZZZ")).toBe(false);
    for (const info of [null, { isPrivate: false, isShared: false }, { isPrivate: true, isShared: true }]) {
      h.info.mockResolvedValue(info);
      expect(await isPrivateCoreChannel("C0123ABCD")).toBe(false);
    }
    h.find.mockResolvedValue(null);
    expect(await isPrivateCoreChannel("C0123ABCD")).toBe(false);
  });
});

describe("parseChannelId", () => {
  it("reads a message link and rejects a direct message", () => {
    expect(parseChannelId("https://lab.slack.com/archives/C0123ABCD/p1700000000")).toBe("C0123ABCD");
    expect(parseChannelId("https://lab.slack.com/archives/D0123ABCD")).toBeNull();
  });
});
