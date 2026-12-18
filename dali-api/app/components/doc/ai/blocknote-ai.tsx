import { AIExtension, getAISlashMenuItems } from "@blocknote/xl-ai";
import { en as aiEn } from "@blocknote/xl-ai/locales";
import "@blocknote/xl-ai/style.css";
import { FormattingToolbarExtension } from "@blocknote/core/extensions";
import { useBlockNoteEditor, useComponentsContext, useExtension, type DefaultReactSuggestionItem } from "@blocknote/react";
import { DefaultChatTransport } from "ai";
import { useFeatureFlag } from "~/components/FeatureFlags";
import { nameToHexColor } from "../collab-doc";
import type { DocEditorInstance } from "../schema/build";
import { isAiEnvEnabled } from "./env";
import { AiSparkleIcon } from "./AiSparkleIcon";

export const BLOCKNOTE_AI_ENDPOINT = "/api/ai/doc/blocknote";
export const BLOCKNOTE_AI_FLAG = "blocknote-ai" as const;

export const blockNoteAiDictionary = {
  ...aiEn,
  ai_default_commands: {
    ...aiEn.ai_default_commands,
    continue_writing: { title: "Continue writing", aliases: undefined },
    add_action_items: { title: "Add action items", aliases: undefined },
    write_anything: { ...aiEn.ai_default_commands.write_anything, title: "Write anything…" },
    fix_spelling: { title: "Fix spelling", aliases: undefined },
    improve_writing: { title: "Improve writing", aliases: undefined },
  },
  ai_menu: {
    ...aiEn.ai_menu,
    status: { ...aiEn.ai_menu.status, error: "Something went wrong. Try again." },
  },
};

/** Whether this mount runs BlockNote's AI: the surface opts in, the server has a key, and the flag is on for this member. */
export function useBlockNoteAi(aiEnabled: boolean | undefined): boolean {
  const flag = useFeatureFlag(BLOCKNOTE_AI_FLAG);
  return (aiEnabled ?? false) && flag && isAiEnvEnabled();
}

export function blockNoteAiExtension() {
  return AIExtension({
    transport: new DefaultChatTransport({ api: BLOCKNOTE_AI_ENDPOINT }),
    agentCursor: { name: "AI", color: nameToHexColor("AI") },
  });
}

export function blockNoteAiSlashItems(editor: DocEditorInstance): DefaultReactSuggestionItem[] {
  return getAISlashMenuItems(editor as never).map((item) => ({ ...item, icon: <AiSparkleIcon size={16} /> }));
}

export function BlockNoteAiToolbarButton() {
  const Components = useComponentsContext()!;
  const editor = useBlockNoteEditor();
  const ai = useExtension(AIExtension);
  const toolbar = useExtension(FormattingToolbarExtension);
  if (!editor.isEditable) return null;
  return (
    <Components.FormattingToolbar.Button
      mainTooltip="Edit with AI"
      label="Edit with AI"
      icon={<AiSparkleIcon size={14} />}
      onClick={() => {
        const blocks = editor.getSelection()?.blocks;
        if (!blocks?.length) return;
        ai.openAIMenuAtBlock(blocks[blocks.length - 1]!.id);
        toolbar.store.setState(false);
      }}
    />
  );
}
