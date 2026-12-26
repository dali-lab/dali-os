// Tests for forms MCP tools.
// Pattern: scope tag + forbidden path + happy path per tool.
// Heavy mocks — no DB connection required.

import { describe, it, expect, beforeEach, vi } from "vitest";

// Mock the registry module to prevent it from importing all tool areas.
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
vi.mock("~/forms/lib/form-access.server", () => ({
  canSeeForm: vi.fn(),
  canBuildForm: vi.fn(),
  canCreateForm: vi.fn(),
}));
vi.mock("~/forms/lib/forms-data", () => ({
  loadFormForEdit: vi.fn(),
  runFormsAction: vi.fn(),
}));
vi.mock("~/forms/lib/public-form", () => ({
  formAccessMeta: vi.fn(),
  formFillAccess: vi.fn(),
  loadPublicForm: vi.fn(),
  submitMemberForm: vi.fn(),
}));
vi.mock("~/forms/lib/answer-rows.server", () => ({
  buildResponseGrid: vi.fn(),
}));
vi.mock("~/forms/lib/form-response.server", () => ({ deleteFormResponse: vi.fn() }));
vi.mock("~/forms/lib/form-tracker.server", () => ({
  loadTrackerList: vi.fn(),
  sendFormReminder: vi.fn(),
}));
vi.mock("~/forms/lib/version-summary.server", () => ({ loadVersionSummary: vi.fn() }));
vi.mock("~/forms/lib/version-responses.server", () => ({ versionResponsesWhere: vi.fn() }));
vi.mock("~/collab/write", () => ({ replaceFormDraftRoom: vi.fn() }));
vi.mock("~/forms/lib/form-usages.server", () => ({
  formUsages: vi.fn(),
  applicantFillRedirect: vi.fn(),
  staffingUsage: (usages: { kind: string }[]) => usages.find((u) => u.kind === "staffing") ?? null,
}));

import { canSeeForm, canBuildForm, canCreateForm } from "~/forms/lib/form-access.server";
import { loadFormForEdit, runFormsAction, type FormDetail } from "~/forms/lib/forms-data";
import { formAccessMeta, formFillAccess, loadPublicForm, submitMemberForm } from "~/forms/lib/public-form";
import { buildResponseGrid } from "~/forms/lib/answer-rows.server";
import { deleteFormResponse } from "~/forms/lib/form-response.server";
import { loadTrackerList, sendFormReminder } from "~/forms/lib/form-tracker.server";
import { loadVersionSummary } from "~/forms/lib/version-summary.server";
import { versionResponsesWhere } from "~/forms/lib/version-responses.server";
import { prisma } from "~/lib/db.server";
import { replaceFormDraftRoom } from "~/collab/write";
import { applicantFillRedirect, formUsages } from "~/forms/lib/form-usages.server";

import { LIST_FORMS_TOOL, runListForms } from "../list-forms";
import { GET_FORM_TOOL, runGetForm } from "../get-form";
import { GET_FORM_RESPONSES_TOOL, runGetFormResponses } from "../get-form-responses";
import { SUBMIT_FORM_TOOL, runSubmitForm } from "../submit-form";
import { MANAGE_FORM_TOOL, runManageForm } from "../manage-form";
import { SET_FORM_QUESTIONS_TOOL, runSetFormQuestions } from "../set-form-questions";
import { REMIND_FORM_RESPONDENTS_TOOL, runRemindFormRespondents } from "../remind-form-respondents";

const mockPrisma = prisma as unknown as {
  form: {
    findUnique: ReturnType<typeof vi.fn>;
    findMany: ReturnType<typeof vi.fn>;
  };
  formSubmission: {
    findMany: ReturnType<typeof vi.fn>;
    count: ReturnType<typeof vi.fn>;
  };
  formVersion: { findFirst: ReturnType<typeof vi.fn> };
};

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

const BIDS_26F = {
  kind: "staffing" as const,
  label: "26F Project Bids",
  href: "/core/term-forms/project-bids?term=t26f&settings=1",
  termCode: "26F",
  slot: "project-bids",
  key: "staffing:sc26f:project-bids",
  controlsOpen: true,
  oneResponse: true,
  ended: false,
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(formUsages).mockResolvedValue([]);
  vi.mocked(applicantFillRedirect).mockResolvedValue(null);
});

// ─── Scopes ──────────────────────────────────────────────────────────────────

describe("scopes", () => {
  it("list_forms requires mcp:read", () => {
    expect(LIST_FORMS_TOOL.requiredScope).toBe("mcp:read");
  });
  it("get_form_responses requires mcp:read", () => {
    expect(GET_FORM_RESPONSES_TOOL.requiredScope).toBe("mcp:read");
  });
  it("submit_form requires mcp:write", () => {
    expect(SUBMIT_FORM_TOOL.requiredScope).toBe("mcp:write");
  });
  it("manage_form requires mcp:write, leaving access to the form's own edit check", () => {
    expect(MANAGE_FORM_TOOL.requiredScope).toBe("mcp:write");
  });
  it("the form read tools require mcp:read", () => {
    expect(GET_FORM_TOOL.requiredScope).toBe("mcp:read");
  });
});

