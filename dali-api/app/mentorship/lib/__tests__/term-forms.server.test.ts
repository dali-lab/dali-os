import { beforeEach, describe, expect, it, vi } from "vitest";

const { prismaMock } = vi.hoisted(() => {
  const prismaMock: Record<string, unknown> = {
    mentorshipTermForm: { findMany: vi.fn(), findFirst: vi.fn(), findUnique: vi.fn(), deleteMany: vi.fn(), upsert: vi.fn() },
    formSubmission: { findMany: vi.fn(), updateMany: vi.fn(), deleteMany: vi.fn() },
  };
  prismaMock.$transaction = (fn: (tx: unknown) => unknown) => fn(prismaMock);
  return { prismaMock };
});
vi.mock("~/lib/db.server", () => ({ prisma: prismaMock }));
vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("~/forms/lib/form-binding.server", () => ({ withFormLock: vi.fn(async (_id: string, fn: () => unknown) => fn()), claimForm: vi.fn().mockResolvedValue({ ok: true, movedFrom: [] }) }));
vi.mock("~/forms/lib/answer-rows.server", () => ({
  buildResponseGrid: vi.fn(async (subs: { answers: Record<string, unknown> }[]) => ({
    columns: [],
    rowsBySubmission: subs.map((s) => [{ key: "q", label: "Q", value: String(s.answers.q) }]),
  })),
}));

import { prisma } from "~/lib/db.server";
import { emit } from "~/lib/events/emit.server";
import { claimForm, withFormLock } from "~/forms/lib/form-binding.server";
import { currentMentorshipTermId, loadTermForms, setTermForm } from "../term-forms.server";

const m = prisma as any;
const TERM = { id: "term1", startDate: new Date("2026-09-14T00:00:00Z") };
const sub = (userId: string, q: string, createdAt: string) => ({
  userId,
  createdAt: new Date(createdAt),
  answers: { q },
  formVersion: { versionNumber: 1, questions: [] },
});

beforeEach(() => vi.clearAllMocks());

describe("loadTermForms", () => {
  it("returns no forms when none are linked", async () => {
    m.mentorshipTermForm.findMany.mockResolvedValue([]);
    expect(await loadTermForms(TERM, ["u1"])).toEqual({});
    expect(m.formSubmission.findMany).not.toHaveBeenCalled();
  });

  it("maps each person's latest response this term to their domain and side", async () => {
    m.mentorshipTermForm.findMany.mockResolvedValue([
      { termId: "t1", formId: "f-mentee", domainId: "dev", role: "mentee", form: { id: "f-mentee", name: "Mentee check-in" } },
      { termId: "t1", formId: "f-mentor", domainId: "dev", role: "mentor", form: { id: "f-mentor", name: "Mentor check-in" } },
    ]);
    m.formSubmission.findMany.mockImplementation(async ({ where }: any) =>
      where.formId === "f-mentee"
        ? [sub("mentee1", "newer", "2026-10-14"), sub("mentee1", "older", "2026-10-13")]
        : [sub("mentor1", "fine", "2026-10-14")],
    );

    const result = await loadTermForms(TERM, ["mentee1", "mentor1"]);

    expect(result.dev.mentee.form?.name).toBe("Mentee check-in");
    expect(result.dev.mentee.responses.mentee1.rows[0].value).toBe("newer");
    expect(result.dev.mentor.responses.mentor1.rows[0].value).toBe("fine");
    expect(result.dev.mentee.responses.mentor1).toBeUndefined();
  });

  it("keeps each domain's forms apart", async () => {
    m.mentorshipTermForm.findMany.mockResolvedValue([
      { termId: "t1", formId: "f-dev", domainId: "dev", role: "mentee", form: { id: "f-dev", name: "Dev mentee" } },
      { termId: "t1", formId: "f-design", domainId: "design", role: "mentee", form: { id: "f-design", name: "Design mentee" } },
    ]);
    m.formSubmission.findMany.mockImplementation(async ({ where }: any) =>
      where.formId === "f-dev" ? [sub("u1", "dev answer", "2026-10-14")] : [],
    );

    const result = await loadTermForms(TERM, ["u1"]);

    expect(result.dev.mentee.form?.name).toBe("Dev mentee");
    expect(result.design.mentee.form?.name).toBe("Design mentee");
    expect(result.dev.mentee.responses.u1.rows[0].value).toBe("dev answer");
    expect(result.design.mentee.responses).toEqual({});
    expect(result.dev.mentor.form).toBeNull();
  });

  it("only reads responses to the linked form recorded for the term, from people on the page", async () => {
    m.mentorshipTermForm.findMany.mockResolvedValue([
      { termId: "t1", formId: "f1", domainId: "dev", role: "mentee", form: { id: "f1", name: "F" } },
    ]);
    m.formSubmission.findMany.mockResolvedValue([]);

    await loadTermForms(TERM, ["u1", "u2"]);

    expect(m.formSubmission.findMany.mock.calls[0][0].where).toEqual({
      formId: "f1",
      mentorshipTermId: "t1",
      userId: { in: ["u1", "u2"] },
    });
  });

  it("reads answers by form and term, so a re-linked or swapped form never mixes in other answers", async () => {
    m.mentorshipTermForm.findMany.mockResolvedValue([
      { termId: "t1", formId: "f-new", domainId: "dev", role: "mentee", form: { id: "f-new", name: "New" } },
    ]);
    m.formSubmission.findMany.mockResolvedValue([]);
    await loadTermForms(TERM, ["u1"]);
    const where = m.formSubmission.findMany.mock.calls[0][0].where;
    expect(where.formId).toBe("f-new");
    expect(where).not.toHaveProperty("mentorshipTermFormId");
  });

  it("ignores rows with an unknown role", async () => {
    m.mentorshipTermForm.findMany.mockResolvedValue([
      { termId: "t1", formId: "f1", domainId: "dev", role: "lead", form: { id: "f1", name: "F" } },
    ]);
    expect(await loadTermForms(TERM, ["u1"])).toEqual({});
  });
});

