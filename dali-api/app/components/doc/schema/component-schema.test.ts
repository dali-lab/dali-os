// @vitest-environment jsdom
import { BlockNoteEditor } from "@blocknote/core";
import { en } from "@blocknote/core/locales";
import { locales as multiColumnLocales } from "@blocknote/xl-multi-column";
import { describe, expect, it } from "vitest";
import { EDITOR_PRESETS, type EditorPresetName } from "../features";
import { buildSchema } from "./build";

function load(preset: EditorPresetName) {
  const editor = BlockNoteEditor.create({
    schema: buildSchema(EDITOR_PRESETS[preset]),
    dictionary: { ...en, multi_column: multiColumnLocales.en },
    initialContent: [
      { type: "component", props: { kind: "stats", data: "" } },
      { type: "paragraph", content: "after" },
    ],
  } as never) as unknown as BlockNoteEditor;
  return editor.document.map((b) => b.type);
}

describe("a component block", () => {
  it.each(["document", "resource"] as const)("survives loading on the %s surface", (preset) => {
    expect(load(preset)).toContain("component");
  });

  it("is not part of a surface without components", () => {
    expect(buildSchema(EDITOR_PRESETS.notes).blockSchema).not.toHaveProperty("component");
  });
});
