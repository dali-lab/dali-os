import { describe, it, expect, beforeEach, vi } from "vitest";
vi.mock("~/calendar/lib/simple-filing.server", () => ({ simpleFilingEnabled: vi.fn(async () => false) }));

vi.mock("~/lib/db.server");
vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
  emitMany: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("~/lib/notify.server", () => ({ notify: vi.fn() }));
vi.mock("~/calendar/lib/meeting-shares.server", () => ({ syncMeetingShares: vi.fn() }));
vi.mock("~/lib/pages.server", () => ({
  createProjectPage: vi.fn(async () => ({ id: "page-project" })),
  createLabMeetingPage: vi.fn(async () => ({ id: "page-lab" })),
  ensureMeetingNotebook: vi.fn(async () => ({ id: "notebook-1" })),
  createNotebookTab: vi.fn(async () => ({ id: "page-tab" })),
  moveIntoNotebook: vi.fn(),
  trashNotebookIfAbandoned: vi.fn(),
}));
vi.mock("~/drive/lib/drive-receivers.server", () => ({
  resolveFilingFolder: vi.fn(),
  projectSlot: (projectId: string) => ({ processType: "Project", processId: projectId, folderType: "Meetings" }),
  singletonSlot: (processType: string, folderType: string) => ({ processType, processId: processType.toLowerCase(), folderType }),
}));
vi.mock("~/lib/terms", () => ({ termWindows: vi.fn(async () => []) }));
vi.mock("~/lib/roles", () => ({ isCore: vi.fn(async () => false) }));
vi.mock("~/lib/groups.server", () => ({ resolveGroupMembers: vi.fn(async () => []) }));
vi.mock("~/calendar/lib/general-calendar", () => ({ isGeneralCalendarEvent: vi.fn(() => true) }));
vi.mock("~/calendar/lib/google-calendar.server", () => ({
  createGoogleCalendarEvent: vi.fn(),
  patchGoogleCalendarEvent: vi.fn(),
  getGoogleEvent: vi.fn(),
  deleteGoogleCalendarEvent: vi.fn(),
}));
vi.mock("~/drive/lib/page-copy.server", () => ({ copyPageBody: vi.fn() }));
vi.mock("~/drive/lib/drive-items.server", () => ({ moveItem: vi.fn() }));
vi.mock("~/calendar/lib/notebooks.server", () => {
  class NotebookError extends Error {
    constructor(
      message: string,
      public status: number,
    ) {
      super(message);
    }
  }
  return { NotebookError, createNotebook: vi.fn(), loadEditableNotebook: vi.fn(), loadShareableNotebook: vi.fn() };
});
vi.mock("~/lib/pageAccess.server", () => ({ PAGE_ACCESS_SELECT: { id: true }, getPageAccess: vi.fn() }));
vi.mock("~/drive/lib/drive-crumbs.server", () => ({ driveFolderCrumbs: vi.fn() }));
vi.mock("~/collab/read", () => ({ readDocAsBlocks: vi.fn(async () => []) }));
vi.mock("~/components/doc/schema/configs", () => ({ blocksToPlainText: vi.fn(() => "") }));

import { prisma } from "~/lib/db.server";
import { isCore } from "~/lib/roles";
import { resolveFilingFolder } from "~/drive/lib/drive-receivers.server";
import { createLabMeetingPage, createProjectPage } from "~/lib/pages.server";
import { NotebookError, createNotebook, loadEditableNotebook, loadShareableNotebook } from "~/calendar/lib/notebooks.server";
import { syncMeetingShares } from "~/calendar/lib/meeting-shares.server";
import { createScheduledMeeting } from "~/calendar/lib/scheduled-meeting.server";

const mockPage = prisma as unknown as {
  scheduledMeeting: { create: ReturnType<typeof vi.fn> };
  meetingAttendance: { createMany: ReturnType<typeof vi.fn> };
};
const base = {
  organizerId: "org-1",
  organizerEmail: "org@dali.dartmouth.edu",
  title: "Weekly check-in",
  durationMinutes: 60,
  scope: { type: "None" } as const,
  startTime: "2026-09-10T15:00:00.000Z",
};
const projectLookup = () => vi.mocked(prisma.project.findFirst);

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(prisma.$transaction).mockImplementation((async (fn: (tx: unknown) => unknown) => fn(prisma)) as never);
  vi.mocked(isCore).mockResolvedValue(false);
  projectLookup().mockResolvedValue({ id: "proj-7", name: "Cortex" } as never);
  vi.mocked(resolveFilingFolder).mockResolvedValue({ folderId: "folder-1", viaReceiver: true } as never);
  mockPage.scheduledMeeting.create.mockResolvedValue({ id: "m1", ownerCalendarEmail: base.organizerEmail });
  mockPage.meetingAttendance.createMany.mockResolvedValue({});
  vi.mocked(prisma.scheduledMeeting.findUniqueOrThrow).mockResolvedValue({
    title: "Sync",
    isCoreMeeting: false,
    scopeType: "UserList",
    scopeId: null,
    organizerId: "org-1",
    participantUserIds: ["u2"],
    guestEmails: [],
  } as never);
  vi.mocked(createNotebook).mockResolvedValue({ id: "nb-new" });
  vi.mocked(loadShareableNotebook).mockResolvedValue({ id: "nb-9", title: "Weekly", templatePageId: null } as never);
});

