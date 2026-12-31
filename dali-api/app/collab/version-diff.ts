import type { DocBlock, DocInline, DocTableContent } from "./blocknote-server";

export type ChangeKind = "same" | "changed" | "added" | "removed" | "moved";
export interface DiffRow {
  kind: ChangeKind;
  depth: number;
  block: DocBlock;
  formatting: boolean;
}

/** Private-use characters that mark a span through the HTML renderer, which would escape real tags. */
export const MARK = { insert: "\uE000", insertEnd: "\uE001", remove: "\uE002", removeEnd: "\uE003", row: "\uE004" } as const;
const MARKS = /[\uE000-\uE004]/g;

const CONTAINERS = new Set(["columnList", "column"]);
/** Props that only change how a block looks, so a change to them isn't a change of content. */
const LOOK_PROPS = new Set([
  "backgroundColor", "textColor", "textAlignment", "previewWidth", "width", "level", "start", "checked", "isToggleable", "showPreview", "language", "emoji",
]);
const MAX_WORD_CELLS = 1_000_000;
const MAX_PAIR_CELLS = 40_000;
const ALIKE = 0.5;
const BARELY_ALIKE = 0.3;

interface Token {
  text: string;
  item: DocInline;
  link: string | null;
}
type Op = { op: "same" | "insert" | "remove"; token: Token };

