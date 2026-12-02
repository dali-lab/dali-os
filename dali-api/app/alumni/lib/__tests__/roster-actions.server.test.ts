import { beforeEach, describe, expect, it, vi } from "vitest";

const batch = vi.hoisted(() => ({
  previewInviteBatch: vi.fn(),
  sendInviteChunk: vi.fn(),
  sendNewLinks: vi.fn(),
  setAlumniBatch: vi.fn(),
}));
vi.mock("../alumni-invite-batch.server", async (orig) => ({
  ...(await orig<typeof import("../alumni-invite-batch.server")>()),
  ...batch,
}));
vi.mock("~/lib/db.server", () => ({ prisma: {} }));

import { ROSTER_ACTION_MAX_IDS, handleRosterAction } from "../roster-actions.server";

beforeEach(() => {
  vi.resetAllMocks();
  batch.previewInviteBatch.mockResolvedValue({ toSend: 2 });
  batch.sendInviteChunk.mockResolvedValue({ queued: 2 });
  batch.sendNewLinks.mockResolvedValue({ queued: 1, cooldown: 0, notEligible: 0 });
  batch.setAlumniBatch.mockResolvedValue(3);
});

const send = { intent: "send", userIds: ["a", "b"], batch: " 2026-12 ", includeDartmouthOnly: true };

describe("handleRosterAction", () => {
  it("rejects a missing body and an unknown intent", async () => {
    expect((await handleRosterAction(null)).status).toBe(400);
    expect((await handleRosterAction({ intent: "wipe" })).status).toBe(400);
  });

  it("previews with the trimmed batch and the Dartmouth switch", async () => {
    const res = await handleRosterAction({ ...send, intent: "preview", includeDartmouthOnly: undefined });
    expect(res).toEqual({ status: 200, body: { toSend: 2 } });
    expect(batch.previewInviteBatch).toHaveBeenCalledWith({
      userIds: ["a", "b"],
      batch: "2026-12",
      includeDartmouthOnly: false,
      templateKey: "alumni.invite",
    });
  });

  it("sends a chunk, passing the switch through", async () => {
    const res = await handleRosterAction(send);
    expect(res).toEqual({ status: 200, body: { queued: 2 } });
    expect(batch.sendInviteChunk).toHaveBeenCalledWith(expect.objectContaining({ includeDartmouthOnly: true, batch: "2026-12" }));
  });

  it("de-duplicates ids", async () => {
    await handleRosterAction({ ...send, userIds: ["a", "a", "b"] });
    expect(batch.sendInviteChunk.mock.calls[0]![0].userIds).toEqual(["a", "b"]);
  });

  it.each([
    ["no ids", { ...send, userIds: [] }],
    ["non-string ids", { ...send, userIds: ["a", 2] }],
    ["more than a chunk on send", { ...send, userIds: Array.from({ length: 101 }, (_, i) => `u${i}`) }],
    ["a blank batch", { ...send, batch: "  " }],
    ["a template without the link", { ...send, templateKey: "forms.receipt" }],
  ])("rejects %s without sending", async (_n, body) => {
    expect((await handleRosterAction(body)).status).toBe(400);
    expect(batch.sendInviteChunk).not.toHaveBeenCalled();
  });

  it("allows more ids than a chunk on preview, up to the cap", async () => {
    const many = Array.from({ length: 300 }, (_, i) => `u${i}`);
    expect((await handleRosterAction({ ...send, intent: "preview", userIds: many })).status).toBe(200);
    const tooMany = Array.from({ length: ROSTER_ACTION_MAX_IDS + 1 }, (_, i) => `u${i}`);
    expect((await handleRosterAction({ ...send, intent: "preview", userIds: tooMany })).status).toBe(400);
  });

  it("sends new links and reports the tally", async () => {
    expect(await handleRosterAction({ intent: "newLinks", userIds: ["a"] })).toEqual({
      status: 200,
      body: { queued: 1, cooldown: 0, notEligible: 0 },
    });
    expect((await handleRosterAction({ intent: "newLinks", userIds: [] })).status).toBe(400);
  });

  it("sets a batch and reports how many invites changed", async () => {
    expect(await handleRosterAction({ intent: "setBatch", userIds: ["a"], batch: "Spring" })).toEqual({ status: 200, body: { updated: 3 } });
    expect(batch.setAlumniBatch).toHaveBeenCalledWith(["a"], "Spring");
    expect((await handleRosterAction({ intent: "setBatch", userIds: ["a"] })).status).toBe(400);
  });
});
