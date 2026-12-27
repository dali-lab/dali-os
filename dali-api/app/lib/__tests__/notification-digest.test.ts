import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/outbound.server", () => ({
  enqueueOutbound: vi.fn(),
  drainNow: vi.fn(),
}));
vi.mock("~/lib/app-env", () => ({
  getFrontendUrl: vi.fn(() => "https://os.dali.dartmouth.edu"),
}));

import { prisma } from "~/lib/db.server";
import { enqueueOutbound } from "~/lib/outbound.server";
import {
  shouldRunDigest,
  digestDue,
  inDigestWindow,
  etDay,
  runDigest,
  renderDigestEmailDocument,
} from "~/lib/notification-digest.server";

const mockPrisma = prisma as unknown as Record<
  string,
  Record<string, ReturnType<typeof vi.fn>>
>;
const mockEnqueue = enqueueOutbound as unknown as ReturnType<typeof vi.fn>;

// July 2026 is EDT (UTC-4): 9am ET = 13:00 UTC. 2026-07-15 is a Wednesday;
// 2026-07-13 is a Monday.
const WED_0859_ET = new Date("2026-07-15T12:59:00Z");
const WED_0901_ET = new Date("2026-07-15T13:01:00Z");
const MON_0901_ET = new Date("2026-07-13T13:01:00Z");

describe("shouldRunDigest", () => {
  const AT_9 = { sendHourEt: 9 };

  it("waits for the configured ET hour", () => {
    expect(shouldRunDigest("Daily", null, WED_0859_ET, AT_9)).toBe(false);
    expect(shouldRunDigest("Daily", null, WED_0901_ET, AT_9)).toBe(true);
    // Reconfigured to 2pm ET (18:00 UTC in July): 9:01 is no longer due.
    expect(shouldRunDigest("Daily", null, WED_0901_ET, { sendHourEt: 14 })).toBe(false);
    expect(
      shouldRunDigest("Daily", null, new Date("2026-07-15T18:01:00Z"), { sendHourEt: 14 }),
    ).toBe(true);
  });

  it("suppresses a second send the same day", () => {
    const sentAt0902 = new Date("2026-07-15T13:02:00Z");
    const later = new Date("2026-07-15T18:00:00Z");
    expect(shouldRunDigest("Daily", sentAt0902, later, AT_9)).toBe(false);
  });

  it("a pre-9am success (the not-due tick) does not suppress today's send", () => {
    const notDueRun = new Date("2026-07-15T12:45:00Z");
    expect(shouldRunDigest("Daily", notDueRun, WED_0901_ET, AT_9)).toBe(true);
  });

  it("weekly fires only on the configured ET weekday", () => {
    const MON = { sendHourEt: 9, sendWeekday: 1 };
    expect(shouldRunDigest("Weekly", null, WED_0901_ET, MON)).toBe(false);
    expect(shouldRunDigest("Weekly", null, MON_0901_ET, MON)).toBe(true);
    const lastMonday = new Date("2026-07-06T13:05:00Z");
    expect(shouldRunDigest("Weekly", lastMonday, MON_0901_ET, MON)).toBe(true);
    // Reconfigured to Wednesday: Monday no longer fires, Wednesday does.
    const WED = { sendHourEt: 9, sendWeekday: 3 };
    expect(shouldRunDigest("Weekly", null, MON_0901_ET, WED)).toBe(false);
    expect(shouldRunDigest("Weekly", null, WED_0901_ET, WED)).toBe(true);
  });
});

describe("digestDue", () => {
  it("waits for the given ET hour", () => {
    expect(digestDue("Daily", WED_0859_ET, 9)).toBe(false);
    expect(digestDue("Daily", WED_0901_ET, 9)).toBe(true);
    // 2pm ET is 18:00 UTC in July: 9:01 is not due yet.
    expect(digestDue("Daily", WED_0901_ET, 14)).toBe(false);
    expect(digestDue("Daily", new Date("2026-07-15T18:01:00Z"), 14)).toBe(true);
  });

  it("weekly fires only on the given ET weekday", () => {
    expect(digestDue("Weekly", WED_0901_ET, 9, 1)).toBe(false);
    expect(digestDue("Weekly", MON_0901_ET, 9, 1)).toBe(true);
    expect(digestDue("Weekly", MON_0901_ET, 9, 3)).toBe(false);
    expect(digestDue("Weekly", WED_0901_ET, 9, 3)).toBe(true);
  });
});

