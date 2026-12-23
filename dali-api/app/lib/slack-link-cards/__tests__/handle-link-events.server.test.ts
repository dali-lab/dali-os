import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  findUser: vi.fn(),
  enabled: vi.fn(),
  allowed: vi.fn(),
  internal: vi.fn(),
  unfurl: vi.fn(),
  present: vi.fn(),
  card: vi.fn(),
  details: vi.fn(),
}));

vi.mock("~/lib/app-env", () => ({ getFrontendUrl: () => "https://os.example.edu" }));
vi.mock("~/lib/db.server", () => ({ prisma: { user: { findUnique: h.findUser } } }));
vi.mock("~/lib/feature-flags.server", () => ({ isFeatureEnabled: h.enabled }));
vi.mock("~/lib/roles", () => ({ getUserRoles: vi.fn(async () => ({})) }));
vi.mock("~/slack/lib/send-gate", () => ({ slackSendAllowed: h.allowed }));
vi.mock("~/slack/lib/slack-client", () => ({
  isInternalConversation: h.internal,
  unfurlEntities: h.unfurl,
  presentEntityDetails: h.present,
}));
vi.mock("../items.server", () => ({ loadLinkCard: h.card, loadLinkDetails: h.details }));

import { handleEntityDetailsRequested, handleLinkShared } from "../handle-link-events.server";

const DOC = "https://os.example.edu/documents/d1";
const shared = (urls = [DOC], over = {}) => ({
  channel: "C1",
  user: "U1",
  message_ts: "1.2",
  source: "conversations_history",
  links: urls.map((url) => ({ url })),
  ...over,
});
const requested = { user: "U1", trigger_id: "tr", entity_url: DOC, app_unfurl_url: DOC };

beforeEach(() => {
  vi.resetAllMocks();
  h.findUser.mockResolvedValue({ id: "u1" });
  h.enabled.mockResolvedValue(true);
  h.allowed.mockReturnValue(true);
  h.internal.mockResolvedValue(true);
  h.card.mockResolvedValue({ title: "Winter scope" });
  h.details.mockResolvedValue({ card: { title: "Winter scope" }, details: { summary: "Widgets first." } });
});

describe("handleLinkShared", () => {
  it("answers with a card for the posted URL", async () => {
    await handleLinkShared(shared(), false);
    expect(h.findUser).toHaveBeenCalledWith({ where: { slackUserId: "U1" }, select: { id: true } });
    expect(h.card).toHaveBeenCalledWith({ kind: "document", id: "d1" }, "u1", "C1", "https://os.example.edu");
    const [channel, ts, entities] = h.unfurl.mock.calls[0];
    expect([channel, ts]).toEqual(["C1", "1.2"]);
    expect(entities).toHaveLength(1);
    expect(entities[0].app_unfurl_url).toBe(DOC);
    expect(h.internal).not.toHaveBeenCalled();
  });

  it.each([
    ["Slack sending is off here", () => h.allowed.mockReturnValue(false), shared(), false],
    ["the poster has no linked DALI OS account", () => h.findUser.mockResolvedValue(null), shared(), false],
    ["the flag is off for the poster", () => h.enabled.mockResolvedValue(false), shared(), false],
    ["the item gets no card", () => h.card.mockResolvedValue(null), shared(), false],
    ["the channel is shared with another organization", () => {}, shared(), true],
    ["Slack can't confirm the channel is internal", () => h.internal.mockResolvedValue(false), shared(), undefined],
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
    expect(h.internal).toHaveBeenCalledWith("C1");
    expect(h.unfurl).toHaveBeenCalledTimes(1);
  });

  it("shows one card per item, five at most, and skips only the ones that can't have one", async () => {
    const urls = ["d0", "d1", "d1/public", "d2", "d3", "d4", "d5", "d6"].map((p) => `https://os.example.edu/documents/${p}`);
    h.card.mockImplementation(async (t: { id: string }) => (t.id === "d0" ? null : { title: t.id }));
    await handleLinkShared(shared(urls), false);
    expect(h.unfurl.mock.calls[0][2].map((e: { external_ref: { id: string } }) => e.external_ref.id)).toEqual([
      "document:d1",
      "document:d2",
      "document:d3",
      "document:d4",
      "document:d5",
    ]);
  });
});

describe("handleEntityDetailsRequested", () => {
  it("loads the panel as the person who clicked", async () => {
    h.findUser.mockResolvedValue({ id: "viewer" });
    await handleEntityDetailsRequested(requested);
    expect(h.details).toHaveBeenCalledWith({ kind: "document", id: "d1" }, "viewer", "https://os.example.edu");
    const [args] = h.present.mock.calls[0];
    expect(args.trigger_id).toBe("tr");
    expect(JSON.stringify(args.metadata)).toContain("Widgets first.");
  });

  it.each([
    ["has no linked account", () => h.findUser.mockResolvedValue(null), "Connect Slack to DALI OS"],
    ["has the flag off", () => h.enabled.mockResolvedValue(false), "Preview not available"],
    ["can't open the item", () => h.details.mockResolvedValue(null), "You can't open this"],
  ])("explains instead of showing content when the person %s", async (_, arrange, title) => {
    arrange();
    await handleEntityDetailsRequested(requested);
    const [args] = h.present.mock.calls[0];
    expect(args.metadata).toBeUndefined();
    expect(args.error).toMatchObject({ status: "custom", custom_title: title });
    expect(JSON.stringify(args)).not.toContain("Winter scope");
  });

  it("does nothing where Slack sending is off", async () => {
    h.allowed.mockReturnValue(false);
    await handleEntityDetailsRequested(requested);
    expect(h.present).not.toHaveBeenCalled();
  });
});
