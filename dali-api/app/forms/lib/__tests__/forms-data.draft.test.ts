import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
}));
const clearFormDraftRoom = vi.hoisted(() => vi.fn());
vi.mock("~/collab/write", () => ({ clearFormDraftRoom }));

// `Prisma` comes from the mocked ~/lib/db.server (which re-exports the namespace), so
// the test and forms-data.ts share the same DbNull sentinel — and neither
// touches the generated client, which isn't built in the unit-test CI job.
import { prisma, Prisma } from "~/lib/db.server";
import { emit } from "~/lib/events/emit.server";
import { runFormsAction } from "~/forms/lib/forms-data";

const mockPrisma = prisma as unknown as {
  form: {
    findUnique: ReturnType<typeof vi.fn>;
    update: ReturnType<typeof vi.fn>;
  };
  formVersion: {
    findFirst: ReturnType<typeof vi.fn>;
    create: ReturnType<typeof vi.fn>;
  };
  staffingCycleFormBinding: {
    updateMany: ReturnType<typeof vi.fn>;
  };
  $transaction: ReturnType<typeof vi.fn>;
};

// Build a FormData the way the editor's submit() does.
function fd(entries: Record<string, string>): FormData {
  const f = new FormData();
  for (const [k, v] of Object.entries(entries)) f.set(k, v);
  return f;
}

const ONE_QUESTION = JSON.stringify([
  { key: "q1", type: "text", required: false, data: { label: "Name" } },
]);

beforeEach(() => {
  vi.clearAllMocks();
  mockPrisma.$transaction.mockImplementation((fn: (tx: unknown) => unknown) => fn(prisma));
  mockPrisma.formVersion.create.mockResolvedValue({ id: "ver-new", versionNumber: 3 });
});

describe("runFormsAction save-draft", () => {
  it("persists the working copy to the Form, not a FormVersion", async () => {
    mockPrisma.form.findUnique.mockResolvedValue({ id: "form-1" });

    const res = await runFormsAction(
      fd({ intent: "save-draft", id: "form-1", questions: ONE_QUESTION, description: "" }),
      "user-1",
    );

    expect(res).toEqual({ ok: true });
    expect(mockPrisma.form.update).toHaveBeenCalledWith({
      where: { id: "form-1" },
      data: { draftQuestions: expect.any(Array), draftIntro: null },
    });
    // A draft must NOT create a version.
    expect(mockPrisma.formVersion.create).not.toHaveBeenCalled();
  });

  it("accepts a half-finished draft (no label) — leniency is the point", async () => {
    mockPrisma.form.findUnique.mockResolvedValue({ id: "form-1" });
    const draftish = JSON.stringify([
      { key: "q1", type: "text", required: false, data: { label: "" } },
    ]);

    const res = await runFormsAction(
      fd({ intent: "save-draft", id: "form-1", questions: draftish }),
      "user-1",
    );

    expect(res).toEqual({ ok: true });
    expect(mockPrisma.form.update).toHaveBeenCalled();
  });

  it("404s when the form is missing", async () => {
    mockPrisma.form.findUnique.mockResolvedValue(null);

    const res = await runFormsAction(
      fd({ intent: "save-draft", id: "nope", questions: ONE_QUESTION }),
      "user-1",
    );

    expect(res).toEqual({ error: "Not found", status: 404 });
    expect(mockPrisma.form.update).not.toHaveBeenCalled();
  });
});