// ─── get_form ────────────────────────────────────────────────────────────────

describe("get_form", () => {
  it("needs exactly one of formId or token", async () => {
    await expect(runGetForm(ctx(), {})).rejects.toMatchObject({ name: "McpInvalidError" });
    await expect(
      runGetForm(ctx(), { formId: "fm1", token: "tok" }),
    ).rejects.toMatchObject({ name: "McpInvalidError" });
  });

  it("refuses the editor view without edit access", async () => {
    vi.mocked(canBuildForm).mockResolvedValue(false);
    await expect(runGetForm(ctx(), { formId: "fm1" })).rejects.toMatchObject({
      name: "McpForbiddenError",
    });
    expect(loadFormForEdit).not.toHaveBeenCalled();
  });

  it("returns the editor view by formId, with where the form is used", async () => {
    const form = { id: "fm1", listed: true } as FormDetail;
    vi.mocked(canBuildForm).mockResolvedValue(true);
    vi.mocked(loadFormForEdit).mockResolvedValue(form);
    vi.mocked(formUsages).mockResolvedValue([BIDS_26F]);
    await expect(runGetForm(ctx(), { formId: "fm1" })).resolves.toEqual({ ...form, usedBy: [BIDS_26F] });
    expect(formUsages).toHaveBeenCalledWith("fm1");
  });

  it("returns an empty usedBy for a form nothing uses", async () => {
    vi.mocked(canBuildForm).mockResolvedValue(true);
    vi.mocked(loadFormForEdit).mockResolvedValue({ id: "fm1" } as FormDetail);
    expect(await runGetForm(ctx(), { formId: "fm1" })).toMatchObject({ usedBy: [] });
  });

  it("404s the editor view for a missing form", async () => {
    vi.mocked(canBuildForm).mockResolvedValue(true);
    vi.mocked(loadFormForEdit).mockResolvedValue(null);
    await expect(runGetForm(ctx(), { formId: "gone" })).rejects.toMatchObject({
      name: "McpNotFoundError",
    });
  });

  it("404s the respondent view for an unpublished token", async () => {
    vi.mocked(formAccessMeta).mockResolvedValue(null);
    await expect(runGetForm(ctx(), { token: "tok" })).rejects.toMatchObject({
      name: "McpNotFoundError",
    });
  });

  it("gates the respondent view like submit_form", async () => {
    vi.mocked(formAccessMeta).mockResolvedValue({ id: "fm1", name: "Form" });
    vi.mocked(formFillAccess).mockResolvedValue("denied");
    await expect(runGetForm(ctx(), { token: "tok" })).rejects.toMatchObject({
      name: "McpForbiddenError",
    });
    expect(loadPublicForm).not.toHaveBeenCalled();
  });

  it("returns the respondent view for the caller", async () => {
    const form = { formId: "fm1", versionId: "v1" } as Awaited<ReturnType<typeof loadPublicForm>>;
    vi.mocked(formAccessMeta).mockResolvedValue({ id: "fm1", name: "Form" });
    vi.mocked(formFillAccess).mockResolvedValue("ok");
    vi.mocked(loadPublicForm).mockResolvedValue(form);
    await expect(runGetForm(ctx(), { token: "tok" })).resolves.toBe(form);
    expect(loadPublicForm).toHaveBeenCalledWith("tok", "u1");
    expect(formUsages).not.toHaveBeenCalled();
  });
});

const filterQuestions = [
  { key: "k", type: "select", required: false, data: { label: "K", options: ["A", "B"] } },
];

// ─── get_form_summary ────────────────────────────────────────────────────────