describe("inDigestWindow", () => {
  it("sends in the two hours after the member's hour, not later that day", () => {
    // 9am ET is 13:00 UTC in July.
    expect(inDigestWindow("Daily", new Date("2026-07-15T12:59:00Z"), 9)).toBe(false);
    expect(inDigestWindow("Daily", new Date("2026-07-15T13:00:00Z"), 9)).toBe(true);
    expect(inDigestWindow("Daily", new Date("2026-07-15T14:59:00Z"), 9)).toBe(true);
    expect(inDigestWindow("Daily", new Date("2026-07-15T15:00:00Z"), 9)).toBe(false);
    expect(inDigestWindow("Daily", new Date("2026-07-16T02:00:00Z"), 9)).toBe(false);
  });

  it("still respects the weekly weekday", () => {
    expect(inDigestWindow("Weekly", WED_0901_ET, 9, 1)).toBe(false);
    expect(inDigestWindow("Weekly", MON_0901_ET, 9, 1)).toBe(true);
  });
});

describe("etDay", () => {
  it("uses the ET calendar day, not the UTC one", () => {
    // 11pm ET on Jul 15 is already Jul 16 in UTC.
    expect(etDay(new Date("2026-07-16T03:00:00Z"))).toBe("2026-07-15");
    expect(etDay(WED_0901_ET)).toBe("2026-07-15");
  });
});

