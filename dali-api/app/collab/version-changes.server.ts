import * as Y from "yjs";
import { prisma } from "~/lib/db.server";
import { blocksToHtml, plainTextToBlocks, type DocBlock } from "./blocknote-server";
import { captureDoc } from "./persistence";
import { isDecodeFailure, stateToBlocks } from "./read";
import { MARK, diffBlocks, type ChangeKind, type DiffRow } from "./version-diff";

export interface VersionChangeRow {
  kind: ChangeKind;
  depth: number;
  html: string;
  formatting: boolean;
}
export type VersionChanges = { rows: VersionChangeRow[] | null };

const TAGS: Record<string, string> = {
  [MARK.insert]: "<ins>",
  [MARK.insertEnd]: "</ins>",
  [MARK.remove]: "<del>",
  [MARK.removeEnd]: "</del>",
};

async function renderRows(rows: DiffRow[]): Promise<VersionChangeRow[]> {
  if (rows.length === 0) return [];
  const divider = (i: number): DocBlock => ({
    id: `divider-${i}`,
    type: "paragraph",
    props: {},
    content: [{ type: "text", text: MARK.row, styles: {} }],
    children: [],
  });
  const html = await blocksToHtml(rows.flatMap(({ block }, i) => [{ ...block, id: `row-${i}` }, divider(i)]));
  const parts = html.split(`<p>${MARK.row}</p>`);
  if (parts.length !== rows.length + 1) throw new Error("Version changes rendered into the wrong number of rows");
  return rows.map(({ kind, depth, formatting }, i) => ({
    kind,
    depth,
    formatting,
    html: parts[i]!.replace(/[\uE000-\uE003]/g, (mark) => TAGS[mark]!),
  }));
}

type Snapshot = { state: Uint8Array; plainText: string };

/** Slides and other rooms that aren't prose are compared by their text, a line at a time. */
function blocksOf({ state, plainText }: Snapshot): DocBlock[] {
  const read = stateToBlocks(new Uint8Array(state));
  const unreadable = isDecodeFailure(read) || read.blocks.length === 0;
  return unreadable && plainText ? plainTextToBlocks(plainText) : read.blocks;
}

async function currentDocument(name: string): Promise<Snapshot | null> {
  const row = await prisma.collabDocument.findUnique({ where: { name }, select: { state: true } });
  if (!row) return null;
  const doc = new Y.Doc();
  try {
    Y.applyUpdate(doc, new Uint8Array(row.state));
    return captureDoc(name, doc);
  } finally {
    doc.destroy();
  }
}

/**
 * What changed between a version and the one before it, or between a version and the document now.
 * The older side always comes first, so "added" means added since. Rows are null when there is no earlier version.
 */
export async function versionChanges(
  version: Snapshot & { id: string; name: string; createdAt: Date },
  against: "previous" | "current",
): Promise<VersionChanges> {
  const other =
    against === "previous"
      ? await prisma.collabDocumentVersion.findFirst({
          where: { name: version.name, createdAt: { lt: version.createdAt } },
          orderBy: { createdAt: "desc" },
          select: { state: true, plainText: true },
        })
      : await currentDocument(version.name);
  if (!other) return { rows: null };
  const [before, after] = against === "previous" ? [other, version] : [version, other];
  return { rows: await renderRows(diffBlocks(blocksOf(before), blocksOf(after))) };
}
