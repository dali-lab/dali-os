import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("../notifications.server", () => ({
  notifyNewAssignment: vi.fn(),
  notifyGraded: vi.fn(),
}));

import { prisma } from "~/lib/db.server";
import { emit } from "~/lib/events/emit.server";
import { notifyNewAssignment, notifyGraded } from "../notifications.server";
import {
  submissionDocRoom,
  offeringIdForAssignment,
  listAssignments,
  createAssignment,
  updateAssignment,
  deleteAssignment,
  getAssignmentForStudent,
  submitAssignment,
  ensureDocSubmissionRow,
  gradeSubmission,
  listSubmissions,
} from "../assignments.server";

type M = Record<string, Record<string, ReturnType<typeof vi.fn>>>;
const db = prisma as unknown as M;
db.educationSubmission.count = vi.fn();

beforeEach(() => {
  vi.resetAllMocks();
  (prisma as unknown as { $transaction: unknown }).$transaction = vi.fn((fn: (tx: unknown) => unknown) => fn(prisma));
  db.educationSubmission.upsert.mockResolvedValue({ id: "sub-1" });
  vi.mocked(notifyNewAssignment).mockResolvedValue(undefined as never);
  vi.mocked(notifyGraded).mockResolvedValue(undefined as never);
});

const owns = (offeringId = "off-1") =>
  db.educationAssignment.findUnique.mockResolvedValueOnce({ offeringId, session: null });

describe("offeringIdForAssignment", () => {
  it("resolves direct, session-scoped, and missing assignments", async () => {
    db.educationAssignment.findUnique
      .mockResolvedValueOnce({ offeringId: "o1", session: null })
      .mockResolvedValueOnce({ offeringId: null, session: { offeringId: "o2" } })
      .mockResolvedValueOnce(null);
    expect(await offeringIdForAssignment("a")).toBe("o1");
    expect(await offeringIdForAssignment("b")).toBe("o2");
    expect(await offeringIdForAssignment("c")).toBeNull();
  });
});

describe("submissionDocRoom", () => {
  it("names the submission's content room", () => {
    expect(submissionDocRoom("sub-1")).toBe("edusubmission:sub-1:content");
  });
});

describe("listAssignments", () => {
  it("includes offering-wide and session-scoped assignments, due-date ordered, with the session sequence", async () => {
    db.educationSession.findMany.mockResolvedValue([{ id: "s1", sequence: 3 }]);
    db.educationAssignment.findMany.mockResolvedValue([
      { id: "a1", sessionId: "s1" },
      { id: "a2", sessionId: null },
      { id: "a3", sessionId: "gone" },
    ]);
    const out = await listAssignments("off-1");
    const arg = db.educationAssignment.findMany.mock.calls[0][0];
    expect(arg.where).toEqual({ OR: [{ offeringId: "off-1" }, { sessionId: { in: ["s1"] } }] });
    expect(arg.orderBy).toEqual({ dueAt: "asc" });
    expect(out.map((a) => a.sessionSequence)).toEqual([3, null, null]);
  });
});

