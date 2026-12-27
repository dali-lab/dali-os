import { describe, it, expect, beforeAll, beforeEach, vi } from "vitest";
import { randomBytes } from "node:crypto";

beforeAll(() => {
  process.env.CALENDAR_TOKEN_KEY = randomBytes(32).toString("base64");
  process.env.GOOGLE_CLIENT_ID = "test-client-id";
  process.env.GOOGLE_CLIENT_SECRET = "test-client-secret";
});

// Use vi.hoisted to satisfy vi.mock factory ordering rules.
const prismaMock = vi.hoisted(() => ({
  userCalendarLink: {
    findUnique: vi.fn(),
    findMany: vi.fn(),
    update: vi.fn(),
  },
  user: { findUnique: vi.fn() },
}));

vi.mock("~/lib/db.server", () => ({ prisma: prismaMock }));

// Import after mocking so the lib picks up the mocked prisma.
const { encrypt } = await import("~/calendar/lib/calendar-crypto.server");
const {
  getValidAccessTokenForLink,
  fetchBusyEvents,
  fetchBusyFromLinks,
  searchCalendarEvents,
  MAX_EVENT_PAGES,
  EVENTS_PAGE_SIZE,
  buildEncryptedTokens,
  createGoogleCalendarEvent,
  patchGoogleCalendarEvent,
  deleteGoogleCalendarEvent,
  respondToGoogleEventAsSelf,
  NotAGuestError,
} = await import("~/calendar/lib/google-calendar.server");

function mockFetchOnce(body: unknown, ok = true, status = 200) {
  const fn = vi.fn().mockResolvedValueOnce({
    ok,
    status,
    json: async () => body,
    text: async () => JSON.stringify(body),
  });
  vi.stubGlobal("fetch", fn);
  return fn;
}

// Queue several fetch responses in order (e.g. calendarList then events.list).
function mockFetchSequence(bodies: unknown[]) {
  const fn = vi.fn();
  for (const body of bodies) {
    fn.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => body,
      text: async () => JSON.stringify(body),
    });
  }
  vi.stubGlobal("fetch", fn);
  return fn;
}

function encryptedTokens(opts: { accessToken: string; refreshToken: string; expiresAt: string | null }) {
  return encrypt(JSON.stringify(opts));
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

describe("getValidAccessTokenForLink", () => {
  it("returns the stored token when not yet near expiry", async () => {
    prismaMock.userCalendarLink.findUnique.mockResolvedValueOnce({
      oauthTokens: encryptedTokens({
        accessToken: "still-good",
        refreshToken: "r1",
        expiresAt: new Date(Date.now() + 10 * 60_000).toISOString(),
      }),
    });
    const token = await getValidAccessTokenForLink("link1");
    expect(token).toBe("still-good");
  });

  it("refreshes when token is expired and persists the new one", async () => {
    prismaMock.userCalendarLink.findUnique.mockResolvedValueOnce({
      oauthTokens: encryptedTokens({
        accessToken: "old",
        refreshToken: "r1",
        expiresAt: new Date(Date.now() - 1000).toISOString(),
      }),
    });
    mockFetchOnce({ access_token: "fresh-access", expires_in: 3600 });
    prismaMock.userCalendarLink.update.mockResolvedValueOnce({});
    const token = await getValidAccessTokenForLink("link1");
    expect(token).toBe("fresh-access");
    expect(prismaMock.userCalendarLink.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "link1" },
        data: expect.objectContaining({ oauthTokens: expect.any(String) }),
      }),
    );
  });

  it("throws when the link is missing", async () => {
    prismaMock.userCalendarLink.findUnique.mockResolvedValueOnce(null);
    await expect(getValidAccessTokenForLink("nope")).rejects.toThrow(/not found/);
  });
});

describe("fetchBusyFromLinks", () => {
  it("asks Google for the events first, with no database read or calendar list before them", async () => {
    prismaMock.userCalendarLink.findMany.mockClear();
    prismaMock.userCalendarLink.findUnique.mockClear();
    prismaMock.userCalendarLink.update.mockResolvedValue({});
    const fetchFn = mockFetchSequence([
      { items: [{ id: "e1", start: { dateTime: "2026-05-12T13:00:00Z" }, end: { dateTime: "2026-05-12T14:00:00Z" } }] },
    ]);
    const oauthTokens = encryptedTokens({
      accessToken: "tok",
      refreshToken: "r",
      expiresAt: new Date(Date.now() + 10 * 60_000).toISOString(),
    });
    const out = await fetchBusyFromLinks(
      [{ id: "L1", subCalendarIds: [], oauthTokens }],
      new Date("2026-05-12T00:00:00Z"),
      new Date("2026-05-13T00:00:00Z"),
    );
    expect(out).toHaveLength(1);
    expect(fetchFn).toHaveBeenCalledOnce();
    expect(String(fetchFn.mock.calls[0]![0])).toContain("/calendars/primary/events");
    expect(prismaMock.userCalendarLink.findMany).not.toHaveBeenCalled();
    expect(prismaMock.userCalendarLink.findUnique).not.toHaveBeenCalled();
  });
});

