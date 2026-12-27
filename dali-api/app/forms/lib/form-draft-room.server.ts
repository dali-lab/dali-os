import type * as Y from "yjs";
import { formDraftName } from "~/collab/roomName";
import { replaceFormDraftRoom, transactCollabDoc } from "~/collab/write";
import type { Question } from "~/types";

const byKey = (entries: [string, unknown][]) =>
  Object.fromEntries(entries.filter(([, v]) => v !== undefined).sort(([a], [b]) => (a < b ? -1 : 1)));

/** Puts `questions` in the form's shared draft, leaving it alone when it already holds them. */
export async function showInFormDraftRoom(formId: string, questions: Question[], userId: string): Promise<void> {
  const held = await transactCollabDoc(formDraftName(formId), userId, (live) =>
    JSON.stringify(live.getArray<Y.Map<unknown>>("items").map((m) => byKey([...m.entries()]))),
  );
  if (held === JSON.stringify(questions.map((q) => byKey(Object.entries(q))))) return;
  await replaceFormDraftRoom(formId, questions, userId);
}
