import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("~/lib/db.server", () => ({
  prisma: {
    page: { findUnique: vi.fn(), update: vi.fn() },
    projectFile: { findUnique: vi.fn(), update: vi.fn() },
    educationApplication: { findUnique: vi.fn() },
  },
}));
vi.mock("~/drive/lib/page-update.server", () => ({ updatePage: vi.fn() }));
vi.mock("~/drive/lib/file-lifecycle.server", () => ({ updateFile: vi.fn() }));
vi.mock("~/lib/auth", () => ({ requireAuth: vi.fn() }));
vi.mock("~/lib/roles", () => ({ isCore: vi.fn() }));
vi.mock("~/education/lib/access.server", () => ({ isOfferingManager: vi.fn() }));
vi.mock("~/education/lib/offerings.server", () => ({ runOfferingAction: vi.fn() }));
vi.mock("~/education/lib/decisions.server", () => ({
  decideApplication: vi.fn(),
  approveAllPending: vi.fn(),
  moveWaitlistEntry: vi.fn(),
}));
vi.mock("~/education/lib/lms.server", () => ({
  createMaterialPage: vi.fn(),
  moveMaterialPage: vi.fn(),
  moveMaterialFile: vi.fn(),
  renameMaterialPage: vi.fn(),
  renameMaterialFile: vi.fn(),
  archiveMaterialPage: vi.fn(),
  archiveMaterialFile: vi.fn(),
}));
vi.mock("~/education/lib/session-checkin.server", () => ({ setSessionCheckInOpen: vi.fn() }));
vi.mock("~/education/lib/assignments.server", () => ({
  createAssignment: vi.fn(),
  updateAssignment: vi.fn(),
  deleteAssignment: vi.fn(),
}));
vi.mock("~/education/lib/announcements.server", () => ({
  postAnnouncement: vi.fn(),
  deleteAnnouncement: vi.fn(),
}));
vi.mock("~/education/lib/discussions.server", () => ({ createPost: vi.fn(), deletePost: vi.fn() }));
vi.mock("~/education/lib/attendance.server", () => ({ saveAttendance: vi.fn() }));
vi.mock("~/education/lib/student-notes.server", () => ({ upsertStudentNote: vi.fn() }));
vi.mock("~/education/lib/certificate-templates.server", () => ({
  bindOfferingCertificateTemplate: vi.fn(),
}));
vi.mock("~/education/lib/certificates.server", () => ({
  closeOutOffering: vi.fn(),
  reopenOffering: vi.fn(),
  previewCloseOut: vi.fn(),
}));
vi.mock("~/education/lib/feedback.server", () => ({ setFormBinding: vi.fn() }));
vi.mock("~/education/lib/journey-link.server", () => ({
  pairJourney: vi.fn(),
  unpairJourney: vi.fn(),
  setJourneyPublicized: vi.fn(),
  setSessionJourneyModules: vi.fn(),
}));
vi.mock("~/education/lib/ems-booking.server", () => ({ setEducationEmsApproval: vi.fn(), removeEducationEmsBookings: vi.fn(), clearEmsCancellationReminder: vi.fn() }));

import { prisma } from "~/lib/db.server";
import { updatePage } from "~/drive/lib/page-update.server";
import { requireAuth } from "~/lib/auth";
import { isCore } from "~/lib/roles";
import { isOfferingManager } from "~/education/lib/access.server";
import { runOfferingAction } from "~/education/lib/offerings.server";
import { decideApplication } from "~/education/lib/decisions.server";
import { upsertStudentNote } from "~/education/lib/student-notes.server";
import { saveAttendance } from "~/education/lib/attendance.server";
import { createPost, deletePost } from "~/education/lib/discussions.server";
import { bindOfferingCertificateTemplate } from "~/education/lib/certificate-templates.server";
import { setSessionJourneyModules } from "~/education/lib/journey-link.server";
import { clearEmsCancellationReminder, removeEducationEmsBookings, setEducationEmsApproval } from "~/education/lib/ems-booking.server";
import {
  MANAGE_CONTENT_ACTIONS,
  isManageContentIntent,
  runManageOfferingAction,
} from "../manage-offering-actions.server";

const db = prisma as any;

function post(fields: Record<string, string>) {
  return new Request("http://localhost/education/manage/off1", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(fields).toString(),
  });
}
const run = (fields: Record<string, string>) => runManageOfferingAction(post(fields), "off1");

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(requireAuth).mockResolvedValue({ ok: true, user: { sub: "u1" } } as never);
  vi.mocked(isOfferingManager).mockResolvedValue(true);
});

