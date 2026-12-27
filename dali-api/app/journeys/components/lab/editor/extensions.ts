import { acceptCompletion, autocompletion, closeBrackets, closeBracketsKeymap, completionKeymap } from "@codemirror/autocomplete";
import { defaultKeymap, history, historyKeymap, indentWithTab } from "@codemirror/commands";
import { css } from "@codemirror/lang-css";
import { html } from "@codemirror/lang-html";
import { javascript } from "@codemirror/lang-javascript";
import { json } from "@codemirror/lang-json";
import { markdown } from "@codemirror/lang-markdown";
import { bracketMatching, foldGutter, foldKeymap, indentOnInput, indentUnit } from "@codemirror/language";
import { nextDiagnostic } from "@codemirror/lint";
import { highlightSelectionMatches, search, searchKeymap } from "@codemirror/search";
import { EditorState, Prec, type Extension } from "@codemirror/state";
import {
  crosshairCursor,
  drawSelection,
  dropCursor,
  EditorView,
  highlightActiveLine,
  highlightActiveLineGutter,
  keymap,
  lineNumbers,
  rectangularSelection,
} from "@codemirror/view";
import type { LabFiles } from "~/journeys/lib/types";
import { codeColors } from "./code-colors";
import { labCompletions } from "./completions";
import { indentGuides } from "./indent-guides";
import { fileType } from "./languages";
import { labEditorTheme } from "./theme";

const LANGUAGES: Record<string, () => Extension> = { html, css, javascript, json, markdown };

const PHRASES = {
  next: "Next",
  previous: "Previous",
  all: "All",
  "match case": "Match case",
  regexp: "Regex",
  "by word": "Whole word",
  replace: "Replace",
  "replace all": "Replace all",
};

export interface EditorHost {
  files: () => LabFiles;
  onChange: (value: string) => void;
  onCursor: (cursor: { line: number; column: number; selected: number }) => void;
}

export function cursorOf(state: EditorState) {
  const { head, from, to } = state.selection.main;
  const line = state.doc.lineAt(head);
  return { line: line.number, column: head - line.from + 1, selected: to - from };
}

export function labEditorState(path: string, code: string, host: EditorHost): EditorState {
  const language = fileType(path).language;
  return EditorState.create({
    doc: code,
    extensions: [
      lineNumbers(),
      foldGutter(),
      highlightActiveLine(),
      highlightActiveLineGutter(),
      history(),
      drawSelection(),
      dropCursor(),
      rectangularSelection(),
      crosshairCursor(),
      EditorState.allowMultipleSelections.of(true),
      EditorState.tabSize.of(2),
      indentUnit.of("  "),
      EditorState.phrases.of(PHRASES),
      indentOnInput(),
      bracketMatching(),
      closeBrackets(),
      autocompletion({ icons: false }),
      highlightSelectionMatches(),
      search({ top: true }),
      language ? LANGUAGES[language]() : [],
      labCompletions(path, host.files),
      Prec.highest(codeColors),
      indentGuides,
      labEditorTheme,
      keymap.of([
        ...closeBracketsKeymap,
        { key: "Tab", run: acceptCompletion },
        { key: "F8", run: nextDiagnostic },
        ...completionKeymap,
        ...searchKeymap,
        ...historyKeymap,
        ...foldKeymap,
        ...defaultKeymap,
        indentWithTab,
      ]),
      EditorView.contentAttributes.of({ "aria-label": `Editing ${path}`, autocapitalize: "off", autocorrect: "off", spellcheck: "false" }),
      EditorView.updateListener.of((u) => {
        if (u.docChanged) host.onChange(u.state.doc.toString());
        if (u.docChanged || u.selectionSet) host.onCursor(cursorOf(u.state));
      }),
    ],
  });
}