describe("createAssignment", () => {
  const base = {
    offeringId: "off-1",
    title: "  Essay ",
    dueAt: null,
    submissionType: "Text" as const,
    actorId: "ins-1",
  };

  it("rejects a blank title", async () => {
    expect(await createAssignment({ ...base, title: "  " })).toEqual({ error: "Title is required", status: 400 });
    expect(db.educationAssignment.create).not.toHaveBeenCalled();
  });

  it("rejects a session from a different offering or a missing session", async () => {
    db.educationSession.findUnique.mockResolvedValueOnce({ offeringId: "off-2" });
    expect(await createAssignment({ ...base, sessionId: "s" })).toEqual({ error: "Session not found", status: 404 });
    db.educationSession.findUnique.mockResolvedValueOnce(null);
    expect(await createAssignment({ ...base, sessionId: "s" })).toMatchObject({ status: 404 });
    expect(db.educationAssignment.create).not.toHaveBeenCalled();
  });

  it("creates an offering-wide assignment, reserves the instructions room, notifies and audits", async () => {
    const due = new Date("2030-01-01");
    db.educationAssignment.create.mockResolvedValue({ id: "a1" });
    expect(await createAssignment({ ...base, dueAt: due, points: 5 })).toEqual({ ok: true, id: "a1" });
    expect(db.educationAssignment.create.mock.calls[0][0].data).toEqual({
      offeringId: "off-1",
      sessionId: null,
      title: "Essay",
      dueAt: due,
      submissionType: "Text",
      points: 5,
    });
    expect(db.educationAssignment.update).toHaveBeenCalledWith({
      where: { id: "a1" },
      data: { instructionsDocId: "eduassignment:a1:instructions" },
    });
    expect(notifyNewAssignment).toHaveBeenCalledWith({
      offeringId: "off-1",
      assignmentId: "a1",
      assignmentTitle: "Essay",
      dueAt: due,
    });
    expect(emit).toHaveBeenCalledExactlyOnceWith(prisma, {
      type: "education.assignment.created",
      entityId: "a1",
      actor: { kind: "member", userId: "ins-1" },
      data: { offeringId: "off-1", sessionId: null },
      request: undefined,
    });
  });

  it("emits nothing and notifies nobody when the insert throws", async () => {
    db.educationAssignment.create.mockRejectedValueOnce(new Error("db"));
    await expect(createAssignment(base)).rejects.toThrow("db");
    expect(emit).not.toHaveBeenCalled();
    expect(notifyNewAssignment).not.toHaveBeenCalled();
  });

  it("uses a passed tx instead of opening a transaction", async () => {
    const tx = { educationAssignment: { create: vi.fn().mockResolvedValue({ id: "t1" }), update: vi.fn() } };
    await createAssignment(base, tx as never);
    expect((prisma as unknown as { $transaction: ReturnType<typeof vi.fn> }).$transaction).not.toHaveBeenCalled();
    expect(tx.educationAssignment.update).toHaveBeenCalled();
    expect(emit).toHaveBeenCalledWith(tx, expect.objectContaining({ entityId: "t1" }));
  });

  it("leaves offeringId null for a session-scoped assignment", async () => {
    db.educationSession.findUnique.mockResolvedValue({ offeringId: "off-1" });
    db.educationAssignment.create.mockResolvedValue({ id: "a1" });
    await createAssignment({ ...base, sessionId: "s1" });
    expect(db.educationAssignment.create.mock.calls[0][0].data).toMatchObject({
      offeringId: null,
      sessionId: "s1",
      points: null,
    });
  });

  it("still succeeds when the notification fan-out fails", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    db.educationAssignment.create.mockResolvedValue({ id: "a1" });
    vi.mocked(notifyNewAssignment).mockRejectedValue(new Error("boom"));
    expect(await createAssignment(base)).toEqual({ ok: true, id: "a1" });
    expect(emit).toHaveBeenCalled();
    spy.mockRestore();
  });
});

describe("updateAssignment", () => {
  const args = {
    assignmentId: "a1",
    offeringId: "off-1",
    title: " New ",
    dueAt: null,
    submissionType: "Link" as const,
    actorId: "ins-1",
  };

  it("404s when the assignment belongs to another offering", async () => {
    owns("off-2");
    expect(await updateAssignment(args)).toEqual({ error: "Assignment not found", status: 404 });
    expect(db.educationAssignment.update).not.toHaveBeenCalled();
  });

  it("rejects a blank title", async () => {
    owns();
    expect(await updateAssignment({ ...args, title: " " })).toMatchObject({ status: 400 });
  });

  it("writes trimmed fields and clears points when omitted", async () => {
    owns();
    expect(await updateAssignment(args)).toEqual({ ok: true, id: "a1" });
    expect(db.educationAssignment.update).toHaveBeenCalledWith({
      where: { id: "a1" },
      data: { title: "New", dueAt: null, submissionType: "Link", points: null },
    });
    expect(emit).toHaveBeenCalledExactlyOnceWith(prisma, {
      type: "education.assignment.updated",
      entityId: "a1",
      actor: { kind: "member", userId: "ins-1" },
      data: { offeringId: "off-1" },
      request: undefined,
    });
  });

  it("emits nothing when the update throws", async () => {
    owns();
    db.educationAssignment.update.mockRejectedValueOnce(new Error("db"));
    await expect(updateAssignment(args)).rejects.toThrow("db");
    expect(emit).not.toHaveBeenCalled();
  });
});