describe("content intents", () => {
  it("registers the 35 content intents", () => {
    expect(Object.keys(MANAGE_CONTENT_ACTIONS)).toHaveLength(35);
    expect(Object.keys(MANAGE_CONTENT_ACTIONS).every(isManageContentIntent)).toBe(true);
    expect(["toString", "update-offering"].some(isManageContentIntent)).toBe(false);
  });

  it("lets an instructor post to and moderate the shared discussion board", async () => {
    vi.mocked(createPost).mockResolvedValue({ ok: true, id: "p1" });
    expect(await run({ intent: "post-discussion", body: "Office hours moved", parentId: "" })).toEqual({ ok: true });
    expect(createPost).toHaveBeenCalledWith({
      request: expect.any(Request),
      offeringId: "off1",
      authorId: "u1",
      body: "Office hours moved",
      parentId: null,
    });
    vi.mocked(deletePost).mockResolvedValue({ ok: true });
    expect(await run({ intent: "delete-discussion", postId: "p9" })).toEqual({ ok: true });
    expect(deletePost).toHaveBeenCalledWith({
      request: expect.any(Request),
      postId: "p9",
      offeringId: "off1",
      actorId: "u1",
      isManager: true,
    });
  });

  it("doesn't let a non-manager post to the board from the manage page", async () => {
    vi.mocked(isOfferingManager).mockResolvedValue(false);
    const res = (await run({ intent: "post-discussion", body: "hi" })) as Response;
    expect(res.status).toBe(403);
    expect(createPost).not.toHaveBeenCalled();
  });

  describe("save-course-settings", () => {
    const settings = { intent: "save-course-settings", title: "New name" };
    beforeEach(() => void vi.mocked(runOfferingAction).mockResolvedValue({ ok: true, id: "off1" } as never));

    it("saves an instructor's changes without touching the certificate", async () => {
      expect(await run(settings)).toEqual({ ok: true });
      const form = vi.mocked(runOfferingAction).mock.calls[0]![0];
      expect(Object.fromEntries(form)).toMatchObject({ intent: "update-offering", offeringId: "off1", title: "New name" });
      expect(bindOfferingCertificateTemplate).not.toHaveBeenCalled();
    });

    it("lets only Core pick the certificate template, and saves nothing otherwise", async () => {
      vi.mocked(isCore).mockResolvedValue(false);
      const res = (await run({ ...settings, templateId: "t1" })) as Response;
      expect(res.status).toBe(403);
      expect(runOfferingAction).not.toHaveBeenCalled();
      vi.mocked(isCore).mockResolvedValue(true);
      vi.mocked(bindOfferingCertificateTemplate).mockResolvedValue({ ok: true } as never);
      expect(await run({ ...settings, templateId: "" })).toEqual({ ok: true });
      expect(bindOfferingCertificateTemplate).toHaveBeenCalledWith(expect.objectContaining({ offeringId: "off1", templateId: null }));
    });

    it("passes on why the details didn't save, and leaves the template alone", async () => {
      vi.mocked(isCore).mockResolvedValue(true);
      vi.mocked(runOfferingAction).mockResolvedValue({ error: "Title is required", status: 400 } as never);
      const res = (await run({ ...settings, templateId: "t1" })) as Response;
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: "Title is required" });
      expect(bindOfferingCertificateTemplate).not.toHaveBeenCalled();
    });
  });

  it("returns 403 for a non-manager and runs nothing", async () => {
    vi.mocked(isOfferingManager).mockResolvedValue(false);
    const res = (await run({ intent: "decide-application", applicationId: "a1", status: "Approved" })) as Response;
    expect(res.status).toBe(403);
    expect(decideApplication).not.toHaveBeenCalled();
  });

  it("scopes a decision to the URL offering and the actor", async () => {
    vi.mocked(decideApplication).mockResolvedValue({ ok: true } as never);
    expect(await run({ intent: "decide-application", applicationId: "a1", status: "Approved" })).toEqual({
      ok: true,
    });
    expect(decideApplication).toHaveBeenCalledWith({
      applicationId: "a1",
      offeringId: "off1",
      status: "Approved",
      actorId: "u1",
      request: expect.any(Request),
    });
  });

  it("maps an error result to a JSON response with its status", async () => {
    vi.mocked(decideApplication).mockResolvedValue({ error: "Nope", status: 422 } as never);
    const res = (await run({ intent: "decide-application", applicationId: "a1", status: "Approved" })) as Response;
    expect(res.status).toBe(422);
    expect(await res.json()).toEqual({ error: "Nope" });
  });

  it("save-attendance parses mark fields and turns empty into null", async () => {
    vi.mocked(saveAttendance).mockResolvedValue({ ok: true } as never);
    await run({ intent: "save-attendance", sessionId: "s1", "mark-a1": "Present", "mark-a2": "" });
    expect(saveAttendance).toHaveBeenCalledWith({
      offeringId: "off1",
      sessionId: "s1",
      marks: [
        { applicationId: "a1", status: "Present" },
        { applicationId: "a2", status: null },
      ],
      actorId: "u1",
      request: expect.any(Request),
    });
  });

  it("set-material-session refuses a page from another workspace", async () => {
    db.page.findUnique.mockResolvedValue({ workspaceType: "EducationOffering", workspaceId: "other" });
    const res = (await run({ intent: "set-material-session", pageId: "p1", sessionId: "s1" })) as Response;
    expect(res.status).toBe(404);
    expect(updatePage).not.toHaveBeenCalled();
  });

  it("set-material-session updates a page in this offering and clears with an empty session", async () => {
    db.page.findUnique.mockResolvedValue({ workspaceType: "EducationOffering", workspaceId: "off1" });
    expect(await run({ intent: "set-material-session", pageId: "p1", sessionId: "" })).toEqual({ ok: true });
    expect(updatePage).toHaveBeenCalledWith({ pageId: "p1", data: { sessionId: null }, actorId: expect.any(String) });
  });

  it("save-student-note refuses an application from another offering", async () => {
    db.educationApplication.findUnique.mockResolvedValue({ offeringId: "other" });
    const res = (await run({ intent: "save-student-note", applicationId: "a1" })) as Response;
    expect(res.status).toBe(404);
  });

  it.each([
    [{ feedback: "Good" }, { feedback: "Good", internalNote: undefined }],
    [{ internalNote: "Strong hire" }, { feedback: undefined, internalNote: "Strong hire" }],
    [{ feedback: "", internalNote: "" }, { feedback: "", internalNote: "" }],
  ])("save-student-note leaves alone a note that wasn't sent: %j", async (sent, saved) => {
    db.educationApplication.findUnique.mockResolvedValue({ offeringId: "off1" });
    vi.mocked(upsertStudentNote).mockResolvedValue({ ok: true });
    await run({ intent: "save-student-note", applicationId: "a1", ...sent } as Record<string, string>);
    expect(upsertStudentNote).toHaveBeenCalledWith({ applicationId: "a1", actorId: "u1", ...saved });
  });

  it("bind-certificate-template is Core only", async () => {
    vi.mocked(isCore).mockResolvedValue(false);
    const res = (await run({ intent: "bind-certificate-template", templateId: "t1" })) as Response;
    expect(res.status).toBe(403);
    expect(bindOfferingCertificateTemplate).not.toHaveBeenCalled();
  });
});

