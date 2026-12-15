import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("~/lib/audit", () => ({ logAuditEvent: vi.fn().mockResolvedValue(undefined) }));
vi.mock("~/forms/lib/form-access.server", () => ({ fillAccessByPage: vi.fn() }));
vi.mock("~/forms/lib/form-usages.server", () => ({
  formUsages: vi.fn().mockResolvedValue([]),
  managingUsage: vi.fn().mockReturnValue(null),
}));
vi.mock("~/forms/lib/reference-sources", () => ({ resolveReferenceOptions: vi.fn() }));
vi.mock("~/forms/lib/submission-notify.server", () => ({
  notifyFormSubmission: vi.fn(),
}));

import { prisma } from "~/lib/db.server";
import { logAuditEvent } from "~/lib/audit";
import { emit } from "~/lib/events/emit.server";
import { fillAccessByPage } from "~/forms/lib/form-access.server";
import { managingUsage } from "~/forms/lib/form-usages.server";
import { resolveReferenceOptions } from "~/forms/lib/reference-sources";
import { notifyFormSubmission } from "~/forms/lib/submission-notify.server";
import { ordinaryFillBlock } from "~/forms/lib/public-form";
import {
  answersToFillState,
  deleteFormResponse,
  editOwnResponse,
  loadResponseForEditing,
} from "~/forms/lib/form-response.server";

const db = prisma as unknown as Record<string, Record<string, ReturnType<typeof vi.fn>>>;
const audit = emit as unknown as ReturnType<typeof vi.fn>;
const access = fillAccessByPage as ReturnType<typeof vi.fn>;
const managing = managingUsage as ReturnType<typeof vi.fn>;
const resolveRef = resolveReferenceOptions as ReturnType<typeof vi.fn>;

const FREE = {
  slot: null,
  staffingCycleId: null,
  educationOfferingId: null,
  educationSessionId: null,
  partnerApplication: null,
  educationApplication: null,
  partnerSurveyFor: null,
};

const CV_KEY = "uploads/applications/cv/0b6f8a52-1c1e-4d38-9a51-2f3c6d7e8f90-cv.pdf";
const NEW_CV_KEY = "uploads/applications/cv/7d1e2f3a-4b5c-4d6e-8f70-112233445566-cv2.pdf";

const V1_QUESTIONS = [
  { key: "name", type: "text", required: true, data: { label: "Name" } },
  { key: "tags", type: "checkbox", required: false, data: { label: "Tags", options: ["a", "b"] } },
  { key: "proj", type: "reference", required: false, data: { label: "Project", referenceSource: "projects:active" } },
  { key: "cv", type: "file", required: true, data: { label: "CV" } },
];

function formRow(over: Record<string, unknown> = {}) {
  return {
    id: "f1",
    name: "Feedback",
    published: true,
    oneResponsePerMember: true,
    allowResponseEdit: true,
    page: { iconEmoji: null },
    versions: [{ id: "v1" }],
    cycleBindings: [],
    ...over,
  };
}

function submissionRow(over: Record<string, unknown> = {}) {
  return {
    id: "s1",
    answers: { name: "Ada", tags: ["a"], proj: "p1", cv: CV_KEY },
    formVersion: {
      id: "v1",
      questions: V1_QUESTIONS,
      intro: null,
      updatedAt: new Date("2026-05-01T00:00:00Z"),
    },
    ...FREE,
    ...over,
  };
}

const edit = (answers: Record<string, unknown>, userId: string | null = "u1") =>
  editOwnResponse({ token: "tok", userId, answers });

beforeEach(() => {
  vi.clearAllMocks();
  access.mockResolvedValue("ok");
  managing.mockReturnValue(null);
  resolveRef.mockResolvedValue([{ value: "p1", label: "P1" }, { value: "p2", label: "P2" }]);
  db.form.findUnique.mockResolvedValue(formRow());
  db.formSubmission.findFirst.mockResolvedValue(submissionRow());
  (prisma.$transaction as unknown as ReturnType<typeof vi.fn>).mockImplementation(
    (fn: (tx: typeof prisma) => unknown) => fn(prisma),
  );
});

