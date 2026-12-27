import { describe, expect, it, vi } from "vitest";

vi.mock("~/lib/roles", async (importOriginal) => ({
  ...(await importOriginal<typeof import("~/lib/roles")>()),
  canManageStaffing: vi.fn(async (userId: string) => userId === managerId),
}));
vi.mock("~/lib/photo", () => ({ resolvePhotoUrl: vi.fn(async () => null) }));

import { prisma } from "~/lib/db.server";
import { createForm } from "~/forms/lib/form-page.server";
import { makeUser } from "../../../../integration/factories-misc";
import { loadResponseEditor, RESPONSE_EDIT_CONFLICT, saveResponseEdit } from "../response-edit.server";
import type { Question } from "~/types";

let managerId = "";

const ref = (key: string, termId: string, excluded: string[] = []): Question => ({
  key,
  type: "reference",
  required: true,
  data: {
    label: key,
    referenceSource: "projects:active-in-term",
    referenceTermId: termId,
    ...(excluded.length ? { referenceExcludedProjectIds: excluded } : {}),
  },
});
const why = (key: string): Question => ({ key, type: "textarea", required: true, data: { label: "Why?" } });

async function fixture() {
  const manager = await makeUser({ firstName: "Core" });
  managerId = manager.id;
  const bruno = await makeUser({ firstName: "Bruno" });
  const term = await prisma.term.create({
    data: { code: "27W", year: 2027, season: "W", sortKey: 20271, startDate: new Date("2027-01-04"), endDate: new Date("2027-03-12") },
  });
  const cycle = await prisma.staffingCycle.create({ data: { termId: term.id, name: "27W Staffing" } });
  const domain = await prisma.domain.create({ data: { name: "Dev", code: "dev", displayName: "Development" } });
  await prisma.domainEligibility.create({ data: { userId: bruno.id, domainId: domain.id, level: "P2" } });
  const project = async (name: string) => {
    const p = await prisma.project.create({ data: { name } });
    await prisma.projectTerm.create({ data: { projectId: p.id, termId: term.id } });
    await prisma.projectDomain.create({ data: { projectId: p.id, domainId: domain.id } });
    return p;
  };
  const [itc, evergreen, simplewaiver] = [await project("ITC tool"), await project("Evergreen"), await project("SimpleWaiver")];

  const form = await createForm({ name: "Project Bids 27W", createdById: manager.id });
  const v1Questions = [
    { key: "learn", type: "text", required: true, data: { label: "Learn" } } as Question,
    ref("p1", term.id), why("p1a"), ref("p2", term.id), why("p2a"), ref("p3", term.id), why("p3a"),
  ];
  const v1 = await prisma.formVersion.create({ data: { formId: form.id, versionNumber: 1, questions: v1Questions as object, createdById: manager.id } });
  // A later version leaves ITC out of new bids; Bruno's response stays on v1.
  await prisma.formVersion.create({
    data: {
      formId: form.id,
      versionNumber: 2,
      questions: v1Questions.map((q) => (q.type === "reference" ? ref(q.key, term.id, [itc.id]) : q)) as object,
      createdById: manager.id,
    },
  });
  await prisma.form.update({
    where: { id: form.id },
    data: {
      rankedChoiceBlocks: {
        version: 1,
        blocks: [
          { choiceKey: "p1", followUpKeys: ["p1a"] },
          { choiceKey: "p2", followUpKeys: ["p2a"] },
          { choiceKey: "p3", followUpKeys: ["p3a"] },
        ],
      },
    },
  });
  await prisma.staffingCycleFormBinding.create({
    data: {
      staffingCycleId: cycle.id,
      slot: "project-bids",
      formId: form.id,
      formVersionId: v1.id,
      updatedById: manager.id,
      columnMapping: {
        version: 1,
        entries: [
          { role: "project", label: "Project 1", source: "question", questionKey: "p1", order: 0 },
          { role: "project", label: "Project 2", source: "question", questionKey: "p2", order: 1 },
          { role: "project", label: "Project 3", source: "question", questionKey: "p3", order: 2 },
          { role: "hiredRoles", label: "Hired roles", source: "builtin", builtin: "hiredRoles", order: 3 },
          { role: "submitter", label: "Submitted by", source: "builtin", builtin: "submitter", order: 4, hidden: true },
        ],
      },
    },
  });
  const answers = {
    learn: "Product",
    p1: itc.id, p1a: "ITC why",
    p2: evergreen.id, p2a: "Evergreen why",
    p3: simplewaiver.id, p3a: "SimpleWaiver why",
  };
  const submission = await prisma.formSubmission.create({
    data: { formId: form.id, formVersionId: v1.id, userId: bruno.id, staffingCycleId: cycle.id, slot: "project-bids", answers },
  });
  await prisma.staffingPreference.createMany({
    data: [itc, evergreen, simplewaiver].map((p, i) => ({
      userId: bruno.id, staffingCycleId: cycle.id, projectId: p.id, domainId: domain.id, level: "P2", preferenceRank: i + 1,
    })),
  });
  const assignment = await prisma.staffingAssignment.create({
    data: { userId: bruno.id, staffingCycleId: cycle.id, projectId: evergreen.id, termId: term.id, domainId: domain.id, level: "P2" },
  });
  return { manager, bruno, cycle, form, v1, submission, answers, assignment, itc, evergreen, simplewaiver };
}