describe("fetchBusyEvents", () => {
  it("returns titled events from each link's primary calendar, tinted by colour", async () => {
    prismaMock.userCalendarLink.findMany.mockResolvedValueOnce([
      { id: "L1", subCalendarIds: [] },
    ]);
    // getValidAccessTokenForLink is called once for the link.
    prismaMock.userCalendarLink.findUnique.mockResolvedValue({
      oauthTokens: encryptedTokens({
        accessToken: "tok",
        refreshToken: "r",
        expiresAt: new Date(Date.now() + 10 * 60_000).toISOString(),
      }),
    });
    // Two fetches: calendarList (for colours) then events.list for "primary".
    mockFetchSequence([
      { items: [{ id: "primary", summary: "Me", primary: true, backgroundColor: "#2952A3" }] },
      {
        items: [
          {
            id: "e1",
            summary: "Standup",
            description: "<p>Team sync</p>",
            location: "Room 101",
            status: "confirmed",
            start: { dateTime: "2026-05-12T13:00:00Z" },
            end: { dateTime: "2026-05-12T14:00:00Z" },
          },
          // Declined → skipped.
          {
            id: "e2",
            summary: "Declined thing",
            status: "confirmed",
            start: { dateTime: "2026-05-12T15:00:00Z" },
            end: { dateTime: "2026-05-12T16:00:00Z" },
            attendees: [{ self: true, responseStatus: "declined" }],
          },
          // All-day (date only) → skipped.
          {
            id: "e3",
            summary: "Holiday",
            status: "confirmed",
            start: { date: "2026-05-12" },
            end: { date: "2026-05-13" },
          },
        ],
      },
    ]);
    prismaMock.userCalendarLink.update.mockResolvedValue({});

    const out = await fetchBusyEvents(
      "userX",
      new Date("2026-05-12T00:00:00Z"),
      new Date("2026-05-13T00:00:00Z"),
    );
    expect(out).toHaveLength(1);
    expect(out[0]).toEqual({
      start: "2026-05-12T13:00:00Z",
      end: "2026-05-12T14:00:00Z",
      title: "Standup",
      calendarId: "primary",
      color: "#2952A3",
      description: "Team sync",
      location: "Room 101",
    });
  });

  it("reads only availability calendars by default, but every listed calendar with scope 'all'", async () => {
    const calendarList = {
      items: [
        { id: "primary", summary: "Me", primary: true },
        { id: "classes", summary: "Classes" },
      ],
    };
    const event = (id: string) => ({
      items: [
        {
          id,
          summary: id,
          status: "confirmed",
          start: { dateTime: "2026-05-12T13:00:00Z" },
          end: { dateTime: "2026-05-12T14:00:00Z" },
        },
      ],
    });
    prismaMock.userCalendarLink.findUnique.mockResolvedValue({
      oauthTokens: encryptedTokens({
        accessToken: "tok",
        refreshToken: "r",
        expiresAt: new Date(Date.now() + 10 * 60_000).toISOString(),
      }),
    });
    prismaMock.userCalendarLink.update.mockResolvedValue({});
    const start = new Date("2026-05-12T00:00:00Z");
    const end = new Date("2026-05-13T00:00:00Z");
    const calledCalendars = (fetchFn: ReturnType<typeof vi.fn>) =>
      fetchFn.mock.calls
        .map(([url]) => /calendars\/([^/]+)\/events/.exec(String(url))?.[1])
        .filter(Boolean);

    // Availability: "classes" isn't in subCalendarIds, so it isn't read.
    prismaMock.userCalendarLink.findMany.mockResolvedValueOnce([
      { id: "L1", subCalendarIds: ["primary"] },
    ]);
    let fetchFn = mockFetchSequence([calendarList, event("mine")]);
    let out = await fetchBusyEvents("userX", start, end);
    expect(calledCalendars(fetchFn)).toEqual(["primary"]);
    expect(out.map((e) => e.calendarId)).toEqual(["primary"]);

    // "all" (the calendar grid): the Show-only calendar is read too.
    prismaMock.userCalendarLink.findMany.mockResolvedValueOnce([
      { id: "L1", subCalendarIds: ["primary"] },
    ]);
    fetchFn = mockFetchSequence([calendarList, event("mine"), event("lecture")]);
    out = await fetchBusyEvents("userX", start, end, undefined, undefined, "all");
    expect(calledCalendars(fetchFn)).toEqual(["primary", "classes"]);
    expect(out.map((e) => e.calendarId).sort()).toEqual(["classes", "primary"]);
  });

  it("carries guests, organizer, and join links onto the busy event", async () => {
    prismaMock.userCalendarLink.findMany.mockResolvedValueOnce([
      { id: "L1", subCalendarIds: [] },
    ]);
    prismaMock.userCalendarLink.findUnique.mockResolvedValue({
      oauthTokens: encryptedTokens({
        accessToken: "tok",
        refreshToken: "r",
        expiresAt: new Date(Date.now() + 10 * 60_000).toISOString(),
      }),
    });
    mockFetchSequence([
      { items: [{ id: "primary", summary: "Me", primary: true }] },
      {
        items: [
          {
            id: "e1",
            summary: "Design review",
            status: "confirmed",
            start: { dateTime: "2026-05-12T13:00:00Z" },
            end: { dateTime: "2026-05-12T14:00:00Z" },
            htmlLink: "https://calendar.google.com/event?eid=abc",
            // No hangoutLink — conferenceData is the Zoom/Teams-style fallback.
            conferenceData: {
              entryPoints: [
                { entryPointType: "phone", uri: "tel:+15551234" },
                { entryPointType: "video", uri: "https://zoom.us/j/123" },
              ],
            },
            organizer: { email: "lead@dali.dartmouth.edu", displayName: "Lead Dev" },
            attendees: [
              { email: "lead@dali.dartmouth.edu", displayName: "Lead Dev", organizer: true, responseStatus: "accepted" },
              { email: "me@dali.dartmouth.edu", self: true, responseStatus: "tentative" },
              { email: "maybe@dali.dartmouth.edu", optional: true },
            ],
          },
        ],
      },
    ]);
    prismaMock.userCalendarLink.update.mockResolvedValue({});

    const out = await fetchBusyEvents(
      "userX",
      new Date("2026-05-12T00:00:00Z"),
      new Date("2026-05-13T00:00:00Z"),
    );
    expect(out).toHaveLength(1);
    expect(out[0].htmlLink).toBe("https://calendar.google.com/event?eid=abc");
    expect(out[0].meetingUrl).toBe("https://zoom.us/j/123");
    expect(out[0].organizerName).toBe("Lead Dev");
    expect(out[0].attendees).toEqual([
      {
        name: "Lead Dev",
        email: "lead@dali.dartmouth.edu",
        responseStatus: "accepted",
        organizer: true,
        self: undefined,
        optional: undefined,
      },
      {
        name: "me@dali.dartmouth.edu",
        email: "me@dali.dartmouth.edu",
        responseStatus: "tentative",
        organizer: undefined,
        self: true,
        optional: undefined,
      },
      // No responseStatus from Google → treated as still awaiting a reply.
      {
        name: "maybe@dali.dartmouth.edu",
        email: "maybe@dali.dartmouth.edu",
        responseStatus: "needsAction",
        organizer: undefined,
        self: undefined,
        optional: true,
      },
    ]);
  });

  // Regression: plainTextFromGoogleHtml used to hand-roll tag-stripping +
  // entity-unescaping via regex. However the two steps were ordered, a
  // literal `<script>` tag OR an entity-encoded one (`&lt;script&gt;`) could
  // end up surviving into the "plain text" output — CodeQL flagged this as
  // incomplete sanitization / HTML injection. Now DOMPurify (a real parser)
  // strips real tags, and `&lt;`/`&gt;` are deliberately left undecoded so
  // an inert, still-escaped `&lt;script&gt;` can never be turned back into a
  // live angle bracket by this function.
  it("strips a literal <script> tag from event descriptions", async () => {
    prismaMock.userCalendarLink.findMany.mockResolvedValueOnce([
      { id: "L1", subCalendarIds: [] },
    ]);
    prismaMock.userCalendarLink.findUnique.mockResolvedValue({
      oauthTokens: encryptedTokens({
        accessToken: "tok",
        refreshToken: "r",
        expiresAt: new Date(Date.now() + 10 * 60_000).toISOString(),
      }),
    });
    mockFetchSequence([
      { items: [{ id: "primary", summary: "Me", primary: true, backgroundColor: "#2952A3" }] },
      {
        items: [
          {
            id: "e1",
            summary: "Malicious",
            description: "before <script>alert(1)</script> after",
            status: "confirmed",
            start: { dateTime: "2026-05-12T13:00:00Z" },
            end: { dateTime: "2026-05-12T14:00:00Z" },
          },
        ],
      },
    ]);
    prismaMock.userCalendarLink.update.mockResolvedValue({});

    const out = await fetchBusyEvents(
      "userX",
      new Date("2026-05-12T00:00:00Z"),
      new Date("2026-05-13T00:00:00Z"),
    );
    expect(out).toHaveLength(1);
    expect(out[0].description).not.toContain("<script");
    expect(out[0].description).not.toContain("</script>");
  });

  it("never reconstructs an angle bracket from an entity-encoded tag", async () => {
    prismaMock.userCalendarLink.findMany.mockResolvedValueOnce([
      { id: "L1", subCalendarIds: [] },
    ]);
    prismaMock.userCalendarLink.findUnique.mockResolvedValue({
      oauthTokens: encryptedTokens({
        accessToken: "tok",
        refreshToken: "r",
        expiresAt: new Date(Date.now() + 10 * 60_000).toISOString(),
      }),
    });
    mockFetchSequence([
      { items: [{ id: "primary", summary: "Me", primary: true, backgroundColor: "#2952A3" }] },
      {
        items: [
          {
            id: "e1",
            summary: "Malicious",
            description: "before &lt;script&gt;alert(1)&lt;/script&gt; after",
            status: "confirmed",
            start: { dateTime: "2026-05-12T13:00:00Z" },
            end: { dateTime: "2026-05-12T14:00:00Z" },
          },
        ],
      },
    ]);
    prismaMock.userCalendarLink.update.mockResolvedValue({});

    const out = await fetchBusyEvents(
      "userX",
      new Date("2026-05-12T00:00:00Z"),
      new Date("2026-05-13T00:00:00Z"),
    );
    expect(out).toHaveLength(1);
    expect(out[0].description).not.toContain("<script");
  });

  it("still decodes &amp; for readability (e.g. 'Q&A')", async () => {
    prismaMock.userCalendarLink.findMany.mockResolvedValueOnce([
      { id: "L1", subCalendarIds: [] },
    ]);
    prismaMock.userCalendarLink.findUnique.mockResolvedValue({
      oauthTokens: encryptedTokens({
        accessToken: "tok",
        refreshToken: "r",
        expiresAt: new Date(Date.now() + 10 * 60_000).toISOString(),
      }),
    });
    mockFetchSequence([
      { items: [{ id: "primary", summary: "Me", primary: true, backgroundColor: "#2952A3" }] },
      {
        items: [
          {
            id: "e1",
            summary: "Q&A",
            description: "<p>Q&amp;A session</p>",
            status: "confirmed",
            start: { dateTime: "2026-05-12T13:00:00Z" },
            end: { dateTime: "2026-05-12T14:00:00Z" },
          },
        ],
      },
    ]);
    prismaMock.userCalendarLink.update.mockResolvedValue({});

    const out = await fetchBusyEvents(
      "userX",
      new Date("2026-05-12T00:00:00Z"),
      new Date("2026-05-13T00:00:00Z"),
    );
    expect(out).toHaveLength(1);
    expect(out[0].description).toBe("Q&A session");
  });

  // A 404 on one sub-calendar means that calendar was deleted/unshared on
  // Google. It must NOT take down the whole link's sync (the old Promise.all
  // did): the healthy calendars still return, the dead id is pruned, and the
  // link is marked synced (no scary "Sync error").
  it("prunes a 404 sub-calendar and still returns events from the healthy ones", async () => {
    prismaMock.userCalendarLink.findMany.mockResolvedValueOnce([
      { id: "L1", subCalendarIds: ["cal-a", "cal-dead"] },
    ]);
    prismaMock.userCalendarLink.findUnique.mockResolvedValue({
      oauthTokens: encryptedTokens({
        accessToken: "tok",
        refreshToken: "r",
        expiresAt: new Date(Date.now() + 10 * 60_000).toISOString(),
      }),
    });
    prismaMock.userCalendarLink.update.mockResolvedValue({});

    // fetch order is deterministic: calendarList, then events.list for cal-a
    // (ok), then cal-dead (404) — the .map fires each fetch synchronously.
    const okRes = (body: unknown): any => ({
      ok: true,
      status: 200,
      json: async () => body,
      text: async () => JSON.stringify(body),
      clone: () => okRes(body),
    });
    const notFoundRes = (): any => {
      const body = { error: { message: "Not Found", errors: [{ reason: "notFound" }] } };
      return {
        ok: false,
        status: 404,
        json: async () => body,
        text: async () => JSON.stringify(body),
        clone: () => notFoundRes(),
      };
    };
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(okRes({ items: [{ id: "cal-a", summary: "A", backgroundColor: "#123456" }] }))
      .mockResolvedValueOnce(
        okRes({
          items: [
            {
              id: "e1",
              summary: "Standup",
              status: "confirmed",
              start: { dateTime: "2026-05-12T13:00:00Z" },
              end: { dateTime: "2026-05-12T14:00:00Z" },
            },
          ],
        }),
      )
      .mockResolvedValueOnce(notFoundRes());
    vi.stubGlobal("fetch", fetchMock);

    const out = await fetchBusyEvents(
      "userX",
      new Date("2026-05-12T00:00:00Z"),
      new Date("2026-05-13T00:00:00Z"),
    );

    // The healthy calendar's event still comes through.
    expect(out).toHaveLength(1);
    expect(out[0].title).toBe("Standup");
    expect(out[0].calendarId).toBe("cal-a");

    // The dead calendar is pruned from the link.
    expect(prismaMock.userCalendarLink.update).toHaveBeenCalledWith({
      where: { id: "L1" },
      data: { subCalendarIds: ["cal-a"] },
    });
    // And the link is marked synced, not errored.
    expect(prismaMock.userCalendarLink.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ syncError: null }) }),
    );
  });

  // A non-404 failure (e.g. a 403 scope error) is a real link-level problem:
  // it must still be recorded as a sync error (so the reconnect prompt fires)
  // and must NOT prune the calendar.
  it("records a sync error and does not prune when a sub-calendar fails for a non-404 reason", async () => {
    prismaMock.userCalendarLink.findMany.mockResolvedValueOnce([
      { id: "L1", subCalendarIds: ["cal-a"] },
    ]);
    prismaMock.userCalendarLink.findUnique.mockResolvedValue({
      oauthTokens: encryptedTokens({
        accessToken: "tok",
        refreshToken: "r",
        expiresAt: new Date(Date.now() + 10 * 60_000).toISOString(),
      }),
    });
    prismaMock.userCalendarLink.update.mockResolvedValue({});

    const okRes = (body: unknown): any => ({
      ok: true,
      status: 200,
      json: async () => body,
      text: async () => JSON.stringify(body),
      clone: () => okRes(body),
    });
    const forbidden = (): any => {
      const body = {
        error: {
          message: "Request had insufficient authentication scopes.",
          errors: [{ reason: "insufficientPermissions" }],
        },
      };
      return {
        ok: false,
        status: 403,
        json: async () => body,
        text: async () => JSON.stringify(body),
        clone: () => forbidden(),
      };
    };
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(okRes({ items: [{ id: "cal-a", summary: "A" }] }))
      .mockResolvedValueOnce(forbidden());
    vi.stubGlobal("fetch", fetchMock);

    const out = await fetchBusyEvents(
      "userX",
      new Date("2026-05-12T00:00:00Z"),
      new Date("2026-05-13T00:00:00Z"),
    );

    expect(out).toEqual([]);
    // The raw 403 message is recorded so the UI can prompt a reconnect.
    expect(prismaMock.userCalendarLink.update).toHaveBeenCalledWith({
      where: { id: "L1" },
      data: { syncError: expect.stringContaining("Google events.list failed (403)") },
    });
    // Nothing was pruned.
    const prunedSubCalendars = prismaMock.userCalendarLink.update.mock.calls.some(
      (c: any[]) => c[0]?.data && "subCalendarIds" in c[0].data,
    );
    expect(prunedSubCalendars).toBe(false);
  });

  it("returns [] when no UserCalendarLink exists (Phase 2: no legacy User.google* fallback)", async () => {
    prismaMock.userCalendarLink.findMany.mockResolvedValueOnce([]);
    const out = await fetchBusyEvents(
      "userX",
      new Date("2026-05-12T00:00:00Z"),
      new Date("2026-05-13T00:00:00Z"),
    );
    expect(out).toEqual([]);
  });

  it("returns [] when user has no link", async () => {
    prismaMock.userCalendarLink.findMany.mockResolvedValueOnce([]);
    const out = await fetchBusyEvents(
      "userX",
      new Date("2026-05-12T00:00:00Z"),
      new Date("2026-05-13T00:00:00Z"),
    );
    expect(out).toEqual([]);
  });
});

