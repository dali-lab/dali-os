// Tests for education MCP tools.
// Pattern: scope tag + forbidden path + happy path per tool.
// Heavy mocks — no DB connection required.

import { describe, it, expect, beforeEach, vi } from "vitest";

// Mock the registry module to prevent it from importing all tool areas and
// crashing in the BY_NAME map initialization (some other area may export an
// undefined entry in CI). We only need the error classes from registry here.
vi.mock("~/mcp/registry", async () => {
  class McpError extends Error {
    status: number;
    constructor(message: string, status = 400) {
      super(message);
      this.name = "McpError";
      this.status = status;
    }
  }
  class McpNotFoundError extends McpError {
    constructor(message = "Not found") { super(message, 404); this.name = "McpNotFoundError"; }
  }
  class McpForbiddenError extends McpError {
    constructor(message = "Forbidden") { super(message, 403); this.name = "McpForbiddenError"; }
  }
  class McpInvalidError extends McpError {
    constructor(message = "Invalid params") { super(message, 400); this.name = "McpInvalidError"; }
  }
  function requireForAction(action: string, args: Record<string, unknown>, spec: Record<string, string[]>) {
    const required = spec[action];
    if (!required) throw new McpInvalidError(`Unknown action '${action}'. Expected one of: ${Object.keys(spec).join(", ")}`);
    const missing = required.filter((k) => args[k] === undefined || args[k] === null);
    if (missing.length) throw new McpInvalidError(`action '${action}' requires: ${missing.join(", ")}`);
  }
  return { McpError, McpNotFoundError, McpForbiddenError, McpInvalidError, requireForAction };
});

vi.mock("~/lib/db.server");
vi.mock("~/lib/roles", async (orig) => {
  const real = await orig<typeof import("~/lib/roles")>();
  return { ...real, isCore: vi.fn() };
});
vi.mock("~/education/lib/access.server", () => ({
  isOfferingManager: vi.fn(),
  manageableOfferingIds: vi.fn(),
}));
vi.mock("~/education/lib/offerings.server", () => ({
  listCatalog: vi.fn(),
  listManageable: vi.fn(),
  listMyApplications: vi.fn(),
  getOfferingDetail: vi.fn(),
  runOfferingAction: vi.fn(),
}));
vi.mock("~/education/lib/offering-page.server", () => ({
  offeringPageData: vi.fn(),
}));
vi.mock("~/education/lib/apply.server", () => ({
  submitApplication: vi.fn(),
}));
vi.mock("~/education/lib/decisions.server", () => ({
  withdrawApplication: vi.fn(),
  decideApplication: vi.fn(),
  approveAllPending: vi.fn(),
}));
vi.mock("~/education/lib/assignments.server", () => ({
  offeringIdForAssignment: vi.fn(),
  getAssignmentForStudent: vi.fn(),
  createAssignment: vi.fn(),
  updateAssignment: vi.fn(),
  deleteAssignment: vi.fn(),
}));
vi.mock("~/education/lib/attendance.server", () => ({
  saveAttendance: vi.fn(),
}));
vi.mock("~/education/lib/student-notes.server", () => ({
  upsertStudentNote: vi.fn(),
}));
vi.mock("~/education/lib/certificates.server", () => ({
  closeOutOffering: vi.fn(),
  previewCloseOut: vi.fn(),
}));
vi.mock("~/education/lib/ce-credits.server", () => ({
  myCreditStanding: vi.fn(),
  creditHistory: vi.fn(),
}));

import { isCore } from "~/lib/roles";
import { isOfferingManager, manageableOfferingIds } from "~/education/lib/access.server";
import {
  listCatalog,
  listManageable,
  listMyApplications,
  getOfferingDetail,
  runOfferingAction,
} from "~/education/lib/offerings.server";
import { submitApplication } from "~/education/lib/apply.server";
import { offeringPageData } from "~/education/lib/offering-page.server";
import {
  withdrawApplication,
  decideApplication,
  approveAllPending,
} from "~/education/lib/decisions.server";
import {
  offeringIdForAssignment,
  getAssignmentForStudent,
  createAssignment,
  updateAssignment,
  deleteAssignment,
} from "~/education/lib/assignments.server";
import { saveAttendance } from "~/education/lib/attendance.server";
import { upsertStudentNote } from "~/education/lib/student-notes.server";
import { closeOutOffering, previewCloseOut } from "~/education/lib/certificates.server";
import { myCreditStanding, creditHistory } from "~/education/lib/ce-credits.server";
import { prisma } from "~/lib/db.server";

import {
  LIST_EDUCATION_OFFERINGS_TOOL,
  runListEducationOfferings,
} from "../list-education-offerings";
import {
  GET_EDUCATION_OFFERING_TOOL,
  runGetEducationOffering,
} from "../get-education-offering";
import {
  LIST_MY_EDUCATION_APPLICATIONS_TOOL,
  runListMyEducationApplications,
} from "../list-my-education-applications";
import {
  GET_EDUCATION_ASSIGNMENT_TOOL,
  runGetEducationAssignment,
} from "../get-education-assignment";
import {
  GET_CE_CREDIT_STANDING_TOOL,
  runGetCeCreditStanding,
} from "../get-ce-credit-standing";
import {
  MANAGE_MY_EDUCATION_APPLICATION_TOOL,
  runManageMyEducationApplication,
} from "../manage-my-education-application";
import {
  MANAGE_OFFERING_INSTRUCTORS_TOOL,
  runManageOfferingInstructors,
} from "../manage-offering-instructors";
import {
  DECIDE_EDUCATION_APPLICATION_TOOL,
  runDecideEducationApplication,
} from "../decide-education-application";
import {
  SAVE_EDUCATION_ATTENDANCE_TOOL,
  runSaveEducationAttendance,
} from "../save-education-attendance";
import {
  MANAGE_EDUCATION_OFFERING_TOOL,
  runManageEducationOffering,
} from "../manage-education-offering";
import {
  MANAGE_EDUCATION_SESSION_TOOL,
  runManageEducationSession,
} from "../manage-education-session";
import {
  MANAGE_EDUCATION_ASSIGNMENT_TOOL,
  runManageEducationAssignment,
} from "../manage-education-assignment";
import {
  UPSERT_EDUCATION_STUDENT_NOTE_TOOL,
  runUpsertEducationStudentNote,
} from "../upsert-education-student-note";
import {
  CLOSE_OUT_EDUCATION_OFFERING_TOOL,
  runCloseOutEducationOffering,
} from "../close-out-education-offering";

const mockPrisma = prisma as unknown as {
  educationApplication: {
    findUnique: ReturnType<typeof vi.fn>;
    findFirst: ReturnType<typeof vi.fn>;
  };
  educationOffering: { findUnique: ReturnType<typeof vi.fn> };
  educationSession: { findUnique: ReturnType<typeof vi.fn> };
  educationAssignment: { findUnique: ReturnType<typeof vi.fn> };
};

