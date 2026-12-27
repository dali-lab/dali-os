import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/auth", () => ({
  requireAuth: vi.fn(),
  forbidden: vi.fn(() => new Response(null, { status: 403 })),
}));
vi.mock("~/forms/lib/form-access.server", () => ({ canBuildForm: vi.fn() }));
vi.mock("~/lib/question-blocks.server", () => ({ normalizeQuestionBodies: (q: unknown) => q }));

import { prisma } from "~/lib/db.server";
import { requireAuth } from "~/lib/auth";
import { canBuildForm } from "~/forms/lib/form-access.server";
import { resolveReferenceOptions } from "~/forms/lib/reference-sources";
import { buildPublicForm, validateAnswers } from "~/forms/lib/public-form";
import { action as previewResolve } from "~/forms/routes/forms.preview-resolve";
import type { Question } from "~/types";

type Row = { id: string; name: string; isPrivate: boolean };
const ROWS: Row[] = [
  { id: "alpha", name: "Alpha", isPrivate: false },
  { id: "bric", name: "BRIC Installations", isPrivate: false },
  { id: "dali-os", name: "DALI OS", isPrivate: true },
  { id: "scope", name: "Smart Microscope", isPrivate: false },
];

const findMany = prisma.project.findMany as ReturnType<typeof vi.fn>;

function pref(key: string, excluded?: string[]): Question {
  return {
    key,
    type: "reference",
    required: true,
    data: {
      label: key,
      referenceSource: "projects:active-in-term",
      referenceTermId: "t-27w",
      ...(excluded ? { referenceExcludedProjectIds: excluded } : {}),
    },
  };
}

const EXCLUDED = ["bric", "scope", "dali-os"];
const values = (q: Question | undefined) => q?.data.referenceOptions?.map((o) => o.value);

beforeEach(() => {
  vi.resetAllMocks();
  findMany.mockImplementation(async ({ where }: { where: { isPrivate?: boolean } }) =>
    ROWS.filter((r) => where.isPrivate === undefined || r.isPrivate === where.isPrivate).map((r) => ({
      id: r.id,
      name: r.name,
      description: null,
      imageUrl: null,
      partners: [],
      domainScopes: [],
      projectTerms: [{ termId: "t-27w", term: { sortKey: 1 } }],
    })),
  );
  (prisma.page.findMany as ReturnType<typeof vi.fn>).mockResolvedValue([]);
  vi.mocked(requireAuth).mockResolvedValue({ ok: true, user: { sub: "editor" } } as never);
  vi.mocked(canBuildForm).mockResolvedValue(true);
});

describe("resolveReferenceOptions with left-out projects", () => {
  it("drops the left-out ids and still hides private projects", async () => {
    const options = await resolveReferenceOptions("projects:active-in-term", {
      termId: "t-27w",
      excludeIds: ["bric"],
    });
    expect(options.map((o) => o.value)).toEqual(["alpha", "scope"]);
    expect(findMany.mock.calls[0][0].where).toMatchObject({ isPrivate: false });
  });

  it("lists every non-private project when nothing is left out", async () => {
    const options = await resolveReferenceOptions("projects:active-in-term", { termId: "t-27w" });
    expect(options.map((o) => o.value)).toEqual(["alpha", "bric", "scope"]);
  });

  it("ignores the list on a non-project source", async () => {
    (prisma.domain.findMany as ReturnType<typeof vi.fn>).mockResolvedValue([
      { id: "dev", displayName: "Dev" },
    ]);
    const options = await resolveReferenceOptions("domains:active", { excludeIds: ["dev"] });
    expect(options.map((o) => o.value)).toEqual(["dev"]);
  });
});

describe("preview and fill offer the same choices", () => {
  const questions = [pref("p1", EXCLUDED), pref("p2", EXCLUDED), pref("p3")];

  async function preview() {
    const body = new FormData();
    body.set("formId", "f1");
    body.set("questions", JSON.stringify(questions));
    const res = (await previewResolve({
      request: new Request("http://x/forms/preview-resolve", { method: "POST", body }),
    } as never)) as { questions: Question[] };
    return res.questions;
  }

  async function fill() {
    const form = await buildPublicForm(
      { id: "f1", name: "Bids", page: null, cycleBindings: [] },
      { id: "v1", questions, intro: null, updatedAt: new Date(0) },
      "member",
    );
    return form.questions;
  }

  it("leaves the excluded projects out of every picker that lists them, in both", async () => {
    const [previewed, filled] = [await preview(), await fill()];
    for (const key of ["p1", "p2", "p3"]) {
      expect(values(previewed.find((q) => q.key === key))).toEqual(
        values(filled.find((q) => q.key === key)),
      );
    }
    expect(values(filled.find((q) => q.key === "p1"))).toEqual(["alpha"]);
    expect(values(filled.find((q) => q.key === "p2"))).toEqual(["alpha"]);
    expect(values(filled.find((q) => q.key === "p3"))).toEqual(["alpha", "bric", "scope"]);
  });
});

describe("submitting a left-out project", () => {
  const q = pref("p1", EXCLUDED);

  it("rejects a forged answer naming a left-out project", async () => {
    expect(await validateAnswers([q], { p1: "bric" }, "member")).toEqual({
      error: '"p1": that choice is no longer available.',
      status: 400,
    });
  });

  it("rejects it even when the client sends its own option list", async () => {
    const claimed = {
      ...q,
      data: { ...q.data, referenceOptions: [{ value: "bric", label: "BRIC Installations" }] },
    };
    expect(await validateAnswers([claimed], { p1: "bric" }, "member")).toMatchObject({ status: 400 });
  });

  it("rejects a private project id too", async () => {
    expect(await validateAnswers([pref("p1")], { p1: "dali-os" }, "member")).toMatchObject({
      status: 400,
    });
  });

  it("accepts a project that is still offered, so the bid reaches staffing", async () => {
    expect(await validateAnswers([q], { p1: "alpha" }, "member")).toBeNull();
  });

  it("keeps an answer stored before the project was left out", async () => {
    expect(await validateAnswers([q], { p1: "bric" }, "member", { p1: "bric" })).toBeNull();
  });
});