describe("events.list paging", () => {
  const event = (id: string, h: number) => ({
    id,
    summary: id,
    status: "confirmed",
    start: { dateTime: `2026-05-12T${String(h).padStart(2, "0")}:00:00Z` },
    end: { dateTime: `2026-05-12T${String(h).padStart(2, "0")}:30:00Z` },
  });
  const range = [new Date("2026-05-12T00:00:00Z"), new Date("2026-05-13T00:00:00Z")] as const;

  function linkWithToken() {
    prismaMock.userCalendarLink.findMany.mockResolvedValueOnce([{ id: "L1", subCalendarIds: [] }]);
    prismaMock.userCalendarLink.findUnique.mockResolvedValue({
      oauthTokens: encryptedTokens({
        accessToken: "tok",
        refreshToken: "r",
        expiresAt: new Date(Date.now() + 10 * 60_000).toISOString(),
      }),
    });
    prismaMock.userCalendarLink.update.mockResolvedValue({});
  }

  it("follows nextPageToken so busy events past the first page are kept", async () => {
    linkWithToken();
    const fetchMock = mockFetchSequence([
      { items: [] },
      { items: [event("a", 9)], nextPageToken: "p2" },
      { items: [event("b", 10)] },
    ]);

    const report = { truncated: false };
    const out = await fetchBusyEvents("userX", ...range, undefined, undefined, "availability", report);

    expect(out.map((e) => e.title)).toEqual(["a", "b"]);
    expect(report.truncated).toBe(false);
    const urls = fetchMock.mock.calls.map((c) => String(c[0]));
    expect(urls[1]).not.toContain("pageToken");
    expect(urls[2]).toContain("pageToken=p2");
  });

  it("stops at the page bound and flags truncation", async () => {
    linkWithToken();
    const fetchMock = mockFetchSequence([
      { items: [] },
      ...Array.from({ length: MAX_EVENT_PAGES + 2 }, (_, i) => ({ items: [event(`e${i}`, 8)], nextPageToken: `p${i + 2}` })),
    ]);

    const report = { truncated: false };
    const out = await fetchBusyEvents("userX", ...range, undefined, undefined, "availability", report);

    expect(out).toHaveLength(MAX_EVENT_PAGES);
    expect(report.truncated).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1 + MAX_EVENT_PAGES);
  });

  it("surfaces an error on a later page like it does on the first", async () => {
    linkWithToken();
    const fetchMock = vi.fn();
    const ok = (body: unknown) => ({ ok: true, status: 200, json: async () => body, text: async () => "" });
    fetchMock
      .mockResolvedValueOnce(ok({ items: [] }))
      .mockResolvedValueOnce(ok({ items: [event("a", 9)], nextPageToken: "p2" }))
      .mockResolvedValueOnce({ ok: false, status: 500, json: async () => ({}), text: async () => "boom" });
    vi.stubGlobal("fetch", fetchMock);

    await fetchBusyEvents("userX", ...range);
    expect(prismaMock.userCalendarLink.update).toHaveBeenCalledWith({
      where: { id: "L1" },
      data: { syncError: expect.stringContaining("Google events.list failed (500)") },
    });
  });

  // A `fields` mask that leaves nextPageToken out makes Google omit it, so a
  // mocked token above would page while the real API stopped at page one.
  it("asks Google for nextPageToken and its largest page on every events.list read", async () => {
    linkWithToken();
    const busyFetch = mockFetchSequence([{ items: [] }, { items: [] }]);
    await fetchBusyEvents("userX", ...range);
    linkWithToken();
    const searchFetch = mockFetchSequence([{ items: [] }, { items: [] }]);
    await searchCalendarEvents("userX", "sync", ...range);

    for (const call of [busyFetch.mock.calls[1], searchFetch.mock.calls[1]]) {
      const params = new URL(String(call[0])).searchParams;
      expect(params.get("fields")).toMatch(/(^|,)nextPageToken$/);
      expect(params.get("maxResults")).toBe(String(EVENTS_PAGE_SIZE));
    }
  });

  it("pages search results and flags truncation too", async () => {
    linkWithToken();
    mockFetchSequence([
      { items: [] },
      { items: [event("a", 9)], nextPageToken: "p2" },
      { items: [event("b", 10)] },
    ]);

    const report = { truncated: false };
    const out = await searchCalendarEvents("userX", "sync", ...range, report);

    expect(out.map((e) => e.title)).toEqual(["a", "b"]);
    expect(report.truncated).toBe(false);
  });
});