// A minimal McpCtx for tests.
function ctx(id = "u1") {
  return {
    user: {
      id,
      daliEmail: "test@dali.dartmouth.edu",
      dartmouthEmail: null,
      netId: "d12345",
      firstName: "Test",
      lastName: "User",
    },
    scopes: ["mcp:read", "mcp:write", "mcp:admin"],
    request: new Request("http://localhost/"),
  };
}

beforeEach(() => {
  vi.clearAllMocks();
});

// ─── Scopes ──────────────────────────────────────────────────────────────────

describe("scopes", () => {
  it("list_education_offerings requires mcp:read", () => {
    expect(LIST_EDUCATION_OFFERINGS_TOOL.requiredScope).toBe("mcp:read");
  });
  it("get_education_offering requires mcp:read", () => {
    expect(GET_EDUCATION_OFFERING_TOOL.requiredScope).toBe("mcp:read");
  });
  it("list_my_education_applications requires mcp:read", () => {
    expect(LIST_MY_EDUCATION_APPLICATIONS_TOOL.requiredScope).toBe("mcp:read");
  });
  it("get_education_assignment requires mcp:read", () => {
    expect(GET_EDUCATION_ASSIGNMENT_TOOL.requiredScope).toBe("mcp:read");
  });
  it("get_ce_credit_standing requires mcp:read", () => {
    expect(GET_CE_CREDIT_STANDING_TOOL.requiredScope).toBe("mcp:read");
  });
  it("manage_my_education_application requires mcp:write", () => {
    expect(MANAGE_MY_EDUCATION_APPLICATION_TOOL.requiredScope).toBe("mcp:write");
  });
  it("manage_offering_instructors requires mcp:write", () => {
    expect(MANAGE_OFFERING_INSTRUCTORS_TOOL.requiredScope).toBe("mcp:write");
  });
  it("decide_education_application requires mcp:write", () => {
    expect(DECIDE_EDUCATION_APPLICATION_TOOL.requiredScope).toBe("mcp:write");
  });
  it("save_education_attendance requires mcp:write", () => {
    expect(SAVE_EDUCATION_ATTENDANCE_TOOL.requiredScope).toBe("mcp:write");
  });
  it("manage_education_offering requires mcp:write", () => {
    expect(MANAGE_EDUCATION_OFFERING_TOOL.requiredScope).toBe("mcp:write");
  });
  it("manage_education_session requires mcp:write", () => {
    expect(MANAGE_EDUCATION_SESSION_TOOL.requiredScope).toBe("mcp:write");
  });
  it("manage_education_assignment requires mcp:write", () => {
    expect(MANAGE_EDUCATION_ASSIGNMENT_TOOL.requiredScope).toBe("mcp:write");
  });
  it("upsert_education_student_note requires mcp:write", () => {
    expect(UPSERT_EDUCATION_STUDENT_NOTE_TOOL.requiredScope).toBe("mcp:write");
  });
  it("close_out_education_offering requires mcp:write", () => {
    // Web gate is isOfferingManager (instructor or Core) — mcp:write, not
    // mcp:admin, so an instructor who owns the offering can close it (A12).
    expect(CLOSE_OUT_EDUCATION_OFFERING_TOOL.requiredScope).toBe("mcp:write");
  });
});

// ─── list_education_offerings ─────────────────────────────────────────────────

describe("list_education_offerings", () => {
  it("returns catalog for normal callers (no manageable flag)", async () => {
    vi.mocked(listCatalog).mockResolvedValue([]);
    const result = await runListEducationOfferings(ctx(), {});
    expect(listCatalog).toHaveBeenCalledWith("u1");
    expect(result).toEqual({
      offerings: [],
      page: { nextCursor: null, hasMore: false, limit: 50, total: 0 },
    });
  });

  it("walks catalog pages with a cursor and a final null cursor", async () => {
    vi.mocked(listCatalog).mockResolvedValue([{ id: "o1" }, { id: "o2" }, { id: "o3" }] as never);
    const first = await runListEducationOfferings(ctx(), { limit: 2 });
    expect(first.offerings.map((o) => o.id)).toEqual(["o1", "o2"]);
    expect(first.page).toMatchObject({ hasMore: true, total: 3 });
    const second = await runListEducationOfferings(ctx(), { limit: 2, cursor: first.page.nextCursor! });
    expect(second.offerings.map((o) => o.id)).toEqual(["o3"]);
    expect(second.page).toMatchObject({ hasMore: false, nextCursor: null });
  });

  it("pages the manageable list the same way", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    vi.mocked(manageableOfferingIds).mockResolvedValue("all");
    vi.mocked(listManageable).mockResolvedValue([{ id: "m1" }, { id: "m2" }] as never);
    const first = await runListEducationOfferings(ctx(), { manageable: true, limit: 1 });
    expect(first.offerings.map((o) => o.id)).toEqual(["m1"]);
    const second = await runListEducationOfferings(ctx(), {
      manageable: true,
      limit: 1,
      cursor: first.page.nextCursor!,
    });
    expect(second.offerings.map((o) => o.id)).toEqual(["m2"]);
    expect(second.page.nextCursor).toBeNull();
  });

  it("rejects a bad cursor", async () => {
    vi.mocked(listCatalog).mockResolvedValue([]);
    await expect(runListEducationOfferings(ctx(), { cursor: "nope" })).rejects.toThrow(/Invalid cursor/);
  });

  it("rejects non-instructors requesting manageable list", async () => {
    vi.mocked(isCore).mockResolvedValue(false);
    vi.mocked(manageableOfferingIds).mockResolvedValue([]);
    await expect(
      runListEducationOfferings(ctx(), { manageable: true }),
    ).rejects.toMatchObject({ name: "McpForbiddenError" });
  });

  it("returns manageable list for Core", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    vi.mocked(manageableOfferingIds).mockResolvedValue("all");
    vi.mocked(listManageable).mockResolvedValue([]);
    const result = await runListEducationOfferings(ctx(), { manageable: true });
    expect(listManageable).toHaveBeenCalledWith("u1");
    expect(result.offerings).toEqual([]);
  });
});

// ─── get_education_offering ───────────────────────────────────────────────────

