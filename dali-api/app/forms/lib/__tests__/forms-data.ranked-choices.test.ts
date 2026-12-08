import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server");

import { prisma, Prisma } from "~/lib/db.server";
import { runFormsAction } from "~/forms/lib/forms-data";
import type { Question } from "~/types";

const db = prisma as unknown as Record<string, Record<string, ReturnType<typeof vi.fn>>>;

const ref = (key: string): Question => ({ key, type: "reference", required: true, data: { label: key, referenceSource: "projects:active" } });
const why = (key: string): Question => ({ key, type: "textarea", required: true, data: { label: "Why?" } });
const QUESTIONS = [ref("p1"), why("p1a"), ref("p2"), why("p2a")];
const BLOCKS = [
  { choiceKey: "p1", followUpKeys: ["p1a"] },
  { choiceKey: "p2", followUpKeys: ["p2a"] },
];

const run = (blocks: unknown) =>
  runFormsAction(
    (() => {
      const f = new FormData();
      f.set("intent", "set-ranked-choices");
      f.set("id", "form-1");
      f.set("blocks", typeof blocks === "string" ? blocks : JSON.stringify(blocks));
      return f;
    })(),
    "user-1",
  );

beforeEach(() => {
  vi.clearAllMocks();
  db.formVersion.findFirst.mockResolvedValue({ questions: QUESTIONS });
});

describe("runFormsAction set-ranked-choices", () => {
  it("saves blocks that fit the latest version", async () => {
    expect(await run(BLOCKS)).toEqual({ ok: true });
    expect(db.form.update).toHaveBeenCalledWith({
      where: { id: "form-1" },
      data: { rankedChoiceBlocks: { version: 1, blocks: BLOCKS } },
    });
  });

  it("clears them with an empty list", async () => {
    expect(await run([])).toEqual({ ok: true });
    expect(db.form.update).toHaveBeenCalledWith({ where: { id: "form-1" }, data: { rankedChoiceBlocks: Prisma.DbNull } });
  });

  it("refuses blocks that don't fit, and junk", async () => {
    expect(await run([BLOCKS[0], { choiceKey: "p2", followUpKeys: [] }])).toEqual({
      error: "Every ranked choice needs the same kind of question and the same follow-up questions.",
      status: 400,
    });
    expect(await run("not json")).toEqual({ error: "Invalid ranked choices.", status: 400 });
    expect(await run([{ choiceKey: 3 }])).toEqual({ error: "Invalid ranked choices.", status: 400 });
    expect(db.form.update).not.toHaveBeenCalled();
  });

  it("needs a saved version to check against", async () => {
    db.formVersion.findFirst.mockResolvedValue(null);
    expect(await run(BLOCKS)).toEqual({ error: "Save a version before setting up ranked choices.", status: 400 });
  });
});