describe("get_form_summary", () => {
  const form = {
    id: "fm1",
    name: "Form",
    versions: [{ versionNumber: 1, questions: [] }, { versionNumber: 2, questions: [] }],
  } as unknown as FormDetail;

  beforeEach(() => {
    vi.mocked(canBuildForm).mockResolvedValue(true);
    vi.mocked(loadFormForEdit).mockResolvedValue(form);
    vi.mocked(loadVersionSummary).mockResolvedValue({
      versionId: "v",
      slotOptions: ["project-bids"],
      filterQuestions: [],
      summary: { total: 3, questions: [] },
    });
  });

  it("refuses without edit access", async () => {
    vi.mocked(canBuildForm).mockResolvedValue(false);
    await expect(runGetFormResponses(ctx(), { view: "summary", formId: "fm1" })).rejects.toMatchObject({
      name: "McpForbiddenError",
    });
  });

  it("defaults to the latest version", async () => {
    const out = await runGetFormResponses(ctx(), { view: "summary", formId: "fm1" });
    expect(out).toEqual({
      formId: "fm1",
      formName: "Form",
      versionNumber: 2,
      slotOptions: ["project-bids"],
      summary: { total: 3, questions: [] },
    });
  });

  it("reads the version and slot asked for", async () => {
    await runGetFormResponses(ctx(), { view: "summary", formId: "fm1", versionNumber: 1, slot: "project-bids" });
    expect(loadVersionSummary).toHaveBeenCalledWith("fm1", form.versions[0], {
      slot: "project-bids",
      answers: [],
    });
  });

  it("passes valid answer filters through", async () => {
    vi.mocked(loadFormForEdit).mockResolvedValue({
      ...form,
      versions: [{ versionNumber: 1, questions: filterQuestions }],
    } as never);
    await runGetFormResponses(ctx(), {
      view: "summary", formId: "fm1",
      answers: [{ questionKey: "k", kind: "is", values: ["A"] }],
    });
    expect(loadVersionSummary).toHaveBeenCalledWith("fm1", expect.anything(), {
      slot: undefined,
      answers: [{ key: "k", kind: "is", values: ["A"] }],
    });
  });

  it("names a bad filter instead of dropping it", async () => {
    vi.mocked(loadFormForEdit).mockResolvedValue({
      ...form,
      versions: [{ versionNumber: 1, questions: filterQuestions }],
    } as never);
    const run = runGetFormResponses(ctx(), {
      view: "summary", formId: "fm1",
      answers: [{ questionKey: "k", kind: "is", values: ["Z"] }, { questionKey: "nope", kind: "blank" }],
    });
    await expect(run).rejects.toMatchObject({ name: "McpInvalidError", message: expect.stringContaining('"Z" is not an option') });
    await expect(run).rejects.toMatchObject({ message: expect.stringContaining('"nope" is not a question') });
    expect(loadVersionSummary).not.toHaveBeenCalled();
  });

  it("404s an unknown version", async () => {
    await expect(
      runGetFormResponses(ctx(), { view: "summary", formId: "fm1", versionNumber: 9 }),
    ).rejects.toMatchObject({ name: "McpNotFoundError" });
  });
});

// ─── get_form_tracker ────────────────────────────────────────────────────────

describe("get_form_tracker", () => {
  beforeEach(() => {
    vi.mocked(canBuildForm).mockResolvedValue(true);
  });

  it("refuses without edit access", async () => {
    vi.mocked(canBuildForm).mockResolvedValue(false);
    await expect(runGetFormResponses(ctx(), { view: "tracker", formId: "fm1" })).rejects.toMatchObject({
      name: "McpForbiddenError",
    });
  });

  it("adds the responded count to the list", async () => {
    const person = { userId: "u2", name: "Ada", photoUrl: null, sources: [], dismissed: false };
    vi.mocked(loadTrackerList).mockResolvedValue({
      formName: "Form",
      published: true,
      closesAt: null,
      lastRemindedAt: null,
      expected: 5,
      notResponded: [person],
    });
    const out = await runGetFormResponses(ctx(), { view: "tracker", formId: "fm1" });
    expect(out.tracker).toMatchObject({ expected: 5, responded: 4, notResponded: [person] });
  });

  it("returns a null tracker when nobody is expected", async () => {
    vi.mocked(loadTrackerList).mockResolvedValue(null);
    await expect(runGetFormResponses(ctx(), { view: "tracker", formId: "fm1" })).resolves.toEqual({
      formId: "fm1",
      tracker: null,
    });
  });
});

// ─── list_forms ──────────────────────────────────────────────────────────────

describe("list_forms", () => {
  const rows = [
    { id: "fm1", name: "Application", folderPageId: "page-1", published: true, publicToken: "tok123", _count: { versions: 1 } },
    { id: "fm2", name: "Feedback", folderPageId: null, published: false, publicToken: null, _count: { versions: 2 } },
  ];

  it("returns every form the caller can see with its Drive folder placement", async () => {
    vi.mocked(canSeeForm).mockResolvedValue(true);
    mockPrisma.form.findMany.mockResolvedValue(rows);
    const result = await runListForms(ctx());
    expect(result.forms).toHaveLength(2);
    expect(result.forms[0]).toMatchObject({ id: "fm1", folderPageId: "page-1", versionCount: 1, published: true });
    expect(result.forms[1]).toMatchObject({ id: "fm2", folderPageId: null, versionCount: 2 });
  });

  it("applies the access filter before paging", async () => {
    const many = Array.from({ length: 5 }, (_, i) => ({ ...rows[0], id: `f${i}`, name: `F${i}` }));
    vi.mocked(canSeeForm).mockImplementation(async (_u, id) => id !== "f0" && id !== "f1");
    mockPrisma.form.findMany.mockResolvedValue(many);
    const first = await runListForms(ctx(), { limit: 2 });
    expect(first.forms.map((f) => f.id)).toEqual(["f2", "f3"]);
    expect(first.page).toMatchObject({ hasMore: true, total: 3 });
    const second = await runListForms(ctx(), { limit: 2, cursor: first.page.nextCursor! });
    expect(second.forms.map((f) => f.id)).toEqual(["f4"]);
    expect(second.page).toMatchObject({ hasMore: false, nextCursor: null });
  });
});