describe("get_education_offering", () => {
  const session = {
    id: "s1",
    offeringId: "o1",
    sequence: 1,
    title: "Intro",
    datetime: new Date("2026-02-15T18:00:00Z"),
    endsAt: new Date("2026-02-15T19:00:00Z"),
    location: "Sudikoff",
    notes: "Bring a laptop",
    recordingUrl: "https://rec.example/1",
    journeyModuleIds: ["m1"],
    materialsDocId: null,
    checkInOpenAt: new Date("2026-02-15T18:00:00Z"),
    feedbackRequestedAt: new Date("2026-02-15T20:00:00Z"),
    reminderSentAt: null,
    inviteEventId: "gcal-1",
    inviteSignature: "sig",
  };
  const baseOffering = {
    id: "o1",
    status: "Published" as const,
    title: "React Workshop",
    type: "Workshop" as const,
    iconEmoji: null,
    coverSrc: null,
    photos: [],
    capacity: 20,
    requiresReview: false,
    registrationOpensAt: new Date("2026-01-01"),
    registrationClosesAt: new Date("2026-02-01"),
    startsAt: new Date("2026-02-15"),
    endsAt: new Date("2026-02-15"),
    closedOutAt: null,
    closedOutById: "core-1",
    calendarEmail: "edu@dali.example",
    approvedCount: 5,
    instructors: [],
    sessions: [session],
  };

  beforeEach(() => {
    vi.mocked(offeringPageData).mockResolvedValue({
      descriptionHtml: "<p>Learn React</p>",
      myStatus: null,
      signUpsOpen: false,
      canApply: false,
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any);
  });

  it("gives non-enrolled callers the public page projection", async () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    vi.mocked(getOfferingDetail).mockResolvedValue(baseOffering as any);
    vi.mocked(isOfferingManager).mockResolvedValue(false);
    mockPrisma.educationApplication.findUnique.mockResolvedValue(null);
    const result = await runGetEducationOffering(ctx(), { offeringId: "o1" });
    expect(result.id).toBe("o1");
    expect(result.registrationOpensAt).toBe("2026-01-01T00:00:00.000Z");
    expect(result).toMatchObject({ descriptionHtml: "<p>Learn React</p>", approvedCount: 5 });
    expect(result).not.toHaveProperty("calendarEmail");
    expect(result).not.toHaveProperty("closedOutById");
    expect(result.sessions).toEqual([
      {
        id: "s1",
        sequence: 1,
        title: "Intro",
        datetime: "2026-02-15T18:00:00.000Z",
        endsAt: "2026-02-15T19:00:00.000Z",
        location: "Sudikoff",
      },
    ]);
  });

  it("adds notes and recordings for enrolled students but no internal session fields", async () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    vi.mocked(getOfferingDetail).mockResolvedValue(baseOffering as any);
    vi.mocked(isOfferingManager).mockResolvedValue(false);
    mockPrisma.educationApplication.findUnique.mockResolvedValue({ status: "Approved" });
    const result = await runGetEducationOffering(ctx(), { offeringId: "o1" });
    expect(offeringPageData).toHaveBeenCalledWith(baseOffering, "Approved", false);
    expect(result).not.toHaveProperty("calendarEmail");
    expect(result.sessions[0]).toEqual({
      id: "s1",
      sequence: 1,
      title: "Intro",
      datetime: "2026-02-15T18:00:00.000Z",
      endsAt: "2026-02-15T19:00:00.000Z",
      location: "Sudikoff",
      notes: "Bring a laptop",
      recordingUrl: "https://rec.example/1",
      journeyModuleIds: ["m1"],
    });
  });

  it("does not give a pending applicant enrolled fields", async () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    vi.mocked(getOfferingDetail).mockResolvedValue(baseOffering as any);
    vi.mocked(isOfferingManager).mockResolvedValue(false);
    mockPrisma.educationApplication.findUnique.mockResolvedValue({ status: "Submitted" });
    const result = await runGetEducationOffering(ctx(), { offeringId: "o1" });
    expect(result.sessions[0]).not.toHaveProperty("notes");
    expect(result.sessions[0]).not.toHaveProperty("recordingUrl");
  });

  it("gives managers the full record", async () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    vi.mocked(getOfferingDetail).mockResolvedValue(baseOffering as any);
    vi.mocked(isOfferingManager).mockResolvedValue(true);
    const result = await runGetEducationOffering(ctx(), { offeringId: "o1" });
    expect(result).toMatchObject({ calendarEmail: "edu@dali.example" });
    expect(result.sessions[0]).toMatchObject({ inviteEventId: "gcal-1", notes: "Bring a laptop" });
    expect(offeringPageData).not.toHaveBeenCalled();
  });

  it("hides Draft offerings from non-managers", async () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    vi.mocked(getOfferingDetail).mockResolvedValue({ ...baseOffering, status: "Draft" as const } as any);
    vi.mocked(isOfferingManager).mockResolvedValue(false);
    mockPrisma.educationApplication.findUnique.mockResolvedValue(null);
    await expect(
      runGetEducationOffering(ctx(), { offeringId: "o1" }),
    ).rejects.toMatchObject({ name: "McpNotFoundError" });
  });

  it("shows a Draft offering to someone who applied", async () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    vi.mocked(getOfferingDetail).mockResolvedValue({ ...baseOffering, status: "Draft" as const } as any);
    vi.mocked(isOfferingManager).mockResolvedValue(false);
    mockPrisma.educationApplication.findUnique.mockResolvedValue({ status: "Submitted" });
    const result = await runGetEducationOffering(ctx(), { offeringId: "o1" });
    expect(result.status).toBe("Draft");
  });

  it("keeps an Archived offering's notes and recordings readable for enrolled students", async () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    vi.mocked(getOfferingDetail).mockResolvedValue({ ...baseOffering, status: "Archived" as const } as any);
    vi.mocked(isOfferingManager).mockResolvedValue(false);
    mockPrisma.educationApplication.findUnique.mockResolvedValue({ status: "Approved" });
    const result = await runGetEducationOffering(ctx(), { offeringId: "o1" });
    expect(result.status).toBe("Archived");
    expect(result.sessions[0]).toHaveProperty("recordingUrl");
  });

  it("shows Draft to managers", async () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    vi.mocked(getOfferingDetail).mockResolvedValue({ ...baseOffering, status: "Draft" as const } as any);
    vi.mocked(isOfferingManager).mockResolvedValue(true);
    const result = await runGetEducationOffering(ctx(), { offeringId: "o1" });
    expect(result.status).toBe("Draft");
  });

  it("throws not-found for missing offering", async () => {
    vi.mocked(getOfferingDetail).mockResolvedValue(null);
    vi.mocked(isOfferingManager).mockResolvedValue(false);
    await expect(
      runGetEducationOffering(ctx(), { offeringId: "missing" }),
    ).rejects.toMatchObject({ name: "McpNotFoundError" });
  });
});

// ─── list_my_education_applications ──────────────────────────────────────────