describe("runFormsAction discard-draft", () => {
  it("clears the draft and leaves versions alone", async () => {
    mockPrisma.form.findUnique.mockResolvedValue({ id: "form-1" });

    const res = await runFormsAction(fd({ intent: "discard-draft", id: "form-1" }), "user-1");

    expect(res).toEqual({ ok: true });
    expect(mockPrisma.form.update).toHaveBeenCalledWith({
      where: { id: "form-1" },
      data: { draftQuestions: Prisma.DbNull, draftIntro: null },
    });
    expect(mockPrisma.formVersion.create).not.toHaveBeenCalled();
    expect(clearFormDraftRoom).toHaveBeenCalledWith("form-1");
  });

  it("404s when the form is missing", async () => {
    mockPrisma.form.findUnique.mockResolvedValue(null);

    const res = await runFormsAction(fd({ intent: "discard-draft", id: "nope" }), "user-1");
    expect(clearFormDraftRoom).not.toHaveBeenCalled();

    expect(res).toEqual({ error: "Not found", status: 404 });
    expect(mockPrisma.form.update).not.toHaveBeenCalled();
  });
});

describe("runFormsAction save-version", () => {
  it("freezes a version and clears the draft in one transaction", async () => {
    mockPrisma.form.findUnique.mockResolvedValue({ id: "form-1" });
    mockPrisma.formVersion.findFirst.mockResolvedValue({ versionNumber: 2 });

    const res = await runFormsAction(
      fd({ intent: "save-version", id: "form-1", questions: ONE_QUESTION, description: "" }),
      "user-1",
    );

    expect(res).toEqual({ ok: true });
    // Both the version create and the draft clear go through $transaction.
    expect(mockPrisma.$transaction).toHaveBeenCalledOnce();

    // The version create is numbered after the latest (2 → 3).
    expect(mockPrisma.formVersion.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ formId: "form-1", versionNumber: 3 }),
      }),
    );
    expect(emit).toHaveBeenCalledExactlyOnceWith(prisma, {
      type: "form.version_created",
      entityId: "form-1",
      actor: { kind: "member", userId: "user-1" },
      data: { versionId: "ver-new", versionNumber: 3 },
      request: undefined,
    });
    // The draft is nulled out (JSON column → Prisma.DbNull).
    expect(mockPrisma.form.update).toHaveBeenCalledWith({
      where: { id: "form-1" },
      data: { draftQuestions: Prisma.DbNull, draftIntro: null },
    });
  });

  it("moves term bindings on the previous latest version to the new one", async () => {
    mockPrisma.form.findUnique.mockResolvedValue({ id: "form-1" });
    mockPrisma.formVersion.findFirst.mockResolvedValue({ id: "ver-2", versionNumber: 2 });

    await runFormsAction(
      fd({ intent: "save-version", id: "form-1", questions: ONE_QUESTION, description: "" }),
      "user-1",
    );

    expect(mockPrisma.staffingCycleFormBinding.updateMany).toHaveBeenCalledExactlyOnceWith({
      where: { formId: "form-1", formVersionId: "ver-2" },
      data: { formVersionId: "ver-new" },
    });
  });

  it("moves no bindings when saving a form's first version", async () => {
    mockPrisma.form.findUnique.mockResolvedValue({ id: "form-1" });
    mockPrisma.formVersion.findFirst.mockResolvedValue(null);

    await runFormsAction(
      fd({ intent: "save-version", id: "form-1", questions: ONE_QUESTION, description: "" }),
      "user-1",
    );

    expect(mockPrisma.formVersion.create).toHaveBeenCalled();
    expect(mockPrisma.staffingCycleFormBinding.updateMany).not.toHaveBeenCalled();
  });

  it("rejects a version with no questions (validation still enforced)", async () => {
    mockPrisma.form.findUnique.mockResolvedValue({ id: "form-1" });

    const res = await runFormsAction(
      fd({ intent: "save-version", id: "form-1", questions: "[]" }),
      "user-1",
    );

    expect(res).toEqual({ error: "Add at least one valid question.", status: 400 });
    expect(mockPrisma.$transaction).not.toHaveBeenCalled();
  });

  it("rejects a version whose question has no label", async () => {
    mockPrisma.form.findUnique.mockResolvedValue({ id: "form-1" });
    const noLabel = JSON.stringify([
      { key: "q1", type: "text", required: false, data: { label: "  " } },
    ]);

    const res = await runFormsAction(
      fd({ intent: "save-version", id: "form-1", questions: noLabel }),
      "user-1",
    );

    expect(res).toEqual({ error: "Every question needs a label.", status: 400 });
    expect(mockPrisma.$transaction).not.toHaveBeenCalled();
  });
});

