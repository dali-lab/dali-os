import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server", () => ({ prisma: { user: { findUnique: vi.fn().mockResolvedValue({ firstName: "Grace", lastName: "Hopper" }) } } }));
vi.mock("../outreach-initiatives.server", async () => {
  class InitiativeError extends Error {
    constructor(
      message: string,
      public status: number,
    ) {
      super(message);
    }
  }
  return { InitiativeError, addAlumsToRole: vi.fn(), parseInitiativeInput: vi.fn((x) => x), saveInitiative: vi.fn() };
});
vi.mock("../outreach-email.server", async () => {
  class OutreachEmailError extends Error {
    constructor(
      message: string,
      public status: number,
    ) {
      super(message);
    }
  }
  return { OutreachEmailError, prepareOutreachEmail: vi.fn(), sendOutreachEmail: vi.fn() };
});
vi.mock("../outreach-history.server", () => ({ loadAlumHistory: vi.fn() }));

import { addAlumsToRole, saveInitiative } from "../outreach-initiatives.server";
import { OutreachEmailError, prepareOutreachEmail, sendOutreachEmail } from "../outreach-email.server";
import { loadAlumHistory } from "../outreach-history.server";
import { handleOutreachAction } from "../outreach-actions.server";

const actor = { userId: "u1" };

beforeEach(() => vi.clearAllMocks());

describe("handleOutreachAction", () => {
  it("rejects a bad body and an unknown intent", async () => {
    expect((await handleOutreachAction(null, actor)).status).toBe(400);
    expect((await handleOutreachAction({ intent: "nope" }, actor)).status).toBe(400);
  });

  it("saves an initiative", async () => {
    vi.mocked(saveInitiative).mockResolvedValue({ id: "e1" });
    expect(await handleOutreachAction({ intent: "saveInitiative", initiative: { title: "A" } }, actor)).toEqual({ status: 200, body: { id: "e1" } });
  });

  it("adds alumni to a role as the signed-in user and requires both ids", async () => {
    vi.mocked(addAlumsToRole).mockResolvedValue({ created: 1, skipped: 0, failed: 0, taskIds: ["t1"] });
    await handleOutreachAction({ intent: "addAlums", alumIds: ["a1"], storyId: "r1", ownerId: "u2" }, actor);
    expect(addAlumsToRole).toHaveBeenCalledWith({ alumIds: ["a1"], storyId: "r1", actorId: "u1", ownerId: "u2", request: undefined });
    expect((await handleOutreachAction({ intent: "addAlums", alumIds: [], storyId: "r1" }, actor)).status).toBe(400);
    expect((await handleOutreachAction({ intent: "addAlums", alumIds: ["a1"] }, actor)).status).toBe(400);
  });

  it("returns history or 404", async () => {
    vi.mocked(loadAlumHistory).mockResolvedValueOnce({ statusChanges: [], others: [] }).mockResolvedValueOnce(null);
    expect((await handleOutreachAction({ intent: "history", taskId: "t1" }, actor)).status).toBe(200);
    expect((await handleOutreachAction({ intent: "history", taskId: "t1" }, actor)).status).toBe(404);
  });

  it("drafts with the sender name and the raw flag", async () => {
    vi.mocked(prepareOutreachEmail).mockResolvedValue({ subject: "s" } as never);
    await handleOutreachAction({ intent: "emailDraft", taskId: "t1", raw: true }, actor);
    expect(prepareOutreachEmail).toHaveBeenCalledWith("t1", "Grace Hopper", { raw: true });
  });

  it("sends per card with one compose id and reports failures without stopping", async () => {
    vi.mocked(sendOutreachEmail)
      .mockResolvedValueOnce({ queued: true, deduped: false, statusMoved: true })
      .mockRejectedValueOnce(new OutreachEmailError("This alum has no email address on file", 409));
    const res = await handleOutreachAction({ intent: "emailSend", taskIds: ["t1", "t2"], composeId: "c1", subject: "S", body: "B" }, actor);
    expect(res.body).toMatchObject({ sent: 1, failed: 1 });
    expect(vi.mocked(sendOutreachEmail).mock.calls.map((c) => c[0].composeId)).toEqual(["c1", "c1"]);
  });

  it("rejects a send with no cards or too many", async () => {
    expect((await handleOutreachAction({ intent: "emailSend", taskIds: [] }, actor)).status).toBe(400);
    const many = Array.from({ length: 201 }, (_, i) => `t${i}`);
    expect((await handleOutreachAction({ intent: "emailSend", taskIds: many }, actor)).status).toBe(400);
  });

  it("turns a known error into its status", async () => {
    vi.mocked(prepareOutreachEmail).mockRejectedValue(new OutreachEmailError("Card not found", 404));
    expect(await handleOutreachAction({ intent: "emailDraft", taskId: "t1" }, actor)).toEqual({ status: 404, body: { error: "Card not found" } });
  });
});