describe("list_my_education_applications", () => {
  it("returns applications for caller with serialized dates", async () => {
    const apps = [
      {
        id: "a1",
        status: "Approved" as const,
        submittedAt: new Date("2026-01-10"),
        offeringId: "o1",
        offeringTitle: "React Workshop",
        offeringType: "Workshop" as const,
        endsAt: new Date("2026-02-15"),
        closedOutAt: null,
        certificateId: null,
      },
    ];
    vi.mocked(listMyApplications).mockResolvedValue(apps);
    const result = await runListMyEducationApplications(ctx());
    expect(listMyApplications).toHaveBeenCalledWith("u1");
    expect(result.applications[0].status).toBe("Approved");
    expect(result.applications[0].submittedAt).toBe("2026-01-10T00:00:00.000Z");
  });
});

// ─── get_education_assignment ─────────────────────────────────────────────────

describe("get_education_assignment", () => {
  it("requires enrollment for non-managers", async () => {
    vi.mocked(offeringIdForAssignment).mockResolvedValue("o1");
    vi.mocked(isOfferingManager).mockResolvedValue(false);
    mockPrisma.educationApplication.findFirst.mockResolvedValue(null);
    await expect(
      runGetEducationAssignment(ctx(), { assignmentId: "asgn1", offeringId: "o1" }),
    ).rejects.toMatchObject({ name: "McpForbiddenError" });
  });

  it("returns assignment for enrolled student", async () => {
    vi.mocked(offeringIdForAssignment).mockResolvedValue("o1");
    vi.mocked(isOfferingManager).mockResolvedValue(false);
    mockPrisma.educationApplication.findFirst.mockResolvedValue({ id: "app1", status: "Approved" });
    vi.mocked(getAssignmentForStudent).mockResolvedValue({
      assignment: { id: "asgn1", title: "HW1", dueAt: new Date("2026-03-01"), submissionType: "Text", instructionsDocId: null, points: null },
      submission: null,
    });
    const result = await runGetEducationAssignment(ctx(), { assignmentId: "asgn1", offeringId: "o1" });
    expect(result.assignment.id).toBe("asgn1");
    expect(result.assignment.dueAt).toBe("2026-03-01T00:00:00.000Z");
    expect(result.submission).toBeNull();
  });

  it("throws 404 when assignment does not belong to offering", async () => {
    vi.mocked(offeringIdForAssignment).mockResolvedValue("o-other");
    await expect(
      runGetEducationAssignment(ctx(), { assignmentId: "asgn1", offeringId: "o1" }),
    ).rejects.toMatchObject({ name: "McpNotFoundError" });
  });
});

// ─── get_ce_credit_standing ───────────────────────────────────────────────────

describe("get_ce_credit_standing", () => {
  it("returns standing and history in parallel", async () => {
    const standing = {
      termId: "t",
      termCode: "26S",
      credits: 1,
      attended: true,
      reflectionSubmitted: false,
      state: "auto" as const,
      compliant: true,
    };
    vi.mocked(myCreditStanding).mockResolvedValue(standing);
    vi.mocked(creditHistory).mockResolvedValue([]);
    const result = await runGetCeCreditStanding(ctx());
    expect(myCreditStanding).toHaveBeenCalledWith(expect.any(String));
    expect(result.standing).toEqual(standing);
    expect(result.history).toEqual([]);
  });
});

// ─── submit_education_application ────────────────────────────────────────────

describe("manage_my_education_application / apply", () => {
  it("surfaces Approved outcome", async () => {
    vi.mocked(submitApplication).mockResolvedValue({ ok: true, status: "Approved" });
    const result = await runManageMyEducationApplication(ctx(), { action: "apply", offeringId: "o1" });
    expect(result).toMatchObject({ status: "Approved" });
  });

  it("throws invalid on error result", async () => {
    vi.mocked(submitApplication).mockResolvedValue({ error: "Registration isn't open", status: 400 });
    await expect(
      runManageMyEducationApplication(ctx(), { action: "apply", offeringId: "o1" }),
    ).rejects.toMatchObject({ name: "McpInvalidError" });
  });

  it("throws not-found when offering missing", async () => {
    vi.mocked(submitApplication).mockResolvedValue({ error: "Offering not found.", status: 404 });
    await expect(
      runManageMyEducationApplication(ctx(), { action: "apply", offeringId: "gone" }),
    ).rejects.toMatchObject({ name: "McpNotFoundError" });
  });
});

// ─── withdraw_education_application ──────────────────────────────────────────

describe("manage_my_education_application / withdraw", () => {
  it("succeeds and reports promoted seat", async () => {
    vi.mocked(withdrawApplication).mockResolvedValue({
      ok: true,
      status: "Withdrawn",
      promotedApplicationId: "app2",
    });
    const result = await runManageMyEducationApplication(ctx(), { action: "withdraw", offeringId: "o1" });
    expect(result).toEqual({ ok: true, promotedFromWaitlist: true });
  });

  it("throws not-found when no application exists", async () => {
    vi.mocked(withdrawApplication).mockResolvedValue({
      error: "No application to withdraw.",
      status: 404,
    });
    await expect(
      runManageMyEducationApplication(ctx(), { action: "withdraw", offeringId: "o1" }),
    ).rejects.toMatchObject({ name: "McpNotFoundError" });
  });
});

// ─── decide_education_application ────────────────────────────────────────────

describe("decide_education_application", () => {
  it("rejects non-managers", async () => {
    vi.mocked(isOfferingManager).mockResolvedValue(false);
    await expect(
      runDecideEducationApplication(ctx(), { offeringId: "o1", applicationId: "a1", status: "Approved" }),
    ).rejects.toMatchObject({ name: "McpForbiddenError" });
  });

  it("approves a single application", async () => {
    vi.mocked(isOfferingManager).mockResolvedValue(true);
    vi.mocked(decideApplication).mockResolvedValue({
      ok: true,
      status: "Approved",
      promotedApplicationId: null,
    });
    const result = await runDecideEducationApplication(ctx(), {
      offeringId: "o1",
      applicationId: "a1",
      status: "Approved",
    });
    expect(result).toMatchObject({ status: "Approved" });
    expect(result.promotedFromWaitlist).toBe(false);
  });

  it("bulk-approves pending applications", async () => {
    vi.mocked(isOfferingManager).mockResolvedValue(true);
    vi.mocked(approveAllPending).mockResolvedValue({ approved: 3, skipped: 2 });
    const result = await runDecideEducationApplication(ctx(), {
      offeringId: "o1",
      bulk_approve: true,
    });
    expect(result).toMatchObject({ ok: true, approved: 3, skipped: 2 });
  });

  it("throws invalid when applicationId/status missing and bulk_approve not set", async () => {
    vi.mocked(isOfferingManager).mockResolvedValue(true);
    await expect(
      runDecideEducationApplication(ctx(), { offeringId: "o1" }),
    ).rejects.toMatchObject({ name: "McpInvalidError" });
  });
});

// ─── save_education_attendance ────────────────────────────────────────────────

