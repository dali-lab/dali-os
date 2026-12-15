import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("~/lib/db.server", () => ({
  prisma: {
    staffingCycleFormBinding: { findFirst: vi.fn() },
    formSubmission: { findMany: vi.fn() },
    project: { findMany: vi.fn() },
    domain: { findMany: vi.fn() },
    domainEligibility: { findMany: vi.fn() },
    projectAssignment: { findMany: vi.fn() },
    coreAssignment: { findMany: vi.fn() },
    staffingCycle: { findUnique: vi.fn() },
  },
}));

import { prisma } from "~/lib/db.server";
import { buildSubmissionView } from "../submission-view.server";

const db = prisma as unknown as Record<string, Record<string, ReturnType<typeof vi.fn>>>;

const QUESTIONS = [
  { key: "q1", type: "reference", data: { label: "First choice", referenceSource: "projects:active" } },
  { key: "q2", type: "checkbox", data: { label: "Days" } },
  { key: "q3", type: "text", data: { label: "Notes" } },
];

const MAPPING = {
  version: 1,
  entries: [
    { role: "project", label: "Project", source: "question", questionKey: "q1", order: 1 },
    { role: "status", label: "Status {{term}}", source: "question", questionKey: "q3", order: 2, hidden: true },
    { role: "submitter", label: "Person", source: "builtin", builtin: "submitter", order: 0 },
  ],
};

function sub(
  userId: string | null,
  first: string,
  last: string,
  answers: Record<string, unknown>,
  email: string | null = null,
  formVersion: { versionNumber: number; questions: unknown[] } = { versionNumber: 1, questions: QUESTIONS },
  rankedChoiceBlocks: unknown = null,
) {
  return {
    id: `s-${userId}`,
    userId,
    createdAt: new Date("2026-11-01T12:00:00Z"),
    answers,
    formVersion,
    form: { rankedChoiceBlocks },
    user: { firstName: first, lastName: last, daliEmail: email },
    enteredBy: null,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  db.staffingCycleFormBinding.findFirst.mockResolvedValue({ columnMapping: MAPPING });
  db.formSubmission.findMany.mockResolvedValue([]);
  db.project.findMany.mockResolvedValue([]);
  db.domain.findMany.mockResolvedValue([]);
  db.domainEligibility.findMany.mockResolvedValue([]);
  db.projectAssignment.findMany.mockResolvedValue([]);
  db.coreAssignment.findMany.mockResolvedValue([]);
  db.staffingCycle.findUnique.mockResolvedValue({ term: { code: "27S" } });
});

describe("buildSubmissionView row identity", () => {
  it("carries the response id and who added it for the member", async () => {
    db.formSubmission.findMany.mockResolvedValue([
      { ...sub("u1", "Ada", "Lovelace", {}), enteredBy: { firstName: "Grace", lastName: "Hopper" } },
      sub("u2", "Alan", "Turing", {}),
    ]);
    const view = await buildSubmissionView({ cycleIds: ["c1"], slot: "intent-to-work" as never, formId: "f1" });
    expect(view.rows.map((r) => [r.submissionId, r.enteredBy])).toEqual([
      ["s-u1", "Grace Hopper"],
      ["s-u2", null],
    ]);
  });
});

describe("buildSubmissionView lookups", () => {
  it("without a form, has no mapping or columns and skips the binding query", async () => {
    db.formSubmission.findMany.mockResolvedValue([sub("u1", "Ada", "Lovelace", { q3: "hi" })]);
    const view = await buildSubmissionView({ cycleIds: ["c1"], slot: "intent-to-work" as never, formId: null });
    expect(db.staffingCycleFormBinding.findFirst).not.toHaveBeenCalled();
    expect(view.mapping).toBeNull();
    expect(view.allColumns).toEqual([]);
    expect(view.rows[0].detailFields.map((f) => f.key)).toEqual([
      "q:q1",
      "q:q2",
      "q:q3",
      "builtin:submitter",
      "builtin:hiredRoles",
      "builtin:projectHistory",
      "builtin:termsInLab",
      "builtin:currentRole",
    ]);
  });

  it("reads the binding for the given cycles and slot", async () => {
    await buildSubmissionView({ cycleIds: ["c1", "c2"], slot: "project-bids" as never, formId: "f1" });
    expect(db.staffingCycleFormBinding.findFirst.mock.calls[0][0].where).toEqual({
      formId: "f1",
      slot: "project-bids",
      staffingCycleId: { in: ["c1", "c2"] },
    });
  });

  it("only fetches submissions with a user, or just the requested member's", async () => {
    await buildSubmissionView({ cycleIds: ["c1"], slot: "project-bids" as never, formId: "f1" });
    expect(db.formSubmission.findMany.mock.calls[0][0].where).toEqual({
      staffingCycleId: { in: ["c1"] },
      slot: "project-bids",
      userId: { not: null },
    });
    await buildSubmissionView({ cycleIds: ["c1"], slot: "project-bids" as never, formId: "f1", userId: "u9" });
    expect(db.formSubmission.findMany.mock.calls[1][0].where.userId).toBe("u9");
  });
});