describe("createGoogleCalendarEvent", () => {
  function mockValidToken() {
    prismaMock.userCalendarLink.findUnique.mockResolvedValueOnce({
      oauthTokens: encryptedTokens({
        accessToken: "good",
        refreshToken: "r1",
        expiresAt: new Date(Date.now() + 10 * 60_000).toISOString(),
      }),
    });
  }

  function insertedBody(fetchMock: ReturnType<typeof mockFetchOnce>) {
    return JSON.parse(fetchMock.mock.calls[0][1].body as string);
  }

  it("sends an explicit timeZone on start/end — Google rejects a recurring insert without one", async () => {
    mockValidToken();
    const fetchMock = mockFetchOnce({ id: "evt1", iCalUID: "evt1@google.com", htmlLink: "https://cal/evt1" });
    const result = await createGoogleCalendarEvent({
      linkId: "link1",
      summary: "Weekly sync",
      startIso: "2026-08-12T18:00:00.000Z",
      endIso: "2026-08-12T19:00:00.000Z",
      recurrenceRule: "FREQ=WEEKLY;BYDAY=WE",
      timeZone: "America/Los_Angeles",
      attendees: [{ email: "a@dali.dartmouth.edu" }],
    });
    const body = insertedBody(fetchMock);
    expect(body.start).toEqual({
      dateTime: "2026-08-12T18:00:00.000Z",
      timeZone: "America/Los_Angeles",
    });
    expect(body.end).toEqual({
      dateTime: "2026-08-12T19:00:00.000Z",
      timeZone: "America/Los_Angeles",
    });
    expect(body.recurrence).toEqual(["RRULE:FREQ=WEEKLY;BYDAY=WE"]);
    expect(result).toEqual({ eventId: "evt1", iCalUID: "evt1@google.com", htmlLink: "https://cal/evt1", meetUrl: null });
  });

  it("falls back to the lab zone when the caller passes none", async () => {
    mockValidToken();
    const fetchMock = mockFetchOnce({ id: "evt2" });
    await createGoogleCalendarEvent({
      linkId: "link1",
      summary: "One-off",
      startIso: "2026-08-12T18:00:00.000Z",
      endIso: "2026-08-12T19:00:00.000Z",
      attendees: [{ email: "a@dali.dartmouth.edu" }],
    });
    const body = insertedBody(fetchMock);
    expect(body.start.timeZone).toBe("America/New_York");
    expect(body.end.timeZone).toBe("America/New_York");
  });

  it("requests a Google Meet conference and returns the minted link when addMeet is set", async () => {
    mockValidToken();
    const fetchMock = mockFetchOnce({
      id: "evt3",
      htmlLink: "https://cal/evt3",
      hangoutLink: "https://meet.google.com/abc-defg-hij",
    });
    const result = await createGoogleCalendarEvent({
      linkId: "link1",
      summary: "Interview",
      startIso: "2026-08-12T18:00:00.000Z",
      endIso: "2026-08-12T18:30:00.000Z",
      attendees: [{ email: "a@dartmouth.edu" }],
      addMeet: true,
      sendUpdates: "none",
    });
    const url = fetchMock.mock.calls[0][0] as string;
    expect(url).toContain("conferenceDataVersion=1");
    expect(url).toContain("sendUpdates=none");
    const body = insertedBody(fetchMock);
    expect(body.conferenceData.createRequest.conferenceSolutionKey.type).toBe("hangoutsMeet");
    expect(body.conferenceData.createRequest.requestId).toMatch(/^dali-/);
    expect(result.meetUrl).toBe("https://meet.google.com/abc-defg-hij");
  });
});