describe("runDigest", () => {
  const AT_9 = { sendHourEt: 9 };
  const ada = {
    id: "u1",
    firstName: "Ada",
    daliEmail: "ada@dali.dartmouth.edu",
    dartmouthEmail: null,
    personalEmail: null,
    digestHourEt: null,
  };
  function notif(overrides: Record<string, unknown> = {}) {
    return {
      id: "n1",
      recipientUserId: "u1",
      eventType: "education.discussion",
      title: "New reply",
      body: "hey",
      link: "/education/o1/hub",
      createdAt: new Date(WED_0901_ET.getTime() - 3_600_000),
      ...overrides,
    };
  }

  beforeEach(() => {
    vi.resetAllMocks();
    mockPrisma.notificationPreference.findMany.mockResolvedValue([
      { userId: "u1", eventType: "education.discussion" },
    ]);
    mockPrisma.notification.findMany.mockResolvedValue([notif()]);
    mockPrisma.notification.updateMany.mockResolvedValue({ count: 1 });
    mockPrisma.user.findMany.mockResolvedValue([ada]);
    mockPrisma.outboundMessage.findMany.mockResolvedValue([]);
    // Claim-in-transaction: run the callback against the same mock client.
    // ($transaction is a Mock, but the loose mockPrisma type reads it as a
    // nested record — cast so .mockImplementation resolves to the Mock method.)
    (mockPrisma.$transaction as unknown as ReturnType<typeof vi.fn>).mockImplementation(
      async (fn: (tx: unknown) => unknown) => fn(mockPrisma),
    );
    mockEnqueue.mockResolvedValue({ id: "om-x", deduped: false });
  });

  it("enqueues matched unread rows and marks exactly those emailedAt in one tx", async () => {
    const result = await runDigest("Daily", WED_0901_ET, AT_9);
    expect(result.items).toBe(1);
    expect(mockEnqueue).toHaveBeenCalledWith(
      expect.objectContaining({
        channel: "email",
        target: "ada@dali.dartmouth.edu",
        subject: "Your DALI digest: 1 update",
        dedupKey: "digest:Daily:u1:2026-07-15",
      }),
      mockPrisma, // enqueued on the transaction client
    );
    expect(mockPrisma.notification.updateMany).toHaveBeenCalledWith({
      where: { id: { in: ["n1"] } },
      data: { emailedAt: WED_0901_ET },
    });
  });

  it("sends to the address the member chose before their work address", async () => {
    mockPrisma.user.findMany.mockResolvedValue([{ ...ada, email: "ada@example.com" }]);
    await runDigest("Daily", WED_0901_ET, AT_9);
    expect(mockEnqueue).toHaveBeenCalledWith(expect.objectContaining({ target: "ada@example.com" }), mockPrisma);
    expect(mockPrisma.user.findMany.mock.calls.at(-1)![0].select).toMatchObject({ email: true });
  });

  it("selects only unread, un-emailed rows inside the cadence window", async () => {
    await runDigest("Daily", WED_0901_ET, AT_9);
    const where = mockPrisma.notification.findMany.mock.calls[0][0].where;
    expect(where.emailedAt).toBeNull();
    expect(where.readAt).toBeNull();
    expect(where.createdAt).toEqual({
      gte: new Date(WED_0901_ET.getTime() - 26 * 3_600_000),
    });
    // Cancelled-meeting rows excluded (shared inbox filter).
    expect(where.OR).toBeDefined();
  });

  it("skips rows whose eventType the user did not subscribe to", async () => {
    mockPrisma.notification.findMany.mockResolvedValue([
      notif({ eventType: "education.certificate" }),
    ]);
    const result = await runDigest("Daily", WED_0901_ET, AT_9);
    expect(result).toEqual({ items: 0, note: "nothing unread" });
    expect(mockEnqueue).not.toHaveBeenCalled();
  });

  it("no subscribers → no queries beyond prefs", async () => {
    mockPrisma.notificationPreference.findMany.mockResolvedValue([]);
    const result = await runDigest("Daily", WED_0901_ET, AT_9);
    expect(result).toEqual({ items: 0, note: "no subscribers" });
    expect(mockPrisma.notification.findMany).not.toHaveBeenCalled();
  });

  it("uses a member's own hour over the job default", async () => {
    // Ada picked 6pm: at 9:01 ET nothing goes out, at 6:01pm it does.
    mockPrisma.user.findMany.mockResolvedValue([{ ...ada, digestHourEt: 18 }]);
    expect(await runDigest("Daily", WED_0901_ET, AT_9)).toEqual({ items: 0, note: "not due" });
    expect(mockPrisma.notification.findMany).not.toHaveBeenCalled();

    const sixPm = new Date("2026-07-15T22:01:00Z");
    mockPrisma.notification.findMany.mockResolvedValue([notif({ createdAt: WED_0901_ET })]);
    expect((await runDigest("Daily", sixPm, AT_9)).items).toBe(1);
  });

  it("an earlier hour than the default sends before the default", async () => {
    mockPrisma.user.findMany.mockResolvedValue([{ ...ada, digestHourEt: 8 }]);
    const eightOhOne = new Date("2026-07-15T12:01:00Z");
    expect((await runDigest("Daily", eightOhOne, AT_9)).items).toBe(1);
  });

  it("skips a member already sent today without claiming their rows", async () => {
    mockPrisma.outboundMessage.findMany.mockResolvedValue([
      { dedupKey: "digest:Daily:u1:2026-07-15" },
    ]);
    const result = await runDigest("Daily", WED_0901_ET, AT_9);
    expect(result).toEqual({ items: 0, note: "already sent" });
    expect(mockPrisma.notification.updateMany).not.toHaveBeenCalled();
    expect(mockEnqueue).not.toHaveBeenCalled();
  });

  it("weekly uses the member's hour on the job's weekday", async () => {
    mockPrisma.user.findMany.mockResolvedValue([{ ...ada, digestHourEt: 12 }]);
    const monNoon = new Date("2026-07-13T16:01:00Z");
    mockPrisma.notification.findMany.mockResolvedValue([notif({ createdAt: MON_0901_ET })]);
    const schedule = { sendHourEt: 9, sendWeekday: 1 };
    expect(await runDigest("Weekly", MON_0901_ET, schedule)).toEqual({ items: 0, note: "not due" });
    expect((await runDigest("Weekly", monNoon, schedule)).items).toBe(1);
    expect(mockEnqueue).toHaveBeenCalledWith(
      expect.objectContaining({ dedupKey: "digest:Weekly:u1:2026-07-13" }),
      mockPrisma,
    );
  });

  it("a failed enqueue for one user's tx doesn't stop the others", async () => {
    mockPrisma.notificationPreference.findMany.mockResolvedValue([
      { userId: "u1", eventType: "education.discussion" },
      { userId: "u2", eventType: "education.discussion" },
    ]);
    mockPrisma.notification.findMany.mockResolvedValue([
      notif(),
      notif({ id: "n2", recipientUserId: "u2" }),
    ]);
    mockPrisma.user.findMany.mockResolvedValue([
      { ...ada, daliEmail: "ada@d" },
      { ...ada, id: "u2", firstName: "Bo", daliEmail: "bo@d" },
    ]);
    // u1's enqueue throws inside its tx (rolled back, uncounted); u2 still sends.
    mockEnqueue
      .mockRejectedValueOnce(new Error("db blip"))
      .mockResolvedValueOnce({ id: "om-2", deduped: false });

    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const result = await runDigest("Daily", WED_0901_ET, AT_9);
    expect(result).toMatchObject({ items: 1, failed: 1, errors: ["user u1: db blip"] });
    expect(mockEnqueue).toHaveBeenCalledTimes(2);
    err.mockRestore();
  });

  it("reports every failed user when no digest could be queued", async () => {
    mockEnqueue.mockRejectedValue(new Error("db down"));
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const result = await runDigest("Daily", WED_0901_ET, AT_9);
    expect(result).toMatchObject({ items: 0, failed: 1 });
    err.mockRestore();
  });

  it("notes members skipped for having no email address", async () => {
    mockPrisma.user.findMany.mockResolvedValue([{ ...ada, daliEmail: null }]);
    const result = await runDigest("Daily", WED_0901_ET, AT_9);
    expect(result).toEqual({ items: 0, failed: 0, errors: [], note: "1 skipped: no email address" });
    expect(mockEnqueue).not.toHaveBeenCalled();
  });
});