// ─── get_form_responses ───────────────────────────────────────────────────────

describe("get_form_responses", () => {
  it("throws not-found when form does not exist", async () => {
    vi.mocked(canBuildForm).mockResolvedValue(true);
    mockPrisma.form.findUnique.mockResolvedValue(null);
    await expect(
      runGetFormResponses(ctx(), { formId: "missing" })
    ).rejects.toMatchObject({ name: "McpNotFoundError" });
  });

  it("returns paginated responses with grid", async () => {
    vi.mocked(canBuildForm).mockResolvedValue(true);
    mockPrisma.form.findUnique.mockResolvedValue({ id: "fm1", name: "Application" });
    mockPrisma.formSubmission.count.mockResolvedValue(1);
    mockPrisma.formSubmission.findMany.mockResolvedValue([
      {
        id: "sub1",
        createdAt: new Date("2026-08-01"),
        answers: { q1: "answer" },
        user: { firstName: "Alice", lastName: "Smith", daliEmail: "alice@dali.edu", personalEmail: null },
        formVersion: { versionNumber: 1, questions: [] },
        slot: null,
        submitterName: null,
        submitterEmail: null,
      },
    ]);
    vi.mocked(buildResponseGrid).mockResolvedValue({
      columns: [{ key: "q1", label: "Question 1" }],
      rowsBySubmission: [[{ key: "q1", label: "Question 1", value: "answer" }]],
    });
    const result = await runGetFormResponses(ctx(), { formId: "fm1" });
    expect(result.formId).toBe("fm1");
    expect(result.page).toMatchObject({ total: 1, hasMore: false, nextCursor: null });
    expect(result.responses).toHaveLength(1);
    expect(result.responses[0].name).toBe("Alice Smith");
    expect(result.responses[0].createdAt).toBe("2026-08-01T00:00:00.000Z");
    expect(result.columns).toHaveLength(1);
  });

  it("caps limit at 200", async () => {
    vi.mocked(canBuildForm).mockResolvedValue(true);
    mockPrisma.form.findUnique.mockResolvedValue({ id: "fm1", name: "App" });
    mockPrisma.formSubmission.count.mockResolvedValue(0);
    mockPrisma.formSubmission.findMany.mockResolvedValue([]);
    vi.mocked(buildResponseGrid).mockResolvedValue({ columns: [], rowsBySubmission: [] });
    await runGetFormResponses(ctx(), { formId: "fm1", limit: 999 });
    expect(mockPrisma.formSubmission.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ take: 201 })
    );
  });

  it("orders newest first with an id tiebreak and walks pages with the cursor", async () => {
    vi.mocked(canBuildForm).mockResolvedValue(true);
    mockPrisma.form.findUnique.mockResolvedValue({ id: "fm1", name: "App" });
    mockPrisma.formSubmission.count.mockResolvedValue(3);
    vi.mocked(buildResponseGrid).mockResolvedValue({ columns: [], rowsBySubmission: [] });
    const sub = (id: string) => ({
      id,
      createdAt: new Date("2026-08-01T00:00:00Z"),
      answers: {},
      user: null,
      formVersion: { versionNumber: 1, questions: [] },
      slot: null,
      submitterName: "Ada",
      submitterEmail: "ada@example.edu",
    });
    mockPrisma.formSubmission.findMany.mockResolvedValueOnce([sub("s3"), sub("s2"), sub("s1")]);
    const first = await runGetFormResponses(ctx(), { formId: "fm1", limit: 2 });
    expect(mockPrisma.formSubmission.findMany.mock.calls[0][0].orderBy).toEqual([
      { createdAt: "desc" },
      { id: "desc" },
    ]);
    expect(first.responses.map((r) => r.id)).toEqual(["s3", "s2"]);
    expect(first.page).toMatchObject({ hasMore: true, total: 3 });

    mockPrisma.formSubmission.findMany.mockResolvedValueOnce([sub("s1")]);
    const second = await runGetFormResponses(ctx(), { formId: "fm1", limit: 2, cursor: first.page.nextCursor! });
    expect(JSON.stringify(mockPrisma.formSubmission.findMany.mock.calls[1][0].where.AND[1])).toContain("s2");
    expect(second.responses.map((r) => r.id)).toEqual(["s1"]);
    expect(second.page).toMatchObject({ hasMore: false, nextCursor: null });
  });
});