describe("patchGoogleCalendarEvent", () => {
  function mockValidToken() {
    prismaMock.userCalendarLink.findUnique.mockResolvedValueOnce({
      oauthTokens: encryptedTokens({
        accessToken: "good",
        refreshToken: "r1",
        expiresAt: new Date(Date.now() + 10 * 60_000).toISOString(),
      }),
    });
  }

  it("mints a Meet conference on an existing event when addMeet is set", async () => {
    mockValidToken();
    const fetchMock = mockFetchOnce({});
    await patchGoogleCalendarEvent({
      linkId: "link1",
      eventId: "evt1",
      summary: "Standup",
      addMeet: true,
    });
    const [url, init] = fetchMock.mock.calls[0];
    expect(init.method).toBe("PATCH");
    expect(String(url)).toContain("conferenceDataVersion=1");
    const body = JSON.parse(init.body as string);
    expect(body.conferenceData.createRequest.conferenceSolutionKey.type).toBe("hangoutsMeet");
    expect(body.conferenceData.createRequest.requestId).toMatch(/^dali-/);
  });

  it("sends null for a cleared location or description, the text for a set one, and nothing for one left out", async () => {
    mockValidToken();
    const cleared = mockFetchOnce({});
    await patchGoogleCalendarEvent({ linkId: "link1", eventId: "evt1", location: "", description: "  " });
    expect(JSON.parse(cleared.mock.calls[0][1].body as string)).toEqual({ location: null, description: null });

    mockValidToken();
    const set = mockFetchOnce({});
    await patchGoogleCalendarEvent({ linkId: "link1", eventId: "evt1", location: "Room 1" });
    expect(JSON.parse(set.mock.calls[0][1].body as string)).toEqual({ location: "Room 1" });
  });

  it("sends no conference fields on a plain patch", async () => {
    mockValidToken();
    const fetchMock = mockFetchOnce({});
    await patchGoogleCalendarEvent({ linkId: "link1", eventId: "evt1", summary: "Standup" });
    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).not.toContain("conferenceDataVersion");
    expect(String(url)).not.toContain("?");
    expect(JSON.parse(init.body as string).conferenceData).toBeUndefined();
  });
});

