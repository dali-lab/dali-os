import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/forms/lib/form-page.server", () => ({
  createForm: vi.fn(),
  renameForm: vi.fn(),
  moveForm: vi.fn(),
  deleteForm: vi.fn(),
  setFormAudience: vi.fn(),
  setFormArchived: vi.fn(),
}));

import { prisma } from "~/lib/db.server";
import { runFormsAction, validateVersionQuestions } from "~/forms/lib/forms-data";
import { createForm } from "~/forms/lib/form-page.server";
import type { Question } from "~/types";

const db = prisma as unknown as Record<string, Record<string, ReturnType<typeof vi.fn>>>;

function fd(entries: Record<string, string>): FormData {
  const f = new FormData();
  for (const [k, v] of Object.entries(entries)) f.set(k, v);
  return f;
}

function pref(data: Partial<Question["data"]> = {}): Question {
  return {
    key: "pref-1",
    type: "reference",
    required: true,
    data: {
      label: "Project Pref #1",
      referenceSource: "projects:active-in-term",
      referenceTermId: "t-27w",
      referenceExcludedProjectIds: ["proj-dali-os", "proj-bric"],
      ...data,
    },
  };
}

beforeEach(() => vi.resetAllMocks());

describe("validateVersionQuestions with left-out projects", () => {
  it("keeps the list on a projects source", () => {
    const res = validateVersionQuestions(JSON.stringify([pref()]));
    expect(res).toMatchObject({ ok: true });
    expect((res as { questions: Question[] }).questions[0].data.referenceExcludedProjectIds).toEqual([
      "proj-dali-os",
      "proj-bric",
    ]);
  });

  it("still accepts a reference question without the list", () => {
    expect(
      validateVersionQuestions(JSON.stringify([pref({ referenceExcludedProjectIds: undefined })])),
    ).toMatchObject({ ok: true });
  });

  it.each([
    ["a domains source", pref({ referenceSource: "domains:active", referenceTermId: undefined })],
    ["a non-reference question", { key: "t", type: "text", required: false, data: { label: "Name", referenceExcludedProjectIds: ["p"] } }],
    ["a non-array value", pref({ referenceExcludedProjectIds: "proj-bric" as never })],
    ["a non-string id", pref({ referenceExcludedProjectIds: ["proj-bric", 7] as never })],
    ["a repeated id", pref({ referenceExcludedProjectIds: ["proj-bric", "proj-bric"] })],
  ])("rejects the list on %s", (_name, question) => {
    expect(validateVersionQuestions(JSON.stringify([question]))).toEqual({
      error: expect.stringContaining("can only leave out projects from a projects data source"),
      status: 400,
    });
  });
});

describe("left-out projects survive saving and copying", () => {
  it("save-draft stores the list as given", async () => {
    db.form.findUnique.mockResolvedValue({ id: "form-1" });
    await runFormsAction(
      fd({ intent: "save-draft", id: "form-1", questions: JSON.stringify([pref()]) }),
      "user-1",
    );
    const saved = db.form.update.mock.calls[0][0].data.draftQuestions as Question[];
    expect(saved[0].data.referenceExcludedProjectIds).toEqual(["proj-dali-os", "proj-bric"]);
  });

  it("duplicate-form copies the list", async () => {
    vi.mocked(createForm).mockResolvedValue({ id: "copy-1" } as never);
    db.form.findUnique.mockResolvedValue({
      name: "Bids",
      folderPageId: null,
      draftQuestions: [pref()],
      draftIntro: null,
      versions: [],
    });
    await runFormsAction(fd({ intent: "duplicate-form", id: "form-1" }), "user-1");
    const copied = vi.mocked(createForm).mock.calls[0][0].draftQuestions as unknown as Question[];
    expect(copied[0].data.referenceExcludedProjectIds).toEqual(["proj-dali-os", "proj-bric"]);
  });
});