describe("deleteAssignment", () => {
  const args = { assignmentId: "a1", offeringId: "off-1", actorId: "ins-1" };

  it("404s for another offering's assignment", async () => {
    owns("off-2");
    expect(await deleteAssignment(args)).toMatchObject({ status: 404 });
    expect(db.educationAssignment.delete).not.toHaveBeenCalled();
  });

  it("refuses once any student has submitted", async () => {
    owns();
    db.educationSubmission.count.mockResolvedValue(1);
    expect(await deleteAssignment(args)).toEqual({ status: 400, error: "Students have already submitted work, so this assignment can't be deleted." });
    expect(db.educationSubmission.count).toHaveBeenCalledWith({ where: { assignmentId: "a1" } });
    expect(db.educationAssignment.delete).not.toHaveBeenCalled();
  });

  it("deletes an assignment with no submissions and audits it", async () => {
    owns();
    db.educationSubmission.count.mockResolvedValue(0);
    expect(await deleteAssignment(args)).toEqual({ ok: true });
    expect(db.educationAssignment.delete).toHaveBeenCalledWith({ where: { id: "a1" } });
    expect(emit).toHaveBeenCalledExactlyOnceWith(prisma, {
      type: "education.assignment.deleted",
      entityId: "a1",
      actor: { kind: "member", userId: "ins-1" },
      data: { offeringId: "off-1" },
      request: undefined,
    });
  });

  it("emits nothing when the delete throws", async () => {
    owns();
    db.educationSubmission.count.mockResolvedValue(0);
    db.educationAssignment.delete.mockRejectedValueOnce(new Error("db"));
    await expect(deleteAssignment(args)).rejects.toThrow("db");
    expect(emit).not.toHaveBeenCalled();
  });
});

describe("getAssignmentForStudent", () => {
  const args = { assignmentId: "a1", offeringId: "off-1", studentId: "st-1" };

  it("returns null for another offering's assignment without loading it", async () => {
    owns("off-2");
    expect(await getAssignmentForStudent(args)).toBeNull();
    expect(db.educationSubmission.findUnique).not.toHaveBeenCalled();
  });

  it("returns the assignment with only this student's submission", async () => {
    owns();
    db.educationAssignment.findUnique.mockResolvedValueOnce({ id: "a1", title: "HW" });
    db.educationSubmission.findUnique.mockResolvedValue({ id: "sub" });
    expect(await getAssignmentForStudent(args)).toEqual({ assignment: { id: "a1", title: "HW" }, submission: { id: "sub", needsRegrade: false } });
    expect(db.educationSubmission.findUnique.mock.calls[0][0].where).toEqual({
      assignmentId_studentId: { assignmentId: "a1", studentId: "st-1" },
    });
  });

  it("flags a submission turned in again after it was graded, keeping the grade", async () => {
    owns();
    db.educationAssignment.findUnique.mockResolvedValueOnce({ id: "a1" });
    db.educationSubmission.findUnique.mockResolvedValue({
      id: "sub",
      grade: "A",
      gradedAt: new Date("2026-10-01T12:00:00Z"),
      submittedAt: new Date("2026-10-02T12:00:00Z"),
    });
    expect((await getAssignmentForStudent(args))!.submission).toMatchObject({ grade: "A", needsRegrade: true });
  });

  it("returns a null submission before the student has started", async () => {
    owns();
    db.educationAssignment.findUnique.mockResolvedValueOnce({ id: "a1" });
    db.educationSubmission.findUnique.mockResolvedValue(null);
    expect((await getAssignmentForStudent(args))!.submission).toBeNull();
  });
});