describe("get_form_responses filters", () => {
  beforeEach(() => {
    vi.mocked(canBuildForm).mockResolvedValue(true);
    mockPrisma.form.findUnique.mockResolvedValue({ id: "fm1", name: "App" });
    mockPrisma.formVersion = { findFirst: vi.fn().mockResolvedValue({ id: "v2", questions: filterQuestions }) };
    mockPrisma.formSubmission.count.mockResolvedValue(0);
    mockPrisma.formSubmission.findMany.mockResolvedValue([]);
    vi.mocked(buildResponseGrid).mockResolvedValue({ columns: [], rowsBySubmission: [] });
    vi.mocked(versionResponsesWhere).mockResolvedValue({ formId: "fm1", formVersionId: "v2", id: { in: ["s1"] } });
  });

  it("needs versionNumber for answers and for q", async () => {
    await expect(
      runGetFormResponses(ctx(), { formId: "fm1", answers: [{ questionKey: "k", kind: "blank" }] }),
    ).rejects.toMatchObject({ name: "McpInvalidError", message: expect.stringContaining("versionNumber") });
    await expect(runGetFormResponses(ctx(), { formId: "fm1", q: "ada" })).rejects.toMatchObject({
      name: "McpInvalidError",
    });
    expect(mockPrisma.formSubmission.findMany).not.toHaveBeenCalled();
  });

  it("reads the filters against that version and counts and pages only the matches", async () => {
    const out = await runGetFormResponses(ctx(), {
      formId: "fm1",
      versionNumber: 2,
      q: " ada ",
      slot: "Tue",
      answers: [{ questionKey: "k", kind: "is", values: ["A"] }],
    });
    expect(mockPrisma.formVersion.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { formId: "fm1", versionNumber: 2 } }),
    );
    expect(versionResponsesWhere).toHaveBeenCalledWith("fm1", "v2", {
      q: "ada",
      slot: "Tue",
      answers: [{ key: "k", kind: "is", values: ["A"] }],
      questions: filterQuestions,
    });
    expect(mockPrisma.formSubmission.count).toHaveBeenCalledWith({
      where: { formId: "fm1", formVersionId: "v2", id: { in: ["s1"] } },
    });
    expect(out.page.total).toBe(0);
  });

  it("reports every invalid filter in one error", async () => {
    await expect(
      runGetFormResponses(ctx(), {
        formId: "fm1",
        versionNumber: 2,
        answers: [{ questionKey: "k", kind: "range", min: 1 }, { questionKey: "nope", kind: "blank" }],
      }),
    ).rejects.toMatchObject({
      name: "McpInvalidError",
      message: expect.stringMatching(/supports kind is, answered, blank.*nope/),
    });
  });

  it("404s a version that doesn't exist", async () => {
    mockPrisma.formVersion.findFirst.mockResolvedValue(null);
    await expect(
      runGetFormResponses(ctx(), { formId: "fm1", versionNumber: 9, q: "ada" }),
    ).rejects.toMatchObject({ name: "McpNotFoundError" });
  });

  it("applies slot on its own without a version", async () => {
    await runGetFormResponses(ctx(), { formId: "fm1", slot: "Tue" });
    expect(versionResponsesWhere).not.toHaveBeenCalled();
    expect(mockPrisma.formSubmission.count).toHaveBeenCalledWith({ where: { formId: "fm1", slot: "Tue" } });
  });

  it("documents the new inputs", () => {
    expect(Object.keys(GET_FORM_RESPONSES_TOOL.inputSchema.properties)).toEqual(
      expect.arrayContaining(["q", "slot", "answers"]),
    );
    expect(GET_FORM_RESPONSES_TOOL.inputSchema.required).toEqual(["formId"]);
  });
});

// ─── submit_form ──────────────────────────────────────────────────────────────

describe("submit_form", () => {
  it("throws not-found when token is unknown", async () => {
    vi.mocked(formAccessMeta).mockResolvedValue(null);
    await expect(
      runSubmitForm(ctx(), { token: "bad-tok", versionId: "v1", answers: {} })
    ).rejects.toMatchObject({ name: "McpNotFoundError" });
  });

  it("refuses a hiring or partner application form and points to where it is filled", async () => {
    vi.mocked(formAccessMeta).mockResolvedValue({ id: "fm1", name: "App" });
    vi.mocked(formFillAccess).mockResolvedValue("ok");
    vi.mocked(applicantFillRedirect).mockResolvedValue("/apply/cycle1");
    await expect(
      runSubmitForm(ctx(), { token: "tok1", versionId: "v1", answers: {} })
    ).rejects.toMatchObject({ status: 409, message: "This form is filled out at /apply/cycle1." });
    expect(applicantFillRedirect).toHaveBeenCalledWith("fm1");
    expect(submitMemberForm).not.toHaveBeenCalled();
  });

  it("throws forbidden when access is denied", async () => {
    vi.mocked(formAccessMeta).mockResolvedValue({
      id: "fm1",
      name: "App",
    });
    vi.mocked(formFillAccess).mockResolvedValue("denied");
    await expect(
      runSubmitForm(ctx(), { token: "tok1", versionId: "v1", answers: {} })
    ).rejects.toMatchObject({ name: "McpForbiddenError" });
  });

  it("throws forbidden when access requires login", async () => {
    vi.mocked(formAccessMeta).mockResolvedValue({
      id: "fm1",
      name: "App",
    });
    vi.mocked(formFillAccess).mockResolvedValue("login");
    await expect(
      runSubmitForm(ctx(), { token: "tok1", versionId: "v1", answers: {} })
    ).rejects.toMatchObject({ name: "McpForbiddenError" });
  });

  it("calls submitMemberForm and returns ok on success", async () => {
    vi.mocked(formAccessMeta).mockResolvedValue({
      id: "fm1",
      name: "App",
    });
    vi.mocked(formFillAccess).mockResolvedValue("ok");
    vi.mocked(submitMemberForm).mockResolvedValue({ ok: true });
    const result = await runSubmitForm(ctx(), {
      token: "tok1",
      versionId: "v1",
      answers: { q1: "hello" },
    });
    expect(submitMemberForm).toHaveBeenCalledWith(
      expect.objectContaining({
        token: "tok1",
        versionId: "v1",
        userId: "u1",
        answers: { q1: "hello" },
      })
    );
    expect(result).toEqual({ ok: true });
  });

  it("throws invalid when submitMemberForm returns an error", async () => {
    vi.mocked(formAccessMeta).mockResolvedValue({
      id: "fm1",
      name: "App",
    });
    vi.mocked(formFillAccess).mockResolvedValue("ok");
    vi.mocked(submitMemberForm).mockResolvedValue({
      error: "Question is required.",
      status: 400,
    });
    await expect(
      runSubmitForm(ctx(), { token: "tok1", versionId: "v1", answers: {} })
    ).rejects.toMatchObject({ name: "McpInvalidError" });
  });
});