describe("deleteGoogleCalendarEvent", () => {
  function mockValidToken() {
    prismaMock.userCalendarLink.findUnique.mockResolvedValueOnce({
      oauthTokens: encryptedTokens({
        accessToken: "good",
        refreshToken: "r1",
        expiresAt: new Date(Date.now() + 10 * 60_000).toISOString(),
      }),
    });
  }

  it("leaves Google's notification default alone unless asked", async () => {
    mockValidToken();
    const fetchMock = mockFetchOnce({});
    await deleteGoogleCalendarEvent({ linkId: "link1", eventId: "evt1" });
    const [url, init] = fetchMock.mock.calls[0];
    expect(init.method).toBe("DELETE");
    expect(String(url)).not.toContain("sendUpdates");
  });

  it("tells guests about the cancellation when asked", async () => {
    mockValidToken();
    const fetchMock = mockFetchOnce({});
    await deleteGoogleCalendarEvent({ linkId: "link1", eventId: "evt1", sendUpdates: "all" });
    expect(String(fetchMock.mock.calls[0][0])).toContain("sendUpdates=all");
  });

  it("can stay silent when asked", async () => {
    mockValidToken();
    const fetchMock = mockFetchOnce({});
    await deleteGoogleCalendarEvent({ linkId: "link1", eventId: "evt1", sendUpdates: "none" });
    expect(String(fetchMock.mock.calls[0][0])).toContain("sendUpdates=none");
  });
});

