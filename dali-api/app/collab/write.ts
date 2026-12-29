// Server-side write pipeline for collab documents — the reverse of read.ts:
//   blocks → "blocknote" fragment of the live Hocuspocus doc (or persisted
//   state).
//
// Writing goes through the running Hocuspocus server when one exists (same
// direct-connection pattern as restoreVersion in persistence.ts) so connected
// editors receive the new body over their websocket and the normal
// onStoreDocument persistence/snapshot hooks fire. When no collab server is
// running in this process (tests, one-off scripts), it falls back to mutating
// the persisted CollabDocument state directly.
//
// The "default" (legacy ProseMirror) fragment is never touched: a write to
// "blocknote" marks the doc converted, and readers prefer that fragment from
// then on.

import * as Y from "yjs";
import { prisma } from "~/lib/db.server";
import { getCollabServer } from "./server";
import { formDraftName } from "./roomName";
import { agentAnnouncer, bodyTexts, changedTextRange } from "./agent-presence.server";
import {
  captureDoc,
  loadDocument,
  maybeSnapshot,
  saveEditorsWork,
  saveSourcedVersion,
  storeDocument,
  type StoredDocState,
} from "./persistence";
import type { VersionSource } from "./version-sources";
import {
  BLOCKNOTE_FRAGMENT,
  blocksToFragment,
  type DocBlock,
} from "./blocknote-server";
import { ensureBlocks } from "./legacy/pm-to-blocknote";
import type { PMNode } from "./export-html";

/**
 * Replace a collab document's body. `content` is block JSON; legacy
 * ProseMirror JSON (`{type:"doc"}`) is accepted for compatibility and mapped
 * through ensureBlocks.
 */
export async function replaceCollabDocContent(
  name: string,
  content: DocBlock[] | PMNode,
  authorId: string,
  source?: VersionSource,
): Promise<void> {
  const blocks = ensureBlocks(content);
  const announcer = agentAnnouncer();
  await transactCollabDoc(
    name,
    authorId,
    (live) => {
      const before = bodyTexts(live).map((t) => t.toString());
      blocksToFragment(blocks, live.getXmlFragment(BLOCKNOTE_FRAGMENT));
      return changedTextRange(before, live);
    },
    {
      source,
      afterLiveChange: (range) =>
        void announcer.then((announce) => announce({ action: "editing", docRoom: name, range })),
    },
  );
}

export async function loadPersistedDoc(name: string, doc: Y.Doc): Promise<void> {
  const row = await prisma.collabDocument.findUnique({
    where: { name },
    select: { state: true },
  });
  if (row) Y.applyUpdate(doc, new Uint8Array(row.state));
  else await loadDocument(name, doc);
}

export async function transactCollabDoc<T>(
  name: string,
  authorId: string,
  mutate: (doc: Y.Doc) => T,
  options: {
    afterLiveChange?: (result: T) => void;
    prepare?: (doc: Y.Doc) => Promise<void>;
    /** Set when an AI or agent makes the change: it gets a version of its own, apart from people's edits. */
    source?: VersionSource;
  } = {},
): Promise<T> {
  const { source } = options;
  const server = getCollabServer();
  if (server) {
    const conn = await server.hocuspocus.openDirectConnection(name, source ? { authorId, source } : { authorId });
    try {
      if (options.prepare && conn.document) await options.prepare(conn.document);
      if (source && conn.document) await saveEditorsWork(name, conn.document);
      let result: StoredDocState | undefined;
      let outcome: { value: T } | undefined;
      const stored = conn.transact((live) => {
        outcome = { value: mutate(live) };
        if (source) result = captureDoc(name, live);
      });
      const applied = outcome as { value: T } | undefined;
      if (applied) options.afterLiveChange?.(applied.value);
      await stored;
      if (source && result) await saveSourcedVersion(name, result, authorId, source);
      return applied!.value;
    } finally {
      await conn.disconnect();
    }
  }

  const live = new Y.Doc();
  try {
    await loadPersistedDoc(name, live);
    await options.prepare?.(live);
    const result = mutate(live);
    const stored = await storeDocument(name, live);
    if (stored && source) await saveSourcedVersion(name, stored, authorId, source);
    else if (stored) await maybeSnapshot(name, stored, [authorId]);
    return result;
  } finally {
    live.destroy();
  }
}

export async function replaceFormDraftRoom(
  formId: string,
  questions: object[],
  authorId: string,
): Promise<void> {
  await transactCollabDoc(formDraftName(formId), authorId, (live) => {
    const items = live.getArray<Y.Map<unknown>>("items");
    items.delete(0, items.length);
    items.push(
      questions.map((q) => {
        const m = new Y.Map<unknown>();
        for (const [k, v] of Object.entries(q)) m.set(k, v);
        return m;
      }),
    );
  });
}

export async function clearFormDraftRoom(formId: string): Promise<void> {
  const name = formDraftName(formId);
  const server = getCollabServer();
  if (server) {
    const conn = await server.hocuspocus.openDirectConnection(name);
    try {
      await conn.transact((live) => {
        const items = live.getArray("items");
        items.delete(0, items.length);
      });
    } finally {
      await conn.disconnect();
    }
    return;
  }
  await prisma.collabDocument.deleteMany({ where: { name } });
}
