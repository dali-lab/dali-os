import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  term: { findUnique: vi.fn() },
  form: { findUnique: vi.fn() },
  mentorshipPair: { count: vi.fn() },
  mentorshipFormAssignment: { findUnique: vi.fn(), create: vi.fn(), findMany: vi.fn() },
  formSubmission: { findMany: vi.fn() },
}));
vi.mock("~/lib/db.server", () => ({ prisma: db }));

import { assignFormToTerm, loadFormAssignments } from "../form-assignments.server";

const TERM = { startDate: new Date("2026-09-14T00:00:00Z"), endDate: new Date("2026-11-20T00:00:00Z") };
const input = { termId: "t1", formId: "f1", week: 3, userId: "core1" };

beforeEach(() => {
  vi.resetAllMocks();
  db.term.findUnique.mockResolvedValue(TERM);
  db.form.findUnique.mockResolvedValue({ name: "Midterm check-in", versions: [{ id: "v1" }] });
  db.mentorshipPair.count.mockResolvedValue(12);
  db.mentorshipFormAssignment.findUnique.mockResolvedValue(null);
  db.mentorshipFormAssignment.create.mockResolvedValue({});
});

describe("assignFormToTerm", () => {
  it("records one assignment for the term and reports the pair count", async () => {
    expect(await assignFormToTerm(input)).toEqual({ ok: true, formName: "Midterm check-in", week: 3, recipients: 12 });
    expect(db.mentorshipFormAssignment.create).toHaveBeenCalledWith({
      data: { termId: "t1", formId: "f1", week: 3, createdById: "core1" },
    });
    expect(db.mentorshipPair.count).toHaveBeenCalledWith({ where: { termId: "t1" } });
  });

  it("refuses a duplicate of the same form and week", async () => {
    db.mentorshipFormAssignment.findUnique.mockResolvedValue({ id: "x" });
    expect(await assignFormToTerm(input)).toMatchObject({ ok: false, status: 409 });
    expect(db.mentorshipFormAssignment.create).not.toHaveBeenCalled();
  });

  it("refuses a duplicate that races past the check", async () => {
    db.mentorshipFormAssignment.create.mockRejectedValue({ code: "P2002" });
    expect(await assignFormToTerm(input)).toMatchObject({ ok: false, status: 409 });
  });

  it.each([0, 11, 2.5, Number.NaN])("rejects week %s", async (week) => {
    expect(await assignFormToTerm({ ...input, week })).toMatchObject({ ok: false, status: 400 });
    expect(db.mentorshipFormAssignment.create).not.toHaveBeenCalled();
  });

  it("rejects an unknown term, an unknown form and a form with no versions", async () => {
    db.term.findUnique.mockResolvedValue(null);
    expect(await assignFormToTerm(input)).toMatchObject({ ok: false, status: 404 });
    db.term.findUnique.mockResolvedValue(TERM);
    db.form.findUnique.mockResolvedValue(null);
    expect(await assignFormToTerm(input)).toMatchObject({ ok: false, status: 400 });
    db.form.findUnique.mockResolvedValue({ name: "Draft", versions: [] });
    expect(await assignFormToTerm(input)).toMatchObject({ ok: false, status: 400 });
  });

  it("refuses a term with no pairs", async () => {
    db.mentorshipPair.count.mockResolvedValue(0);
    expect(await assignFormToTerm(input)).toMatchObject({ ok: false, status: 400 });
    expect(db.mentorshipFormAssignment.create).not.toHaveBeenCalled();
  });
});

describe("loadFormAssignments", () => {
  it("marks submitters from the week's start onward", async () => {
    db.mentorshipFormAssignment.findMany.mockResolvedValue([
      { id: "a1", week: 3, form: { id: "f1", name: "Midterm check-in" } },
    ]);
    db.formSubmission.findMany.mockResolvedValue([{ userId: "u1" }, { userId: null }]);
    const out = await loadFormAssignments({ id: "t1", startDate: TERM.startDate }, ["u1", "u2"]);
    expect(out).toEqual([{ id: "a1", week: 3, form: { id: "f1", name: "Midterm check-in" }, submittedBy: ["u1"] }]);
    const where = db.formSubmission.findMany.mock.calls[0][0].where;
    expect(where.formId).toBe("f1");
    expect(where.createdAt.gte).toEqual(new Date("2026-09-28T00:00:00Z"));
  });

  it("skips the submission lookup when there are no people", async () => {
    db.mentorshipFormAssignment.findMany.mockResolvedValue([{ id: "a1", week: 1, form: { id: "f1", name: "F" } }]);
    const out = await loadFormAssignments({ id: "t1", startDate: TERM.startDate }, []);
    expect(out[0].submittedBy).toEqual([]);
    expect(db.formSubmission.findMany).not.toHaveBeenCalled();
  });
});