describe("submitAssignment", () => {
  const base = {
    assignmentId: "a1",
    offeringId: "off-1",
    studentId: "st-1",
    applicationId: "app-1",
    textContent: "",
    files: [] as { key: string; name: string }[],
  };
  const setup = (a: { dueAt?: Date | null; submissionType: string } | null) => {
    owns();
    db.educationAssignment.findUnique.mockResolvedValueOnce(a);
  };

  it("404s for another offering's assignment", async () => {
    owns("off-2");
    expect(await submitAssignment(base)).toEqual({ error: "Assignment not found", status: 404 });
  });

  it("404s when the assignment row has vanished", async () => {
    setup(null);
    expect(await submitAssignment(base)).toMatchObject({ status: 404 });
  });

  it("rejects submissions after the due date and writes nothing", async () => {
    setup({ dueAt: new Date(Date.now() - 1000), submissionType: "Text" });
    expect(await submitAssignment({ ...base, textContent: "hi" })).toEqual({
      error: "This assignment is past due",
      status: 400,
    });
    expect(db.educationSubmission.upsert).not.toHaveBeenCalled();
  });

  it("keeps the grade on a resubmission so it reads as needing a regrade", async () => {
    setup({ dueAt: null, submissionType: "Text" });
    await submitAssignment({ ...base, textContent: "second try" });
    const update = db.educationSubmission.upsert.mock.calls[0][0].update;
    expect(update).not.toHaveProperty("grade");
    expect(update).not.toHaveProperty("gradedAt");
    expect(update).not.toHaveProperty("score");
    expect(update.submittedAt).toBeInstanceOf(Date);
  });

  it("accepts a submission before the due date and with no due date", async () => {
    setup({ dueAt: new Date(Date.now() + 100000), submissionType: "Text" });
    expect(await submitAssignment({ ...base, textContent: "hi" })).toEqual({ ok: true });
    setup({ dueAt: null, submissionType: "Text" });
    expect(await submitAssignment({ ...base, textContent: "hi" })).toEqual({ ok: true });
  });

  it.each([
    ["Text", {}, "A text answer is required"],
    ["Text", { textContent: "   " }, "A text answer is required"],
    ["File", {}, "A file is required"],
    ["Mixed", {}, "Add a text answer or a file"],
    ["Link", {}, "A deliverable link is required"],
    ["Link", { link: "ftp://x.edu" }, "The link must be a valid http(s) URL"],
    ["Link", { link: "javascript:alert(1)" }, "The link must be a valid http(s) URL"],
    ["Link", { link: "https://" }, "The link must be a valid http(s) URL"],
    ["Bogus", {}, "Unknown submission type"],
  ])("%s submission %j is rejected: %s", async (type, extra, error) => {
    setup({ dueAt: null, submissionType: type });
    expect(await submitAssignment({ ...base, ...extra })).toEqual({ error, status: 400 });
    expect(db.educationSubmission.upsert).not.toHaveBeenCalled();
  });

  const lastUpsert = () => db.educationSubmission.upsert.mock.calls.at(-1)![0];

  it("Text: stores trimmed text and clears files and link on both create and update", async () => {
    setup({ submissionType: "Text" });
    await submitAssignment({ ...base, textContent: "  answer  " });
    const call = lastUpsert();
    expect(call.where).toEqual({ assignmentId_studentId: { assignmentId: "a1", studentId: "st-1" } });
    expect(call.create).toMatchObject({
      assignmentId: "a1",
      studentId: "st-1",
      educationApplicationId: "app-1",
      textContent: "answer",
      files: [],
      link: null,
      contentDocId: null,
    });
    expect(call.create.submittedAt).toBeInstanceOf(Date);
    expect(call.update).toMatchObject({ textContent: "answer", files: [], link: null });
    expect(call.update.submittedAt).toBeInstanceOf(Date);
    expect(call.update).not.toHaveProperty("contentDocId");
    expect(emit).toHaveBeenCalledExactlyOnceWith(prisma, {
      type: "education.submission.submitted",
      entityId: "sub-1",
      actor: { kind: "member", userId: "st-1" },
      data: { offeringId: "off-1", assignmentId: "a1" },
      request: undefined,
    });
  });

  it("File: stores the files with no text", async () => {
    const files = [{ key: "uploads/education/submissions/a1/0b0e8a52-3c1e-4d0c-9d6e-0d3c2f6f7a11-u_st-002d1_a.pdf", name: "a.pdf" }];
    setup({ submissionType: "File" });
    await submitAssignment({ ...base, files });
    expect(lastUpsert().create).toMatchObject({ textContent: null, files, link: null });
  });

  it("Mixed: accepts text alone, or files alone with null text", async () => {
    setup({ submissionType: "Mixed" });
    await submitAssignment({ ...base, textContent: "note" });
    expect(lastUpsert().update).toMatchObject({ textContent: "note", files: [] });
    const files = [{ key: "uploads/education/submissions/a1/0b0e8a52-3c1e-4d0c-9d6e-0d3c2f6f7a11-u_st-002d1_n.pdf", name: "n" }];
    setup({ submissionType: "Mixed" });
    await submitAssignment({ ...base, files });
    expect(lastUpsert().update).toMatchObject({ textContent: null, files });
  });

  it("takes only files uploaded by the student for this assignment, or already on the submission", async () => {
    const mine = "uploads/education/submissions/a1/0b0e8a52-3c1e-4d0c-9d6e-0d3c2f6f7a11-u_st-002d1_essay.pdf";
    const kept = "uploads/education/submissions/a1/old-essay.pdf";
    for (const key of [
      "uploads/education/submissions/a1/0b0e8a52-3c1e-4d0c-9d6e-0d3c2f6f7a11-u_st-002d2_essay.pdf",
      "uploads/education/submissions/a2/0b0e8a52-3c1e-4d0c-9d6e-0d3c2f6f7a11-u_st-002d1_essay.pdf",
      "uploads/education/submissions/a1/0b0e8a52-3c1e-4d0c-9d6e-0d3c2f6f7a11-essay.pdf",
      "uploads/resumes/st-2/cv.pdf",
      "uploads/drive-files/0b0e8a52-3c1e-4d0c-9d6e-0d3c2f6f7a11-u_st-002d1_notes.pdf",
    ]) {
      setup({ submissionType: "File" });
      db.educationSubmission.findUnique.mockResolvedValueOnce({ files: [{ key: kept, name: "old" }] });
      expect(await submitAssignment({ ...base, files: [{ key, name: "n" }] })).toEqual({
        error: "A file didn't upload. Add it again.",
        status: 400,
      });
    }
    expect(db.educationSubmission.upsert).not.toHaveBeenCalled();

    setup({ submissionType: "File" });
    db.educationSubmission.findUnique.mockResolvedValueOnce({ files: [{ key: kept, name: "old" }] });
    const files = [{ key: mine, name: "essay.pdf" }, { key: kept, name: "old" }];
    expect(await submitAssignment({ ...base, files })).toEqual({ ok: true });
    expect(lastUpsert().create).toMatchObject({ files });
  });

  it("Link: stores the trimmed link", async () => {
    setup({ submissionType: "Link" });
    await submitAssignment({ ...base, link: "  https://example.edu/x  " });
    expect(lastUpsert().create).toMatchObject({ link: "https://example.edu/x", textContent: null, files: [] });
  });

  it("Complete: resubmitting only refreshes submittedAt and leaves prior content alone", async () => {
    setup({ submissionType: "Complete" });
    await submitAssignment(base);
    const { update, create } = lastUpsert();
    expect(Object.keys(update)).toEqual(["submittedAt"]);
    expect(create).toMatchObject({ textContent: null, files: [], link: null, contentDocId: null });
  });

  it("Doc: binds the submission's content room and keeps other fields untouched on update", async () => {
    setup({ submissionType: "Doc" });
    db.educationSubmission.upsert.mockResolvedValue({ id: "sub-1", contentDocId: null });
    await submitAssignment(base);
    const { update } = lastUpsert();
    expect(update).not.toHaveProperty("textContent");
    expect(update).not.toHaveProperty("files");
    expect(db.educationSubmission.update).toHaveBeenCalledWith({
      where: { id: "sub-1" },
      data: { contentDocId: "edusubmission:sub-1:content" },
    });
  });

  it("Doc: leaves a correctly bound room alone", async () => {
    setup({ submissionType: "Doc" });
    db.educationSubmission.upsert.mockResolvedValue({ id: "sub-1", contentDocId: "edusubmission:sub-1:content" });
    await submitAssignment(base);
    expect(db.educationSubmission.update).not.toHaveBeenCalled();
  });
});

