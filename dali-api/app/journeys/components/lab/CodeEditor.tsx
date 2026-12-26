import { useImperativeHandle, useLayoutEffect, useRef, type Ref } from "react";
import { setDiagnostics } from "@codemirror/lint";
import type { EditorState, StateEffect } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import type { Problem } from "~/journeys/lib/lab-lint";
import type { LabFiles } from "~/journeys/lib/types";
import { cursorOf, labEditorState, type EditorHost } from "./editor/extensions";

export interface CodeEditorHandle {
  goTo: (from: number, to: number) => void;
}

export interface CodeEditorProps {
  path: string;
  value: string;
  files: LabFiles;
  /** Problems found in exactly this text, or null while it is still being checked. */
  problems: Problem[] | null;
  onChange: (path: string, value: string) => void;
  onCursor: EditorHost["onCursor"];
  handleRef?: Ref<CodeEditorHandle>;
}

export default function CodeEditor({ path, value, files, problems, onChange, onCursor, handleRef }: CodeEditorProps) {
  const parentRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  const shownRef = useRef<string | null>(null);
  const keptRef = useRef(new Map<string, { state: EditorState; scroll: StateEffect<unknown> }>());
  const latest = useRef({ files, onChange, onCursor });
  latest.current = { files, onChange, onCursor };

  useLayoutEffect(() => {
    const view = new EditorView({ parent: parentRef.current! });
    viewRef.current = view;
    return () => {
      view.destroy();
      viewRef.current = null;
      shownRef.current = null;
    };
  }, []);

  useLayoutEffect(() => {
    const view = viewRef.current!;
    if (shownRef.current === path) {
      if (view.state.doc.toString() !== value) view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: value } });
      return;
    }
    if (shownRef.current !== null) keptRef.current.set(shownRef.current, { state: view.state, scroll: view.scrollSnapshot() });
    const kept = keptRef.current.get(path);
    const reuse = kept?.state.doc.toString() === value ? kept : null;
    view.setState(
      reuse?.state ??
        labEditorState(path, value, {
          files: () => latest.current.files,
          onChange: (code) => latest.current.onChange(path, code),
          onCursor: (cursor) => latest.current.onCursor(cursor),
        }),
    );
    if (reuse) view.dispatch({ effects: reuse.scroll });
    shownRef.current = path;
    latest.current.onCursor(cursorOf(view.state));
  }, [path, value]);

  useLayoutEffect(() => {
    const view = viewRef.current;
    if (!view || !problems) return;
    view.dispatch(setDiagnostics(view.state, problems));
  }, [path, problems]);

  useImperativeHandle(handleRef, () => ({
    goTo(from, to) {
      const view = viewRef.current;
      if (!view) return;
      const end = view.state.doc.length;
      const range = { anchor: Math.min(from, end), head: Math.min(to, end) };
      view.dispatch({ selection: range, effects: EditorView.scrollIntoView(range.anchor, { y: "center" }) });
      view.focus();
    },
  }));

  return <div ref={parentRef} className="h-full min-h-0 bg-os-well" />;
}
