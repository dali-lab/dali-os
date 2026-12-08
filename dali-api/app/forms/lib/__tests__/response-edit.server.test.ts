import { beforeEach, describe, expect, it, vi } from "vitest";

const tx = {
  formSubmission: { updateMany: vi.fn() },
  formSubmissionRevision: { create: vi.fn() },
};
vi.mock("~/lib/db.server", () => ({
  prisma: {
    formSubmission: { findUnique: vi.fn() },
    staffingCycleFormBinding: { findUnique: vi.fn() },
    staffingCycle: { findUnique: vi.fn() },
    term: { findMany: vi.fn() },
    project: { findMany: vi.fn() },
    domain: { findMany: vi.fn() },
  },
}));
vi.mock("~/lib/roles", () => ({ canManageStaffing: vi.fn() }));
vi.mock("~/forms/lib/form-access.server", () => ({ canBuildForm: vi.fn() }));
vi.mock("~/lib/events/emit.server", () => ({
  emit: vi.fn(),
  memberActor: (id: string) => ({ kind: "member", id }),
  withEvents: vi.fn(async (fn: (t: typeof tx) => unknown) => fn(tx)),
}));
vi.mock("~/forms/lib/public-form", () => ({
  TERM_BINDING_SELECT: {},
  questionsAsServed: (q: unknown) => q,
  validateAnswers: vi.fn(),
  buildPublicForm: vi.fn(),
}));
vi.mock("~/forms/lib/form-response.server", () => ({
  emitResponseEdited: vi.fn(),
  answersToFillState: (_q: unknown, a: Record<string, unknown>) =>
    Object.fromEntries(Object.entries(a).map(([k, v]) => [k, Array.isArray(v) ? JSON.stringify(v) : String(v)])),
}));
vi.mock("~/projects/lib/bid-validation", () => ({ validateBids: vi.fn(), replaceBidSet: vi.fn() }));
vi.mock("~/projects/lib/intent-validation", () => ({ replaceIntentSet: vi.fn() }));

import { prisma } from "~/lib/db.server";
import { canManageStaffing } from "~/lib/roles";
import { canBuildForm } from "~/forms/lib/form-access.server";
import { emitResponseEdited } from "~/forms/lib/form-response.server";
import { buildPublicForm, validateAnswers } from "~/forms/lib/public-form";
import { replaceBidSet, validateBids } from "~/projects/lib/bid-validation";
import { loadResponseEditor, RESPONSE_EDIT_CONFLICT, saveResponseEdit } from "../response-edit.server";
import type { Question } from "~/types";

const db = prisma as unknown as Record<string, Record<string, ReturnType<typeof vi.fn>>>;

const ref = (key: string): Question => ({
  key,
  type: "reference",
  required: true,
  data: { label: key, referenceSource: "projects:active-in-term", referenceTermId: "t27w" },
});
const text = (key: string): Question => ({ key, type: "textarea", required: true, data: { label: "Why?" } });
const QUESTIONS: Question[] = [
  { key: "learn", type: "text", required: true, data: { label: "Learn" } },
  ref("p1"), text("p1a"), ref("p2"), text("p2a"), ref("p3"), text("p3a"),
  { key: "other", type: "checkbox", required: false, data: { label: "Also", options: ["Hiring", "Teaching"] } },
];
const BLOCKS = {
  version: 1,
  blocks: [
    { choiceKey: "p1", followUpKeys: ["p1a"] },
    { choiceKey: "p2", followUpKeys: ["p2a"] },
    { choiceKey: "p3", followUpKeys: ["p3a"] },
  ],
};
const MAPPING = {
  version: 1,
  entries: [
    { role: "project", label: "Project 1", source: "question", questionKey: "p1", order: 0 },
    { role: "project", label: "Project 2", source: "question", questionKey: "p2", order: 1 },
    { role: "project", label: "Project 3", source: "question", questionKey: "p3", order: 2 },
    { role: "hiredRoles", label: "Hired roles", source: "builtin", builtin: "hiredRoles", order: 3 },
    { role: "submitter", label: "Submitted by", source: "builtin", builtin: "submitter", order: 4, hidden: true },
  ],
};
const STORED = {
  learn: "Product",
  p1: "itc", p1a: "ITC why",
  p2: "evergreen", p2a: "Evergreen why",
  p3: "simplewaiver", p3a: "SW why",
  other: ["Hiring"],
};
const UPDATED_AT = new Date("2026-12-07T10:00:00.000Z");