describe("createScheduledMeeting: project access", () => {
  it("refuses a project the organizer is not on, before anything is created", async () => {
    projectLookup().mockResolvedValue(null);

    const res = await createScheduledMeeting({
      ...base,
      meetingType: "Team",
      projectId: "proj-7",
      createNote: false,
      createWhiteboard: true,
    });

    expect(res).toEqual({ ok: false, error: "You can't schedule a meeting under that project" });
    expect(projectLookup()).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: "proj-7", assignments: { some: { userId: "org-1" } } } }),
    );
    expect(mockPage.scheduledMeeting.create).not.toHaveBeenCalled();
    expect(createProjectPage).not.toHaveBeenCalled();
  });

  it("refuses a bare projectId that would only stamp the meeting", async () => {
    projectLookup().mockResolvedValue(null);

    const res = await createScheduledMeeting({ ...base, projectId: "proj-7" });

    expect(res).toMatchObject({ ok: false });
    expect(mockPage.scheduledMeeting.create).not.toHaveBeenCalled();
  });

  it("refuses a new notebook started in a project space the organizer is not on", async () => {
    projectLookup().mockResolvedValue(null);

    const res = await createScheduledMeeting({
      ...base,
      createNote: true,
      notebook: { title: "Standup", space: { kind: "project", projectId: "proj-7" } },
    });

    expect(res).toMatchObject({ ok: false });
    expect(createNotebook).not.toHaveBeenCalled();
  });

  it("accepts a project the organizer is on", async () => {
    const res = await createScheduledMeeting({ ...base, meetingType: "Team", projectId: "proj-7" });

    expect(res).toMatchObject({ ok: true });
  });

  it("lets Core use any project without a membership row", async () => {
    vi.mocked(isCore).mockResolvedValue(true);

    const res = await createScheduledMeeting({ ...base, meetingType: "Team", projectId: "proj-7" });

    expect(res).toMatchObject({ ok: true });
    expect(projectLookup()).toHaveBeenCalledWith(expect.objectContaining({ where: { id: "proj-7" } }));
  });

  it("does not look up a project when none is given", async () => {
    await createScheduledMeeting({ ...base });

    expect(projectLookup()).not.toHaveBeenCalled();
  });

  it("skips the project and share checks for a split that inherits them", async () => {
    projectLookup().mockResolvedValue(null);
    vi.mocked(loadShareableNotebook).mockRejectedValue(new NotebookError("You can't share this notebook", 403));
    vi.mocked(loadEditableNotebook).mockResolvedValue({ id: "nb-9", title: "Weekly", templatePageId: null } as never);

    const res = await createScheduledMeeting({
      ...base,
      meetingType: "Team",
      projectId: "proj-7",
      createNote: true,
      notebook: { existingId: "nb-9" },
      inherited: true,
    });

    expect(res).toMatchObject({ ok: true });
    expect(loadShareableNotebook).not.toHaveBeenCalled();
    expect(loadEditableNotebook).toHaveBeenCalledWith("nb-9", "org-1");
  });
});

describe("createScheduledMeeting: pointing at an existing notebook", () => {
  it("needs share rights on it, not just edit", async () => {
    vi.mocked(loadShareableNotebook).mockRejectedValue(new NotebookError("You can't share this notebook", 403));

    const res = await createScheduledMeeting({ ...base, createNote: true, notebook: { existingId: "nb-9" } });

    expect(res).toEqual({ ok: false, error: "You can't share this notebook" });
    expect(loadEditableNotebook).not.toHaveBeenCalled();
    expect(mockPage.scheduledMeeting.create).not.toHaveBeenCalled();
  });
});

describe("createScheduledMeeting: sharing the pages it makes", () => {
  it("shares after a whiteboard exists, even with no notebook", async () => {
    const order: string[] = [];
    vi.mocked(createLabMeetingPage).mockImplementation((async () => {
      order.push("page");
      return { id: "board-1" };
    }) as never);
    vi.mocked(syncMeetingShares).mockImplementation((async () => {
      order.push("sync");
    }) as never);

    await createScheduledMeeting({
      ...base,
      createNote: false,
      createWhiteboard: true,
      meetingType: "Other",
      meetingTypeLabel: "Sync",
    });

    expect(order).toEqual(["page", "sync"]);
    expect(syncMeetingShares).toHaveBeenCalledWith("m1", undefined);
  });

  it("shares a note filed without a notebook choice", async () => {
    await createScheduledMeeting({ ...base, meetingType: "Other", meetingTypeLabel: "Sync" });

    expect(syncMeetingShares).toHaveBeenCalledWith("m1", undefined);
  });

  it("does not sync a meeting that has no pages", async () => {
    await createScheduledMeeting({ ...base });

    expect(syncMeetingShares).not.toHaveBeenCalled();
  });
});
