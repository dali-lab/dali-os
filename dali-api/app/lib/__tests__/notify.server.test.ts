import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/outbound.server", () => ({
  enqueueOutbound: vi.fn(),
  drainNow: vi.fn(),
}));
vi.mock("~/slack/lib/slack-client", () => ({ slackConfigured: vi.fn() }));
vi.mock("~/lib/app-env", () => ({
  getAppEnv: vi.fn(),
  getFrontendUrl: vi.fn(() => "https://os.dali.dartmouth.edu"),
}));

import { prisma } from "~/lib/db.server";
import { enqueueOutbound } from "~/lib/outbound.server";
import { slackConfigured } from "~/slack/lib/slack-client";
import { getAppEnv } from "~/lib/app-env";
import { notify } from "~/lib/notify.server";
import { EVENT_TYPES } from "~/lib/notification-events";

const mockPrisma = prisma as unknown as Record<
  string,
  Record<string, ReturnType<typeof vi.fn>>
>;
const mockEnqueue = enqueueOutbound as unknown as ReturnType<typeof vi.fn>;
const mockSlackConfigured = slackConfigured as unknown as ReturnType<typeof vi.fn>;
const mockGetAppEnv = getAppEnv as unknown as ReturnType<typeof vi.fn>;

// notify() now routes email/Slack through the outbox — it enqueues instead of
// calling sendEmail/sendDm directly, and the drain (not notify) stamps
// emailedAt/slackDmAt. These helpers read the enqueued payloads by channel.
const emailCalls = () =>
  mockEnqueue.mock.calls.map((c) => c[0]).filter((a) => a.channel === "email");
const slackCalls = () =>
  mockEnqueue.mock.calls.map((c) => c[0]).filter((a) => a.channel === "slack_dm");

function user(id: string, overrides: Record<string, unknown> = {}) {
  return {
    id,
    firstName: id,
    daliEmail: `${id}@dali.dartmouth.edu`,
    dartmouthEmail: null,
    personalEmail: null,
    netId: null,
    slackUserId: null,
    daliMember: { id: `m-${id}` },
    partnerContact: null,
    ...overrides,
  };
}

beforeEach(() => {
  vi.resetAllMocks();
  delete process.env.NOTIFY_SLACK_DM_OVERRIDE;
  mockGetAppEnv.mockReturnValue("prod");
  mockPrisma.notificationPreference.findMany.mockResolvedValue([]);
  mockPrisma.user.findMany.mockResolvedValue([]);
  // notify() resolves its copy from the template store; no rows means every
  // notification keeps the registry's own wording, which is what these assertions
  // describe.
  mockPrisma.emailTemplate.findMany.mockResolvedValue([]);
  mockPrisma.notification.findMany.mockResolvedValue([]); // no coalesce suppression by default
  mockPrisma.notification.update.mockResolvedValue({}); // merge path awaits + .catch()es this
  mockPrisma.notification.createManyAndReturn.mockImplementation(
    ({ data }: { data: { recipientUserId: string }[] }) =>
      Promise.resolve(
        data.map((d, i) => ({ id: `n-${i}`, recipientUserId: d.recipientUserId })),
      ),
  );
  mockEnqueue.mockResolvedValue({ id: "om-x", deduped: false });
  mockSlackConfigured.mockReturnValue(true);
});