describe("buildSubmissionView rows", () => {
  it("keeps only each member's newest submission and sorts rows by name", async () => {
    db.formSubmission.findMany.mockResolvedValue([
      sub("u2", "Grace", "Hopper", { q3: "new" }),
      sub("u1", "Ada", "Lovelace", { q3: "newest" }),
      sub("u2", "Grace", "Hopper", { q3: "old" }),
      sub(null, "Ghost", "User", {}),
    ]);
    const view = await buildSubmissionView({ cycleIds: ["c1"], slot: "project-bids" as never, formId: "f1" });
    expect(view.rows.map((r) => r.name)).toEqual(["Ada Lovelace", "Grace Hopper"]);
    const grace = view.rows[1];
    expect(grace.detailFields.find((f) => f.key === "q:q3")?.value).toBe("new");
  });

  it("resolves reference answers to project names by id, falling back to the raw id", async () => {
    db.formSubmission.findMany.mockResolvedValue([
      sub("u1", "Ada", "Lovelace", { q1: "proj-1" }),
      sub("u3", "Alan", "Turing", { q1: "unknown-id" }),
    ]);
    db.project.findMany.mockResolvedValue([{ id: "proj-1", name: "Example Project" }]);
    const view = await buildSubmissionView({ cycleIds: ["c1"], slot: "project-bids" as never, formId: "f1" });
    const byName = Object.fromEntries(view.rows.map((r) => [r.name, r.detailFields.find((f) => f.key === "q:q1")?.value]));
    expect(byName).toEqual({ "Ada Lovelace": "Example Project", "Alan Turing": "unknown-id" });
    expect(db.project.findMany.mock.calls[0][0].where).toEqual({ id: { in: ["proj-1", "unknown-id"] } });
  });

  it("resolves domain answers whatever the viewer is eligible for", async () => {
    const domainQuestions = [
      { key: "q1", type: "reference", data: { label: "Domain", referenceSource: "domains:my-eligibility" } },
    ];
    db.formSubmission.findMany.mockResolvedValue([
      sub("u2", "Grace", "Hopper", { q1: "dom-1" }, null, { versionNumber: 1, questions: domainQuestions }),
    ]);
    db.domain.findMany.mockResolvedValue([{ id: "dom-1", displayName: "Engineering" }]);
    const view = await buildSubmissionView({ cycleIds: ["c1"], slot: "project-bids" as never, formId: "f1" });
    expect(view.rows[0].detailFields.find((f) => f.key === "q:q1")?.value).toBe("Engineering");
  });

  it("reads each response's own version: a renamed question keeps its old label and a removed one still shows", async () => {
    const v1 = {
      versionNumber: 1,
      questions: [
        { key: "q3", type: "text", data: { label: "Old notes label" } },
        { key: "gone", type: "text", data: { label: "Removed question" } },
      ],
    };
    const v2 = { versionNumber: 2, questions: [{ key: "q3", type: "text", data: { label: "New notes label" } }] };
    db.formSubmission.findMany.mockResolvedValue([
      sub("u1", "Ada", "Lovelace", { q3: "a", gone: "kept" }, null, v1),
      sub("u2", "Grace", "Hopper", { q3: "b" }, null, v2),
    ]);
    const view = await buildSubmissionView({ cycleIds: ["c1"], slot: "project-bids" as never, formId: "f1" });
    const fields = (i: number) => view.rows[i].detailFields.filter((f) => f.source === "question").map((f) => [f.label, f.value]);
    expect(fields(0)).toEqual([["Old notes label", "a"], ["Removed question", "kept"]]);
    expect(fields(1)).toEqual([["New notes label", "b"]]);
    expect(view.rows[0].cells["q:q3"]).toBe("a");
  });

  it("drops layout and rule-hidden questions, and lists files by name with a link entry each", async () => {
    const questions = [
      { key: "a", type: "select", data: { label: "A", options: ["x", "y"] } },
      { key: "hid", type: "text", data: { label: "Hidden", showIf: { questionKey: "a", op: "is", value: "y" } } },
      { key: "brk", type: "pageBreak", data: { label: "Page 2" } },
      { key: "f", type: "file", data: { label: "Files" } },
    ];
    db.formSubmission.findMany.mockResolvedValue([
      sub("u1", "Ada", "Lovelace", {
        a: "x",
        hid: "stale",
        f: ["uploads/u/11111111-1111-4111-8111-111111111111-cv.pdf"],
      }, null, { versionNumber: 1, questions }),
    ]);
    const view = await buildSubmissionView({ cycleIds: ["c1"], slot: "project-bids" as never, formId: "f1" });
    const fields = view.rows[0].detailFields.filter((f) => f.source === "question");
    expect(fields.map((f) => f.key)).toEqual(["q:a", "q:f"]);
    expect(fields[1].value).toBe("cv.pdf");
    expect(fields[1].files).toEqual([{ name: "cv.pdf", key: "uploads/u/11111111-1111-4111-8111-111111111111-cv.pdf" }]);
  });

  it("tags questions in a ranked choice block with their choice and carries the submitted time", async () => {
    const questions = [
      { key: "p1", type: "select", data: { label: "Project", options: ["A"] } },
      { key: "n1", type: "text", data: { label: "Why" } },
      { key: "p2", type: "select", data: { label: "Project", options: ["A"] } },
      { key: "n2", type: "text", data: { label: "Why" } },
      { key: "free", type: "text", data: { label: "Anything else" } },
    ];
    const blocks = {
      version: 1,
      blocks: [
        { choiceKey: "p1", followUpKeys: ["n1"] },
        { choiceKey: "p2", followUpKeys: ["n2"] },
      ],
    };
    db.formSubmission.findMany.mockResolvedValue([
      sub("u1", "Ada", "Lovelace", {}, null, { versionNumber: 1, questions }, blocks),
    ]);
    const view = await buildSubmissionView({ cycleIds: ["c1"], slot: "project-bids" as never, formId: "f1" });
    expect(view.rows[0].detailFields.filter((f) => f.source === "question").map((f) => [f.key, f.group])).toEqual([
      ["q:p1", "Choice 1"],
      ["q:n1", "Choice 1"],
      ["q:p2", "Choice 2"],
      ["q:n2", "Choice 2"],
      ["q:free", undefined],
    ]);
    expect(view.rows[0].submittedAt).toBe("2026-11-01T12:00:00.000Z");
  });

  it("joins arrays with commas, writes objects as JSON and leaves blanks empty", async () => {
    db.formSubmission.findMany.mockResolvedValue([
      sub("u1", "Ada", "Lovelace", { q2: ["Mon", "Tue"], q3: { a: 1 } }),
      sub("u2", "Grace", "Hopper", { q2: "", q3: null }),
    ]);
    const view = await buildSubmissionView({ cycleIds: ["c1"], slot: "project-bids" as never, formId: "f1" });
    const val = (i: number, k: string) => view.rows[i].detailFields.find((f) => f.key === k)?.value;
    expect(val(0, "q:q2")).toBe("Mon, Tue");
    expect(val(0, "q:q3")).toBe('{"a":1}');
    expect(val(1, "q:q2")).toBe("");
    expect(val(1, "q:q3")).toBe("");
  });

  it("builds hired roles and domain ids from the member's eligibilities", async () => {
    db.formSubmission.findMany.mockResolvedValue([sub("u1", "Ada", "Lovelace", {}, "ada@example.edu")]);
    db.domainEligibility.findMany.mockResolvedValue([
      { userId: "u1", level: "P2", domainId: "eng", domain: { displayName: "Engineering" } },
      { userId: "u1", level: "P1", domainId: "des", domain: { displayName: "Design" } },
    ]);
    const view = await buildSubmissionView({ cycleIds: ["c1"], slot: "project-bids" as never, formId: "f1" });
    const row = view.rows[0];
    expect(row.email).toBe("ada@example.edu");
    expect(row.domainIds).toEqual(["eng", "des"]);
    expect(row.detailFields.find((f) => f.key === "builtin:hiredRoles")?.value).toBe("Engineering (P2), Design (P1)");
    expect(db.domainEligibility.findMany.mock.calls[0][0].where).toEqual({ userId: { in: ["u1"] } });
  });

  it("detail fields list form questions in order then builtins, flagging which the mapping covers", async () => {
    db.formSubmission.findMany.mockResolvedValue([sub("u1", "Ada", "Lovelace", {})]);
    const view = await buildSubmissionView({ cycleIds: ["c1"], slot: "project-bids" as never, formId: "f1" });
    expect(view.rows[0].detailFields.map((f) => [f.key, f.source, f.mapped])).toEqual([
      ["q:q1", "question", true],
      ["q:q2", "question", false],
      ["q:q3", "question", true],
      ["builtin:submitter", "builtin", true],
      ["builtin:hiredRoles", "builtin", false],
      ["builtin:projectHistory", "builtin", false],
      ["builtin:termsInLab", "builtin", false],
      ["builtin:currentRole", "builtin", false],
    ]);
  });

  it("fills project history, terms in lab and current role from each member's own assignments", async () => {
    vi.useFakeTimers({ now: new Date("2026-11-11"), toFake: ["Date"] });
    db.staffingCycleFormBinding.findFirst.mockResolvedValue({
      columnMapping: {
        version: 1,
        entries: [
          { role: "projectHistory", label: "Projects", source: "builtin", builtin: "projectHistory", order: 0 },
          { role: "termsInLab", label: "Terms", source: "builtin", builtin: "termsInLab", order: 1 },
          { role: "currentRole", label: "Role", source: "builtin", builtin: "currentRole", order: 2 },
        ],
      },
    });
    db.formSubmission.findMany.mockResolvedValue([sub("u1", "Ada", "Lovelace", {}), sub("u2", "Grace", "Hopper", {})]);
    const f26 = { code: "26F", sortKey: 264, startDate: new Date("2026-09-14") };
    const w26 = { code: "26W", sortKey: 261, startDate: new Date("2026-01-05") };
    db.projectAssignment.findMany.mockResolvedValue([
      { userId: "u1", level: "P2", domainId: "eng", project: { name: "Evergreen" }, domain: { displayName: "Engineering" }, term: f26 },
      { userId: "u1", level: "P1", domainId: "eng", project: { name: "Ripple" }, domain: { displayName: "Engineering" }, term: w26 },
    ]);
    db.coreAssignment.findMany.mockResolvedValue([{ userId: "u1", leadTitle: "Education Lead", term: f26 }]);

    const view = await buildSubmissionView({ cycleIds: ["c1"], slot: "intent-to-work" as never, formId: "f1" });
    vi.useRealTimers();

    expect(db.projectAssignment.findMany.mock.calls[0][0].where).toEqual({ userId: { in: ["u1", "u2"] } });
    expect(db.coreAssignment.findMany.mock.calls[0][0].where).toEqual({ userId: { in: ["u1", "u2"] } });
    const ada = view.rows.find((r) => r.userId === "u1")!;
    expect(ada.cells).toEqual({
      "builtin:projectHistory": "Evergreen (26F); Ripple (26W)",
      "builtin:termsInLab": "2 terms: 26W, 26F",
      "builtin:currentRole": "26F: Engineering (P2), Education Lead",
    });
    expect(view.rows.find((r) => r.userId === "u2")!.cells).toEqual({
      "builtin:projectHistory": "",
      "builtin:termsInLab": "",
      "builtin:currentRole": "",
    });
  });
});