describe("ensureDocSubmissionRow", () => {
  const args = { assignmentId: "a1", studentId: "st-1", applicationId: "app-1" };

  it("creates an unsubmitted row and binds it to its content room", async () => {
    db.educationSubmission.upsert.mockResolvedValue({ id: "sub-1", contentDocId: null });
    await ensureDocSubmissionRow(args);
    const call = db.educationSubmission.upsert.mock.calls[0][0];
    expect(call.create).toEqual({
      assignmentId: "a1",
      studentId: "st-1",
      educationApplicationId: "app-1",
      files: [],
      submittedAt: null,
    });
    expect(call.update).toEqual({});
    expect(db.educationSubmission.update).toHaveBeenCalledWith({
      where: { id: "sub-1" },
      data: { contentDocId: "edusubmission:sub-1:content" },
    });
  });

  it("rebinds a row still pointing at the old four-part room", async () => {
    db.educationSubmission.upsert.mockResolvedValue({ id: "sub-1", contentDocId: "edusubmission:a1:st-1:body" });
    await ensureDocSubmissionRow(args);
    expect(db.educationSubmission.update).toHaveBeenCalledWith({
      where: { id: "sub-1" },
      data: { contentDocId: "edusubmission:sub-1:content" },
    });
  });

  it("does nothing more when the room is already bound", async () => {
    db.educationSubmission.upsert.mockResolvedValue({ id: "sub-1", contentDocId: "edusubmission:sub-1:content" });
    await ensureDocSubmissionRow(args);
    expect(db.educationSubmission.update).not.toHaveBeenCalled();
  });
});