// ─── manage_form ──────────────────────────────────────────────────────────────

describe("manage_form", () => {
  it.each(["publish", "unpublish", "set_settings"])(
    "points %s on a staffing form at manage_staffing with its round and slot",
    async (action) => {
      vi.mocked(canBuildForm).mockResolvedValue(true);
      vi.mocked(formUsages).mockResolvedValue([BIDS_26F]);
      await expect(runManageForm(ctx(), { action, formId: "fm1", listed: true })).rejects.toMatchObject({
        name: "McpInvalidError",
        message: expect.stringContaining("manage_staffing set_slot_published with termCode 26F and slot project-bids"),
      });
      expect(runFormsAction).not.toHaveBeenCalled();
    },
  );

  it("leaves non-distribution actions on a staffing form to the forms action", async () => {
    vi.mocked(canBuildForm).mockResolvedValue(true);
    vi.mocked(formUsages).mockResolvedValue([BIDS_26F]);
    vi.mocked(runFormsAction).mockResolvedValue({ ok: true });
    await expect(runManageForm(ctx(), { action: "rename", formId: "fm1", name: "Bids" })).resolves.toEqual({ ok: true });
    expect(formUsages).not.toHaveBeenCalled();
  });

  it("lets the forms action answer for forms other features manage", async () => {
    vi.mocked(canBuildForm).mockResolvedValue(true);
    vi.mocked(formUsages).mockResolvedValue([{ kind: "hiring", label: "Hiring", key: "hiring-application:c1", controlsOpen: true, oneResponse: true, ended: false }]);
    vi.mocked(runFormsAction).mockResolvedValue({ error: "This form is managed by another feature", status: 409 });
    await expect(runManageForm(ctx(), { action: "unpublish", formId: "fm1" })).rejects.toMatchObject({
      message: "This form is managed by another feature",
    });
  });

  it("throws invalid for unknown action", async () => {
    vi.mocked(canBuildForm).mockResolvedValue(true);
    vi.mocked(canCreateForm).mockResolvedValue(true);
    await expect(
      runManageForm(ctx(), { action: "bogus" })
    ).rejects.toMatchObject({ name: "McpInvalidError" });
  });

  it("throws invalid when required args are missing", async () => {
    vi.mocked(canBuildForm).mockResolvedValue(true);
    vi.mocked(canCreateForm).mockResolvedValue(true);
    await expect(
      runManageForm(ctx(), { action: "rename", formId: "fm1" }) // name missing
    ).rejects.toMatchObject({ name: "McpInvalidError" });
  });

  it("calls runFormsAction for create and returns ok", async () => {
    vi.mocked(canBuildForm).mockResolvedValue(true);
    vi.mocked(canCreateForm).mockResolvedValue(true);
    vi.mocked(runFormsAction).mockResolvedValue({ ok: true });
    const result = await runManageForm(ctx(), { action: "create", name: "New Form" });
    expect(runFormsAction).toHaveBeenCalled();
    expect(result).toEqual({ ok: true });
  });

  it("returns formId on duplicate", async () => {
    vi.mocked(canBuildForm).mockResolvedValue(true);
    vi.mocked(canCreateForm).mockResolvedValue(true);
    vi.mocked(runFormsAction).mockResolvedValue({ ok: true, formId: "fm-copy" });
    const result = await runManageForm(ctx(), { action: "duplicate", formId: "fm1" });
    expect(result).toEqual({ ok: true, formId: "fm-copy" });
  });

  it("throws not-found when runFormsAction returns 404", async () => {
    vi.mocked(canBuildForm).mockResolvedValue(true);
    vi.mocked(canCreateForm).mockResolvedValue(true);
    vi.mocked(runFormsAction).mockResolvedValue({ error: "Not found", status: 404 });
    await expect(
      runManageForm(ctx(), { action: "delete", formId: "gone" })
    ).rejects.toMatchObject({ name: "McpNotFoundError" });
  });

  describe("set_settings", () => {
    const sentFields = () => {
      const [fd] = vi.mocked(runFormsAction).mock.calls[0];
      return Object.fromEntries(fd.entries());
    };

    beforeEach(() => {
      vi.mocked(canBuildForm).mockResolvedValue(true);
      vi.mocked(runFormsAction).mockResolvedValue({ ok: true });
    });

    it("sends only the settings passed", async () => {
      await runManageForm(ctx(), { action: "set_settings", formId: "fm1", listed: false });
      expect(sentFields()).toEqual({
        intent: "update-form-settings",
        id: "fm1",
        listed: "false",
      });
    });

    it("sends the upgraded settings", async () => {
      await runManageForm(ctx(), {
        action: "set_settings",
        formId: "fm1",
        allowResponseEdit: true,
        remindBeforeClose: false,
        sendReceipt: true,
        confirmationMessage: "",
      });
      expect(sentFields()).toMatchObject({
        allowResponseEdit: "true",
        remindBeforeClose: "false",
        sendReceipt: "true",
        confirmationMessage: "",
      });
    });

    it("refuses an empty update", async () => {
      await expect(
        runManageForm(ctx(), { action: "set_settings", formId: "fm1" }),
      ).rejects.toMatchObject({ name: "McpInvalidError" });
      expect(runFormsAction).not.toHaveBeenCalled();
    });

  });

  describe("delete_response", () => {
    const args = { action: "delete_response", formId: "fm1", submissionId: "s1" };

    beforeEach(() => {
      vi.mocked(canBuildForm).mockResolvedValue(true);
    });

    it("needs a submissionId", async () => {
      await expect(
        runManageForm(ctx(), { action: "delete_response", formId: "fm1" }),
      ).rejects.toMatchObject({ name: "McpInvalidError" });
    });

    it("refuses without edit access", async () => {
      vi.mocked(canBuildForm).mockResolvedValue(false);
      await expect(runManageForm(ctx(), args)).rejects.toMatchObject({ name: "McpForbiddenError" });
      expect(deleteFormResponse).not.toHaveBeenCalled();
    });

    it("deletes as the caller, scoped to the form", async () => {
      vi.mocked(deleteFormResponse).mockResolvedValue({ ok: true });
      await expect(runManageForm(ctx(), args)).resolves.toEqual({ ok: true });
      expect(deleteFormResponse).toHaveBeenCalledWith(
        expect.objectContaining({ formId: "fm1", submissionId: "s1", actorId: "u1" }),
      );
    });

    it("maps a missing response to not found and a locked one to invalid", async () => {
      vi.mocked(deleteFormResponse).mockResolvedValue({ error: "Response not found.", status: 404 });
      await expect(runManageForm(ctx(), args)).rejects.toMatchObject({ name: "McpNotFoundError" });
      vi.mocked(deleteFormResponse).mockResolvedValue({ error: "Locked", status: 409 });
      await expect(runManageForm(ctx(), args)).rejects.toMatchObject({
        name: "McpInvalidError",
        message: "Locked",
      });
    });
  });

  it("no longer takes question or reminder actions", async () => {
    vi.mocked(canBuildForm).mockResolvedValue(true);
    for (const action of ["save_version", "save_draft", "send_reminder"]) {
      await expect(runManageForm(ctx(), { action, formId: "fm1" })).rejects.toMatchObject({
        name: "McpInvalidError",
        message: expect.stringContaining("Unknown action"),
      });
    }
    expect(runFormsAction).not.toHaveBeenCalled();
    expect(MANAGE_FORM_TOOL.inputSchema.properties).not.toHaveProperty("questions");
    expect(MANAGE_FORM_TOOL.inputSchema.properties).not.toHaveProperty("message");
  });
});