describe("currentMentorshipTermId", () => {
  it("picks the latest term that has started", async () => {
    m.mentorshipTermForm.findFirst.mockResolvedValue({ termId: "t9" });
    const now = new Date("2026-10-01T00:00:00Z");
    expect(await currentMentorshipTermId("f1", now)).toBe("t9");
    expect(m.mentorshipTermForm.findFirst).toHaveBeenCalledWith({
      where: { formId: "f1", term: { startDate: { lte: now } } },
      orderBy: [{ term: { startDate: "desc" } }, { termId: "asc" }],
      select: { termId: true },
    });
  });

  it("is null when no term has started with the form", async () => {
    m.mentorshipTermForm.findFirst.mockResolvedValue(null);
    expect(await currentMentorshipTermId("f1")).toBeNull();
  });
});

describe("setTermForm", () => {
  const request = new Request("http://x");

  it("links a form by upserting the term's slot and emits mentorship.term_form.set", async () => {
    m.mentorshipTermForm.findUnique.mockResolvedValue(null);
    await setTermForm("term1", "dev", "mentor", "f1", "u1", request);
    expect(m.mentorshipTermForm.upsert).toHaveBeenCalledWith({
      where: { termId_domainId_role: { termId: "term1", domainId: "dev", role: "mentor" } },
      create: { termId: "term1", domainId: "dev", role: "mentor", formId: "f1" },
      update: { formId: "f1" },
    });
    expect(emit).toHaveBeenCalledExactlyOnceWith(prismaMock, {
      type: "mentorship.term_form.set",
      entityId: "term1:dev:mentor",
      actor: { kind: "member", userId: "u1" },
      data: { termId: "term1", domainId: "dev", role: "mentor", formId: "f1" },
      request,
    });
  });

  it("refuses a form another feature uses unless moving is allowed", async () => {
    m.mentorshipTermForm.findUnique.mockResolvedValue(null);
    vi.mocked(claimForm).mockResolvedValueOnce({ ok: false, error: "Used elsewhere", status: 409, needsMove: true });
    expect(await setTermForm("term1", "dev", "mentor", "f1", "u1")).toEqual({
      ok: false,
      error: "Used elsewhere",
      needsMove: true,
    });
    expect(m.mentorshipTermForm.upsert).not.toHaveBeenCalled();
    await setTermForm("term1", "dev", "mentor", "f1", "u1", undefined, undefined, { allowMove: true });
    expect(claimForm).toHaveBeenLastCalledWith(
      expect.objectContaining({ formId: "f1", selfKey: "mentorship:term1:dev:mentor", allowMove: true, ignoreKind: "mentorship" }),
    );
    expect(withFormLock).toHaveBeenCalledWith(expect.any(String), expect.any(Function));
  });

  it("unlinking deletes only the link, leaving submissions untouched", async () => {
    m.mentorshipTermForm.findUnique.mockResolvedValue({ formId: "f1" });
    await setTermForm("term1", "dev", "mentee", null, "u1");
    expect(m.formSubmission.updateMany).not.toHaveBeenCalled();
    expect(m.formSubmission.deleteMany).not.toHaveBeenCalled();
  });

  it("unlinks when no form is given and emits a null form", async () => {
    m.mentorshipTermForm.findUnique.mockResolvedValue({ formId: "f1" });
    await setTermForm("term1", "dev", "mentee", null, "u1");
    expect(m.mentorshipTermForm.deleteMany).toHaveBeenCalledWith({
      where: { termId: "term1", domainId: "dev", role: "mentee" },
    });
    expect(m.mentorshipTermForm.upsert).not.toHaveBeenCalled();
    expect(emit).toHaveBeenCalledWith(prismaMock, expect.objectContaining({ data: expect.objectContaining({ formId: null }) }));
  });

  it("writes and emits nothing when the slot already holds that form or is already empty", async () => {
    m.mentorshipTermForm.findUnique.mockResolvedValue({ formId: "f1" });
    await setTermForm("term1", "dev", "mentor", "f1", "u1");
    m.mentorshipTermForm.findUnique.mockResolvedValue(null);
    await setTermForm("term1", "dev", "mentor", null, "u1");
    expect(m.mentorshipTermForm.upsert).not.toHaveBeenCalled();
    expect(m.mentorshipTermForm.deleteMany).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
  });

  it("emits nothing when the write throws, and uses a passed tx", async () => {
    m.mentorshipTermForm.findUnique.mockResolvedValue(null);
    m.mentorshipTermForm.upsert.mockRejectedValueOnce(new Error("db"));
    await expect(setTermForm("term1", "dev", "mentor", "f1", "u1")).rejects.toThrow("db");
    expect(emit).not.toHaveBeenCalled();
    const tx = { mentorshipTermForm: { upsert: vi.fn() } };
    await setTermForm("term1", "dev", "mentor", "f2", "u1", undefined, tx as never);
    expect(tx.mentorshipTermForm.upsert).toHaveBeenCalled();
    expect(emit).toHaveBeenCalledWith(tx, expect.objectContaining({ type: "mentorship.term_form.set" }));
  });
});