describe("renderDigestEmailDocument frame", () => {
  const row = (eventType: string, title: string) => ({
    eventType,
    title,
    body: null,
    link: null,
    createdAt: new Date(WED_0901_ET.getTime() - 3_600_000),
  });

  it("has no greeting, one Open notifications button and the settings footer", () => {
    const { html, text } = renderDigestEmailDocument({
      firstName: "Ada",
      now: WED_0901_ET,
      rows: [row("meeting.reminder", "Starting soon")],
    });
    expect(html).not.toContain("Hi Ada");
    expect(text).not.toContain("Hi Ada");
    expect(html).toContain("1 update since yesterday");
    expect(html.match(/>Open notifications<\/a>/g)).toHaveLength(1);
    expect(html).toContain("https://os.dali.dartmouth.edu/settings/notifications");
    expect(html).toContain("Dartmouth College &middot; Hanover, NH");
  });

  it("words a weekly digest as since last week", () => {
    const { html } = renderDigestEmailDocument({
      firstName: "Ada",
      now: WED_0901_ET,
      frequency: "Weekly",
      rows: [row("meeting.reminder", "A"), row("meeting.reminder", "B")],
    });
    expect(html).toContain("2 updates since last week");
  });

  it("groups rows from the same area into one section", () => {
    const { html, text } = renderDigestEmailDocument({
      firstName: "Ada",
      now: WED_0901_ET,
      rows: [
        row("meeting.reminder", "A"),
        row("education.discussion", "B"),
        row("meeting.invite", "C"),
      ],
    });
    expect(html.match(/>Meetings</g)).toHaveLength(1);
    expect(text.indexOf("Meetings")).toBeLessThan(text.indexOf("- C"));
    expect(text.indexOf("- C")).toBeLessThan(text.indexOf("Education"));
  });

  it("escapes titles and details", () => {
    const { html } = renderDigestEmailDocument({
      firstName: "Ada",
      now: WED_0901_ET,
      rows: [{ ...row("meeting.reminder", "<script>x</script>"), body: "<img src=x>" }],
    });
    expect(html).not.toContain("<script>x");
    expect(html).not.toContain("<img src=x");
  });
});

describe("renderDigestEmailDocument", () => {
  it("groups rows by registry label and absolutizes links", () => {
    const { subject, html } = renderDigestEmailDocument({
      firstName: "Ada",
      now: WED_0901_ET,
      rows: [
        {
          eventType: "education.discussion",
          title: "New reply",
          body: "hey",
          link: "/education/o1/hub",
          createdAt: new Date(WED_0901_ET.getTime() - 2 * 3_600_000),
        },
        {
          eventType: "meeting.reminder",
          title: "Starting soon",
          body: null,
          link: null,
          createdAt: new Date(WED_0901_ET.getTime() - 3_600_000),
        },
      ],
    });
    // Colon, not an em dash: house copy style, and it survives every client's
    // subject encoding without being base64'd.
    expect(subject).toBe("Your DALI digest: 2 updates");
    expect(html).toContain("Education");
    expect(html).toContain("Meetings");
    expect(html).toContain("2 updates since yesterday");
    expect(html).toContain("https://os.dali.dartmouth.edu/education/o1/hub");
    expect(html).toContain("2h ago");
  });
});

describe("the digest in dark mode", () => {
  it("gives every line it draws the class that darkens with the reader's mail app", () => {
    const row = (title: string) => ({ eventType: "task.assigned", title, body: null, link: "/x", createdAt: new Date("2026-12-25T10:00:00Z") });
    const { html } = renderDigestEmailDocument({ firstName: "Ada", now: new Date("2026-12-25T14:00:00Z"), rows: [row("One"), row("Two")], frequency: "Daily" } as never);
    const lines = [...html.matchAll(/<(?:table|td)[^>]*style="[^"]*border(?:-top)?:1px solid[^>]*>/g)].map((m) => m[0]);
    expect(lines.length).toBeGreaterThan(3);
    for (const line of lines) expect(line).toMatch(/class="[^"]*mf-(outline|card|tint)/);
  });
});