describe("gradeSubmission", () => {
  const args = { submissionId: "sub-1", offeringId: "off-1", grade: " A- ", score: 9, actorId: "ins-1" };
  const found = (points: number | null) =>
    db.educationSubmission.findUnique.mockResolvedValue({
      assignmentId: "a1",
      studentId: "st-1",
      assignment: { title: "HW", points },
    });

  it("404s for a missing submission", async () => {
    db.educationSubmission.findUnique.mockResolvedValue(null);
    expect(await gradeSubmission(args)).toEqual({ error: "Submission not found", status: 404 });
  });

  it("emits nothing and does not notify when the grade write throws", async () => {
    found(10);
    owns();
    db.educationSubmission.update.mockRejectedValueOnce(new Error("db"));
    await expect(gradeSubmission(args)).rejects.toThrow("db");
    expect(emit).not.toHaveBeenCalled();
    expect(notifyGraded).not.toHaveBeenCalled();
  });

  it("404s when the submission's assignment belongs to another offering", async () => {
    found(10);
    owns("off-2");
    expect(await gradeSubmission(args)).toEqual({ error: "Submission not found", status: 404 });
    expect(db.educationSubmission.update).not.toHaveBeenCalled();
    expect(notifyGraded).not.toHaveBeenCalled();
  });

  it("stores the trimmed grade, a release timestamp and the score when the assignment has points", async () => {
    found(10);
    owns();
    expect(await gradeSubmission(args)).toEqual({ ok: true });
    const { where, data } = db.educationSubmission.update.mock.calls[0][0];
    expect(where).toEqual({ id: "sub-1" });
    expect(data.grade).toBe("A-");
    expect(data.score).toBe(9);
    expect(data.gradedAt).toBeInstanceOf(Date);
    expect(data).not.toHaveProperty("feedbackText");
    expect(emit).toHaveBeenCalledExactlyOnceWith(prisma, {
      type: "education.submission.graded",
      entityId: "sub-1",
      actor: { kind: "member", userId: "ins-1" },
      data: { offeringId: "off-1", assignmentId: "a1", studentId: "st-1" },
      request: undefined,
    });
    expect(notifyGraded).toHaveBeenCalledWith({
      studentId: "st-1",
      offeringId: "off-1",
      assignmentId: "a1",
      assignmentTitle: "HW",
    });
  });

  it("drops the score for a complete/incomplete assignment (no points)", async () => {
    found(null);
    owns();
    await gradeSubmission(args);
    expect(db.educationSubmission.update.mock.calls[0][0].data.score).toBeNull();
  });

  it("keeps a score of 0 and stores a blank grade as null", async () => {
    found(10);
    owns();
    await gradeSubmission({ ...args, grade: "   ", score: 0 });
    const { data } = db.educationSubmission.update.mock.calls[0][0];
    expect(data.score).toBe(0);
    expect(data.grade).toBeNull();
  });

  it("sets a null score when none is given", async () => {
    found(10);
    owns();
    await gradeSubmission({ ...args, score: undefined });
    expect(db.educationSubmission.update.mock.calls[0][0].data.score).toBeNull();
  });

  it("still succeeds when the graded notification fails", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    found(10);
    owns();
    vi.mocked(notifyGraded).mockRejectedValue(new Error("x"));
    expect(await gradeSubmission(args)).toEqual({ ok: true });
    spy.mockRestore();
  });
});

describe("listSubmissions", () => {
  it("marks submissions resubmitted after grading until they are graded again", async () => {
    db.educationSubmission.findMany.mockResolvedValue([
      { id: "s1", submittedAt: new Date("2026-10-02"), gradedAt: new Date("2026-10-01") },
      { id: "s2", submittedAt: new Date("2026-10-01"), gradedAt: new Date("2026-10-02") },
      { id: "s3", submittedAt: new Date("2026-10-01"), gradedAt: null },
    ]);
    expect((await listSubmissions("a1")).map((r) => [r.id, r.needsRegrade])).toEqual([
      ["s1", true],
      ["s2", false],
      ["s3", false],
    ]);
  });
});