describe("set-session-modules", () => {
  const postModules = (moduleIds: string[]) =>
    runManageOfferingAction(
      new Request("http://localhost/education/manage/off1", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams([
          ["intent", "set-session-modules"],
          ["sessionId", "s1"],
          ...moduleIds.map((id) => ["moduleId", id]),
        ]).toString(),
      }),
      "off1",
    );

  it("passes every chosen module for the URL offering and the actor", async () => {
    vi.mocked(setSessionJourneyModules).mockResolvedValue({ ok: true });
    expect(await postModules(["m1", "m2"])).toEqual({ ok: true });
    expect(setSessionJourneyModules).toHaveBeenCalledWith("off1", "s1", ["m1", "m2"], "u1", expect.any(Request));
  });

  it("maps a refusal to its status", async () => {
    vi.mocked(setSessionJourneyModules).mockResolvedValue({ error: "Session not found.", status: 404 });
    const res = (await postModules(["m1"])) as Response;
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "Session not found." });
  });

  it("is for offering managers only", async () => {
    vi.mocked(isOfferingManager).mockResolvedValue(false);
    expect(((await postModules(["m1"])) as Response).status).toBe(403);
    expect(setSessionJourneyModules).not.toHaveBeenCalled();
  });
});

describe("set-ems-approval", () => {
  beforeEach(() => vi.mocked(isCore).mockResolvedValue(true));

  it("sets the status on a booking scoped to the URL offering", async () => {
    vi.mocked(setEducationEmsApproval).mockResolvedValue(true);
    expect(await run({ intent: "set-ems-approval", bookingId: "b1", status: "Denied" })).toEqual({ ok: true });
    expect(setEducationEmsApproval).toHaveBeenCalledWith("off1", "b1", "Denied");
  });

  it("is Core only, even for an instructor", async () => {
    vi.mocked(isCore).mockResolvedValue(false);
    const res = (await run({ intent: "set-ems-approval", bookingId: "b1", status: "Confirmed" })) as Response;
    expect(res.status).toBe(403);
    expect(setEducationEmsApproval).not.toHaveBeenCalled();
  });

  it("rejects an unknown status", async () => {
    const res = (await run({ intent: "set-ems-approval", bookingId: "b1", status: "denied" })) as Response;
    expect(res.status).toBe(400);
    expect(setEducationEmsApproval).not.toHaveBeenCalled();
  });

  it("returns 404 for a booking outside this offering", async () => {
    vi.mocked(setEducationEmsApproval).mockResolvedValue(false);
    const res = (await run({ intent: "set-ems-approval", bookingId: "b9", status: "Pending" })) as Response;
    expect(res.status).toBe(404);
  });
});