describe("save_education_attendance", () => {
  it("rejects non-managers", async () => {
    vi.mocked(isOfferingManager).mockResolvedValue(false);
    await expect(
      runSaveEducationAttendance(ctx(), { offeringId: "o1", sessionId: "s1", marks: [] }),
    ).rejects.toMatchObject({ name: "McpForbiddenError" });
  });

  it("saves marks and returns count", async () => {
    vi.mocked(isOfferingManager).mockResolvedValue(true);
    vi.mocked(saveAttendance).mockResolvedValue({ ok: true });
    const result = await runSaveEducationAttendance(ctx(), {
      offeringId: "o1",
      sessionId: "s1",
      marks: [
        { applicationId: "app1", status: "Present" },
        { applicationId: "app2" }, // no status → clears mark
      ],
    });
    expect(saveAttendance).toHaveBeenCalledWith(
      expect.objectContaining({
        marks: [
          { applicationId: "app1", status: "Present" },
          { applicationId: "app2", status: null },
        ],
      }),
    );
    expect(result.marksProcessed).toBe(2);
  });
});

// ─── manage_education_offering ────────────────────────────────────────────────

describe("manage_education_offering", () => {
  it("rejects unknown action", async () => {
    await expect(
      runManageEducationOffering(ctx(), { action: "bogus" }),
    ).rejects.toMatchObject({ name: "McpInvalidError" });
  });

  it("no longer takes instructor actions or their properties", async () => {
    for (const action of ["set_instructors", "invite_external_instructor", "remove_external_instructor"]) {
      await expect(
        runManageEducationOffering(ctx(), { action, offeringId: "o1" }),
      ).rejects.toMatchObject({ name: "McpInvalidError" });
    }
    expect(runOfferingAction).not.toHaveBeenCalled();
    for (const prop of ["userIds", "netId", "firstName", "lastName", "userId"]) {
      expect(MANAGE_EDUCATION_OFFERING_TOOL.inputSchema.properties).not.toHaveProperty(prop);
    }
  });

  it("rejects non-manager for update", async () => {
    vi.mocked(isOfferingManager).mockResolvedValue(false);
    await expect(
      runManageEducationOffering(ctx(), {
        action: "update",
        offeringId: "o1",
        title: "New title",
        capacity: 20,
        registrationOpensAt: "2026-01-01T00:00:00Z",
        registrationClosesAt: "2026-02-01T00:00:00Z",
        startsAt: "2026-02-15T00:00:00Z",
        endsAt: "2026-02-15T00:00:00Z",
      }),
    ).rejects.toMatchObject({ name: "McpForbiddenError" });
  });

  it("update with only a title keeps every other stored field", async () => {
    vi.mocked(isOfferingManager).mockResolvedValue(true);
    vi.mocked(runOfferingAction).mockResolvedValue({ ok: true, id: "o1" });
    mockPrisma.educationOffering.findUnique.mockResolvedValue({
      title: "Old title",
      capacity: 12,
      registrationOpensAt: new Date("2026-01-05T14:00:00Z"),
      registrationClosesAt: new Date("2026-01-20T04:59:00Z"),
      requiresReview: true,
      calendarEmail: "edu@dali.example",
    });
    await runManageEducationOffering(ctx(), { action: "update", offeringId: "o1", title: "New title" });
    const fd = vi.mocked(runOfferingAction).mock.calls[0]![0];
    expect(fd.get("intent")).toBe("update-offering");
    expect(fd.get("title")).toBe("New title");
    expect(fd.get("capacity")).toBe("12");
    expect(fd.get("registrationOpensAt")).toBe("2026-01-05T09:00");
    expect(fd.get("registrationClosesAt")).toBe("2026-01-19T23:59");
    expect(fd.get("requiresReview")).toBe("true");
    expect(fd.get("calendarEmail")).toBe("edu@dali.example");
  });

  it("update still clears calendarEmail and review when asked", async () => {
    vi.mocked(isOfferingManager).mockResolvedValue(true);
    vi.mocked(runOfferingAction).mockResolvedValue({ ok: true, id: "o1" });
    mockPrisma.educationOffering.findUnique.mockResolvedValue({
      title: "T",
      capacity: 12,
      registrationOpensAt: new Date("2026-01-05T14:00:00Z"),
      registrationClosesAt: new Date("2026-01-20T04:59:00Z"),
      requiresReview: true,
      calendarEmail: "edu@dali.example",
    });
    await runManageEducationOffering(ctx(), {
      action: "update",
      offeringId: "o1",
      calendarEmail: "",
      requiresReview: false,
    });
    const fd = vi.mocked(runOfferingAction).mock.calls[0]![0];
    expect(fd.get("calendarEmail")).toBe("");
    expect(fd.get("requiresReview")).toBe("false");
  });

  it("refuses a sign-up date it can't read whole and keeps the time of one written with a space", async () => {
    vi.mocked(isOfferingManager).mockResolvedValue(true);
    vi.mocked(runOfferingAction).mockResolvedValue({ ok: true, id: "o1" });
    mockPrisma.educationOffering.findUnique.mockResolvedValue({
      title: "T",
      capacity: 12,
      registrationOpensAt: new Date("2026-01-05T14:00:00Z"),
      registrationClosesAt: new Date("2026-01-20T04:59:00Z"),
      requiresReview: true,
      calendarEmail: null,
    });
    const closes = (registrationClosesAt: string) => runManageEducationOffering(ctx(), { action: "update", offeringId: "o1", registrationClosesAt });
    await expect(closes("2026-01-19T11:59 PM")).rejects.toMatchObject({ name: "McpInvalidError" });
    expect(runOfferingAction).not.toHaveBeenCalled();
    await closes("2026-01-19 23:59");
    expect(vi.mocked(runOfferingAction).mock.calls[0]![0].get("registrationClosesAt")).toBe("2026-01-19T23:59");
  });

  it("update of a missing offering is not found", async () => {
    vi.mocked(isOfferingManager).mockResolvedValue(true);
    mockPrisma.educationOffering.findUnique.mockResolvedValue(null);
    await expect(
      runManageEducationOffering(ctx(), { action: "update", offeringId: "o1", title: "X" }),
    ).rejects.toMatchObject({ name: "McpNotFoundError" });
    expect(runOfferingAction).not.toHaveBeenCalled();
  });

  it("calls runOfferingAction for set_status", async () => {
    vi.mocked(isOfferingManager).mockResolvedValue(true);
    vi.mocked(runOfferingAction).mockResolvedValue({ ok: true, id: "o1" });
    const result = await runManageEducationOffering(ctx(), {
      action: "set_status",
      offeringId: "o1",
      status: "Published",
    });
    expect(runOfferingAction).toHaveBeenCalled();
    expect(result.ok).toBe(true);
  });
});

// ─── manage_offering_instructors ──────────────────────────────────────────────