function submission(over: Record<string, unknown> = {}) {
  return {
    id: "s1",
    formId: "f1",
    userId: "bruno",
    answers: STORED,
    updatedAt: UPDATED_AT,
    editedAt: null,
    submitterName: null,
    user: { firstName: "Bruno", lastName: "Rodriguez Trejo" },
    editedBy: null,
    formVersion: { id: "v4", versionNumber: 4, questions: QUESTIONS, intro: null, updatedAt: UPDATED_AT },
    form: { id: "f1", name: "Bids", rankedChoiceBlocks: BLOCKS, page: null, cycleBindings: [] },
    slot: "project-bids",
    staffingCycleId: "c27w",
    educationOfferingId: null,
    educationSessionId: null,
    partnerApplication: null,
    educationApplication: null,
    partnerSurveyFor: null,
    ...over,
  };
}

const reordered = { p1: "evergreen", p1a: "Evergreen why", p2: "simplewaiver", p2a: "SW why", p3: "itc", p3a: "ITC why" };
const save = (over: Partial<Parameters<typeof saveResponseEdit>[0]> = {}) =>
  saveResponseEdit({ submissionId: "s1", userId: "core", changes: reordered, baseUpdatedAt: UPDATED_AT.toISOString(), ...over });

beforeEach(() => {
  vi.clearAllMocks();
  db.formSubmission.findUnique.mockResolvedValue(submission());
  db.staffingCycleFormBinding.findUnique.mockResolvedValue({ columnMapping: MAPPING });
  db.staffingCycle.findUnique.mockResolvedValue({ id: "c27w", termId: "t27w", maxPreferencesPerMember: 3 });
  vi.mocked(canManageStaffing).mockResolvedValue(true);
  vi.mocked(canBuildForm).mockResolvedValue(true);
  vi.mocked(validateAnswers).mockResolvedValue(null);
  vi.mocked(validateBids).mockImplementation(async (_u, _c, bids) => ({
    ok: true,
    bids: bids.map((b, i) => ({ projectId: b.projectId, domainId: "dev", level: "P2", preferenceRank: i + 1, notes: null })),
  }));
  tx.formSubmission.updateMany.mockResolvedValue({ count: 1 });
  db.project.findMany.mockResolvedValue([]);
  db.domain.findMany.mockResolvedValue([]);
});

describe("saveResponseEdit", () => {
  it("updates the same response in place, keeping every unrelated answer as stored", async () => {
    expect(await save()).toMatchObject({ ok: true });
    const call = tx.formSubmission.updateMany.mock.calls[0][0];
    expect(call.where).toEqual({ id: "s1", updatedAt: UPDATED_AT });
    expect(call.data.answers).toEqual({ ...STORED, ...reordered });
    expect(call.data.answers.other).toBe(STORED.other);
    expect(call.data.editedById).toBe("core");
    expect(call.data).not.toHaveProperty("userId");
    expect(call.data).not.toHaveProperty("createdAt");
  });

  it("keeps the previous answers as a revision and records the edit", async () => {
    await save();
    expect(tx.formSubmissionRevision.create).toHaveBeenCalledWith({
      data: { submissionId: "s1", editedById: "core", answers: STORED },
    });
    expect(emitResponseEdited).toHaveBeenCalledWith(tx, expect.objectContaining({ formId: "f1", actorId: "core", submissionId: "s1" }));
  });

  it("rebuilds the member's ranked bids from the new order in the same transaction", async () => {
    await save();
    expect(replaceBidSet).toHaveBeenCalledWith(tx, "bruno", "c27w", [
      expect.objectContaining({ projectId: "evergreen", preferenceRank: 1 }),
      expect.objectContaining({ projectId: "simplewaiver", preferenceRank: 2 }),
      expect.objectContaining({ projectId: "itc", preferenceRank: 3 }),
    ]);
  });

  it("leaves bids alone while the board's columns aren't set up", async () => {
    db.staffingCycleFormBinding.findUnique.mockResolvedValue({ columnMapping: null });
    expect(await save()).toMatchObject({ ok: true });
    expect(replaceBidSet).not.toHaveBeenCalled();
  });

  it("accepts a project the response already had when it moves rank, even if it's no longer offered", async () => {
    await save();
    const acceptedStored = vi.mocked(validateAnswers).mock.calls[0][3]!;
    expect(acceptedStored).toMatchObject({ p1: "evergreen", p2: "simplewaiver", p3: "itc" });
  });

  it("checks a newly chosen project against what's offered now", async () => {
    await save({ changes: { p1: "brand-new" } });
    expect(vi.mocked(validateAnswers).mock.calls[0][3]!.p1).toBe("itc");
  });

  it("returns validation errors without writing", async () => {
    vi.mocked(validateAnswers).mockResolvedValue({ error: '"p1": that choice is no longer available.', status: 400 });
    expect(await save({ changes: { p1: "brand-new" } })).toEqual({ error: '"p1": that choice is no longer available.', status: 400 });
    expect(tx.formSubmission.updateMany).not.toHaveBeenCalled();
  });

  it("refuses a stale edit before validating, and a race lost at write time", async () => {
    expect(await save({ baseUpdatedAt: "2026-12-06T00:00:00.000Z" })).toEqual({ error: RESPONSE_EDIT_CONFLICT, status: 409 });
    expect(validateAnswers).not.toHaveBeenCalled();

    tx.formSubmission.updateMany.mockResolvedValue({ count: 0 });
    expect(await save()).toEqual({ error: RESPONSE_EDIT_CONFLICT, status: 409 });
    expect(tx.formSubmissionRevision.create).not.toHaveBeenCalled();
    expect(replaceBidSet).not.toHaveBeenCalled();
  });

  it("ignores keys that aren't answerable questions on the response's own version", async () => {
    await save({ changes: { p1a: "New why", notOnThisVersion: "x" } });
    expect(tx.formSubmission.updateMany.mock.calls[0][0].data.answers).not.toHaveProperty("notOnThisVersion");
  });

  it("lets only staffing managers edit a staffing response", async () => {
    vi.mocked(canManageStaffing).mockResolvedValue(false);
    expect(await save()).toEqual({ error: "You can't edit this response.", status: 403 });
    expect(tx.formSubmission.updateMany).not.toHaveBeenCalled();
  });

  it("lets only form editors edit an ordinary response, without touching staffing", async () => {
    db.formSubmission.findUnique.mockResolvedValue(submission({ slot: null, staffingCycleId: null }));
    vi.mocked(canBuildForm).mockResolvedValue(false);
    expect(await save()).toMatchObject({ status: 403 });

    vi.mocked(canBuildForm).mockResolvedValue(true);
    expect(await save()).toMatchObject({ ok: true });
    expect(canManageStaffing).not.toHaveBeenCalled();
    expect(replaceBidSet).not.toHaveBeenCalled();
  });

  it("keeps responses tied to an application or education record read-only", async () => {
    db.formSubmission.findUnique.mockResolvedValue(submission({ partnerApplication: { id: "pa" } }));
    expect(await save()).toMatchObject({ status: 409 });
    db.formSubmission.findUnique.mockResolvedValue(submission({ educationOfferingId: "o1" }));
    expect(await save()).toMatchObject({ status: 409 });
    expect(tx.formSubmission.updateMany).not.toHaveBeenCalled();
  });

  it("does nothing when nothing changed", async () => {
    expect(await save({ changes: {} })).toEqual({ ok: true, updatedAt: UPDATED_AT.toISOString() });
    expect(tx.formSubmission.updateMany).not.toHaveBeenCalled();
  });
});