describe("notify", () => {
  it("no-ops on an empty recipient list", async () => {
    const res = await notify({
      eventType: "education.discussion",
      message: { title: "T" },
      recipients: [],
    });
    expect(res).toEqual({ inApp: 0, emailed: 0, slackDmed: 0 });
    expect(mockPrisma.notification.createManyAndReturn).not.toHaveBeenCalled();
  });

  it("applies registry defaults when no preference rows exist (default-Off event)", async () => {
    mockPrisma.user.findMany.mockResolvedValue([user("u1"), user("u2")]);
    const res = await notify({
      eventType: "education.discussion",
      message: { title: "New reply" },
      recipients: [{ userId: "u1" }, { userId: "u2" }],
    });
    expect(res).toEqual({ inApp: 2, emailed: 0, slackDmed: 0 });
    expect(mockPrisma.notification.createManyAndReturn).toHaveBeenCalledTimes(1);
    expect(mockEnqueue).not.toHaveBeenCalled();
  });

  it("enqueues an email by default for Instant-default events", async () => {
    mockPrisma.user.findMany.mockResolvedValue([user("u1")]);
    const res = await notify({
      eventType: "education.announcement",
      message: { title: "Announcement", body: "Hello" },
      recipients: [{ userId: "u1" }],
    });
    expect(res.emailed).toBe(1);
    const email = emailCalls()[0];
    expect(email).toMatchObject({
      channel: "email",
      purpose: "General",
      target: "u1@dali.dartmouth.edu",
      subject: "Announcement",
      // links the in-app row so the drain can stamp emailedAt on delivery
      notificationId: "n-0",
    });
    // Every instant email carries its own off-switch path.
    expect(email.bodyHtml).toContain("https://os.dali.dartmouth.edu/settings/notifications");
  });

  it("emails portal students by the outside default and links their own settings page", async () => {
    mockPrisma.user.findMany.mockResolvedValue([
      user("u1"),
      user("u2", { daliEmail: null, dartmouthEmail: "u2@dartmouth.edu", daliMember: null }),
    ]);
    const res = await notify({
      eventType: "education.assignment",
      message: { title: "New assignment" },
      recipients: [{ userId: "u1" }, { userId: "u2" }],
    });
    expect(res).toEqual({ inApp: 2, emailed: 1, slackDmed: 0 });
    expect(emailCalls()).toHaveLength(1);
    expect(emailCalls()[0].target).toBe("u2@dartmouth.edu");
    expect(emailCalls()[0].bodyHtml).toContain(
      "https://os.dali.dartmouth.edu/portal/settings#notifications",
    );
    expect(emailCalls()[0].bodyText).toContain("/portal/settings#notifications");
  });

  it("points a partner's email footer at the partner settings page", async () => {
    mockPrisma.user.findMany.mockResolvedValue([
      user("p1", {
        daliEmail: null,
        personalEmail: "p1@example.com",
        daliMember: null,
        partnerContact: { id: "c1" },
      }),
    ]);
    await notify({
      eventType: "collab.comment_reply",
      message: { title: "New reply" },
      recipients: [{ userId: "p1" }],
    });
    expect(emailCalls()).toHaveLength(1);
    expect(emailCalls()[0].bodyHtml).toContain(
      "https://os.dali.dartmouth.edu/partner/settings#notifications",
    );
  });

  it("lets an outside user's saved preference beat the outside default", async () => {
    mockPrisma.user.findMany.mockResolvedValue([
      user("u2", { daliEmail: null, dartmouthEmail: "u2@dartmouth.edu", daliMember: null }),
    ]);
    mockPrisma.notificationPreference.findMany.mockResolvedValue([
      {
        userId: "u2",
        eventType: "education.assignment",
        inApp: true,
        slackDm: false,
        digestFrequency: "Off",
      },
    ]);
    const res = await notify({
      eventType: "education.assignment",
      message: { title: "New assignment" },
      recipients: [{ userId: "u2" }],
    });
    expect(res).toEqual({ inApp: 1, emailed: 0, slackDmed: 0 });
  });

  it("honors explicit preference rows over defaults in a mixed fan-out", async () => {
    mockPrisma.user.findMany.mockResolvedValue([user("u1"), user("u2")]);
    // u1 opted out of email for an Instant-default event; u2 keeps the default.
    mockPrisma.notificationPreference.findMany.mockResolvedValue([
      {
        userId: "u1",
        eventType: "education.announcement",
        inApp: true,
        slackDm: false,
        digestFrequency: "Off",
      },
    ]);
    const res = await notify({
      eventType: "education.announcement",
      message: { title: "T" },
      recipients: [{ userId: "u1" }, { userId: "u2" }],
    });
    expect(res).toEqual({ inApp: 2, emailed: 1, slackDmed: 0 });
    expect(emailCalls()).toHaveLength(1);
    expect(emailCalls()[0].target).toBe("u2@dali.dartmouth.edu");
  });

  it("forces in-app when a digest is selected — digests are built from in-app rows", async () => {
    mockPrisma.user.findMany.mockResolvedValue([user("u1")]);
    mockPrisma.notificationPreference.findMany.mockResolvedValue([
      {
        userId: "u1",
        eventType: "education.discussion",
        inApp: false, // opted out of the bell…
        slackDm: false,
        digestFrequency: "Daily", // …but subscribed to the digest
      },
    ]);
    const res = await notify({
      eventType: "education.discussion",
      message: { title: "T" },
      recipients: [{ userId: "u1" }],
    });
    expect(res.inApp).toBe(1); // row exists for the digest to pick up
    expect(emailCalls()).toHaveLength(0); // Daily ≠ Instant
  });

  it("forces in-app for lockedInApp events despite an opt-out row", async () => {
    mockPrisma.user.findMany.mockResolvedValue([user("u1")]);
    mockPrisma.notificationPreference.findMany.mockResolvedValue([
      {
        userId: "u1",
        eventType: "meeting.invite",
        inApp: false,
        slackDm: false,
        digestFrequency: "Off",
      },
    ]);
    const res = await notify({
      eventType: "meeting.invite",
      message: { title: "Meeting invite", scheduledMeetingId: "m1" },
      recipients: [{ userId: "u1" }],
    });
    expect(res.inApp).toBe(1);
  });

  it("writes the announcement id onto every recipient's row", async () => {
    mockPrisma.user.findMany.mockResolvedValue([user("u1"), user("u2")]);
    await notify({
      eventType: "announcement",
      message: { title: "Sign the agreement", announcementId: "sa-9" },
      recipients: [{ userId: "u1" }, { userId: "u2" }],
    });
    const { data } = mockPrisma.notification.createManyAndReturn.mock.calls[0][0];
    expect(data.map((d: { announcementId: string | null }) => d.announcementId)).toEqual(["sa-9", "sa-9"]);
  });

  it("stamps eventType and registry kind, honoring per-recipient overrides", async () => {
    mockPrisma.user.findMany.mockResolvedValue([user("u1"), user("u2")]);
    await notify({
      eventType: "hiring.interview_assigned",
      createdByUserId: "core-1",
      message: { title: "Interview assigned" },
      recipients: [
        { userId: "u1", title: "Interview: Ada", interviewAssignmentId: "ia-1" },
        { userId: "u2", interviewAssignmentId: "ia-2" },
      ],
    });
    const { data } = mockPrisma.notification.createManyAndReturn.mock.calls[0][0];
    expect(data).toHaveLength(2);
    expect(data[0]).toMatchObject({
      recipientUserId: "u1",
      createdByUserId: "core-1",
      eventType: "hiring.interview_assigned",
      kind: "General",
      title: "Interview: Ada",
      interviewAssignmentId: "ia-1",
    });
    expect(data[1]).toMatchObject({
      recipientUserId: "u2",
      title: "Interview assigned",
      interviewAssignmentId: "ia-2",
    });
  });

  it("dedupes recipients by userId", async () => {
    mockPrisma.user.findMany.mockResolvedValue([user("u1")]);
    const res = await notify({
      eventType: "education.discussion",
      message: { title: "T" },
      recipients: [{ userId: "u1" }, { userId: "u1", title: "dupe" }],
    });
    expect(res.inApp).toBe(1);
  });

  it("enqueues one email per instant recipient (delivery/retry is the drain's job)", async () => {
    mockPrisma.user.findMany.mockResolvedValue([user("u1"), user("u2")]);
    const res = await notify({
      eventType: "education.announcement",
      message: { title: "T" },
      recipients: [{ userId: "u1" }, { userId: "u2" }],
    });
    expect(res).toEqual({ inApp: 2, emailed: 2, slackDmed: 0 });
    expect(emailCalls().map((c) => c.target).sort()).toEqual([
      "u1@dali.dartmouth.edu",
      "u2@dali.dartmouth.edu",
    ]);
  });

  it("never emails externalEmail events, even with an Instant row", async () => {
    mockPrisma.user.findMany.mockResolvedValue([user("u1")]);
    mockPrisma.notificationPreference.findMany.mockResolvedValue([
      {
        userId: "u1",
        eventType: "education.decision",
        inApp: true,
        slackDm: false,
        digestFrequency: "Instant",
      },
    ]);
    const res = await notify({
      eventType: "education.decision",
      message: { title: "You're in" },
      recipients: [{ userId: "u1" }],
    });
    expect(res.emailed).toBe(0);
    expect(emailCalls()).toHaveLength(0);
  });

  it("emails the address the member chose (User.email) before any work address", async () => {
    mockPrisma.user.findMany.mockResolvedValue([
      user("u1", { email: "ada@example.com", personalEmail: "old@example.com" }),
    ]);
    await notify({ eventType: "education.announcement", message: { title: "T" }, recipients: [{ userId: "u1" }] });
    expect(emailCalls()[0].target).toBe("ada@example.com");
  });

  it("falls back to the old address chain when User.email is empty", async () => {
    mockPrisma.user.findMany.mockResolvedValue([user("u1", { email: null })]);
    await notify({ eventType: "education.announcement", message: { title: "T" }, recipients: [{ userId: "u1" }] });
    expect(emailCalls()[0].target).toBe("u1@dali.dartmouth.edu");
  });

  it("selects User.email so the chosen address is available", async () => {
    mockPrisma.user.findMany.mockResolvedValue([user("u1")]);
    await notify({ eventType: "education.announcement", message: { title: "T" }, recipients: [{ userId: "u1" }] });
    expect(mockPrisma.user.findMany.mock.calls[0][0].select).toMatchObject({ email: true });
  });

  it("ccDartmouth ignores User.email and keeps both work addresses", async () => {
    mockPrisma.user.findMany.mockResolvedValue([
      user("u1", { email: "ada@example.com", dartmouthEmail: "ada@dartmouth.edu" }),
    ]);
    await notify({
      eventType: "education.announcement",
      message: { title: "T", ccDartmouth: true },
      recipients: [{ userId: "u1" }],
    });
    expect(emailCalls()[0].target).toBe("u1@dali.dartmouth.edu, ada@dartmouth.edu");
  });

  it("ccDartmouth: emails both the DALI and Dartmouth addresses in one message", async () => {
    mockPrisma.user.findMany.mockResolvedValue([
      user("u1", { dartmouthEmail: "ada@dartmouth.edu" }),
    ]);
    await notify({
      eventType: "education.announcement",
      message: { title: "T", ccDartmouth: true },
      recipients: [{ userId: "u1" }],
    });
    expect(emailCalls()[0].target).toBe("u1@dali.dartmouth.edu, ada@dartmouth.edu");
  });

  it("ccDartmouth: derives the Dartmouth address from netId, excluding personal", async () => {
    mockPrisma.user.findMany.mockResolvedValue([
      user("u1", { netId: "f00abc", personalEmail: "ada@gmail.com" }),
    ]);
    await notify({
      eventType: "education.announcement",
      message: { title: "T", ccDartmouth: true },
      recipients: [{ userId: "u1" }],
    });
    expect(emailCalls()[0].target).toBe("u1@dali.dartmouth.edu, f00abc@dartmouth.edu");
  });

  it("ccDartmouth: sends only the DALI address when no Dartmouth address resolves", async () => {
    mockPrisma.user.findMany.mockResolvedValue([user("u1")]); // no dartmouthEmail, no netId
    await notify({
      eventType: "education.announcement",
      message: { title: "T", ccDartmouth: true },
      recipients: [{ userId: "u1" }],
    });
    expect(emailCalls()[0].target).toBe("u1@dali.dartmouth.edu");
  });

  it("falls back to netId@dartmouth.edu for portal students", async () => {
    mockPrisma.user.findMany.mockResolvedValue([
      user("u1", { daliEmail: null, netId: "f00xyz" }),
    ]);
    await notify({
      eventType: "education.announcement",
      message: { title: "T" },
      recipients: [{ userId: "u1" }],
    });
    expect(emailCalls()[0].target).toBe("f00xyz@dartmouth.edu");
  });

  it("enqueues Slack DMs in prod when the pref is on and slackUserId is set", async () => {
    mockPrisma.user.findMany.mockResolvedValue([
      user("u1", { slackUserId: "U123" }),
      user("u2"), // no slackUserId — silently skipped
    ]);
    mockPrisma.notificationPreference.findMany.mockResolvedValue([
      { userId: "u1", eventType: "education.discussion", inApp: true, slackDm: true, digestFrequency: "Off" },
      { userId: "u2", eventType: "education.discussion", inApp: true, slackDm: true, digestFrequency: "Off" },
    ]);
    const res = await notify({
      eventType: "education.discussion",
      message: { title: "T", link: "/x" },
      recipients: [{ userId: "u1" }, { userId: "u2" }],
    });
    expect(res.slackDmed).toBe(1);
    expect(slackCalls()).toHaveLength(1);
    expect(slackCalls()[0].target).toBe("U123");
    expect(slackCalls()[0].slackText).toContain("*T*");
  });

  it("skips Slack DMs off-prod unless the override is set", async () => {
    mockGetAppEnv.mockReturnValue("staging");
    mockPrisma.user.findMany.mockResolvedValue([user("u1", { slackUserId: "U123" })]);
    mockPrisma.notificationPreference.findMany.mockResolvedValue([
      { userId: "u1", eventType: "education.discussion", inApp: true, slackDm: true, digestFrequency: "Off" },
    ]);

    let res = await notify({
      eventType: "education.discussion",
      message: { title: "T" },
      recipients: [{ userId: "u1" }],
    });
    expect(res.slackDmed).toBe(0);
    expect(slackCalls()).toHaveLength(0);

    process.env.NOTIFY_SLACK_DM_OVERRIDE = "1";
    res = await notify({
      eventType: "education.discussion",
      message: { title: "T" },
      recipients: [{ userId: "u1" }],
    });
    expect(res.slackDmed).toBe(1);
  });

  it("warns when prod drops Slack DMs because Slack is not configured", async () => {
    mockGetAppEnv.mockReturnValue("prod");
    mockSlackConfigured.mockReturnValue(false);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    mockPrisma.user.findMany.mockResolvedValue([user("u1", { slackUserId: "U123" })]);
    const res = await notify({
      eventType: "task.due_reminder",
      message: { title: "Task due" },
      recipients: [{ userId: "u1" }],
    });
    expect(res.slackDmed).toBe(0);
    expect(slackCalls()).toHaveLength(0);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("SLACK_BOT_TOKEN is not set"));
    warn.mockRestore();
  });

  it("does not warn about Slack when nobody wanted a DM", async () => {
    mockGetAppEnv.mockReturnValue("prod");
    mockSlackConfigured.mockReturnValue(false);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    mockPrisma.user.findMany.mockResolvedValue([user("u1")]);
    await notify({
      eventType: "task.due_reminder",
      message: { title: "Task due" },
      recipients: [{ userId: "u1" }],
    });
    expect(warn).not.toHaveBeenCalledWith(expect.stringContaining("SLACK_BOT_TOKEN"));
    warn.mockRestore();
  });

  it("uses task.due_reminder's Slack-on default without any preference row", async () => {
    mockPrisma.user.findMany.mockResolvedValue([user("u1", { slackUserId: "U123" })]);
    const res = await notify({
      eventType: "task.due_reminder",
      message: { title: "Task due" },
      recipients: [{ userId: "u1" }],
    });
    expect(res.slackDmed).toBe(1);
  });

  it("passes per-recipient ics on the email enqueue but keeps it off the row insert", async () => {
    mockPrisma.user.findMany.mockResolvedValue([user("u1")]);
    mockPrisma.notificationPreference.findMany.mockResolvedValue([
      {
        userId: "u1",
        eventType: "meeting.invite",
        inApp: true,
        slackDm: false,
        digestFrequency: "Instant",
      },
    ]);

    const res = await notify({
      eventType: "meeting.invite",
      message: { title: "Meeting invite: Sync" },
      recipients: [{ userId: "u1", ics: "BEGIN:VCALENDAR\r\nEND:VCALENDAR" }],
    });

    expect(res.emailed).toBe(1);
    expect(emailCalls()).toHaveLength(1);
    expect(emailCalls()[0].ics).toBe("BEGIN:VCALENDAR\r\nEND:VCALENDAR");
    const inserted =
      mockPrisma.notification.createManyAndReturn.mock.calls[0][0].data[0];
    expect("ics" in inserted).toBe(false);
  });

  it("drops the redundant in-body title for an announcement that carries a body", async () => {
    mockPrisma.user.findMany.mockResolvedValue([user("u1")]);
    await notify({
      eventType: "announcement",
      message: { title: "Lab news", body: "The actual message." },
      recipients: [{ userId: "u1" }],
    });
    const email = emailCalls()[0];
    expect(email.subject).toBe("Lab news"); // title still carried by the subject
    expect(email.bodyHtml).not.toContain("Lab news</h1>");
    expect(email.bodyHtml).toContain("The actual message.");
  });

  it("keeps the in-body title for a body-less announcement (never an empty email)", async () => {
    mockPrisma.user.findMany.mockResolvedValue([user("u1")]);
    await notify({
      eventType: "announcement",
      message: { title: "Lab meeting moved to 5pm" },
      recipients: [{ userId: "u1" }],
    });
    expect(emailCalls()[0].bodyHtml).toContain(
      "Lab meeting moved to 5pm</h1>",
    );
  });

  it("keeps the in-body title for non-announcement events even with a body", async () => {
    mockPrisma.user.findMany.mockResolvedValue([user("u1")]);
    await notify({
      eventType: "education.announcement",
      message: { title: "Course update", body: "Details here." },
      recipients: [{ userId: "u1" }],
    });
    expect(emailCalls()[0].bodyHtml).toContain("Course update</h1>");
  });

  it("renders a rich HTML body and an attached-form CTA button in the email", async () => {
    mockPrisma.user.findMany.mockResolvedValue([user("u1")]);
    await notify({
      eventType: "announcement",
      message: {
        title: "Please sign",
        bodyHtml: '<p>Read <a href="https://x.com">this</a> first.</p>',
        link: "/forms/fill/tok123",
        linkLabel: "Open the form",
      },
      recipients: [{ userId: "u1" }],
    });
    const html = emailCalls()[0].bodyHtml;
    // Rich body link survives sanitization with safe target/rel.
    expect(html).toContain('href="https://x.com"');
    expect(html).toContain('rel="noopener noreferrer nofollow"');
    // CTA button points at the absolutized form fill URL with the custom label.
    expect(html).toContain("https://os.dali.dartmouth.edu/forms/fill/tok123");
    expect(html).toContain("Open the form");
    // Body present → the duplicate title heading is suppressed.
    expect(html).not.toContain("Please sign</h1>");
  });

  it("carries no greeting and no area label", async () => {
    mockPrisma.user.findMany.mockResolvedValue([user("u1")]);
    await notify({
      eventType: "education.announcement",
      message: { title: "Announcement", body: "Hello" },
      recipients: [{ userId: "u1" }],
    });
    const { bodyHtml, bodyText } = emailCalls()[0];
    expect(bodyHtml).not.toContain(`>${EVENT_TYPES["education.announcement"].area}</td>`);
    expect(bodyHtml).not.toContain("Hi u1");
    expect(bodyText).not.toContain("Hi u1");
  });

  it("plumbs details, quote and secondary link into the email, absolutizing the link", async () => {
    mockPrisma.user.findMany.mockResolvedValue([user("u1")]);
    await notify({
      eventType: "education.announcement",
      message: {
        title: "Announcement",
        details: [{ label: "When", value: "Mon 3pm" }],
        quote: { text: "See you there", by: "Bo" },
        secondaryLink: { href: "/rsvp/no", label: "Not going" },
      },
      recipients: [{ userId: "u1" }],
    });
    const { bodyHtml, bodyText } = emailCalls()[0];
    expect(bodyHtml).toContain("Mon 3pm");
    expect(bodyHtml).toContain("See you there");
    expect(bodyHtml).toContain('href="https://os.dali.dartmouth.edu/rsvp/no"');
    expect(bodyText).toContain("When: Mon 3pm");
  });

  it("lets a per-recipient block beat the message-wide one", async () => {
    mockPrisma.user.findMany.mockResolvedValue([user("u1")]);
    await notify({
      eventType: "education.announcement",
      message: { title: "Announcement", details: [{ label: "When", value: "Mon" }] },
      recipients: [{ userId: "u1", details: [{ label: "When", value: "Tue" }] }],
    });
    const { bodyHtml } = emailCalls()[0];
    expect(bodyHtml).toContain("Tue");
    expect(bodyHtml).not.toContain("Mon");
  });

  it("renders no opt-in blocks when none are set", async () => {
    mockPrisma.user.findMany.mockResolvedValue([user("u1")]);
    await notify({
      eventType: "education.announcement",
      message: { title: "Announcement", body: "Hello" },
      recipients: [{ userId: "u1" }],
    });
    expect(emailCalls()[0].bodyHtml).not.toContain('width="56"');
    expect(emailCalls()[0].bodyHtml).not.toContain("#00adab");
  });
});

