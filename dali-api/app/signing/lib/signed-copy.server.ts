import { looksLikeProseMirrorDoc } from "~/components/doc/blocks-util";
import { ensureBlocks } from "~/collab/legacy/pm-to-blocknote";
import { renderNodes, type PMNode } from "~/collab/export-html";
import type { DocBlock } from "~/collab/blocknote-server";

export type SignedCopyView = { legacyHtml: string | null; blocks: DocBlock[] | null };

// Frozen copies are never transcoded: legacy ProseMirror snapshots render through the legacy walker.
export function signedCopyView(body: unknown): SignedCopyView {
  return looksLikeProseMirrorDoc(body)
    ? { legacyHtml: renderNodes((body as PMNode).content), blocks: null }
    : { legacyHtml: null, blocks: ensureBlocks(body) };
}
