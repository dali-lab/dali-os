import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  findUser: vi.fn(),
  enabled: vi.fn(),
  allowed: vi.fn(),
  info: vi.fn(),
  core: vi.fn(),
  unfurl: vi.fn(),
  card: vi.fn(),
}));

vi.mock("~/lib/app-env", () => ({ getFrontendUrl: () => "https://os.example.edu" }));
vi.mock("~/lib/db.server", () => ({ prisma: { user: { findUnique: h.findUser } } }));
vi.mock("~/lib/feature-flags.server", () => ({ isFeatureEnabled: h.enabled }));
vi.mock("~/lib/roles", () => ({ getUserRoles: vi.fn(async () => ({})) }));
vi.mock("~/slack/lib/send-gate", () => ({ slackSendAllowed: h.allowed }));
vi.mock("~/slack/lib/slack-client", () => ({
  conversationInfo: h.info,
  unfurlLinks: h.unfurl,
}));
vi.mock("../items.server", () => ({ loadLinkCard: h.card }));
vi.mock("~/core/lib/core-channel.server", () => ({ isPrivateCoreChannel: h.core }));

import { handleLinkShared } from "../handle-link-events.server";

const DOC = "https://os.example.edu/documents/d1";
const shared = (urls = [DOC], over = {}) => ({
  channel: "C1",
  user: "U1",
  message_ts: "1.2",
  source: "conversations_history",
  links: urls.map((url) => ({ url })),
  ...over,
});
const card = (title: string) => ({ kind: "Document", title, lines: [] });

beforeEach(() => {
  vi.resetAllMocks();
  h.findUser.mockResolvedValue({ id: "u1" });
  h.enabled.mockResolvedValue(true);
  h.allowed.mockReturnValue(true);
  h.info.mockResolvedValue({ isPrivate: false, isShared: false });
  h.core.mockResolvedValue(false);
  h.card.mockResolvedValue(card("Winter scope"));
});

describe("handleLinkShared", () => {
  it("answers with a card for the posted URL", async () => {
    await handleLinkShared(shared(), false);
    expect(h.findUser).toHaveBeenCalledWith({ where: { slackUserId: "U1" }, select: { id: true } });
    expect(h.card).toHaveBeenCalledWith({ kind: "document", id: "d1" }, {
      posterId: "u1",
      origin: "https://os.example.edu",
      inCoreChannel: false,
    });
    const [channel, ts, cards] = h.unfurl.mock.calls[0];
    expect([channel, ts]).toEqual(["C1", "1.2"]);
    expect(Object.keys(cards)).toEqual([DOC]);
    expect(JSON.stringify(cards[DOC])).toContain("Winter scope");
    expect(h.info).not.toHaveBeenCalled();
  });

  it("says when the message is in Core's channel, and only checks for documents", async () => {
    h.core.mockResolvedValue(true);
    await handleLinkShared(shared(), false);
    expect(h.core).toHaveBeenCalledWith("C1");
    expect(h.card.mock.calls[0][1].inCoreChannel).toBe(true);
    h.core.mockClear();
    await handleLinkShared(shared(["https://os.example.edu/projects/p1"]), false);
    expect(h.core).not.toHaveBeenCalled();
  });

  it.each([
    ["Slack sending is off here", () => h.allowed.mockReturnValue(false), shared(), false],
    ["the poster has no linked DALI OS account", () => h.findUser.mockResolvedValue(null), shared(), false],
    ["the flag is off for the poster", () => h.enabled.mockResolvedValue(false), shared(), false],
    ["the item gets no card", () => h.card.mockResolvedValue(null), shared(), false],
    ["the channel is shared with another organization", () => {}, shared(), true],
    ["Slack says the channel is shared", () => h.info.mockResolvedValue({ isPrivate: true, isShared: true }), shared(), undefined],
    ["Slack won't describe the channel", () => h.info.mockResolvedValue(null), shared(), undefined],
    ["the message is still a draft", () => {}, shared([DOC], { source: "composer" }), false],
    ["there is no message to attach to", () => {}, shared([DOC], { message_ts: undefined }), false],
    ["the link is to a page without cards", () => {}, shared(["https://os.example.edu/hiring/x"]), false],
  ] as const)("posts nothing when %s", async (_, arrange, event, ext) => {
    arrange();
    await handleLinkShared(event as never, ext);
    expect(h.unfurl).not.toHaveBeenCalled();
  });

  it("asks Slack about the channel when the event doesn't say", async () => {
    await handleLinkShared(shared(), undefined);
    expect(h.info).toHaveBeenCalledWith("C1");
    expect(h.unfurl).toHaveBeenCalledTimes(1);
  });

  it("shows one card per item, five at most, and skips only the ones that can't have one", async () => {
    const urls = ["d0", "d1", "d1/public", "d2", "d3", "d4", "d5", "d6"].map((p) => `https://os.example.edu/documents/${p}`);
    h.card.mockImplementation(async (t: { id: string }) => (t.id === "d0" ? null : card(t.id)));
    await handleLinkShared(shared(urls), false);
    expect(Object.keys(h.unfurl.mock.calls[0][2])).toEqual(
      ["d1", "d2", "d3", "d4", "d5"].map((id) => `https://os.example.edu/documents/${id}`),
    );
  });
});