describe("set_form_questions", () => {
  const sentFields = () => Object.fromEntries(vi.mocked(runFormsAction).mock.calls[0][0].entries());

  beforeEach(() => {
    vi.mocked(canBuildForm).mockResolvedValue(true);
    vi.mocked(runFormsAction).mockResolvedValue({ ok: true });
  });

  it("requires mcp:write and only offers save_version and save_draft", () => {
    expect(SET_FORM_QUESTIONS_TOOL.requiredScope).toBe("mcp:write");
    expect(SET_FORM_QUESTIONS_TOOL.inputSchema.properties.action.enum).toEqual(["save_version", "save_draft"]);
  });

  it("refuses without edit access", async () => {
    vi.mocked(canBuildForm).mockResolvedValue(false);
    await expect(
      runSetFormQuestions(ctx(), { action: "save_draft", formId: "fm1", questions: "[]" }),
    ).rejects.toMatchObject({ name: "McpForbiddenError" });
    expect(runFormsAction).not.toHaveBeenCalled();
  });

  it("rejects other actions and a missing questions string", async () => {
    await expect(
      runSetFormQuestions(ctx(), { action: "create", formId: "fm1", questions: "[]" }),
    ).rejects.toMatchObject({ name: "McpInvalidError" });
    await expect(
      runSetFormQuestions(ctx(), { action: "save_draft", formId: "fm1" } as never),
    ).rejects.toMatchObject({ name: "McpInvalidError" });
  });

  it("saves a draft and a version through the form action", async () => {
    await runSetFormQuestions(ctx(), { action: "save_draft", formId: "fm1", questions: "[1]", description: "d" });
    expect(sentFields()).toEqual({ intent: "save-draft", id: "fm1", questions: "[1]", description: "d" });
    vi.mocked(runFormsAction).mockClear();
    await expect(
      runSetFormQuestions(ctx(), { action: "save_version", formId: "fm1", questions: "[1]" }),
    ).resolves.toEqual({ ok: true });
    expect(sentFields()).toEqual({ intent: "save-version", id: "fm1", questions: "[1]" });
  });

  it("maps a validation failure to invalid", async () => {
    vi.mocked(runFormsAction).mockResolvedValue({ error: "Add at least one valid question.", status: 400 });
    await expect(
      runSetFormQuestions(ctx(), { action: "save_version", formId: "fm1", questions: "[]" }),
    ).rejects.toMatchObject({ name: "McpInvalidError" });
    expect(replaceFormDraftRoom).not.toHaveBeenCalled();
  });

  it.each(["save_draft", "save_version"])(
    "%s puts the saved questions in the live editor room, exclusions included",
    async (action) => {
      const questions = [
        {
          key: "p1",
          type: "reference",
          required: true,
          data: {
            label: "Project Pref #1",
            referenceSource: "projects:active-in-term",
            referenceTermId: "t1",
            referenceExcludedProjectIds: ["proj-x"],
          },
        },
      ];
      await runSetFormQuestions(ctx(), { action, formId: "fm1", questions: JSON.stringify(questions) });
      expect(replaceFormDraftRoom).toHaveBeenCalledWith("fm1", questions, "u1");
    },
  );
});