describe("manage_offering_instructors", () => {
  const set = { action: "set", offeringId: "o1", userIds: ["u2"] };
  const invite = { action: "invite_external", offeringId: "o1", netId: "jdoe", firstName: "Jane", lastName: "Doe" };
  const remove = { action: "remove_external", offeringId: "o1", userId: "u9" };

  it("rejects non-Core for every action", async () => {
    vi.mocked(isCore).mockResolvedValue(false);
    for (const args of [set, invite, remove]) {
      await expect(runManageOfferingInstructors(ctx(), args)).rejects.toMatchObject({
        name: "McpForbiddenError",
      });
    }
    expect(runOfferingAction).not.toHaveBeenCalled();
  });

  it("requires each action's arguments and rejects unknown actions", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    await expect(
      runManageOfferingInstructors(ctx(), { action: "set", offeringId: "o1" }),
    ).rejects.toMatchObject({ name: "McpInvalidError" });
    await expect(
      runManageOfferingInstructors(ctx(), { action: "invite_external", offeringId: "o1", netId: "x" }),
    ).rejects.toMatchObject({ name: "McpInvalidError" });
    await expect(
      runManageOfferingInstructors(ctx(), { action: "set_instructors", offeringId: "o1", userIds: [] }),
    ).rejects.toMatchObject({ name: "McpInvalidError" });
  });

  it("sends each action's intent and fields to runOfferingAction", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    vi.mocked(runOfferingAction).mockResolvedValue({ ok: true, id: "o1" });
    const sent = () => vi.mocked(runOfferingAction).mock.calls.at(-1)![0];
    await expect(runManageOfferingInstructors(ctx(), set)).resolves.toEqual({ ok: true, id: "o1" });
    expect(sent().get("intent")).toBe("set-instructors");
    expect(sent().getAll("userIds")).toEqual(["u2"]);
    await runManageOfferingInstructors(ctx(), invite);
    expect(sent().get("intent")).toBe("invite-external-instructor");
    expect(sent().get("netId")).toBe("jdoe");
    await runManageOfferingInstructors(ctx(), remove);
    expect(sent().get("intent")).toBe("remove-external-instructor");
    expect(sent().get("userId")).toBe("u9");
  });

  it("maps a missing offering to not found", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    vi.mocked(runOfferingAction).mockResolvedValue({ error: "Offering not found", status: 404 });
    await expect(runManageOfferingInstructors(ctx(), set)).rejects.toMatchObject({ name: "McpNotFoundError" });
  });
});

// ─── manage_education_session ─────────────────────────────────────────────────

describe("manage_education_session", () => {
  it("rejects non-manager", async () => {
    vi.mocked(isOfferingManager).mockResolvedValue(false);
    await expect(
      runManageEducationSession(ctx(), {
        action: "create",
        offeringId: "o1",
        datetime: "2026-03-01T18:00:00Z",
        endsAt: "2026-03-01T19:00:00Z",
      }),
    ).rejects.toMatchObject({ name: "McpForbiddenError" });
  });

  it("creates a session via runOfferingAction", async () => {
    vi.mocked(isOfferingManager).mockResolvedValue(true);
    vi.mocked(runOfferingAction).mockResolvedValue({ ok: true, id: "s-new" });
    const result = await runManageEducationSession(ctx(), {
      action: "create",
      offeringId: "o1",
      datetime: "2026-03-01T18:00:00Z",
      endsAt: "2026-03-01T19:00:00Z",
      location: "Sudikoff 115",
    });
    expect(result.id).toBe("s-new");
  });

  it("keeps the time of a date written with a space, and refuses one it can't read whole", async () => {
    vi.mocked(isOfferingManager).mockResolvedValue(true);
    vi.mocked(runOfferingAction).mockResolvedValue({ ok: true, id: "s-new" });
    const create = (datetime: string, endsAt: string) =>
      runManageEducationSession(ctx(), { action: "create", offeringId: "o1", datetime, endsAt });
    await create("2026-03-01 18:00", "2026-03-01 19:00:00 -05:00");
    const fd = vi.mocked(runOfferingAction).mock.calls[0]![0];
    expect([fd.get("datetime"), fd.get("endsAt")]).toEqual(["2026-03-01T18:00", "2026-03-01T19:00:00-05:00"]);
    await expect(create("2026-03-01T06:00 PM", "2026-03-01T19:00")).rejects.toMatchObject({ name: "McpInvalidError" });
    await expect(create("2026-03-01T18:00", "2026-03-01 later")).rejects.toMatchObject({ name: "McpInvalidError" });
    expect(runOfferingAction).toHaveBeenCalledTimes(1);
  });

  it("requires an end time to create a session", async () => {
    vi.mocked(isOfferingManager).mockResolvedValue(true);
    await expect(
      runManageEducationSession(ctx(), { action: "create", offeringId: "o1", datetime: "2026-03-01T18:00:00Z" }),
    ).rejects.toMatchObject({ name: "McpInvalidError" });
    expect(runOfferingAction).not.toHaveBeenCalled();
  });

  it("passes the session length through for interval-mode series", async () => {
    vi.mocked(isOfferingManager).mockResolvedValue(true);
    vi.mocked(runOfferingAction).mockResolvedValue({ ok: true });
    await runManageEducationSession(ctx(), {
      action: "generate_series",
      offeringId: "o1",
      startDatetime: "2026-03-01T18:00",
      count: 3,
      durationMinutes: 90,
    });
    expect(vi.mocked(runOfferingAction).mock.calls[0][0].get("durationMinutes")).toBe("90");
  });

  it("update with only a title keeps the stored time, place, notes and recording", async () => {
    vi.mocked(isOfferingManager).mockResolvedValue(true);
    vi.mocked(runOfferingAction).mockResolvedValue({ ok: true, id: "s1" });
    mockPrisma.educationSession.findUnique.mockResolvedValue({
      offeringId: "o1",
      datetime: new Date("2026-03-02T23:00:00Z"),
      endsAt: new Date("2026-03-03T00:30:00Z"),
      title: "Old",
      location: "Sudikoff 115",
      notes: "Bring a laptop",
      recordingUrl: "https://rec.example/1",
    });
    await runManageEducationSession(ctx(), { action: "update", offeringId: "o1", sessionId: "s1", title: "New" });
    const fd = vi.mocked(runOfferingAction).mock.calls[0]![0];
    expect(fd.get("intent")).toBe("update-session");
    expect(fd.get("title")).toBe("New");
    expect(fd.get("datetime")).toBe("2026-03-02T18:00");
    expect(fd.get("endsAt")).toBe("2026-03-02T19:30");
    expect(fd.get("location")).toBe("Sudikoff 115");
    expect(fd.get("notes")).toBe("Bring a laptop");
    expect(fd.get("recordingUrl")).toBe("https://rec.example/1");
  });

  it("update moving only the start keeps the session's length", async () => {
    vi.mocked(isOfferingManager).mockResolvedValue(true);
    vi.mocked(runOfferingAction).mockResolvedValue({ ok: true, id: "s1" });
    mockPrisma.educationSession.findUnique.mockResolvedValue({
      offeringId: "o1",
      datetime: new Date("2026-03-02T20:00:00Z"),
      endsAt: new Date("2026-03-02T21:00:00Z"),
      title: "Old",
      location: null,
      notes: null,
      recordingUrl: null,
    });
    await runManageEducationSession(ctx(), {
      action: "update",
      offeringId: "o1",
      sessionId: "s1",
      datetime: "2026-03-06T15:00",
    });
    const fd = vi.mocked(runOfferingAction).mock.calls[0]![0];
    expect(fd.get("datetime")).toBe("2026-03-06T15:00");
    expect(fd.get("endsAt")).toBe("2026-03-06T16:00");
  });

  it("update clears a field passed as an empty string", async () => {
    vi.mocked(isOfferingManager).mockResolvedValue(true);
    vi.mocked(runOfferingAction).mockResolvedValue({ ok: true, id: "s1" });
    mockPrisma.educationSession.findUnique.mockResolvedValue({
      offeringId: "o1",
      datetime: new Date("2026-03-02T23:00:00Z"),
      endsAt: null,
      title: null,
      location: "Sudikoff 115",
      notes: null,
      recordingUrl: "https://rec.example/1",
    });
    await runManageEducationSession(ctx(), {
      action: "update",
      offeringId: "o1",
      sessionId: "s1",
      recordingUrl: "",
    });
    const fd = vi.mocked(runOfferingAction).mock.calls[0]![0];
    expect(fd.get("recordingUrl")).toBe("");
    expect(fd.get("endsAt")).toBe("");
    expect(fd.get("location")).toBe("Sudikoff 115");
  });

  it("update of a session from another offering is not found", async () => {
    vi.mocked(isOfferingManager).mockResolvedValue(true);
    mockPrisma.educationSession.findUnique.mockResolvedValue({
      offeringId: "o-other",
      datetime: new Date(),
      endsAt: null,
      title: null,
      location: null,
      notes: null,
      recordingUrl: null,
    });
    await expect(
      runManageEducationSession(ctx(), { action: "update", offeringId: "o1", sessionId: "s1", title: "X" }),
    ).rejects.toMatchObject({ name: "McpNotFoundError" });
    expect(runOfferingAction).not.toHaveBeenCalled();
  });

  it("no longer takes add", async () => {
    await expect(
      runManageEducationSession(ctx(), { action: "add", offeringId: "o1", datetime: "2026-03-01T18:00:00Z" }),
    ).rejects.toMatchObject({ name: "McpInvalidError" });
    expect(MANAGE_EDUCATION_SESSION_TOOL.inputSchema.properties.action.enum).toContain("create");
    expect(MANAGE_EDUCATION_SESSION_TOOL.inputSchema.properties.action.enum).not.toContain("add");
  });

  it("rejects unknown action", async () => {
    await expect(
      runManageEducationSession(ctx(), { action: "archive", offeringId: "o1" }),
    ).rejects.toMatchObject({ name: "McpInvalidError" });
  });
});

