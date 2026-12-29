import type { EditorState } from "prosemirror-state";
import { ySyncPluginKey } from "y-prosemirror";
import * as Y from "yjs";
import { findCollabUndoManager, neuterDestroy } from "../collab-undo";

type Side = "left" | "right";
type PositionMapping = { mapPosition: (position: number, side?: Side) => () => number };
type ForkDoc = {
  store: { state: { isForked: boolean } };
  fork: (options?: { initialUpdate?: Uint8Array }) => void;
  merge: (options: { keepChanges: boolean }) => void;
};
type CollabEditor = {
  prosemirrorState: EditorState;
  getExtension: (key: string) => unknown;
};

const AI_MERGE_ORIGIN = { name: "blocknote-ai-merge" };

function syncedFragment(state: EditorState): Y.XmlFragment | null {
  const sync = ySyncPluginKey.getState(state) as { binding?: { type?: Y.XmlFragment } } | undefined;
  const fragment = sync?.binding?.type;
  return fragment?.doc ? fragment : null;
}

/**
 * BlockNote's AI writes into a private fork of the collab doc. Two fixes for that fork:
 * positions are tracked through ProseMirror while forked, and an accepted change lands
 * as one undoable step.
 */
export function fitAiForkToCollab(editor: CollabEditor, onMerge?: (step: "start" | "done") => void): void {
  const fork = editor.getExtension("yForkDoc") as ForkDoc | undefined;
  if (!fork) return;

  const yMapping = editor.getExtension("yPositionMapping") as PositionMapping | undefined;
  const pmMapping = editor.getExtension("positionMapping") as PositionMapping | undefined;
  if (yMapping && pmMapping) {
    const mapThroughYjs = yMapping.mapPosition;
    // The fork never receives remote edits, so ProseMirror's own mapping is exact there.
    yMapping.mapPosition = (position, side) =>
      fork.store.state.isForked ? pmMapping.mapPosition(position, side) : mapThroughYjs(position, side);
  }

  let original: Y.XmlFragment | null = null;
  const forkDoc = fork.fork;
  fork.fork = (options) => {
    if (!fork.store.state.isForked) original = syncedFragment(editor.prosemirrorState);
    forkDoc(options);
    neuterDestroy(editor.prosemirrorState);
  };

  const merge = fork.merge;
  fork.merge = ({ keepChanges }) => {
    const forked = fork.store.state.isForked ? syncedFragment(editor.prosemirrorState) : null;
    const target = original;
    original = null;
    if (!keepChanges || !forked || !target || forked.doc === target.doc) {
      merge({ keepChanges });
      neuterDestroy(editor.prosemirrorState);
      return;
    }
    merge({ keepChanges: false });
    neuterDestroy(editor.prosemirrorState);
    const undoManager = findCollabUndoManager(editor.prosemirrorState);
    undoManager?.trackedOrigins.add(AI_MERGE_ORIGIN);
    undoManager?.stopCapturing();
    onMerge?.("start");
    Y.applyUpdate(target.doc!, Y.encodeStateAsUpdate(forked.doc!, Y.encodeStateVector(target.doc!)), AI_MERGE_ORIGIN);
    onMerge?.("done");
    undoManager?.stopCapturing();
  };
}