describe("notify — coalescing / merge", () => {
  // task.comment has coalesceWindowMs + coalesceNoun "comment". When a recent
  // row for the same (recipient, eventType, link) exists, the burst merges into
  // it instead of writing a new row.
  it("merges into an existing row instead of writing a new one", async () => {
    mockPrisma.user.findMany.mockResolvedValue([user("u1")]);
    mockPrisma.notification.findMany.mockResolvedValue([{ id: "existing-1", recipientUserId: "u1", link: "/t/1", coalesceCount: 1 }]);

    const res = await notify({
      eventType: "task.comment",
      message: { title: "New comment on: Task X", body: "second comment", link: "/t/1" },
      recipients: [{ userId: "u1" }],
    });

    // No fresh in-app row, no email/Slack — only the existing row is updated.
    expect(mockPrisma.notification.createManyAndReturn).not.toHaveBeenCalled();
    expect(mockEnqueue).not.toHaveBeenCalled();
    expect(res.inApp).toBe(0);

    expect(mockPrisma.notification.update).toHaveBeenCalledTimes(1);
    const { where, data } = mockPrisma.notification.update.mock.calls[0][0];
    expect(where).toEqual({ id: "existing-1" });
    // Re-lit unread, bumped to top, count incremented, preview refreshed.
    expect(data.readAt).toBeNull();
    expect(data.createdAt).toBeInstanceOf(Date);
    expect(data.coalesceCount).toEqual({ increment: 1 });
    expect(data.body).toBe("2 new comments · latest: second comment");
    expect(data.title).toBe("New comment on: Task X");
  });

  it("writes a fresh row when nothing recent exists (no suppression)", async () => {
    mockPrisma.user.findMany.mockResolvedValue([user("u1")]);
    mockPrisma.notification.findMany.mockResolvedValue([]);

    await notify({
      eventType: "task.comment",
      message: { title: "New comment on: Task X", body: "first comment", link: "/t/1" },
      recipients: [{ userId: "u1" }],
    });

    expect(mockPrisma.notification.update).not.toHaveBeenCalled();
    expect(mockPrisma.notification.createManyAndReturn).toHaveBeenCalledTimes(1);
  });

  it("looks up recent rows once for many recipients and merges into the newest", async () => {
    mockPrisma.user.findMany.mockResolvedValue([user("u1"), user("u2"), user("u3")]);
    mockPrisma.notification.findMany.mockResolvedValue([
      { id: "newest", recipientUserId: "u1", link: "/t/1", coalesceCount: 2 },
      { id: "older", recipientUserId: "u1", link: "/t/1", coalesceCount: 7 },
    ]);

    await notify({
      eventType: "task.comment",
      message: { title: "New comment on: Task X", body: "again", link: "/t/1" },
      recipients: [{ userId: "u1" }, { userId: "u2" }, { userId: "u3" }],
    });

    expect(mockPrisma.notification.findMany).toHaveBeenCalledTimes(1);
    expect(mockPrisma.notification.findMany.mock.calls[0][0].orderBy).toEqual({ createdAt: "desc" });
    expect(mockPrisma.notification.update).toHaveBeenCalledTimes(1);
    expect(mockPrisma.notification.update.mock.calls[0][0].where).toEqual({ id: "newest" });
    const created = mockPrisma.notification.createManyAndReturn.mock.calls[0][0].data;
    expect(created.map((d: { recipientUserId: string }) => d.recipientUserId)).toEqual(["u2", "u3"]);
  });

  it("reflects the running count in the merged body", async () => {
    mockPrisma.user.findMany.mockResolvedValue([user("u1")]);
    mockPrisma.notification.findMany.mockResolvedValue([{ id: "existing-1", recipientUserId: "u1", link: "/t/1", coalesceCount: 4 }]);

    await notify({
      eventType: "task.comment",
      message: { title: "New comment on: Task X", body: "fifth comment", link: "/t/1" },
      recipients: [{ userId: "u1" }],
    });

    const { data } = mockPrisma.notification.update.mock.calls[0][0];
    expect(data.body).toBe("5 new comments · latest: fifth comment");
  });
});