const WORDS = /\s+|[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]|[\p{L}\p{N}\p{M}'’]+|[^\s]/gu;

function tokenize(content: DocInline[], link: string | null = null): Token[] {
  return content.flatMap((item): Token[] => {
    if (item.type === "link") return tokenize(item.content ?? [], item.href ?? "");
    if (typeof item.text !== "string") return [{ text: `\u0000${item.type}:${JSON.stringify(item.props ?? {})}`, item, link }];
    return (item.text.replace(MARKS, "").match(WORDS) ?? []).map((text) => ({ text, item, link }));
  });
}

const sameToken = (a: Token, b: Token) => a.text === b.text && a.link === b.link;

/** The longest common run of tokens, or everything replaced when the texts are too long to compare. */
function compareTokens(before: Token[], after: Token[]): Op[] {
  let start = 0;
  while (start < before.length && start < after.length && sameToken(before[start]!, after[start]!)) start++;
  let end = 0;
  while (
    end < before.length - start &&
    end < after.length - start &&
    sameToken(before[before.length - 1 - end]!, after[after.length - 1 - end]!)
  )
    end++;
  const a = before.slice(start, before.length - end);
  const b = after.slice(start, after.length - end);
  const same = (token: Token): Op => ({ op: "same", token });
  const middle: Op[] = [];
  let i = 0;
  let j = 0;
  if (a.length * b.length <= MAX_WORD_CELLS) {
    const width = b.length + 1;
    const lengths = new Uint32Array((a.length + 1) * width);
    for (let x = a.length - 1; x >= 0; x--)
      for (let y = b.length - 1; y >= 0; y--)
        lengths[x * width + y] = sameToken(a[x]!, b[y]!)
          ? lengths[(x + 1) * width + y + 1]! + 1
          : Math.max(lengths[(x + 1) * width + y]!, lengths[x * width + y + 1]!);
    while (i < a.length && j < b.length) {
      if (sameToken(a[i]!, b[j]!)) {
        middle.push(same(b[j]!));
        i++;
        j++;
      } else if (lengths[(i + 1) * width + j]! >= lengths[i * width + j + 1]!) middle.push({ op: "remove", token: a[i++]! });
      else middle.push({ op: "insert", token: b[j++]! });
    }
  }
  while (i < a.length) middle.push({ op: "remove", token: a[i++]! });
  while (j < b.length) middle.push({ op: "insert", token: b[j++]! });
  return [...after.slice(0, start).map(same), ...middle, ...after.slice(after.length - end).map(same)];
}

const isSpace = (token: Token) => /^\s+$/.test(token.text);

/** Joins changes that only a space separates, so "some time for" reads as one removal and not three. */
function joinRuns(ops: Op[]): Op[] {
  const out: Op[] = [];
  let removed: Op[] = [];
  let inserted: Op[] = [];
  const flush = () => {
    out.push(...removed, ...inserted);
    removed = [];
    inserted = [];
  };
  ops.forEach((op, i) => {
    if (op.op === "remove") removed.push(op);
    else if (op.op === "insert") inserted.push(op);
    else if (removed.length > 0 && inserted.length > 0 && isSpace(op.token) && ops[i + 1] && ops[i + 1]!.op !== "same") {
      removed.push({ op: "remove", token: op.token });
      inserted.push({ op: "insert", token: op.token });
    } else {
      flush();
      out.push(op);
    }
  });
  flush();
  return out;
}

const textOf = (tokens: Token[]) => tokens.map((t) => t.text).join("");

function toInline(ops: Op[]): DocInline[] {
  const out: DocInline[] = [];
  const emit = (item: DocInline, link: string | null) =>
    out.push(link === null ? item : { type: "link", href: link, content: [item] });
  for (let i = 0; i < ops.length; ) {
    const { op, token } = ops[i]!;
    const [open, close] = op === "insert" ? [MARK.insert, MARK.insertEnd] : op === "remove" ? [MARK.remove, MARK.removeEnd] : ["", ""];
    if (typeof token.item.text !== "string") {
      if (open) emit({ type: "text", text: open, styles: {} }, null);
      emit(token.item, null);
      if (close) emit({ type: "text", text: close, styles: {} }, null);
      i++;
      continue;
    }
    const styles = JSON.stringify(token.item.styles ?? {});
    let text = "";
    while (
      i < ops.length &&
      ops[i]!.op === op &&
      ops[i]!.token.link === token.link &&
      typeof ops[i]!.token.item.text === "string" &&
      JSON.stringify(ops[i]!.token.item.styles ?? {}) === styles
    )
      text += ops[i++]!.token.text;
    emit({ type: "text", text: `${open}${text}${close}`, styles: token.item.styles ?? {} }, token.link);
  }
  return out;
}

function alike(before: Token[], after: Token[], ops = compareTokens(before, after)): number {
  const size = (tokens: Token[]) => tokens.reduce((n, t) => n + (isSpace(t) ? 0 : t.text.length), 0);
  const total = size(before) + size(after);
  return total === 0 ? 1 : (2 * size(ops.filter((o) => o.op === "same").map((o) => o.token))) / total;
}

export function diffInline(before: DocInline[], after: DocInline[]): DocInline[] {
  const a = tokenize(before);
  const b = tokenize(after);
  const ops = compareTokens(a, b);
  if (alike(a, b, ops) >= BARELY_ALIKE) return toInline(joinRuns(ops));
  return toInline([...a.map((token): Op => ({ op: "remove", token })), ...b.map((token): Op => ({ op: "insert", token }))]);
}

const isTable = (content: DocBlock["content"]): content is DocTableContent =>
  typeof content === "object" && !Array.isArray(content) && content.type === "tableContent";
const inlineOf = (content: DocBlock["content"]): DocInline[] | null =>
  typeof content === "string" ? [{ type: "text", text: content, styles: {} }] : Array.isArray(content) ? content : null;
const cellInline = (cell: DocTableContent["rows"][number]["cells"][number]): DocInline[] => (Array.isArray(cell) ? cell : cell.content);

const substance = (props: Record<string, unknown>) =>
  JSON.stringify(Object.entries(props).filter(([key]) => !LOOK_PROPS.has(key)).sort(([a], [b]) => a.localeCompare(b)));

const tokensOfTable = (table: DocTableContent) =>
  table.rows.map((row) => row.cells.map((cell) => textOf(tokenize(cellInline(cell)))));

interface Flat {
  block: DocBlock;
  depth: number;
  tokens: Token[];
  /** What the block says, whatever it looks like. */
  says: string;
  /** What the block says and how it looks. */
  exact: string;
}

function flatten(blocks: DocBlock[], depth = 0, out: Flat[] = []): Flat[] {
  let number = 0;
  for (const block of blocks) {
    number = block.type === "numberedListItem" ? (number ? number + 1 : Number(block.props?.start ?? 1) || 1) : 0;
    if (CONTAINERS.has(block.type)) {
      flatten(block.children ?? [], depth, out);
      continue;
    }
    const props = block.props ?? {};
    const inline = inlineOf(block.content);
    const tokens = inline ? tokenize(inline) : [];
    const blank = block.type === "paragraph" && textOf(tokens).trim() === "";
    if (!blank) {
      const says = inline
        ? JSON.stringify([textOf(tokens), tokens.map((t) => t.link), substance(props)])
        : JSON.stringify([block.type, isTable(block.content) ? tokensOfTable(block.content) : null, substance(props)]);
      out.push({
        block: { ...block, props: number ? { ...props, start: number } : props, children: [] },
        depth,
        tokens,
        says,
        exact: JSON.stringify([says, block.type, props, block.content ?? null, depth]),
      });
    }
    flatten(block.children ?? [], depth + 1, out);
  }
  return out;
}

function pairUp(before: Flat[], after: Flat[]): Map<number, number> {
  const pairs = new Map<number, number>();
  const used = new Set<number>();
  const pair = (b: number, a: number) => {
    pairs.set(b, a);
    used.add(a);
  };
  const byKey = (key: (flat: Flat) => string) => {
    const open = new Map<string, number[]>();
    before.forEach((flat, a) => {
      if (!used.has(a)) open.set(key(flat), [...(open.get(key(flat)) ?? []), a]);
    });
    after.forEach((flat, b) => {
      const a = pairs.has(b) ? undefined : open.get(key(flat))?.shift();
      if (a !== undefined) pair(b, a);
    });
  };
  byKey((flat) => flat.block.id);
  byKey((flat) => flat.says);

  const restBefore = before.map((_, a) => a).filter((a) => !used.has(a) && before[a]!.tokens.length > 0);
  const restAfter = after.map((_, b) => b).filter((b) => !pairs.has(b) && after[b]!.tokens.length > 0);
  if (restBefore.length * restAfter.length <= MAX_PAIR_CELLS) {
    const bags = new Map<Flat, Map<string, number>>();
    const bag = (flat: Flat) => {
      let words = bags.get(flat);
      if (!words) {
        words = new Map();
        for (const t of flat.tokens) if (!isSpace(t)) words.set(t.text, (words.get(t.text) ?? 0) + 1);
        bags.set(flat, words);
      }
      return words;
    };
    const total = (words: Map<string, number>) => [...words.values()].reduce((n, x) => n + x, 0);
    const scored = restBefore.flatMap((a) =>
      restAfter.flatMap((b) => {
        const [x, y] = [bag(before[a]!), bag(after[b]!)];
        let shared = 0;
        for (const [word, n] of x) shared += Math.min(n, y.get(word) ?? 0);
        const score = (2 * shared) / (total(x) + total(y) || 1);
        return score >= ALIKE ? [{ a, b, score }] : [];
      }),
    );
    scored.sort((x, y) => y.score - x.score || x.b - y.b || x.a - y.a);
    for (const { a, b } of scored) if (!used.has(a) && !pairs.has(b)) pair(b, a);
  }
  return pairs;
}

/** The new positions whose blocks kept their order; the rest were moved. */
function keptOrder(pairs: Map<number, number>): Set<number> {
  const entries = [...pairs].sort(([x], [y]) => x - y);
  const tails: number[] = [];
  const previous: number[] = [];
  entries.forEach(([, a], i) => {
    let low = 0;
    let high = tails.length;
    while (low < high) {
      const mid = (low + high) >> 1;
      if (entries[tails[mid]!]![1] < a) low = mid + 1;
      else high = mid;
    }
    previous[i] = low > 0 ? tails[low - 1]! : -1;
    tails[low] = i;
  });
  const kept = new Set<number>();
  for (let i = tails.at(-1) ?? -1; i >= 0; i = previous[i]!) kept.add(entries[i]![0]);
  return kept;
}

/** The new block with its changes marked, or null when it can't be shown as an edit of the old one. */
function mergeBlock(before: Flat, after: Flat): DocBlock | null {
  const [a, b] = [before.block.content, after.block.content];
  const [inlineA, inlineB] = [inlineOf(a), inlineOf(b)];
  if (substance(before.block.props) !== substance(after.block.props)) return null;
  if (inlineA && inlineB) return { ...after.block, content: diffInline(inlineA, inlineB) };
  if (before.block.type !== after.block.type) return null;
  if (isTable(a) && isTable(b)) {
    const sameShape = a.rows.length === b.rows.length && a.rows.every((row, r) => row.cells.length === b.rows[r]!.cells.length);
    if (!sameShape) return null;
    const rows = b.rows.map((row, r) => ({
      cells: row.cells.map((cell, c) => {
        const content = diffInline(cellInline(a.rows[r]!.cells[c]!), cellInline(cell));
        return Array.isArray(cell) ? content : { ...cell, content };
      }),
    }));
    return { ...after.block, content: { ...b, rows } };
  }
  return after.block;
}

export function diffBlocks(beforeBlocks: DocBlock[], afterBlocks: DocBlock[]): DiffRow[] {
  const before = flatten(beforeBlocks);
  const after = flatten(afterBlocks);
  const pairs = pairUp(before, after);
  const kept = keptOrder(pairs);
  const stays = new Set(pairs.values());
  const rows: DiffRow[] = [];
  const row = (kind: ChangeKind, flat: Flat, block = flat.block, formatting = false) =>
    rows.push({ kind, depth: flat.depth, block, formatting });
  let next = 0;
  const removeUntil = (end: number) => {
    for (; next < end; next++) if (!stays.has(next)) row("removed", before[next]!);
  };

  after.forEach((flat, b) => {
    const a = pairs.get(b);
    if (a === undefined) return row("added", flat);
    const old = before[a]!;
    if (kept.has(b)) removeUntil(a);
    if (old.exact === flat.exact) return row(kept.has(b) ? "same" : "moved", flat);
    if (old.says === flat.says) return row("changed", flat, flat.block, true);
    const merged = mergeBlock(old, flat);
    if (merged) return row("changed", flat, merged);
    row("removed", old);
    return row("added", flat);
  });
  removeUntil(before.length);
  return rows;
}
