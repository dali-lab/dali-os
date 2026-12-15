import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("../reference-sources", () => ({
  resolveReferenceOptions: vi.fn(),
  resolveReferenceLabelsById: vi.fn(),
}));

import { resolveReferenceLabelsById, resolveReferenceOptions } from "../reference-sources";
import {
  buildResponseGrid,
  formAnswerRows,
  formatAnswerValue,
  responsesCsvRows,
  unionResponseColumns,
} from "../answer-rows.server";
import { rowsToCsv } from "~/lib/csv";
import type { Question } from "~/types";

const mockResolve = resolveReferenceOptions as any;
const mockById = resolveReferenceLabelsById as any;

function q(partial: Partial<Question> & { key: string }): Question {
  return {
    type: "text",
    required: false,
    data: { label: partial.key },
    ...partial,
  } as Question;
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("formAnswerRows", () => {
  it("skips info blocks and stringifies plain answers in question order", async () => {
    const rows = await formAnswerRows(
      [
        q({ key: "a", data: { label: "Name" } }),
        q({ key: "note", type: "info", data: { label: "", body: {} } }),
        q({ key: "b", data: { label: "Count" } }),
        q({ key: "c", data: { label: "Tags" } }),
      ],
      { a: "Ada", b: 3, c: ["x", "y"] },
    );
    expect(rows).toEqual([
      { key: "a", label: "Name", value: "Ada" },
      { key: "b", label: "Count", value: "3" },
      { key: "c", label: "Tags", value: "x, y" },
    ]);
    expect(mockResolve).not.toHaveBeenCalled();
  });

  it("leaves unanswered questions as empty values", async () => {
    const rows = await formAnswerRows([q({ key: "a", data: { label: "A" } })], {});
    expect(rows).toEqual([{ key: "a", label: "A", value: "" }]);
  });

  it("maps reference answers back to labels, falling back to the raw id", async () => {
    mockById.mockResolvedValue(new Map([["p1", "Project One"]]));
    const questions = [
      q({
        key: "proj",
        type: "reference",
        data: { label: "Project", referenceSource: "projects:active" },
      }),
      q({
        key: "gone",
        type: "reference",
        data: { label: "Old", referenceSource: "projects:active" },
      }),
    ];
    const rows = await formAnswerRows(questions, { proj: "p1", gone: "p9" });
    expect(rows).toEqual([
      { key: "proj", label: "Project", value: "Project One" },
      { key: "gone", label: "Old", value: "p9" },
    ]);
  });
});

describe("formatAnswerValue", () => {
  it("formats empty, array, object, and scalar answers", () => {
    const question = q({ key: "a" });
    expect(formatAnswerValue(question, null)).toBe("");
    expect(formatAnswerValue(question, "")).toBe("");
    expect(formatAnswerValue(question, ["x", "y"])).toBe("x, y");
    expect(formatAnswerValue(question, { a: 1 })).toBe('{"a":1}');
    expect(formatAnswerValue(question, 3)).toBe("3");
    expect(formatAnswerValue(question, "https://x.com/f.pdf")).toBe(
      "https://x.com/f.pdf",
    );
  });

  it("maps reference ids through the label map, falling back to the raw id", () => {
    const ref = q({
      key: "proj",
      type: "reference",
      data: { label: "Project", referenceSource: "projects:active" },
    });
    const labels = new Map([["p1", "Project One"]]);
    expect(formatAnswerValue(ref, "p1", labels)).toBe("Project One");
    expect(formatAnswerValue(ref, "p9", labels)).toBe("p9");
    expect(formatAnswerValue(ref, "p1")).toBe("p1");
  });
});

describe("unionResponseColumns", () => {
  it("orders by the newest version, appends older-only keys, and skips info", () => {
    const columns = unionResponseColumns([
      {
        versionNumber: 1,
        questions: [
          q({ key: "a", data: { label: "A old" } }),
          q({ key: "b", data: { label: "B old" } }),
        ],
      },
      {
        versionNumber: 2,
        questions: [
          q({ key: "b", data: { label: "B new" } }),
          q({ key: "note", type: "info", data: { label: "", body: {} } }),
          q({ key: "c", data: { label: "C" } }),
        ],
      },
    ]);
    expect(columns).toEqual([
      { key: "b", label: "B new" },
      { key: "c", label: "C" },
      { key: "a", label: "A old" },
    ]);
  });
});

describe("buildResponseGrid", () => {
  const refQ = (key: string, termId?: string) =>
    q({
      key,
      type: "reference",
      data: {
        label: key,
        referenceSource: "projects:active",
        referenceTermId: termId,
      },
    });

  it("resolves a shared reference source once across versions and submissions", async () => {
    mockById.mockResolvedValue(new Map([["p1", "Project One"]]));
    const v1 = { versionNumber: 1, questions: [refQ("proj")] };
    const v2 = {
      versionNumber: 2,
      questions: [refQ("proj"), q({ key: "extra", data: { label: "Extra" } })],
    };
    const grid = await buildResponseGrid([
      { formVersion: v1, answers: { proj: "p1" } },
      { formVersion: v2, answers: { proj: "p9", extra: "hi" } },
      { formVersion: v1, answers: { proj: "p1" } },
    ]);
    expect(mockById).toHaveBeenCalledTimes(1);
    expect(mockById).toHaveBeenCalledWith("projects:active", expect.arrayContaining(["p1", "p9"]));
    expect(grid.rowsBySubmission[0]).toEqual([
      { key: "proj", label: "proj", value: "Project One" },
    ]);
    expect(grid.rowsBySubmission[1]).toEqual([
      { key: "proj", label: "proj", value: "p9" },
      { key: "extra", label: "Extra", value: "hi" },
    ]);
  });

  it("looks labels up by the ids the answers hold, not by the source's option list", async () => {
    mockById.mockResolvedValue(new Map([["old", "Archived Project"]]));
    const grid = await buildResponseGrid([
      {
        formVersion: { versionNumber: 1, questions: [refQ("x", "t1")] },
        answers: { x: "old" },
      },
    ]);
    expect(mockResolve).not.toHaveBeenCalled();
    expect(mockById).toHaveBeenCalledWith("projects:active", ["old"]);
    expect(grid.rowsBySubmission[0][0].value).toBe("Archived Project");
  });

  it("resolves a member-scoped domain answer for a viewer who is not the filler", async () => {
    mockById.mockResolvedValue(new Map([["d1", "Design"]]));
    const question = q({
      key: "dom",
      type: "reference",
      data: { label: "Domain", referenceSource: "domains:my-eligibility" },
    });
    const rows = await formAnswerRows([question], { dom: "d1" });
    expect(mockById).toHaveBeenCalledWith("domains:my-eligibility", ["d1"]);
    expect(rows[0].value).toBe("Design");
  });

  it("gives each submission only its own version's rows, with union columns", async () => {
    const v1 = { versionNumber: 1, questions: [q({ key: "a", data: { label: "A" } })] };
    const v2 = { versionNumber: 2, questions: [q({ key: "b", data: { label: "B" } })] };
    const grid = await buildResponseGrid([
      { formVersion: v1, answers: { a: "one" } },
      { formVersion: v2, answers: { b: "two" } },
    ]);
    expect(grid.columns).toEqual([
      { key: "b", label: "B" },
      { key: "a", label: "A" },
    ]);
    expect(grid.rowsBySubmission[0]).toEqual([{ key: "a", label: "A", value: "one" }]);
    expect(grid.rowsBySubmission[1]).toEqual([{ key: "b", label: "B", value: "two" }]);
    expect(mockById).not.toHaveBeenCalled();
  });
});

describe("row kinds and files", () => {
  it("marks url and skills answers and lists one link entry per file, with names stripped of the uuid", async () => {
    const rows = await formAnswerRows(
      [
        q({ key: "gh", type: "github_url", data: { label: "GitHub" } }),
        q({ key: "sk", type: "skills_rating", data: { label: "Skills", options: ["React"] } }),
        q({ key: "f", type: "file", data: { label: "Files" } }),
        q({ key: "brk", type: "pageBreak", data: { label: "Page 2" } }),
      ],
      {
        gh: "https://github.com/x",
        sk: "React: 4",
        f: ["uploads/u/11111111-1111-4111-8111-111111111111-cv.pdf", "uploads/u/22222222-2222-4222-8222-222222222222-cover.pdf"],
      },
    );
    expect(rows.map((r) => [r.key, r.kind])).toEqual([
      ["gh", "url"],
      ["sk", "skills"],
      ["f", undefined],
    ]);
    expect(rows[2].files?.map((f) => f.name)).toEqual(["cv.pdf", "cover.pdf"]);
    expect(rows[2].value).toBe("cv.pdf, cover.pdf");
  });

  it("drops rule-hidden questions", async () => {
    const rows = await formAnswerRows(
      [
        q({ key: "a", data: { label: "A" } }),
        q({
          key: "b",
          data: { label: "B", showIf: { questionKey: "a", op: "is", value: "yes" } },
        }),
      ],
      { a: "no", b: "stale" },
    );
    expect(rows.map((r) => r.key)).toEqual(["a"]);
  });
});

describe("responsesCsvRows", () => {
  const columns = [
    { key: "a", label: "Answer A" },
    { key: "b", label: "B" },
  ];
  const response = (rows: { key: string; label: string; value: string }[]) => ({
    name: "Ada",
    email: "ada@dali.dartmouth.edu",
    createdAt: "2026-07-14T12:00:00.000Z",
    versionNumber: 2,
    slot: null,
    rows,
  });

  it("composes meta + question headers, with Slot only when included", () => {
    const [header] = responsesCsvRows(columns, [], { includeSlot: false });
    expect(header).toEqual(["Name", "Email", "Submitted at", "Version", "Answer A", "B"]);
    const [slotHeader] = responsesCsvRows(columns, [], { includeSlot: true });
    expect(slotHeader).toEqual([
      "Name", "Email", "Submitted at", "Version", "Slot", "Answer A", "B",
    ]);
  });

  it("leaves cells empty for keys a submission's version never asked", () => {
    const [, row] = responsesCsvRows(
      columns,
      [response([{ key: "b", label: "B", value: "only b" }])],
      { includeSlot: false },
    );
    expect(row).toEqual([
      "Ada", "ada@dali.dartmouth.edu", "2026-07-14T12:00:00.000Z", "2", "", "only b",
    ]);
  });

  it("survives commas, quotes, and newlines through rowsToCsv", () => {
    const csv = rowsToCsv(
      responsesCsvRows(
        columns,
        [
          response([
            { key: "a", label: "Answer A", value: "a,b" },
            { key: "b", label: "B", value: 'He said "hi"\nthen left' },
          ]),
        ],
        { includeSlot: false },
      ),
    );
    expect(csv).toContain('"a,b"');
    expect(csv).toContain('"He said ""hi""\nthen left"');
  });
});


describe("answer rows with rules", () => {
  const asked = (key: string, label: string): Question =>
    q({ key, type: "select", data: { label, options: ["Yes", "No"] } });
  const questions = [
    asked("returning", "Returning?"),
    q({
      key: "why",
      data: { label: "Why?", showIf: { questionKey: "returning", op: "is", value: "No" } },
    }),
  ];

  it("leaves out a question that wasn't asked, while a blank answer to a shown one keeps its row", async () => {
    expect(await formAnswerRows(questions, { returning: "Yes" })).toEqual([
      { key: "returning", label: "Returning?", value: "Yes" },
    ]);
    expect(await formAnswerRows(questions, { returning: "No" })).toEqual([
      { key: "returning", label: "Returning?", value: "No" },
      { key: "why", label: "Why?", value: "" },
    ]);
  });

  it("ignores a stored answer to a hidden question", async () => {
    const rows = await formAnswerRows(questions, { returning: "Yes", why: "old draft" });
    expect(rows.map((r) => r.key)).toEqual(["returning"]);
  });

  it("keeps every column in the CSV and leaves the unasked cell blank", async () => {
    const grid = await buildResponseGrid([
      { formVersion: { versionNumber: 1, questions }, answers: { returning: "Yes" } },
      { formVersion: { versionNumber: 1, questions }, answers: { returning: "No", why: "moving" } },
    ]);
    expect(grid.columns.map((c) => c.key)).toEqual(["returning", "why"]);
    const [, first, second] = responsesCsvRows(
      grid.columns,
      grid.rowsBySubmission.map((rows) => ({
        name: "Ada",
        email: null,
        createdAt: "2026-07-14T12:00:00.000Z",
        versionNumber: 1,
        slot: null,
        rows,
      })),
      { includeSlot: false },
    );
    expect(first.slice(4)).toEqual(["Yes", ""]);
    expect(second.slice(4)).toEqual(["No", "moving"]);
  });
});

describe("file answers", () => {
  const KEY_A = "uploads/applications/shots/0b6f8a52-1c1e-4d38-9a51-2f3c6d7e8f90-a.png";
  const KEY_B = "uploads/applications/shots/7d1e2f3a-4b5c-4d6e-8f70-112233445566-b.png";
  const shots = q({ key: "shots", type: "file", data: { label: "Screenshots", maxFiles: 3 } });

  it("shows file names in the cell and carries each key for a link", async () => {
    const rows = await formAnswerRows([shots], { shots: [KEY_A, KEY_B] });
    expect(rows).toEqual([
      {
        key: "shots",
        label: "Screenshots",
        value: "a.png, b.png",
        files: [
          { name: "a.png", key: KEY_A },
          { name: "b.png", key: KEY_B },
        ],
      },
    ]);
  });

  it("reads a single stored key", async () => {
    expect(formatAnswerValue(shots, KEY_A)).toBe("a.png");
    const [row] = await formAnswerRows([shots], { shots: KEY_A });
    expect(row.files).toEqual([{ name: "a.png", key: KEY_A }]);
  });

  it("has no files for an unanswered question", async () => {
    const [row] = await formAnswerRows([shots], {});
    expect(row).toMatchObject({ value: "", files: [] });
  });
});