describe("notify — operator-editable copy", () => {
  it("composes the title and body from the template when the caller passes vars", async () => {
    mockPrisma.user.findMany.mockResolvedValue([user("u1")]);
    await notify({
      eventType: "task.assigned",
      message: {
        vars: { itemTitle: "Ship it", contextName: "DALI OS" },
        link: "/t/1",
      },
      recipients: [{ userId: "u1" }],
    });
    const { data } = mockPrisma.notification.createManyAndReturn.mock.calls[0][0];
    expect(data[0].title).toBe("Task assigned: Ship it");
    expect(data[0].body).toBe("In DALI OS.");
  });

  it("uses the operator's wording once they have written some", async () => {
    mockPrisma.user.findMany.mockResolvedValue([user("u1")]);
    mockPrisma.emailTemplate.findMany.mockResolvedValue([
      {
        key: "notify:task.assigned",
        subject: "You picked up {{itemTitle}}",
        body: "Over in {{contextName}}.",
      },
    ]);
    await notify({
      eventType: "task.assigned",
      message: { vars: { itemTitle: "Ship it", contextName: "DALI OS" } },
      recipients: [{ userId: "u1" }],
    });
    const { data } = mockPrisma.notification.createManyAndReturn.mock.calls[0][0];
    expect(data[0].title).toBe("You picked up Ship it");
    expect(data[0].body).toBe("Over in DALI OS.");
  });

  it("applies one edit to the in-app row AND the email, so the two can't drift", async () => {
    mockPrisma.user.findMany.mockResolvedValue([user("u1")]);
    mockPrisma.emailTemplate.findMany.mockResolvedValue([
      {
        key: "notify:education.announcement",
        subject: "News from {{itemTitle}}",
        body: "",
      },
    ]);
    await notify({
      eventType: "education.announcement",
      message: { vars: { itemTitle: "Intro to UX" }, body: "Class is cancelled." },
      recipients: [{ userId: "u1" }],
    });
    const { data } = mockPrisma.notification.createManyAndReturn.mock.calls[0][0];
    expect(data[0].title).toBe("News from Intro to UX");
    // Instant-default event, so the same wording is the email subject.
    expect(emailCalls()[0].subject).toBe("News from Intro to UX");
  });

  it("lets a caller-supplied title win, which is what keeps announcements authored per send", async () => {
    mockPrisma.user.findMany.mockResolvedValue([user("u1")]);
    await notify({
      eventType: "announcement",
      message: { title: "Pizza in the lab", body: "Now." },
      recipients: [{ userId: "u1" }],
    });
    expect(emailCalls()[0].subject).toBe("Pizza in the lab");
  });

  it("picks the right message when one event type says several things", async () => {
    mockPrisma.user.findMany.mockResolvedValue([user("u1")]);
    await notify({
      eventType: "meeting.cancelled",
      message: { copyKey: "meeting.removed", vars: { itemTitle: "Weekly Core" } },
      recipients: [{ userId: "u1" }],
    });
    const { data } = mockPrisma.notification.createManyAndReturn.mock.calls[0][0];
    expect(data[0].title).toBe("Removed from meeting: Weekly Core");
  });

  it("renders per-recipient vars, so one send can say different things to each person", async () => {
    mockPrisma.user.findMany.mockResolvedValue([user("u1"), user("u2")]);
    await notify({
      eventType: "staffing.assigned",
      message: { vars: { itemTitle: "Course Scheduler" } },
      recipients: [
        { userId: "u1", vars: { itemDetail: "Design — P2, 26F." } },
        { userId: "u2", vars: { itemDetail: "Engineering — P1, 26F." } },
      ],
    });
    const { data } = mockPrisma.notification.createManyAndReturn.mock.calls[0][0];
    const byUser = Object.fromEntries(
      data.map((d: { recipientUserId: string; title: string; body: string }) => [
        d.recipientUserId,
        d,
      ]),
    );
    expect(byUser.u1.title).toBe("You're on Course Scheduler");
    expect(byUser.u1.body).toBe("Design — P2, 26F.");
    expect(byUser.u2.body).toBe("Engineering — P1, 26F.");
  });
});

