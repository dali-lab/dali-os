import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => {
  const tx = {
    task: { update: vi.fn() },
    taskAssignee: { createMany: vi.fn() },
    taskComment: { create: vi.fn() },
  };
  return {
    tx,
    task: { findUnique: vi.fn() },
    user: { findUnique: vi.fn() },
    $transaction: vi.fn(async (fn: (t: typeof tx) => unknown) => fn(tx)),
  };
});
vi.mock("~/lib/db.server", () => ({ prisma: db }));
vi.mock("~/lib/outbound.server", () => ({ enqueueOutbound: vi.fn() }));
vi.mock("~/projects/lib/task-status.server", () => ({ moveTask: vi.fn() }));
vi.mock("~/projects/lib/task-assignees.server", () => ({ changeTaskAssignees: vi.fn() }));
vi.mock("~/projects/lib/task-comments.server", () => ({ addTaskComment: vi.fn() }));
vi.mock("~/email/lib/templates.server", () => ({ getEmailTemplate: vi.fn() }));

import { enqueueOutbound } from "~/lib/outbound.server";
import { moveTask } from "~/projects/lib/task-status.server";
import { changeTaskAssignees } from "~/projects/lib/task-assignees.server";
import { addTaskComment } from "~/projects/lib/task-comments.server";
import { getEmailTemplate } from "~/email/lib/templates.server";
import { emailTemplateDef } from "~/email/lib/registry";
import { alumniOutreachEmailKey } from "~/lib/outbound-keys.server";
import { prepareOutreachEmail, sendOutreachEmail } from "../outreach-email.server";

const card = (over: Record<string, unknown> = {}, alumOver: Record<string, unknown> = {}) => ({
  id: "t1",
  projectId: "p1",
  status: "Todo",
  alumId: "a1",
  project: { kind: "AlumniOutreach" },
  story: { title: "Panelist" },
  epic: { title: "Winter meetup" },
  assignees: [],
  alum: {
    id: "a1",
    firstName: "Ada",
    lastName: "Lovelace",
    email: "ada@dali.dartmouth.edu",
    daliEmail: "ada@dali.dartmouth.edu",
    personalEmail: "ada@example.edu",
    alumniOnboardedAt: null,
    alumniInvites: [],
    ...alumOver,
  },
  ...over,
});

const args = { taskId: "t1", actorId: "u9", composeId: "c1", subject: "Hello {{firstName}}", body: "Hi {{firstName}},\n\nJoin <b>us</b> as {{role}}.\n\n{{senderName}}" };

beforeEach(() => {
  vi.clearAllMocks();
  db.task.findUnique.mockResolvedValue(card());
  db.user.findUnique.mockResolvedValue({ firstName: "Grace", lastName: "Hopper" });
  vi.mocked(enqueueOutbound).mockResolvedValue({ id: "o1", deduped: false });
  vi.mocked(getEmailTemplate).mockResolvedValue({
    subject: "{{initiative}}: {{role}}",
    body: "Hi {{firstName}}, from {{senderName}}",
  });
});

describe("prepareOutreachEmail", () => {
  it("prefills the template for the card and flags a Dartmouth-only address", async () => {
    db.task.findUnique.mockResolvedValue(card({}, { personalEmail: null }));
    const draft = await prepareOutreachEmail("t1", "Grace Hopper");
    expect(draft).toMatchObject({
      subject: "Winter meetup: Panelist",
      body: "Hi Ada, from Grace Hopper",
      address: "ada@dali.dartmouth.edu",
      dartmouthOnly: true,
      alumName: "Ada Lovelace",
    });
  });

  it("keeps the tokens when asked for the raw template", async () => {
    const draft = await prepareOutreachEmail("t1", "Grace", { raw: true });
    expect(draft.subject).toBe("{{initiative}}: {{role}}");
  });

  it("refuses a card that is not on the outreach board", async () => {
    db.task.findUnique.mockResolvedValue(card({ project: { kind: "Standard" } }));
    await expect(prepareOutreachEmail("t1", "Grace")).rejects.toMatchObject({ status: 404 });
  });
});