describe("editing a project-bids response in place", () => {
  it("reorders whole project blocks, keeps a revision, and rebuilds the ranked bids", async () => {
    const f = await fixture();
    const editor = await loadResponseEditor({ submissionId: f.submission.id, userId: f.manager.id });
    if ("error" in editor) throw new Error(editor.error);
    expect(editor.versionNumber).toBe(1);

    const result = await saveResponseEdit({
      submissionId: f.submission.id,
      userId: f.manager.id,
      baseUpdatedAt: editor.baseUpdatedAt,
      changes: {
        p1: f.evergreen.id, p1a: "Evergreen why",
        p2: f.simplewaiver.id, p2a: "SimpleWaiver why",
        p3: f.itc.id, p3a: "ITC why",
      },
    });
    expect(result).toMatchObject({ ok: true });

    const saved = await prisma.formSubmission.findUniqueOrThrow({ where: { id: f.submission.id } });
    expect(saved.answers).toEqual({
      learn: "Product",
      p1: f.evergreen.id, p1a: "Evergreen why",
      p2: f.simplewaiver.id, p2a: "SimpleWaiver why",
      p3: f.itc.id, p3a: "ITC why",
    });
    expect(saved).toMatchObject({ userId: f.bruno.id, formVersionId: f.v1.id, editedById: f.manager.id, createdAt: f.submission.createdAt });
    expect(await prisma.formSubmission.count({ where: { formId: f.form.id } })).toBe(1);

    const revisions = await prisma.formSubmissionRevision.findMany({ where: { submissionId: f.submission.id } });
    expect(revisions).toEqual([expect.objectContaining({ editedById: f.manager.id, answers: f.answers })]);

    const bids = await prisma.staffingPreference.findMany({ where: { userId: f.bruno.id }, orderBy: { preferenceRank: "asc" } });
    expect(bids.map((b) => [b.projectId, b.preferenceRank])).toEqual([
      [f.evergreen.id, 1],
      [f.simplewaiver.id, 2],
      [f.itc.id, 3],
    ]);
    expect(await prisma.staffingAssignment.findUniqueOrThrow({ where: { id: f.assignment.id } })).toEqual(f.assignment);
    expect(await prisma.auditLog.count({ where: { action: "form.response.edit", targetId: f.form.id } })).toBe(1);
  });

  it("refuses a save based on an older copy, writing nothing", async () => {
    const f = await fixture();
    const first = await saveResponseEdit({
      submissionId: f.submission.id, userId: f.manager.id, baseUpdatedAt: f.submission.updatedAt.toISOString(), changes: { learn: "Design" },
    });
    expect(first).toMatchObject({ ok: true });

    const second = await saveResponseEdit({
      submissionId: f.submission.id, userId: f.manager.id, baseUpdatedAt: f.submission.updatedAt.toISOString(), changes: { learn: "Data" },
    });
    expect(second).toEqual({ error: RESPONSE_EDIT_CONFLICT, status: 409 });
    const saved = await prisma.formSubmission.findUniqueOrThrow({ where: { id: f.submission.id } });
    expect((saved.answers as Record<string, string>).learn).toBe("Design");
    expect(await prisma.formSubmissionRevision.count({ where: { submissionId: f.submission.id } })).toBe(1);
  });

  it("refuses someone who can't manage staffing", async () => {
    const f = await fixture();
    const outsider = await makeUser();
    expect(
      await saveResponseEdit({
        submissionId: f.submission.id, userId: outsider.id, baseUpdatedAt: f.submission.updatedAt.toISOString(), changes: { learn: "x" },
      }),
    ).toEqual({ error: "You can't edit this response.", status: 403 });
    expect(await prisma.formSubmission.findUniqueOrThrow({ where: { id: f.submission.id } })).toMatchObject({ answers: f.answers, editedAt: null });
  });
});