// ─── manage_education_assignment ─────────────────────────────────────────────

describe("manage_education_assignment", () => {
  it("rejects non-manager", async () => {
    vi.mocked(isOfferingManager).mockResolvedValue(false);
    await expect(
      runManageEducationAssignment(ctx(), {
        action: "create",
        offeringId: "o1",
        title: "HW1",
        submissionType: "Text",
      }),
    ).rejects.toMatchObject({ name: "McpForbiddenError" });
  });

  it("creates an assignment", async () => {
    vi.mocked(isOfferingManager).mockResolvedValue(true);
    vi.mocked(createAssignment).mockResolvedValue({ ok: true, id: "asgn-new" });
    const result = await runManageEducationAssignment(ctx(), {
      action: "create",
      offeringId: "o1",
      title: "Final Project",
      submissionType: "Mixed",
      dueAt: "2026-04-01T23:59:00Z",
    });
    expect(createAssignment).toHaveBeenCalledWith(
      expect.objectContaining({
        title: "Final Project",
        submissionType: "Mixed",
        offeringId: "o1",
        dueAt: expect.any(Date),
      }),
    );
    expect(result.id).toBe("asgn-new");
  });

  it("update with only a title keeps the stored due date, type and points", async () => {
    vi.mocked(isOfferingManager).mockResolvedValue(true);
    vi.mocked(updateAssignment).mockResolvedValue({ ok: true, id: "a1" });
    const due = new Date("2026-04-01T23:59:00Z");
    mockPrisma.educationAssignment.findUnique.mockResolvedValue({
      title: "Old",
      dueAt: due,
      submissionType: "File",
      points: 10,
    });
    await runManageEducationAssignment(ctx(), {
      action: "update",
      offeringId: "o1",
      assignmentId: "a1",
      title: "New",
    });
    expect(updateAssignment).toHaveBeenCalledWith(
      expect.objectContaining({ title: "New", dueAt: due, submissionType: "File", points: 10 }),
    );
  });

  it("update clears due date and points when asked", async () => {
    vi.mocked(isOfferingManager).mockResolvedValue(true);
    vi.mocked(updateAssignment).mockResolvedValue({ ok: true, id: "a1" });
    mockPrisma.educationAssignment.findUnique.mockResolvedValue({
      title: "Old",
      dueAt: new Date("2026-04-01T23:59:00Z"),
      submissionType: "File",
      points: 10,
    });
    await runManageEducationAssignment(ctx(), {
      action: "update",
      offeringId: "o1",
      assignmentId: "a1",
      dueAt: "",
      points: null,
    });
    expect(updateAssignment).toHaveBeenCalledWith(
      expect.objectContaining({ title: "Old", dueAt: null, points: null }),
    );
  });

  it.each([
    ["2026-04-01T23:59", "2026-04-02T03:59:00.000Z"],
    ["2026-04-01T23:59:00Z", "2026-04-01T23:59:00.000Z"],
    ["2026-04-01 23:59", "2026-04-02T03:59:00.000Z"],
    ["2026-04-01 23:59:00-04:00", "2026-04-02T03:59:00.000Z"],
    ["2026-04-01 23:59:00 -04:00", "2026-04-02T03:59:00.000Z"],
    ["2026-04-01", "2026-04-01T04:00:00.000Z"],
  ])("reads dueAt %s as Eastern unless it names an offset", async (dueAt, stored) => {
    vi.mocked(isOfferingManager).mockResolvedValue(true);
    vi.mocked(createAssignment).mockResolvedValue({ ok: true, id: "a1" });
    await runManageEducationAssignment(ctx(), {
      action: "create", offeringId: "o1", title: "HW", submissionType: "Text", dueAt,
    });
    expect(vi.mocked(createAssignment).mock.lastCall![0].dueAt!.toISOString()).toBe(stored);
  });

  it.each(["2026-04-01T11:59 PM", "2026-04-01 garbage", "2026-04-01T23:59 tomorrow"])("refuses dueAt %s", async (dueAt) => {
    vi.mocked(isOfferingManager).mockResolvedValue(true);
    await expect(
      runManageEducationAssignment(ctx(), { action: "create", offeringId: "o1", title: "HW", submissionType: "Text", dueAt }),
    ).rejects.toMatchObject({ name: "McpInvalidError" });
    expect(createAssignment).not.toHaveBeenCalled();
  });

  it("rejects an unparseable dueAt on create and update", async () => {
    vi.mocked(isOfferingManager).mockResolvedValue(true);
    mockPrisma.educationAssignment.findUnique.mockResolvedValue({
      title: "Old",
      dueAt: new Date("2026-04-01T23:59:00Z"),
      submissionType: "File",
      points: null,
    });
    await expect(
      runManageEducationAssignment(ctx(), {
        action: "create",
        offeringId: "o1",
        title: "HW",
        submissionType: "Text",
        dueAt: "next friday",
      }),
    ).rejects.toMatchObject({ name: "McpInvalidError" });
    await expect(
      runManageEducationAssignment(ctx(), {
        action: "update",
        offeringId: "o1",
        assignmentId: "a1",
        dueAt: "next friday",
      }),
    ).rejects.toMatchObject({ name: "McpInvalidError" });
    expect(createAssignment).not.toHaveBeenCalled();
    expect(updateAssignment).not.toHaveBeenCalled();
  });

  it("update of a missing assignment is not found", async () => {
    vi.mocked(isOfferingManager).mockResolvedValue(true);
    mockPrisma.educationAssignment.findUnique.mockResolvedValue(null);
    await expect(
      runManageEducationAssignment(ctx(), { action: "update", offeringId: "o1", assignmentId: "a1", title: "X" }),
    ).rejects.toMatchObject({ name: "McpNotFoundError" });
  });

  it("blocks delete when submitted (propagates error from lib)", async () => {
    vi.mocked(isOfferingManager).mockResolvedValue(true);
    vi.mocked(deleteAssignment).mockResolvedValue({
      error: "Students have already submitted work, so this assignment can't be deleted.",
      status: 400,
    });
    await expect(
      runManageEducationAssignment(ctx(), {
        action: "delete",
        offeringId: "o1",
        assignmentId: "asgn1",
      }),
    ).rejects.toMatchObject({ name: "McpInvalidError" });
  });
});