describe("deleteFormResponse", () => {
  const run = () =>
    deleteFormResponse({ formId: "f1", submissionId: "s1", actorId: "owner" });
  const found = (over: Record<string, unknown> = {}) =>
    db.formSubmission.findFirst.mockResolvedValue({
      id: "s1",
      userId: "u1",
      formVersionId: "v1",
      ...FREE,
      ...over,
    });
  const partnerApp = { id: "pa1", title: "River sensors", resultingProjectId: null };
  const eduApp = (status: string) => ({
    id: "ea1",
    status,
    offering: { title: "Intro to Figma" },
    _count: { attendances: 0 },
  });

  it("hard-deletes an ordinary response and audits it without answers", async () => {
    found();
    expect(await run()).toEqual({ ok: true });
    expect(db.formSubmission.delete).toHaveBeenCalledWith({ where: { id: "s1" } });
    expect(audit).toHaveBeenCalledExactlyOnceWith(prisma, {
      type: "form.response_deleted",
      entityId: "f1",
      actor: { kind: "member", userId: "owner" },
      data: { submissionId: "s1" },
      auditMetadata: { respondentId: "u1", formVersionId: "v1" },
      request: undefined,
    });
  });

  it("only finds a response on the form being managed", async () => {
    found();
    await run();
    expect(db.formSubmission.findFirst.mock.calls[0][0].where).toEqual({ id: "s1", formId: "f1" });
  });

  it("404s for an unknown response", async () => {
    db.formSubmission.findFirst.mockResolvedValue(null);
    expect(await run()).toMatchObject({ status: 404 });
    expect(db.formSubmission.delete).not.toHaveBeenCalled();
  });

  it("clears the member's bids for the cycle with a project-bids response", async () => {
    found({ slot: "project-bids", staffingCycleId: "c1" });
    expect(await run()).toEqual({ ok: true });
    expect(db.staffingPreference.deleteMany).toHaveBeenCalledWith({
      where: { userId: "u1", staffingCycleId: "c1" },
    });
    expect(db.intentToWork.deleteMany).not.toHaveBeenCalled();
    expect(db.formSubmission.delete).toHaveBeenCalledWith({ where: { id: "s1" } });
  });

  it("clears the member's intent for the cycle with an intent-to-work response", async () => {
    found({ slot: "intent-to-work", staffingCycleId: "c1" });
    expect(await run()).toEqual({ ok: true });
    expect(db.intentToWork.deleteMany).toHaveBeenCalledWith({
      where: { userId: "u1", staffingCycleId: "c1" },
    });
    expect(db.staffingPreference.deleteMany).not.toHaveBeenCalled();
  });

  it.each([
    ["level-up", { slot: "level-up", staffingCycleId: "c1" }],
    ["session feedback", { slot: "session-feedback", educationOfferingId: "o1", educationSessionId: "s9" }],
    ["partner survey", { partnerSurveyFor: { id: "pp1" } }],
  ])("deletes a %s response alone", async (_n, over) => {
    found(over);
    expect(await run()).toEqual({ ok: true });
    expect(db.formSubmission.delete).toHaveBeenCalledWith({ where: { id: "s1" } });
    expect(db.staffingPreference.deleteMany).not.toHaveBeenCalled();
    expect(db.intentToWork.deleteMany).not.toHaveBeenCalled();
    expect(db.partnerApplication.delete).not.toHaveBeenCalled();
    expect(db.educationApplication.delete).not.toHaveBeenCalled();
  });

  it("deletes the partner application with its response and audits it", async () => {
    found({ partnerApplication: partnerApp });
    db.partnerApplication.findUnique.mockResolvedValue({ title: "Pitch", stage: "New" });
    expect(await run()).toEqual({ ok: true });
    expect(db.partnerApplication.delete).toHaveBeenCalledWith({ where: { id: "pa1" } });
    expect(emit).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ type: "partner.application.deleted", entityId: "pa1", data: { stage: "New" } }),
    );
    expect(db.formSubmission.delete).toHaveBeenCalledWith({ where: { id: "s1" } });
    const deleted = audit.mock.calls.find(([, e]) => e.type === "form.response_deleted");
    expect(deleted?.[1].auditMetadata).toMatchObject({ partnerApplicationId: "pa1" });
  });

  it("deletes a submitted education application and its answers with its response", async () => {
    found({ educationApplication: eduApp("Submitted") });
    expect(await run()).toEqual({ ok: true });
    expect(db.educationApplicationAnswer.deleteMany).toHaveBeenCalledWith({
      where: { applicationId: "ea1" },
    });
    expect(db.educationApplication.delete).toHaveBeenCalledWith({ where: { id: "ea1" } });
    expect(audit.mock.calls[0][1].auditMetadata).toMatchObject({ educationApplicationId: "ea1" });
  });

  it.each([
    ["a partner application that became a project", { partnerApplication: { ...partnerApp, resultingProjectId: "p1" } }],
    ["an approved education application", { educationApplication: eduApp("Approved") }],
    ["a waitlisted education application", { educationApplication: eduApp("Waitlisted") }],
  ])("refuses a response linked to %s", async (_n, over) => {
    found(over);
    expect(await run()).toMatchObject({ status: 409 });
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(audit).not.toHaveBeenCalled();
  });
});

