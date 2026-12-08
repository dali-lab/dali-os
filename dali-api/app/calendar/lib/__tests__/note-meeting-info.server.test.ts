import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server", () => ({
  prisma: { scheduledMeeting: { findUnique: vi.fn() }, pageShare: { findMany: vi.fn() }, user: { findMany: vi.fn() } },
}));
vi.mock("~/lib/groups.server", () => ({ resolveGroupMembers: vi.fn() }));
vi.mock("~/lib/photo", () => ({ resolvePhotoUrl: vi.fn(async (v: string | null) => (v ? `https://img/${v}` : null)) }));
vi.mock("~/lib/pageAccess.server", () => ({ resolvePageGeneralAccess: vi.fn() }));
vi.mock("~/calendar/lib/simple-filing.server", () => ({ simpleFilingEnabled: vi.fn() }));
vi.mock("~/calendar/lib/series-offer.server", () => ({ seriesRuleOf: vi.fn() }));

import { prisma } from "~/lib/db.server";
import { resolveGroupMembers } from "~/lib/groups.server";
import { resolvePageGeneralAccess } from "~/lib/pageAccess.server";
import { simpleFilingEnabled } from "~/calendar/lib/simple-filing.server";
import { seriesRuleOf } from "~/calendar/lib/series-offer.server";
import { noteMeetingInfo } from "~/calendar/lib/note-meeting-info.server";

const m = prisma as any;
const notebook = { id: "nb1", workspaceType: "Lab", workspaceId: null };
const rule = { notebookId: "nb1", notebookTitle: "Weekly", setByName: null, setAt: null, canStop: true };

const info = (nb: Record<string, unknown> = notebook) => noteMeetingInfo({ notebook: nb as never, meetingId: "m1", viewerId: "u1" });

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(simpleFilingEnabled).mockResolvedValue(true);
  vi.mocked(resolvePageGeneralAccess).mockResolvedValue({ linkAccess: "Restricted", linkPermission: "View" });
  vi.mocked(seriesRuleOf).mockResolvedValue(rule);
  m.pageShare.findMany.mockResolvedValue([]);
  m.scheduledMeeting.findUnique.mockResolvedValue({
    organizerId: "u1",
    participantUserIds: ["u2", "u1"],
    guestEmails: ["g@example.com"],
    scopeType: "UserList",
    scopeId: null,
    notebookId: "nb1",
  });
  m.user.findMany.mockResolvedValue([
    { id: "u1", firstName: "Ada", lastName: "Lovelace", daliEmail: "ada@example.edu", photoUrl: "a.png" },
    { id: "u2", firstName: "Grace", lastName: "Hopper", daliEmail: null, photoUrl: null },
  ]);
});

describe("noteMeetingInfo", () => {
  it("is null with the flag off and reads nothing", async () => {
    vi.mocked(simpleFilingEnabled).mockResolvedValue(false);

    expect(await info()).toBeNull();
    expect(m.scheduledMeeting.findUnique).not.toHaveBeenCalled();
  });

  it("lists the people invited, without email guests, for a restricted General notebook", async () => {
    expect(await info()).toEqual({
      restricted: {
        total: 2,
        people: [
          { id: "u1", name: "Ada Lovelace", photoUrl: "https://img/a.png" },
          { id: "u2", name: "Grace Hopper", photoUrl: null },
        ],
      },
      rule: { meetingId: "m1", notebookTitle: "Weekly", setByName: null, setAt: null, canStop: true },
    });
  });

  it("counts people the notebook is shared with by name, once", async () => {
    m.pageShare.findMany.mockResolvedValue([{ principalId: "u2" }, { principalId: "u9" }]);

    const out = await info();

    expect(out?.restricted?.total).toBe(3);
    expect(m.pageShare.findMany).toHaveBeenCalledWith({
      where: { pageId: "nb1", principalType: "User" },
      select: { principalId: true },
    });
  });

  it("includes a group invite's members", async () => {
    m.scheduledMeeting.findUnique.mockResolvedValue({
      organizerId: "u1",
      participantUserIds: [],
      guestEmails: [],
      scopeType: "Group",
      scopeId: "g1",
      notebookId: "nb1",
    });
    vi.mocked(resolveGroupMembers).mockResolvedValue(["u2", "u3"]);

    const out = await info();

    expect(out?.restricted?.total).toBe(3);
  });

  it("says nothing about access for a General notebook open to the lab", async () => {
    vi.mocked(resolvePageGeneralAccess).mockResolvedValue({ linkAccess: "LabMembers", linkPermission: "Edit" });

    expect((await info())?.restricted).toBeNull();
    expect(m.user.findMany).not.toHaveBeenCalled();
  });

  it("says nothing about access for a project or Core notebook", async () => {
    expect((await info({ ...notebook, workspaceType: "Project", workspaceId: "p1" }))?.restricted).toBeNull();
    expect((await info({ ...notebook, workspaceType: "Core" }))?.restricted).toBeNull();
    expect(resolvePageGeneralAccess).not.toHaveBeenCalled();
  });

  it("shows the series rule only on the notebook the series files in", async () => {
    m.scheduledMeeting.findUnique.mockResolvedValue({
      organizerId: "u1",
      participantUserIds: [],
      guestEmails: [],
      scopeType: "UserList",
      scopeId: null,
      notebookId: "another",
    });

    expect((await info())?.rule).toBeNull();
    expect(seriesRuleOf).not.toHaveBeenCalled();
  });

  it("is null for a meeting that is gone", async () => {
    m.scheduledMeeting.findUnique.mockResolvedValue(null);

    expect(await info()).toBeNull();
  });
});