// ─── upsert_education_student_note ────────────────────────────────────────────

describe("upsert_education_student_note", () => {
  it("rejects non-managers", async () => {
    vi.mocked(isOfferingManager).mockResolvedValue(false);
    await expect(
      runUpsertEducationStudentNote(ctx(), {
        applicationId: "app1",
        offeringId: "o1",
        feedback: "Great work!",
      }),
    ).rejects.toMatchObject({ name: "McpForbiddenError" });
  });

  it("throws not-found when application does not belong to offering", async () => {
    vi.mocked(isOfferingManager).mockResolvedValue(true);
    mockPrisma.educationApplication.findUnique.mockResolvedValue({ offeringId: "o-other" });
    await expect(
      runUpsertEducationStudentNote(ctx(), {
        applicationId: "app1",
        offeringId: "o1",
        feedback: "Good",
      }),
    ).rejects.toMatchObject({ name: "McpNotFoundError" });
  });

  it("saves feedback lane only (never internalNote)", async () => {
    vi.mocked(isOfferingManager).mockResolvedValue(true);
    mockPrisma.educationApplication.findUnique.mockResolvedValue({ offeringId: "o1" });
    vi.mocked(upsertStudentNote).mockResolvedValue({ ok: true });
    await runUpsertEducationStudentNote(ctx(), {
      applicationId: "app1",
      offeringId: "o1",
      feedback: "Excellent presentation!",
    });
    expect(upsertStudentNote).toHaveBeenCalledWith(
      expect.objectContaining({
        feedback: "Excellent presentation!",
      }),
    );
    // Must never pass internalNote
    expect(upsertStudentNote).not.toHaveBeenCalledWith(
      expect.objectContaining({ internalNote: expect.anything() }),
    );
  });
});

// ─── close_out_education_offering ─────────────────────────────────────────────

describe("close_out_education_offering", () => {
  it("rejects non-managers", async () => {
    vi.mocked(isOfferingManager).mockResolvedValue(false);
    await expect(
      runCloseOutEducationOffering(ctx(), { offeringId: "o1" }),
    ).rejects.toMatchObject({ name: "McpForbiddenError" });
  });

  it("returns preview without issuing certificates", async () => {
    vi.mocked(isOfferingManager).mockResolvedValue(true);
    vi.mocked(previewCloseOut).mockResolvedValue({
      eligible: ["Alice Smith", "Bob Jones"],
      belowThreshold: ["Charlie Brown"],
      issuedTo: ["Dana Fox"],
      alreadyIssued: 1,
    });
    const result = await runCloseOutEducationOffering(ctx(), {
      offeringId: "o1",
      preview: true,
    });
    expect(closeOutOffering).not.toHaveBeenCalled();
    expect(result).toMatchObject({ preview: true, eligible: ["Alice Smith", "Bob Jones"] });
  });

  it("issues certificates on live run", async () => {
    vi.mocked(isOfferingManager).mockResolvedValue(true);
    vi.mocked(closeOutOffering).mockResolvedValue({
      ok: true,
      issued: 5,
      alreadyIssued: 2,
      ineligible: 1,
    });
    const result = await runCloseOutEducationOffering(ctx(), { offeringId: "o1" });
    expect(result).toMatchObject({ preview: false, issued: 5, alreadyIssued: 2 });
    expect(closeOutOffering).toHaveBeenCalledWith(
      expect.objectContaining({ offeringId: "o1", allowEarly: false }),
    );
  });

  it("forwards allowEarly to close out an unfinished offering", async () => {
    vi.mocked(isOfferingManager).mockResolvedValue(true);
    vi.mocked(closeOutOffering).mockResolvedValue({
      ok: true,
      issued: 0,
      alreadyIssued: 0,
      ineligible: 0,
    });
    await runCloseOutEducationOffering(ctx(), { offeringId: "o1", allowEarly: true });
    expect(closeOutOffering).toHaveBeenCalledWith(
      expect.objectContaining({ allowEarly: true }),
    );
  });

  it("throws not-found for missing offering in preview", async () => {
    vi.mocked(isOfferingManager).mockResolvedValue(true);
    vi.mocked(previewCloseOut).mockResolvedValue(null);
    await expect(
      runCloseOutEducationOffering(ctx(), { offeringId: "gone", preview: true }),
    ).rejects.toMatchObject({ name: "McpNotFoundError" });
  });
});