describe("after a delete", () => {
  it("lets the member fill again even with one response per member on", async () => {
    db.formSubmission.findFirst.mockResolvedValueOnce({
      id: "s1", userId: "u1", formVersionId: "v1", ...FREE,
    });
    await deleteFormResponse({ formId: "f1", submissionId: "s1", actorId: "owner" });

    db.form.findUnique.mockResolvedValue(formRow());
    db.formSubmission.findFirst.mockResolvedValue(null);
    expect(await ordinaryFillBlock("f1", "u1")).toBeNull();
  });
});

describe("editOwnResponse gates", () => {
  it("needs a session", async () => {
    expect(await edit({ name: "x" }, null)).toMatchObject({ status: 401 });
    expect(db.formSubmission.update).not.toHaveBeenCalled();
  });

  it("404s for an unknown or unpublished form", async () => {
    db.form.findUnique.mockResolvedValue(null);
    expect(await edit({})).toMatchObject({ status: 404 });
    db.form.findUnique.mockResolvedValue(formRow({ published: false }));
    expect(await edit({})).toMatchObject({ status: 404 });
  });

  it("404s once the form is past its close time", async () => {
    db.form.findUnique.mockResolvedValue(formRow({ closesAt: new Date(Date.now() - 60_000) }));
    expect(await edit({ name: "x" })).toMatchObject({ status: 404 });
    expect(db.formSubmission.update).not.toHaveBeenCalled();
  });

  it("requires fill access", async () => {
    access.mockResolvedValue("denied");
    expect(await edit({})).toMatchObject({ status: 403 });
  });

  it("refuses when the form doesn't allow edits", async () => {
    db.form.findUnique.mockResolvedValue(formRow({ allowResponseEdit: false }));
    expect(await edit({})).toMatchObject({ status: 403 });
  });

  it("refuses once one response per member is turned off", async () => {
    db.form.findUnique.mockResolvedValue(formRow({ oneResponsePerMember: false }));
    expect(await edit({})).toMatchObject({ status: 403 });
  });

  it("refuses a managed form", async () => {
    managing.mockReturnValue({ kind: "staffing", label: "x" });
    expect(await edit({})).toMatchObject({ status: 403 });
  });

  it("looks only at the caller's own response", async () => {
    await edit({ name: "Ada" });
    expect(db.formSubmission.findFirst.mock.calls[0][0].where).toEqual({ formId: "f1", userId: "u1" });
  });

  it("404s when the member hasn't responded", async () => {
    db.formSubmission.findFirst.mockResolvedValue(null);
    expect(await edit({})).toMatchObject({ status: 404 });
  });

  it.each([
    ["slot", { slot: "project-bids" }],
    ["staffingCycleId", { staffingCycleId: "c1" }],
    ["educationOfferingId", { educationOfferingId: "o1" }],
    ["educationSessionId", { educationSessionId: "s9" }],
    ["partnerApplication", { partnerApplication: { id: "a", title: "T", resultingProjectId: null } }],
    ["educationApplication", { educationApplication: { id: "a", status: "Submitted", offering: { title: "O" }, _count: { attendances: 0 } } }],
    ["partnerSurveyFor", { partnerSurveyFor: { id: "a" } }],
  ])("refuses a response with %s", async (_n, over) => {
    db.formSubmission.findFirst.mockResolvedValue(submissionRow(over));
    expect(await edit({ name: "x" })).toMatchObject({ status: 409 });
    expect(db.formSubmission.update).not.toHaveBeenCalled();
  });

});