describe("task.status_changed opt-in", () => {
  it("defaults off in-app so board moves don't fill the inbox", () => {
    expect(EVENT_TYPES["task.status_changed"].defaults).toEqual({
      inApp: false,
      desktop: false,
      slackDm: false,
      email: "Off",
    });
  });

  it("is no longer joined by a sprint wrap-up event", () => {
    expect("project.sprint_closed" in EVENT_TYPES).toBe(false);
  });
});

describe("community.event_nearby opt-in", () => {
  it("defaults off on every channel", () => {
    expect(EVENT_TYPES["community.event_nearby"].defaults).toEqual({
      inApp: false,
      desktop: false,
      slackDm: false,
      email: "Off",
    });
  });

  const send = (recipients: string[]) =>
    notify({
      eventType: "community.event_nearby",
      message: { title: "Ada is hosting an event near you", dedupKey: "community.event_nearby:ev1" },
      recipients: recipients.map((userId) => ({ userId })),
    });

  it("reaches nobody who has no preference row", async () => {
    mockPrisma.user.findMany.mockResolvedValue([user("u1"), user("u2")]);
    const result = await send(["u1", "u2"]);
    expect(result).toEqual({ inApp: 0, emailed: 0, slackDmed: 0 });
    expect(mockPrisma.notification.create).not.toHaveBeenCalled();
    expect(mockPrisma.notification.createManyAndReturn).not.toHaveBeenCalled();
    expect(mockEnqueue).not.toHaveBeenCalled();
  });

  it("reaches a member who turned it on, once", async () => {
    mockPrisma.user.findMany.mockResolvedValue([user("u1"), user("u2")]);
    mockPrisma.notificationPreference.findMany.mockResolvedValue([
      { userId: "u1", eventType: "community.event_nearby", inApp: true, slackDm: false, digestFrequency: null },
    ]);
    const result = await send(["u1", "u2"]);
    expect(result.inApp).toBe(1);
    expect(mockPrisma.notification.createManyAndReturn).toHaveBeenCalledTimes(1);
    const arg = mockPrisma.notification.createManyAndReturn.mock.calls[0][0];
    expect(arg.skipDuplicates).toBe(true);
    expect(arg.data).toHaveLength(1);
    expect(arg.data[0]).toMatchObject({
      recipientUserId: "u1",
      dedupKey: "community.event_nearby:ev1",
    });
  });

  function threeSubscribers() {
    mockPrisma.user.findMany.mockResolvedValue([user("u1"), user("u2"), user("u3")]);
    mockPrisma.notificationPreference.findMany.mockResolvedValue(
      ["u1", "u2", "u3"].map((userId) => ({
        userId,
        eventType: "community.event_nearby",
        inApp: true,
        slackDm: false,
        digestFrequency: "Instant",
      })),
    );
    mockPrisma.notification.createManyAndReturn.mockResolvedValue([
      { id: "n1", recipientUserId: "u1" },
      { id: "n3", recipientUserId: "u3" },
    ]);
  }

  it("sends one keyed batch and counts only the in-app rows it created", async () => {
    threeSubscribers();
    const result = await send(["u1", "u2", "u3"]);
    expect(mockPrisma.notification.createManyAndReturn).toHaveBeenCalledTimes(1);
    expect(result.inApp).toBe(2);
  });

  it("still enqueues a deduped recipient's email under its own key, linked to the existing row", async () => {
    threeSubscribers();
    mockPrisma.notification.findMany.mockImplementation(async (args: { where?: { OR?: unknown } }) =>
      args.where?.OR ? [{ id: "n2-old", recipientUserId: "u2" }] : [],
    );
    await send(["u1", "u2", "u3"]);
    const u2 = emailCalls().find((a) => a.recipientUserId === "u2");
    expect(u2).toMatchObject({
      dedupKey: "notif:community.event_nearby:ev1:u2:email",
      notificationId: "n2-old",
    });
  });

  it("retries an email whose enqueue failed after the in-app row was written", async () => {
    threeSubscribers();
    mockEnqueue.mockRejectedValueOnce(new Error("db blip"));
    await expect(send(["u1", "u2", "u3"])).rejects.toThrow("db blip");

    mockEnqueue.mockClear();
    mockPrisma.notification.createManyAndReturn.mockResolvedValue([]);
    const result = await send(["u1", "u2", "u3"]);
    expect(result.inApp).toBe(0);
    expect(emailCalls().map((a) => a.recipientUserId)).toEqual(["u1", "u2", "u3"]);
  });

  it.each([
    { sent: { emailedAt: new Date(), slackDmAt: null }, email: false, slack: true },
    { sent: { emailedAt: null, slackDmAt: new Date() }, email: true, slack: false },
  ])("skips only the channels a deduped row already went out on ($sent)", async ({ sent, email, slack }) => {
    threeSubscribers();
    mockPrisma.user.findMany.mockResolvedValue(["u1", "u2", "u3"].map((id) => user(id, { slackUserId: `S-${id}` })));
    mockPrisma.notificationPreference.findMany.mockResolvedValue(
      ["u1", "u2", "u3"].map((userId) => ({
        userId,
        eventType: "community.event_nearby",
        inApp: true,
        slackDm: true,
        digestFrequency: "Instant",
      })),
    );
    mockPrisma.notification.findMany.mockImplementation(async (args: { where?: { OR?: unknown } }) =>
      args.where?.OR ? [{ id: "n2-old", recipientUserId: "u2", ...sent }] : [],
    );
    await send(["u1", "u2", "u3"]);
    expect(emailCalls().some((a) => a.recipientUserId === "u2")).toBe(email);
    expect(slackCalls().some((a) => a.recipientUserId === "u2")).toBe(slack);
    expect(emailCalls().map((a) => a.recipientUserId)).toEqual(expect.arrayContaining(["u1", "u3"]));
    expect(slackCalls().map((a) => a.recipientUserId)).toEqual(expect.arrayContaining(["u1", "u3"]));
  });

  it("does not count an email the outbox already had", async () => {
    threeSubscribers();
    mockEnqueue.mockImplementation(async (a: { recipientUserId?: string }) =>
      a.recipientUserId === "u2" ? { id: null, deduped: true } : { id: "om", deduped: false },
    );
    expect((await send(["u1", "u2", "u3"])).emailed).toBe(2);
  });
});
