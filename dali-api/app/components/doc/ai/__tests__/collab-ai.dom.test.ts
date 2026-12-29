// @vitest-environment jsdom
import { describe, it, expect, vi } from "vitest";
import { BlockNoteEditor, trackPosition } from "@blocknote/core";
import { withCollaboration } from "@blocknote/core/yjs";
import { Plugin } from "prosemirror-state";
import * as Y from "yjs";
import { keepCollabUndoAlive } from "../../collab-undo";
import { fitAiForkToCollab } from "../collab-ai";

type ForkDoc = { fork: () => void; merge: (options: { keepChanges: boolean }) => void };

function collabEditor(fit = true, onMerge?: (step: "start" | "done") => void) {
  const ydoc = new Y.Doc();
  const fragment = ydoc.getXmlFragment("doc");
  const editor = BlockNoteEditor.create(
    withCollaboration({ collaboration: { fragment, user: { name: "Ada", color: "#336699" } } }),
  );
  keepCollabUndoAlive(editor);
  if (fit) fitAiForkToCollab(editor as never, onMerge);
  const el = document.createElement("div");
  document.body.appendChild(el);
  editor.mount(el);
  editor.replaceBlocks(editor.document, [{ type: "paragraph", content: "Hello world" }]);
  const forkDoc = editor.getExtension("yForkDoc" as never) as unknown as ForkDoc;
  return { editor, ydoc, fragment, forkDoc, blockId: editor.document[0]!.id };
}

const text = (editor: BlockNoteEditor) => editor.prosemirrorState.doc.textContent;
const HELLO = { from: 3, to: 8 };

describe("fitAiForkToCollab: positions", () => {
  it("fails to track a selection through an AI rewrite without the fix", () => {
    const { editor, forkDoc, blockId } = collabEditor(false);
    forkDoc.fork();
    const from = trackPosition(editor, HELLO.from);
    editor.updateBlock(blockId, { content: "Goodbye world" });
    expect(() => from()).toThrow("Position not found");
  });

  it("tracks a selection through an AI rewrite while forked", () => {
    const { editor, forkDoc, blockId } = collabEditor();
    forkDoc.fork();
    expect(editor.prosemirrorState.doc.textBetween(HELLO.from, HELLO.to)).toBe("Hello");
    const from = trackPosition(editor, HELLO.from);
    const to = trackPosition(editor, HELLO.to, "right");
    editor.updateBlock(blockId, { content: "Goodbye world" });
    expect(editor.prosemirrorState.doc.textBetween(from(), to())).toBe("Goodbye");
  });

  it("follows remote edits through Yjs when not forked", () => {
    const { editor, ydoc } = collabEditor();
    const world = trackPosition(editor, HELLO.to + 1);
    const peer = new Y.Doc();
    Y.applyUpdate(peer, Y.encodeStateAsUpdate(ydoc));
    const sv = Y.encodeStateVector(peer);
    const peerText = peer.getXmlFragment("doc").get(0) as Y.XmlElement;
    const paragraphText = ((peerText.get(0) as Y.XmlElement).get(0) as Y.XmlElement).get(0) as Y.XmlText;
    paragraphText.insert(0, "Oh. ");
    Y.applyUpdate(ydoc, Y.encodeStateAsUpdate(peer, sv));
    expect(text(editor)).toBe("Oh. Hello world");
    expect(editor.prosemirrorState.doc.textBetween(world(), world() + 5)).toBe("world");
  });
});

describe("fitAiForkToCollab: accept and undo", () => {
  it("undoes the user's own edit instead of the AI's without the fix", () => {
    const { editor, forkDoc, blockId } = collabEditor(false);
    forkDoc.fork();
    editor.updateBlock(blockId, { content: "AI text" });
    forkDoc.merge({ keepChanges: true });
    editor.undo();
    expect(text(editor)).toBe("");
  });

  it("undoes an accepted change in one step and keeps the user's edit", () => {
    const { editor, forkDoc, blockId } = collabEditor();
    forkDoc.fork();
    editor.updateBlock(blockId, { content: "AI text" });
    forkDoc.merge({ keepChanges: true });
    expect(text(editor)).toBe("AI text");
    editor.undo();
    expect(text(editor)).toBe("Hello world");
    editor.redo();
    expect(text(editor)).toBe("AI text");
  });

  it("writes an accepted change to the shared doc", () => {
    const { editor, fragment, forkDoc, blockId } = collabEditor();
    forkDoc.fork();
    editor.updateBlock(blockId, { content: "AI text" });
    expect(fragment.toString()).toContain("Hello world");
    forkDoc.merge({ keepChanges: true });
    expect(fragment.toString()).toContain("AI text");
    expect(fragment.toString()).not.toContain("Hello world");
  });

  it("keeps typing after an accept as its own undo step", () => {
    const { editor, forkDoc, blockId } = collabEditor();
    forkDoc.fork();
    editor.updateBlock(blockId, { content: "AI text" });
    forkDoc.merge({ keepChanges: true });
    editor.setTextCursorPosition(blockId, "end");
    editor.insertInlineContent("!");
    editor.undo();
    expect(text(editor)).toBe("AI text");
    editor.undo();
    expect(text(editor)).toBe("Hello world");
  });

  it("leaves the doc and undo alone on reject", () => {
    const { editor, fragment, forkDoc, blockId } = collabEditor();
    forkDoc.fork();
    editor.updateBlock(blockId, { content: "AI text" });
    forkDoc.merge({ keepChanges: false });
    expect(text(editor)).toBe("Hello world");
    expect(fragment.toString()).not.toContain("AI text");
    editor.undo();
    expect(text(editor)).toBe("");
  });

  it("keeps undo working after an extension registers following an accept", () => {
    const { editor, forkDoc, blockId } = collabEditor();
    forkDoc.fork();
    editor.updateBlock(blockId, { content: "AI text" });
    forkDoc.merge({ keepChanges: true });
    editor.registerExtension({ key: "extra", prosemirrorPlugins: [new Plugin({})] });
    editor.undo();
    expect(text(editor)).toBe("Hello world");
  });

  it("does nothing on an editor without collaboration", () => {
    const editor = BlockNoteEditor.create();
    expect(() => fitAiForkToCollab(editor as never)).not.toThrow();
  });
});

describe("fitAiForkToCollab: version signals", () => {
  it("signals around the accepted change, with the shared doc still unchanged at the start", () => {
    const seen: [string, string][] = [];
    const { editor, fragment, forkDoc, blockId } = collabEditor(true, (step) => seen.push([step, fragment.toString()]));
    forkDoc.fork();
    editor.updateBlock(blockId, { content: "AI text" });
    forkDoc.merge({ keepChanges: true });
    expect(seen.map(([step]) => step)).toEqual(["start", "done"]);
    expect(seen[0]![1]).toContain("Hello world");
    expect(seen[1]![1]).toContain("AI text");
  });

  it("signals nothing when the change is rejected", () => {
    const onMerge = vi.fn();
    const { forkDoc } = collabEditor(true, onMerge);
    forkDoc.fork();
    forkDoc.merge({ keepChanges: false });
    expect(onMerge).not.toHaveBeenCalled();
  });
});