describe("editOwnResponse", () => {
  it("merges posted answers over stored ones so file answers survive", async () => {
    expect(await edit({ name: "Ada L", tags: JSON.stringify(["b"]), proj: "p2" })).toEqual({ ok: true });
    expect(db.formSubmission.update).toHaveBeenCalledWith({
      where: { id: "s1" },
      data: { answers: { name: "Ada L", tags: ["b"], proj: "p2", cv: CV_KEY } },
    });
  });

  it("ignores posted keys that aren't questions", async () => {
    await edit({ name: "Ada", extra: "x" });
    const saved = db.formSubmission.update.mock.calls[0][0].data.answers;
    expect(saved).not.toHaveProperty("extra");
  });

  it("replaces a file with a new upload for that question", async () => {
    expect(await edit({ name: "Ada", cv: NEW_CV_KEY })).toEqual({ ok: true });
    expect(db.formSubmission.update.mock.calls[0][0].data.answers.cv).toBe(NEW_CV_KEY);
  });

  it("rejects a file key that wasn't uploaded for that question", async () => {
    expect(await edit({ name: "Ada", cv: "uploads/avatars/someone-else.png" })).toMatchObject({ status: 400 });
    expect(db.formSubmission.update).not.toHaveBeenCalled();
  });

  it("requires the file again once it's removed", async () => {
    expect(await edit({ name: "Ada", cv: "" })).toMatchObject({
      status: 400,
      error: '"CV" is required.',
    });
  });

  it("validates against the stored version, not the latest", async () => {
    await edit({ name: "Ada" });
    expect(db.formSubmission.findFirst.mock.calls[0][0].select.formVersion).toBeTruthy();
    expect(db.form.findUnique.mock.calls[0][0].select).not.toHaveProperty("versions");
    expect(db.formVersion.findFirst).not.toHaveBeenCalled();
    expect(await edit({ name: "" })).toMatchObject({ status: 400 });
  });

  it("rejects a checkbox option the stored version doesn't offer", async () => {
    expect(await edit({ tags: JSON.stringify(["zzz"]) })).toMatchObject({ status: 400 });
    expect(db.formSubmission.update).not.toHaveBeenCalled();
  });

  it("skips the live check for an unchanged reference answer", async () => {
    resolveRef.mockResolvedValue([]);
    expect(await edit({ name: "Ada", proj: "p1" })).toEqual({ ok: true });
    expect(resolveRef).not.toHaveBeenCalled();
  });

  it("still checks a changed reference answer", async () => {
    resolveRef.mockResolvedValue([{ value: "p2", label: "P2" }]);
    expect(await edit({ proj: "p3" })).toMatchObject({ status: 400 });
    expect(await edit({ proj: "p2" })).toEqual({ ok: true });
  });

  it("has no side effects beyond the update and its audit row", async () => {
    await edit({ name: "Ada" });
    expect(notifyFormSubmission).not.toHaveBeenCalled();
    expect(db.formSubmission.create).not.toHaveBeenCalled();
    expect(db.notification.updateMany).not.toHaveBeenCalled();
    expect(db.formSubmission.delete).not.toHaveBeenCalled();
    expect(audit).toHaveBeenCalledExactlyOnceWith(prisma, {
      type: "form.response_edited",
      entityId: "f1",
      actor: { kind: "member", userId: "u1" },
      data: { submissionId: "s1", formVersionId: "v1" },
      request: undefined,
    });
  });
});

