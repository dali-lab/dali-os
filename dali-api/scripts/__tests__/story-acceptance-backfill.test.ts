import { describe, expect, it, vi } from "vitest";
import { backfillStoryAcceptance, type BackfillDb } from "../lib/story-acceptance-backfill";

type Row = { id: string; acceptanceCriteria: string | null; checklist: unknown };

function fakeDb(rows: Row[]) {
  const store = new Map(rows.map((r) => [r.id, { ...r }]));
  const findMany = vi.fn(async (args: Parameters<BackfillDb["userStory"]["findMany"]>[0]) => {
    const sorted = [...store.values()].filter((r) => r.acceptanceCriteria !== null).sort((a, b) => a.id.localeCompare(b.id));
    const start = args.cursor ? sorted.findIndex((r) => r.id === args.cursor!.id) + (args.skip ?? 0) : 0;
    return sorted.slice(start, start + args.take).map((r) => ({ ...r }));
  });
  const update = vi.fn(async (args: { where: { id: string }; data: { checklist: unknown } }) => {
    store.get(args.where.id)!.checklist = args.data.checklist;
  });
  return { db: { userStory: { findMany, update } } as BackfillDb, store, findMany, update };
}

const rows = (): Row[] => [
  { id: "a", acceptanceCriteria: "- Loads\n- Saves", checklist: null },
  { id: "b", acceptanceCriteria: "Ships", checklist: [{ text: "ships", done: true }] },
  { id: "c", acceptanceCriteria: null, checklist: null },
  { id: "d", acceptanceCriteria: "One\nTwo", checklist: [{ text: "Keep", done: true }] },
  { id: "e", acceptanceCriteria: "  \n", checklist: null },
];

describe("backfillStoryAcceptance", () => {
  it("appends criteria lines as unchecked items and skips stories with nothing new", async () => {
    const { db, store, update } = fakeDb(rows());
    const result = await backfillStoryAcceptance(db, { commit: true, batchSize: 2 });
    expect(result).toEqual({ scanned: 4, updated: 2, itemsAdded: 4 });
    expect(update).toHaveBeenCalledTimes(2);
    expect(store.get("a")!.checklist).toEqual([
      { text: "Loads", done: false },
      { text: "Saves", done: false },
    ]);
    expect(store.get("b")!.checklist).toEqual([{ text: "ships", done: true }]);
    expect(store.get("c")!.checklist).toBeNull();
    expect(store.get("d")!.checklist).toEqual([
      { text: "Keep", done: true },
      { text: "One", done: false },
      { text: "Two", done: false },
    ]);
    expect(store.get("e")!.checklist).toBeNull();
  });

  it("adds nothing when run again", async () => {
    const { db, update } = fakeDb(rows());
    await backfillStoryAcceptance(db, { commit: true });
    update.mockClear();
    expect(await backfillStoryAcceptance(db, { commit: true })).toEqual({ scanned: 4, updated: 0, itemsAdded: 0 });
    expect(update).not.toHaveBeenCalled();
  });

  it("writes nothing on a dry run but reports what it would do", async () => {
    const { db, update } = fakeDb(rows());
    const log = vi.fn();
    expect(await backfillStoryAcceptance(db, { commit: false, log })).toEqual({ scanned: 4, updated: 2, itemsAdded: 4 });
    expect(update).not.toHaveBeenCalled();
    expect(log.mock.calls.map((c) => c[0])).toEqual(["a: +2 items", "d: +2 items"]);
  });

  it("pages through every row by id cursor", async () => {
    const many = Array.from({ length: 5 }, (_, i) => ({ id: `s${i}`, acceptanceCriteria: "X", checklist: null }));
    const { db, findMany } = fakeDb(many);
    expect((await backfillStoryAcceptance(db, { commit: true, batchSize: 2 })).updated).toBe(5);
    expect(findMany.mock.calls.map((c) => c[0].cursor?.id)).toEqual([undefined, "s1", "s3"]);
  });
});