describe("createGoogleCalendarEvent guest visibility", () => {
  it("hides the guest list when guestsCanSeeOtherGuests is false", async () => {
    prismaMock.userCalendarLink.findUnique.mockResolvedValueOnce({
      oauthTokens: encryptedTokens({
        accessToken: "good",
        refreshToken: "r1",
        expiresAt: new Date(Date.now() + 10 * 60_000).toISOString(),
      }),
    });
    const fetchMock = mockFetchOnce({ id: "evt9" });
    await createGoogleCalendarEvent({
      linkId: "link1",
      summary: "Office hours",
      startIso: "2026-08-12T18:00:00.000Z",
      endIso: "2026-08-12T18:30:00.000Z",
      attendees: [{ email: "a@example.edu" }],
      guestsCanSeeOtherGuests: false,
    });
    expect(JSON.parse(fetchMock.mock.calls[0][1].body as string).guestsCanSeeOtherGuests).toBe(false);
  });

  it("stores private properties on the event, and sends none when not given", async () => {
    const tokens = {
      oauthTokens: encryptedTokens({
        accessToken: "good",
        refreshToken: "r1",
        expiresAt: new Date(Date.now() + 10 * 60_000).toISOString(),
      }),
    };
    const base = {
      linkId: "link1",
      summary: "Sync",
      startIso: "2026-08-12T18:00:00.000Z",
      endIso: "2026-08-12T18:30:00.000Z",
      attendees: [{ email: "a@example.edu" }],
    };
    prismaMock.userCalendarLink.findUnique.mockResolvedValueOnce(tokens);
    const withProps = mockFetchOnce({ id: "evt9" });
    await createGoogleCalendarEvent({ ...base, privateProperties: { daliContinuesFrom: "evt1" } });
    expect(JSON.parse(withProps.mock.calls[0][1].body as string).extendedProperties).toEqual({
      private: { daliContinuesFrom: "evt1" },
    });

    prismaMock.userCalendarLink.findUnique.mockResolvedValueOnce(tokens);
    const without = mockFetchOnce({ id: "evt10" });
    await createGoogleCalendarEvent(base);
    expect(JSON.parse(without.mock.calls[0][1].body as string)).not.toHaveProperty("extendedProperties");
  });
});