describe("buildSubmissionView columns", () => {
  it("orders columns by mapping order, hides hidden ones from the table only, and fills cells for all", async () => {
    db.formSubmission.findMany.mockResolvedValue([sub("u1", "Ada", "Lovelace", { q1: "proj-1", q3: "note" })]);
    db.project.findMany.mockResolvedValue([{ id: "proj-1", name: "Example Project" }]);
    const view = await buildSubmissionView({ cycleIds: ["c1"], slot: "project-bids" as never, formId: "f1" });
    expect(view.allColumns.map((c) => c.key)).toEqual(["builtin:submitter", "q:q1", "q:q3"]);
    expect(view.tableColumns.map((c) => c.key)).toEqual(["builtin:submitter", "q:q1"]);
    expect(view.rows[0].cells).toEqual({
      "builtin:submitter": "Ada Lovelace",
      "q:q1": "Example Project",
      "q:q3": "note",
    });
  });

  it("substitutes the cycle's term code into labels for a single cycle", async () => {
    const view = await buildSubmissionView({ cycleIds: ["c1"], slot: "project-bids" as never, formId: "f1" });
    expect(db.staffingCycle.findUnique.mock.calls[0][0].where).toEqual({ id: "c1" });
    expect(view.allColumns.find((c) => c.key === "q:q3")?.label).toBe("Status 27S");
  });

  it("leaves {{term}} literal for the all-terms aggregate and does not look up a term", async () => {
    const view = await buildSubmissionView({ cycleIds: ["c1", "c2"], slot: "project-bids" as never, formId: "f1" });
    expect(db.staffingCycle.findUnique).not.toHaveBeenCalled();
    expect(view.allColumns.find((c) => c.key === "q:q3")?.label).toBe("Status {{term}}");
  });
});
