import { z } from "zod";

/** How a version's changes were made when it wasn't a person typing. */
export const VERSION_SOURCES = ["ask-ai", "enhance", "agent", "restore"] as const;
export type VersionSource = (typeof VERSION_SOURCES)[number];

const SOURCE_LABELS: Record<VersionSource, string> = {
  "ask-ai": "Ask AI",
  enhance: "Enhance",
  agent: "an agent",
  restore: "a restore",
};

const SOURCE_TAGS: Record<VersionSource, string> = {
  "ask-ai": "Ask AI",
  enhance: "Enhance",
  agent: "Agent",
  restore: "Restored",
};

export function versionSourceTag(source: string): string | null {
  return SOURCE_TAGS[source as VersionSource] ?? null;
}

export function versionSourceLabel(source: string): string | null {
  return SOURCE_LABELS[source as VersionSource] ?? null;
}

const AiEditMessageSchema = z.object({
  type: z.literal("ai-edit"),
  step: z.enum(["start", "done", "cancel"]),
  source: z.enum(["ask-ai", "enhance"]),
});
export type AiEditMessage = z.infer<typeof AiEditMessageSchema>;
export type AiEditStep = AiEditMessage["step"];

export function parseAiEditMessage(payload: string): AiEditMessage | null {
  try {
    return AiEditMessageSchema.safeParse(JSON.parse(payload)).data ?? null;
  } catch {
    return null;
  }
}