describe("loadResponseForEditing", () => {
  it("serves the version the response was recorded against, with answers as fill state", async () => {
    const out = await loadResponseForEditing({ token: "tok", userId: "u1" });
    if ("error" in out) throw new Error(out.error);
    expect(out.form.versionId).toBe("v1");
    expect(out.form.questions.map((q) => q.key)).toEqual(["name", "tags", "proj", "cv"]);
    expect(out.answers).toEqual({ name: "Ada", tags: '["a"]', proj: "p1", cv: CV_KEY });
  });

  it("resolves reference options for the stored version", async () => {
    const out = await loadResponseForEditing({ token: "tok", userId: "u1" });
    if ("error" in out) throw new Error(out.error);
    expect(resolveRef).toHaveBeenCalledWith("projects:active", { userId: "u1", termId: undefined });
    expect(out.form.questions[2].data.referenceOptions).toHaveLength(2);
  });

  it("returns the same refusal the endpoint would", async () => {
    db.form.findUnique.mockResolvedValue(formRow({ allowResponseEdit: false }));
    expect(await loadResponseForEditing({ token: "tok", userId: "u1" })).toMatchObject({ status: 403 });
  });
});

describe("answersToFillState", () => {
  it("stringifies arrays and numbers and drops unknown shapes", () => {
    expect(
      answersToFillState(V1_QUESTIONS as never, { name: "A", tags: ["a", "b"], proj: 3, cv: {} }),
    ).toEqual({ name: "A", tags: '["a","b"]', proj: "3" });
  });

  it("keeps file answers so the edit screen shows them", () => {
    expect(answersToFillState(V1_QUESTIONS as never, { cv: CV_KEY })).toEqual({ cv: CV_KEY });
    expect(answersToFillState(V1_QUESTIONS as never, { cv: [CV_KEY, NEW_CV_KEY] })).toEqual({
      cv: JSON.stringify([CV_KEY, NEW_CV_KEY]),
    });
  });
});

describe("editOwnResponse with rules", () => {
  const RULE_QUESTIONS = [
    { key: "returning", type: "select", required: true, data: { label: "Returning?", options: ["Yes", "No"] } },
    {
      key: "why",
      type: "textarea",
      required: true,
      data: { label: "Why?", showIf: { questionKey: "returning", op: "is", value: "No" } },
    },
    {
      key: "cv",
      type: "file",
      required: true,
      data: { label: "CV", showIf: { questionKey: "returning", op: "is", value: "No" } },
    },
  ];
  const stored = (answers: Record<string, unknown>) =>
    db.formSubmission.findFirst.mockResolvedValue(
      submissionRow({
        answers,
        formVersion: { id: "v1", questions: RULE_QUESTIONS, intro: null, updatedAt: new Date() },
      }),
    );
  const saved = () => db.formSubmission.update.mock.calls[0][0].data.answers;

  it("removes stored answers an edit has hidden, files included", async () => {
    stored({ returning: "No", why: "moving", cv: CV_KEY });
    expect(await edit({ returning: "Yes" })).toEqual({ ok: true });
    expect(saved()).toEqual({ returning: "Yes" });
  });

  it("does not require a question the edit has hidden", async () => {
    stored({ returning: "No", why: "moving", cv: CV_KEY });
    expect(await edit({ returning: "Yes", why: "" })).toEqual({ ok: true });
  });

  it("keeps the stored upload satisfying a shown required file", async () => {
    stored({ returning: "No", why: "moving", cv: CV_KEY });
    expect(await edit({ returning: "No", why: "still moving" })).toEqual({ ok: true });
    expect(saved()).toEqual({ returning: "No", why: "still moving", cv: CV_KEY });
  });

  it("still requires a question the edit has shown", async () => {
    stored({ returning: "Yes" });
    expect(await edit({ returning: "No" })).toMatchObject({ status: 400 });
    expect(db.formSubmission.update).not.toHaveBeenCalled();
  });
});