describe("sendOutreachEmail", () => {
  it("queues with the registry purpose, the resolver address, the alum as recipient and the compose key", async () => {
    await sendOutreachEmail(args);
    const sent = vi.mocked(enqueueOutbound).mock.calls[0]![0];
    expect(sent).toMatchObject({
      channel: "email",
      purpose: emailTemplateDef("alumni.outreach").purpose,
      dedupKey: alumniOutreachEmailKey("t1", "c1"),
      target: "ada@example.edu",
      recipientUserId: "a1",
      subject: "Hello Ada",
    });
    expect(sent.bodyHtml).toContain("Join &lt;b&gt;us&lt;/b&gt; as Panelist.");
    expect(sent.bodyText).toContain("Grace Hopper");
  });

  it("previews the message after the greeting instead of repeating the subject", async () => {
    await sendOutreachEmail(args);
    const html = vi.mocked(enqueueOutbound).mock.calls[0]![0].bodyHtml as string;
    expect(html).toContain("Join &lt;b&gt;us&lt;/b&gt; as Panelist. Grace Hopper&zwnj;");
  });

  it("sets lastContactedAt, then moves Not asked to Asked through moveTask and logs only the subject", async () => {
    const out = await sendOutreachEmail(args);
    expect(out).toEqual({ queued: true, deduped: false, statusMoved: true });
    expect(db.tx.task.update.mock.calls[0]![0].data).toEqual({
      lastContactedAt: expect.any(Date),
      activityAt: expect.any(Date),
    });
    expect(moveTask).toHaveBeenCalledWith(
      { taskId: "t1", actorId: "u9", status: "InProgress", quiet: true },
      db.tx,
    );
    expect(changeTaskAssignees).not.toHaveBeenCalled();
    expect(addTaskComment).toHaveBeenCalledWith(
      { taskId: "t1", authorId: "u9", body: "Emailed “Hello Ada”", quiet: true },
      db.tx,
    );
  });

  it("assigns the sender through the assignee owner when the card is not moved and has no owner", async () => {
    db.task.findUnique.mockResolvedValue(card({ status: "InReview" }));
    await sendOutreachEmail(args);
    expect(moveTask).not.toHaveBeenCalled();
    expect(changeTaskAssignees).toHaveBeenCalledWith(
      { taskId: "t1", projectId: "p1", actor: { kind: "member", userId: "u9" }, add: ["u9"], offTeam: "skip" },
      db.tx,
    );
  });

  it("moves only Not asked cards and keeps an existing owner", async () => {
    db.task.findUnique.mockResolvedValue(card({ status: "InReview", assignees: [{ userId: "u2" }] }));
    const out = await sendOutreachEmail(args);
    expect(out.statusMoved).toBe(false);
    expect(moveTask).not.toHaveBeenCalled();
    expect(changeTaskAssignees).not.toHaveBeenCalled();
  });

  it("changes nothing when the same compose id is submitted again", async () => {
    vi.mocked(enqueueOutbound).mockResolvedValue({ id: null, deduped: true });
    const out = await sendOutreachEmail(args);
    expect(out).toEqual({ queued: false, deduped: true, statusMoved: false });
    expect(db.$transaction).not.toHaveBeenCalled();
  });

  it("never puts a credential or link in the dedup key", () => {
    expect(alumniOutreachEmailKey("t1", "c1")).toBe("alumni.outreach.email:t1:c1");
  });

  it("rejects an empty subject or message, a missing compose id and an alum with no address", async () => {
    await expect(sendOutreachEmail({ ...args, subject: "  " })).rejects.toMatchObject({ status: 400 });
    await expect(sendOutreachEmail({ ...args, body: "" })).rejects.toMatchObject({ status: 400 });
    await expect(sendOutreachEmail({ ...args, composeId: "" })).rejects.toMatchObject({ status: 400 });
    db.task.findUnique.mockResolvedValue(card({}, { email: null, daliEmail: null, personalEmail: null }));
    await expect(sendOutreachEmail(args)).rejects.toMatchObject({ status: 409 });
    expect(enqueueOutbound).not.toHaveBeenCalled();
  });

  it("refuses a card that is not on the outreach board", async () => {
    db.task.findUnique.mockResolvedValue(card({ project: { kind: "CoreBoard" } }));
    await expect(sendOutreachEmail(args)).rejects.toMatchObject({ status: 404 });
  });
});