describe("respondToGoogleEventAsSelf", () => {
  function mockValidToken() {
    prismaMock.userCalendarLink.findUnique.mockResolvedValueOnce({
      oauthTokens: encryptedTokens({
        accessToken: "good",
        refreshToken: "r1",
        expiresAt: new Date(Date.now() + 10 * 60_000).toISOString(),
      }),
    });
  }

  it("answers for the self attendee and leaves everyone else's response alone", async () => {
    mockValidToken();
    const fetchMock = mockFetchSequence([
      {
        attendees: [
          { email: "lead@dali.dartmouth.edu", responseStatus: "accepted", organizer: true },
          { email: "me@dali.dartmouth.edu", self: true, responseStatus: "needsAction" },
        ],
      },
      {},
    ]);
    await respondToGoogleEventAsSelf({
      linkId: "link1",
      calendarId: "primary",
      eventId: "evt1",
      response: "declined",
    });
    const [patchUrl, patchInit] = fetchMock.mock.calls[1];
    expect(patchInit.method).toBe("PATCH");
    // Guests hear about the answer, the way they would from Google's own UI.
    expect(String(patchUrl)).toContain("sendUpdates=all");
    expect(JSON.parse(patchInit.body as string).attendees).toEqual([
      { email: "lead@dali.dartmouth.edu", responseStatus: "accepted", organizer: true },
      { email: "me@dali.dartmouth.edu", self: true, responseStatus: "declined" },
    ]);
  });

  it("refuses to write when the viewer isn't on the guest list", async () => {
    mockValidToken();
    const fetchMock = mockFetchSequence([
      { attendees: [{ email: "someone@dali.dartmouth.edu", responseStatus: "accepted" }] },
      {},
    ]);
    await expect(
      respondToGoogleEventAsSelf({ linkId: "link1", eventId: "evt1", response: "accepted" }),
    ).rejects.toBeInstanceOf(NotAGuestError);
    // Read only — nothing was patched.
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe("buildEncryptedTokens", () => {
  it("produces a decryptable, expected payload", async () => {
    const cipher = buildEncryptedTokens({
      accessToken: "a",
      refreshToken: "b",
      expiresInSec: 3600,
    });
    const { decrypt } = await import("~/calendar/lib/calendar-crypto.server");
    const parsed = JSON.parse(decrypt(cipher));
    expect(parsed.accessToken).toBe("a");
    expect(parsed.refreshToken).toBe("b");
    expect(typeof parsed.expiresAt).toBe("string");
  });

  it("stores null expiresAt when no expiresInSec is provided", async () => {
    const cipher = buildEncryptedTokens({
      accessToken: "a",
      refreshToken: "b",
      expiresInSec: null,
    });
    const { decrypt } = await import("~/calendar/lib/calendar-crypto.server");
    const parsed = JSON.parse(decrypt(cipher));
    expect(parsed.expiresAt).toBeNull();
  });
});