describe("runFormsAction — layout rows", () => {
  const BODY = JSON.stringify([{ type: "paragraph", content: "Read this first." }]);
  const text = { key: "q1", type: "text", required: false, data: { label: "Name" } };

  it("accepts a draft containing an info row", async () => {
    mockPrisma.form.findUnique.mockResolvedValue({ id: "form-1" });
    const questions = JSON.stringify([
      { key: "i1", type: "info", required: false, data: { label: "", body: JSON.parse(BODY) } },
      text,
    ]);
    const res = await runFormsAction(
      fd({ intent: "save-draft", id: "form-1", questions }),
      "user-1",
    );
    expect(res).toEqual({ ok: true });
  });

  it("versions an info row with no label and a page break with no title", async () => {
    mockPrisma.form.findUnique.mockResolvedValue({ id: "form-1" });
    mockPrisma.formVersion.findFirst.mockResolvedValue({ versionNumber: 1 });
    const questions = JSON.stringify([
      { key: "i1", type: "info", required: false, data: { label: "", body: "Legacy plain text" } },
      { key: "pb", type: "pageBreak", required: false, data: { label: "" } },
      text,
    ]);
    const res = await runFormsAction(
      fd({ intent: "save-version", id: "form-1", questions }),
      "user-1",
    );
    expect(res).not.toHaveProperty("error");
    expect(mockPrisma.$transaction).toHaveBeenCalled();
  });

  it("rejects a version whose info row has no text", async () => {
    mockPrisma.form.findUnique.mockResolvedValue({ id: "form-1" });
    const questions = JSON.stringify([
      { key: "i1", type: "info", required: false, data: { label: "", body: [] } },
      text,
    ]);
    const res = await runFormsAction(
      fd({ intent: "save-version", id: "form-1", questions }),
      "user-1",
    );
    expect(res).toEqual({ error: "Every text block needs some text.", status: 400 });
    expect(mockPrisma.$transaction).not.toHaveBeenCalled();
  });
});

describe("repeated question keys", () => {
  const REPEATED = JSON.stringify([
    { key: "q1", type: "text", required: false, data: { label: "Name" } },
    { key: "q2", type: "text", required: false, data: { label: "Email" } },
    { key: "q1", type: "text", required: false, data: { label: "Name copy" } },
    { key: "q2", type: "text", required: false, data: { label: "Email copy" } },
  ]);

  it("save-draft keeps the first question for each key", async () => {
    mockPrisma.form.findUnique.mockResolvedValue({ id: "form-1" });

    await runFormsAction(
      fd({ intent: "save-draft", id: "form-1", questions: REPEATED, description: "" }),
      "user-1",
    );

    const saved = mockPrisma.form.update.mock.calls[0][0].data.draftQuestions;
    expect(saved.map((q: { data: { label: string } }) => q.data.label)).toEqual(["Name", "Email"]);
  });

  it("save-version publishes each key once", async () => {
    mockPrisma.form.findUnique.mockResolvedValue({ id: "form-1" });
    mockPrisma.formVersion.findFirst.mockResolvedValue(null);

    await runFormsAction(
      fd({ intent: "save-version", id: "form-1", questions: REPEATED, description: "" }),
      "user-1",
    );

    const saved = mockPrisma.formVersion.create.mock.calls[0][0].data.questions;
    expect(saved.map((q: { key: string }) => q.key)).toEqual(["q1", "q2"]);
    expect(saved.map((q: { data: { label: string } }) => q.data.label)).toEqual(["Name", "Email"]);
  });
});
