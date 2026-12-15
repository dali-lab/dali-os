import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server", () => ({
  prisma: {
    page: { findUnique: vi.fn() },
    scheduledMeeting: { findUnique: vi.fn() },
    event: { findMany: vi.fn() },
    user: { findUnique: vi.fn() },
  },
}));
vi.mock("~/lib/roles", () => ({ isCore: vi.fn() }));
vi.mock("~/calendar/lib/simple-filing.server", () => ({ simpleFilingEnabled: vi.fn() }));
vi.mock("~/drive/lib/notebook-access.server", () => {
  class NotebookError extends Error {
    constructor(
      message: string,
      public status: number,
    ) {
      super(message);
    }
  }
  return { NotebookError, loadShareableNotebook: vi.fn() };
});

import { prisma } from "~/lib/db.server";
import { isCore } from "~/lib/roles";
import { simpleFilingEnabled } from "~/calendar/lib/simple-filing.server";
import { loadShareableNotebook, NotebookError } from "~/drive/lib/notebook-access.server";
import { seriesOfferAfterMove, seriesRuleOf } from "~/calendar/lib/series-offer.server";

const m = prisma as any;

const meeting = (over: Record<string, unknown> = {}) => ({
  id: "m1",
  title: "Weekly sync",
  organizerId: "u1",
  recurrenceRule: "FREQ=WEEKLY",
  notebookId: "nb-series",
  status: "Confirmed",
  ...over,
});

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(simpleFilingEnabled).mockResolvedValue(true);
  vi.mocked(isCore).mockResolvedValue(false);
  vi.mocked(loadShareableNotebook).mockResolvedValue({ id: "nb-new", title: "Team notes" } as never);
  m.page.findUnique.mockResolvedValue({
    meetingOccurrenceStart: new Date("2026-09-10T15:00:00Z"),
    meetingNote: meeting(),
  });
});

describe("seriesOfferAfterMove", () => {
  const ask = (actor = "u1") => seriesOfferAfterMove("page-1", "nb-new", actor);

  it("offers to keep a repeating meeting's later notes in the notebook the note moved to", async () => {
    expect(await ask()).toEqual({
      meetingId: "m1",
      meetingTitle: "Weekly sync",
      notebookId: "nb-new",
      notebookTitle: "Team notes",
      occurrenceStart: "2026-09-10T15:00:00.000Z",
    });
    expect(loadShareableNotebook).toHaveBeenCalledWith("nb-new", "u1", undefined);
  });

  it("offers nothing with the flag off, and reads nothing", async () => {
    vi.mocked(simpleFilingEnabled).mockResolvedValue(false);

    expect(await ask()).toBeNull();
    expect(m.page.findUnique).not.toHaveBeenCalled();
  });

  it("offers nothing for a page that is not a meeting note", async () => {
    m.page.findUnique.mockResolvedValue({ meetingOccurrenceStart: null, meetingNote: null });

    expect(await ask()).toBeNull();
  });

  it("offers nothing for a meeting that does not repeat", async () => {
    m.page.findUnique.mockResolvedValue({ meetingOccurrenceStart: null, meetingNote: meeting({ recurrenceRule: null }) });

    expect(await ask()).toBeNull();
  });

  it("offers nothing for a cancelled meeting", async () => {
    m.page.findUnique.mockResolvedValue({ meetingOccurrenceStart: null, meetingNote: meeting({ status: "Cancelled" }) });

    expect(await ask()).toBeNull();
  });

  it("offers nothing when the series already keeps notes in that notebook", async () => {
    m.page.findUnique.mockResolvedValue({ meetingOccurrenceStart: null, meetingNote: meeting({ notebookId: "nb-new" }) });

    expect(await ask()).toBeNull();
  });

  it("offers nothing to someone who is neither the organizer nor Core", async () => {
    expect(await ask("someone-else")).toBeNull();
    expect(loadShareableNotebook).not.toHaveBeenCalled();
  });

  it("offers it to Core", async () => {
    vi.mocked(isCore).mockResolvedValue(true);

    expect(await ask("core-member")).toMatchObject({ meetingId: "m1" });
  });

  it("offers nothing when the viewer cannot share the notebook", async () => {
    vi.mocked(loadShareableNotebook).mockRejectedValue(new NotebookError("You can't share this notebook", 403));

    expect(await ask()).toBeNull();
  });

  it("rethrows anything else", async () => {
    vi.mocked(loadShareableNotebook).mockRejectedValue(new Error("boom"));

    await expect(ask()).rejects.toThrow("boom");
  });

  it("carries no occurrence date when the note has none", async () => {
    m.page.findUnique.mockResolvedValue({ meetingOccurrenceStart: null, meetingNote: meeting() });

    expect(await ask()).toMatchObject({ occurrenceStart: null });
  });
});

describe("seriesRuleOf", () => {
  const series = { organizerId: "u1", notebook: { id: "nb-series", title: "Weekly notes", archivedAt: null } };

  beforeEach(() => {
    m.scheduledMeeting.findUnique.mockResolvedValue(series);
    m.event.findMany.mockResolvedValue([]);
  });

  it("names the notebook, who set it and when, from the latest event for that notebook", async () => {
    m.event.findMany.mockResolvedValue([
      { actorId: "u9", occurredAt: new Date("2026-10-01T12:00:00Z"), data: { notebookId: "other" } },
      { actorId: "u2", occurredAt: new Date("2026-09-20T12:00:00Z"), data: { notebookId: "nb-series" } },
    ]);
    m.user.findUnique.mockResolvedValue({ firstName: "Ada", lastName: "Lovelace" });

    expect(await seriesRuleOf("m1", "u1")).toEqual({
      notebookId: "nb-series",
      notebookTitle: "Weekly notes",
      setByName: "Ada Lovelace",
      setAt: "2026-09-20T12:00:00.000Z",
      canStop: true,
    });
    expect(m.event.findMany.mock.calls[0][0].where).toEqual({ type: "meeting.series_notebook_set", entityId: "m1" });
  });

  it("leaves who and when out when nothing recorded the choice", async () => {
    expect(await seriesRuleOf("m1", "u1")).toMatchObject({ setByName: null, setAt: null });
    expect(m.user.findUnique).not.toHaveBeenCalled();
  });

  it("lets only the organizer or Core stop it", async () => {
    expect((await seriesRuleOf("m1", "u2"))?.canStop).toBe(false);
    vi.mocked(isCore).mockResolvedValue(true);
    expect((await seriesRuleOf("m1", "u2"))?.canStop).toBe(true);
  });

  it("is null for a meeting with no notebook or a trashed one", async () => {
    m.scheduledMeeting.findUnique.mockResolvedValue({ organizerId: "u1", notebook: null });
    expect(await seriesRuleOf("m1", "u1")).toBeNull();
    m.scheduledMeeting.findUnique.mockResolvedValue({
      organizerId: "u1",
      notebook: { id: "nb", title: "Gone", archivedAt: new Date() },
    });
    expect(await seriesRuleOf("m1", "u1")).toBeNull();
    m.scheduledMeeting.findUnique.mockResolvedValue(null);
    expect(await seriesRuleOf("m1", "u1")).toBeNull();
  });
});