describe("remind_form_respondents", () => {
  const args = { formId: "fm1", message: "Please fill this in" };

  beforeEach(() => {
    vi.mocked(canBuildForm).mockResolvedValue(true);
  });

  it("requires mcp:write", () => {
    expect(REMIND_FORM_RESPONDENTS_TOOL.requiredScope).toBe("mcp:write");
  });

  it("needs a message", async () => {
    await expect(runRemindFormRespondents(ctx(), { formId: "fm1" } as never)).rejects.toMatchObject({
      name: "McpInvalidError",
    });
  });

  it("refuses without edit access", async () => {
    vi.mocked(canBuildForm).mockResolvedValue(false);
    await expect(runRemindFormRespondents(ctx(), args)).rejects.toMatchObject({ name: "McpForbiddenError" });
    expect(sendFormReminder).not.toHaveBeenCalled();
  });

  it("returns how many people were reminded", async () => {
    vi.mocked(sendFormReminder).mockResolvedValue({ ok: true, sent: 4 });
    await expect(runRemindFormRespondents(ctx(), args)).resolves.toEqual({ ok: true, sent: 4 });
    expect(sendFormReminder).toHaveBeenCalledWith(
      expect.objectContaining({ formId: "fm1", actorId: "u1", message: "Please fill this in" }),
    );
  });

  it("surfaces the 24 hour limit", async () => {
    vi.mocked(sendFormReminder).mockResolvedValue({
      error: "A reminder went out in the last 24 hours. Try again later.",
      status: 429,
    });
    await expect(runRemindFormRespondents(ctx(), args)).rejects.toMatchObject({
      name: "McpInvalidError",
      message: "A reminder went out in the last 24 hours. Try again later.",
    });
  });
});

describe("get_form_responses view", () => {
  it("defaults to the submission grid and skips summary and tracker", async () => {
    vi.mocked(canBuildForm).mockResolvedValue(true);
    mockPrisma.form.findUnique.mockResolvedValue({ id: "fm1", name: "F" });
    mockPrisma.formSubmission.count.mockResolvedValue(0);
    mockPrisma.formSubmission.findMany.mockResolvedValue([]);
    vi.mocked(buildResponseGrid).mockResolvedValue({ columns: [], rowsBySubmission: [] } as never);
    const out = await runGetFormResponses(ctx(), { formId: "fm1" });
    expect(out).toHaveProperty("responses");
    expect(loadVersionSummary).not.toHaveBeenCalled();
    expect(loadTrackerList).not.toHaveBeenCalled();
  });

  it("offers the three views and the old tools are gone", () => {
    expect(GET_FORM_RESPONSES_TOOL.inputSchema.properties.view.enum).toEqual(["rows", "summary", "tracker"]);
  });
});