describe("clear-ems-reminder", () => {
  const clear = () => run({ intent: "clear-ems-reminder", reminderId: "r1" });
  beforeEach(() => vi.mocked(isCore).mockResolvedValue(true));

  it("clears a reminder scoped to the URL offering", async () => {
    vi.mocked(clearEmsCancellationReminder).mockResolvedValue(true);
    expect(await clear()).toEqual({ ok: true });
    expect(clearEmsCancellationReminder).toHaveBeenCalledWith("off1", "r1");
  });

  it("is Core only, even for an instructor", async () => {
    vi.mocked(isCore).mockResolvedValue(false);
    expect(((await clear()) as Response).status).toBe(403);
    expect(clearEmsCancellationReminder).not.toHaveBeenCalled();
  });

  it("returns 404 for a reminder outside this offering", async () => {
    vi.mocked(clearEmsCancellationReminder).mockResolvedValue(false);
    expect(((await clear()) as Response).status).toBe(404);
  });
});

describe("remove-ems-booking", () => {
  beforeEach(() => vi.mocked(isCore).mockResolvedValue(true));

  it("removes a booking scoped to the URL offering", async () => {
    vi.mocked(removeEducationEmsBookings).mockResolvedValue(1);
    expect(await run({ intent: "remove-ems-booking", bookingId: "b1", offeringId: "other" })).toEqual({ ok: true });
    expect(removeEducationEmsBookings).toHaveBeenCalledWith("off1", ["b1"]);
  });

  it("removes every booking id sent", async () => {
    vi.mocked(removeEducationEmsBookings).mockResolvedValue(2);
    const formData = new FormData();
    formData.append("bookingId", "b1");
    formData.append("bookingId", "b2");
    const res = await MANAGE_CONTENT_ACTIONS["remove-ems-booking"]({
      formData,
      offeringId: "off1",
      userId: "u1",
      request: new Request("http://localhost/"),
    } as never);
    expect(res).toEqual({ ok: true });
    expect(removeEducationEmsBookings).toHaveBeenCalledWith("off1", ["b1", "b2"]);
  });

  it("is Core only, even for an instructor", async () => {
    vi.mocked(isCore).mockResolvedValue(false);
    const res = (await run({ intent: "remove-ems-booking", bookingId: "b1" })) as Response;
    expect(res.status).toBe(403);
    expect(removeEducationEmsBookings).not.toHaveBeenCalled();
  });

  it("returns 404 for a booking outside this offering", async () => {
    vi.mocked(removeEducationEmsBookings).mockResolvedValue(0);
    const res = (await run({ intent: "remove-ems-booking", bookingId: "b9" })) as Response;
    expect(res.status).toBe(404);
  });
});

describe("offering intents", () => {
  it("pins the offering id from the URL over a form-supplied one", async () => {
    vi.mocked(runOfferingAction).mockResolvedValue({ ok: true } as never);
    await run({ intent: "update-offering", offeringId: "other" });
    const [fd, userId] = vi.mocked(runOfferingAction).mock.calls[0];
    expect((fd as FormData).get("offeringId")).toBe("off1");
    expect(userId).toBe("u1");
  });

  it("maps an error result to its status", async () => {
    vi.mocked(runOfferingAction).mockResolvedValue({ error: "Nope", status: 400 } as never);
    const res = (await run({ intent: "update-offering" })) as Response;
    expect(res.status).toBe(400);
  });

  it("delete-offering redirects to the offerings list", async () => {
    vi.mocked(runOfferingAction).mockResolvedValue({ ok: true } as never);
    const res = (await run({ intent: "delete-offering" })) as Response;
    expect(res.headers.get("Location")).toBe("/education/offerings");
  });

  it("duplicate-offering redirects to the new offering", async () => {
    vi.mocked(runOfferingAction).mockResolvedValue({ ok: true, id: "new1" } as never);
    const res = (await run({ intent: "duplicate-offering" })) as Response;
    expect(res.headers.get("Location")).toBe("/education/new1");
  });
});

describe("auth", () => {
  it("returns the auth response when signed out", async () => {
    const response = new Response(null, { status: 401 });
    vi.mocked(requireAuth).mockResolvedValue({ ok: false, response } as never);
    expect(await run({ intent: "decide-application" })).toBe(response);
  });
});
