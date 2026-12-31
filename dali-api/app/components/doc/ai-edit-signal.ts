import type { AiEditMessage, AiEditStep } from "~/collab/version-sources";

const senders = new Map<string, (payload: string) => void>();

export function setAiEditSender(documentName: string, send: ((payload: string) => void) | null): void {
  if (send) senders.set(documentName, send);
  else senders.delete(documentName);
}

/** Tells the collab server an AI edit starts or ends. It travels on the doc's own socket, so it stays in order with the edits. */
export function signalAiEdit(documentName: string | undefined, step: AiEditStep, source: AiEditMessage["source"]): void {
  if (!documentName) return;
  senders.get(documentName)?.(JSON.stringify({ type: "ai-edit", step, source } satisfies AiEditMessage));
}
