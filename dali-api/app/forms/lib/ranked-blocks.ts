import type { Question } from "~/types";

export type RankedBlock = { choiceKey: string; followUpKeys: string[] };
export type RankedBlocks = { version: 1; blocks: RankedBlock[] };

export const RANKED_CHOICE_TYPES: Question["type"][] = ["reference", "select", "radio"];
const LAYOUT_TYPES: Question["type"][] = ["pageBreak", "info"];

export function parseRankedBlocks(raw: unknown): RankedBlocks | null {
  if (!raw || typeof raw !== "object") return null;
  const blocks = (raw as { blocks?: unknown }).blocks;
  if (!Array.isArray(blocks)) return null;
  const parsed: RankedBlock[] = [];
  for (const b of blocks) {
    if (!b || typeof b !== "object") return null;
    const { choiceKey, followUpKeys } = b as Record<string, unknown>;
    if (typeof choiceKey !== "string" || !choiceKey) return null;
    if (!Array.isArray(followUpKeys) || !followUpKeys.every((k) => typeof k === "string" && k)) return null;
    parsed.push({ choiceKey, followUpKeys: followUpKeys as string[] });
  }
  return { version: 1, blocks: parsed };
}

// Why these blocks can't be used with these questions, or null when they can.
// Blocks swap answers position by position, so every block needs the same
// kind of choice and the same follow-up question types in the same order.
export function rankedBlocksProblem(blocks: RankedBlock[], questions: Question[]): string | null {
  if (blocks.length < 2) return "Add at least two ranked choices.";
  const byKey = new Map(questions.map((q) => [q.key, q]));
  const seen = new Set<string>();
  for (const block of blocks) {
    for (const key of [block.choiceKey, ...block.followUpKeys]) {
      if (seen.has(key)) return "A question can only belong to one ranked choice.";
      seen.add(key);
      const q = byKey.get(key);
      if (!q) return "A ranked choice uses a question that's no longer on the form.";
      if (LAYOUT_TYPES.includes(q.type)) return "Page breaks and text blocks can't be part of a ranked choice.";
    }
    if (!RANKED_CHOICE_TYPES.includes(byKey.get(block.choiceKey)!.type))
      return "Each ranked choice needs a dropdown, single choice or database list question.";
  }
  const [first, ...rest] = blocks;
  const shape = (b: RankedBlock) =>
    [b.choiceKey, ...b.followUpKeys].map((k) => {
      const q = byKey.get(k)!;
      return `${q.type}:${q.data.referenceSource ?? ""}`;
    }).join("|");
  if (rest.some((b) => shape(b) !== shape(first)))
    return "Every ranked choice needs the same kind of question and the same follow-up questions.";
  return null;
}

// The blocks a response on this version can reorder, or null when its
// version doesn't carry every block question (an older or newer layout).
export function blocksForVersion(raw: unknown, questions: Question[]): RankedBlock[] | null {
  const parsed = parseRankedBlocks(raw);
  if (!parsed) return null;
  return rankedBlocksProblem(parsed.blocks, questions) ? null : parsed.blocks;
}

export function blockKeys(blocks: RankedBlock[]): Set<string> {
  return new Set(blocks.flatMap((b) => [b.choiceKey, ...b.followUpKeys]));
}

// Rebuild answers so rank i holds what block order[i] held: its choice and
// each follow-up, position by position. Keys outside the blocks keep their
// exact values; a missing answer stays missing.
export function reorderBlockAnswers<V>(
  answers: Record<string, V>,
  blocks: RankedBlock[],
  order: number[],
): Record<string, V> {
  if (order.length !== blocks.length || new Set(order).size !== order.length || order.some((i) => !blocks[i]))
    throw new Error("Invalid ranked order.");
  const next: Record<string, V> = { ...answers };
  const keysOf = (b: RankedBlock) => [b.choiceKey, ...b.followUpKeys];
  for (const block of blocks) for (const key of keysOf(block)) delete next[key];
  blocks.forEach((target, rank) => {
    const sourceKeys = keysOf(blocks[order[rank]]);
    keysOf(target).forEach((key, i) => {
      if (Object.prototype.hasOwnProperty.call(answers, sourceKeys[i])) next[key] = answers[sourceKeys[i]];
    });
  });
  return next;
}

// A starting point for the setup panel, never applied on its own: the most
// repeated kind of choice question, each with the answerable questions after
// it up to the next one, trimmed so every block has the same follow-ups.
export function suggestRankedBlocks(questions: Question[]): RankedBlock[] {
  const shapeOf = (q: Question) => `${q.type}:${q.data.referenceSource ?? ""}`;
  const choices = questions.filter((q) => RANKED_CHOICE_TYPES.includes(q.type));
  const counts = new Map<string, number>();
  for (const q of choices) counts.set(shapeOf(q), (counts.get(shapeOf(q)) ?? 0) + 1);
  const [shape, count] = [...counts.entries()].sort((a, b) => b[1] - a[1])[0] ?? [];
  if (!shape || count < 2) return [];
  const anchors = questions.flatMap((q, i) => (shapeOf(q) === shape && RANKED_CHOICE_TYPES.includes(q.type) ? [i] : []));
  const raw = anchors.map((start, n) => {
    const end = anchors[n + 1] ?? questions.length;
    const after = questions.slice(start + 1, end).filter((q) => !LAYOUT_TYPES.includes(q.type));
    return { choiceKey: questions[start].key, followUps: after };
  });
  const sigs = raw.map((b) => b.followUps.map(shapeOf));
  let keep = Math.min(...sigs.map((s) => s.length));
  while (keep > 0 && sigs.some((s) => s.slice(0, keep).join("|") !== sigs[0].slice(0, keep).join("|"))) keep -= 1;
  const blocks = raw.map((b) => ({ choiceKey: b.choiceKey, followUpKeys: b.followUps.slice(0, keep).map((q) => q.key) }));
  return rankedBlocksProblem(blocks, questions) ? [] : blocks;
}

// What a response editor sends: the answers after its rank order applies,
// diffed against what it loaded. A key that ends up empty is sent as "" so a
// moved-away explanation doesn't linger under its old rank.
export function responseChanges(
  initial: Record<string, string>,
  current: Record<string, string>,
  blocks: RankedBlock[] | null,
  order: number[] | null,
): Record<string, string> {
  const final = blocks && order ? reorderBlockAnswers(current, blocks, order) : current;
  const changes: Record<string, string> = {};
  for (const key of new Set([...Object.keys(initial), ...Object.keys(final)])) {
    const next = final[key] ?? "";
    if (next !== (initial[key] ?? "")) changes[key] = next;
  }
  return changes;
}

export function moveRank(order: number[], from: number, to: number): number[] {
  if (from === to || from < 0 || to < 0 || from >= order.length || to >= order.length) return order;
  const next = [...order];
  const [moved] = next.splice(from, 1);
  next.splice(to, 0, moved);
  return next;
}