describe("loadResponseEditor", () => {
  it("serves the response's own version with its ranked blocks and saved answers", async () => {
    vi.mocked(buildPublicForm).mockResolvedValue({ questions: QUESTIONS } as never);
    const data = await loadResponseEditor({ submissionId: "s1", userId: "core" });
    expect(buildPublicForm).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ id: "v4" }), "bruno");
    expect(data).toMatchObject({
      respondent: "Bruno Rodriguez Trejo",
      versionNumber: 4,
      baseUpdatedAt: UPDATED_AT.toISOString(),
      blocks: BLOCKS.blocks,
      answers: { p1: "itc", other: '["Hiring"]' },
    });
  });

  it("keeps a stored project selectable when it's no longer offered", async () => {
    vi.mocked(buildPublicForm).mockResolvedValue({
      questions: QUESTIONS.map((q) =>
        q.type === "reference" ? { ...q, data: { ...q.data, referenceOptions: [{ value: "evergreen", label: "Evergreen" }] } } : q,
      ),
    } as never);
    db.project.findMany.mockResolvedValue([{ id: "itc", name: "ITC Faculty-student engagement tool" }]);
    db.domain.findMany.mockResolvedValue([]);
    const data = await loadResponseEditor({ submissionId: "s1", userId: "core" });
    if ("error" in data) throw new Error(data.error);
    const p1 = data.form.questions.find((q) => q.key === "p1")!;
    expect(p1.data.referenceOptions).toContainEqual({ value: "itc", label: "ITC Faculty-student engagement tool (no longer offered)" });
  });

  it("has no ranked blocks for a version missing one of their questions", async () => {
    db.formSubmission.findUnique.mockResolvedValue(
      submission({ formVersion: { id: "v1", versionNumber: 1, questions: QUESTIONS.filter((q) => q.key !== "p3a"), intro: null, updatedAt: UPDATED_AT } }),
    );
    vi.mocked(buildPublicForm).mockResolvedValue({ questions: [] } as never);
    expect(await loadResponseEditor({ submissionId: "s1", userId: "core" })).toMatchObject({ blocks: null });
  });
});
