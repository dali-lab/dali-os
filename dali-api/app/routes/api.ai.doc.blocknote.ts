import type { Route } from "./+types/api.ai.doc.blocknote";
import { convertToModelMessages, safeValidateUIMessages, streamText, type UIMessage } from "ai";
import { aiDocumentFormats, injectDocumentStateMessages, toolDefinitionsToToolSet } from "@blocknote/xl-ai/server";
import { aiSdkModel } from "~/lib/ai.server";
import { gateAiDocRequest } from "~/lib/ai-doc-gate.server";
import { aiQuotaResponse, claimAiQuota } from "~/lib/ai-quota.server";
import { recordTokenUsage } from "~/lib/ai-usage.server";
import { isLabMember } from "~/lib/roles";

export const BODY_MAX_CHARS = 1_000_000;
export const MESSAGES_MAX = 40;
const TOOLS_MAX = 10;
const MAX_OUTPUT_TOKENS = 8192;

type ToolDefinitions = Parameters<typeof toolDefinitionsToToolSet>[0];

const isPlainObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

export function validToolDefinitions(value: unknown): value is ToolDefinitions {
  if (!isPlainObject(value)) return false;
  const entries = Object.values(value);
  return entries.length > 0 && entries.length <= TOOLS_MAX && entries.every((d) => isPlainObject(d) && isPlainObject(d.inputSchema));
}

const bad = (error: string, status = 400) => Response.json({ error }, { status });

export async function action({ request }: Route.ActionArgs) {
  const gate = await gateAiDocRequest(request);
  if (!gate.ok) return gate.response;
  const { provider, userId } = gate;
  if (!(await isLabMember(userId, request))) return bad("Forbidden", 403);

  const raw = await request.text();
  if (raw.length > BODY_MAX_CHARS) return bad("This document is too long for AI.", 413);
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return bad("Invalid JSON");
  }
  if (!isPlainObject(body)) return bad("Invalid request body");
  if (!Array.isArray(body.messages) || body.messages.length === 0 || body.messages.length > MESSAGES_MAX) {
    return bad("messages must be a non-empty array");
  }
  if (!validToolDefinitions(body.toolDefinitions)) return bad("toolDefinitions are missing or invalid");
  const validated = await safeValidateUIMessages({ messages: body.messages });
  if (!validated.success) return bad("messages are invalid");

  const quota = await claimAiQuota(userId);
  if (!quota.ok) return aiQuotaResponse(quota);

  const tools = toolDefinitionsToToolSet(body.toolDefinitions);
  const result = streamText({
    model: aiSdkModel(provider, "doc"),
    system: aiDocumentFormats.html.systemPrompt,
    messages: await convertToModelMessages(injectDocumentStateMessages(validated.data as UIMessage[]), { tools }),
    tools,
    toolChoice: "required",
    maxOutputTokens: MAX_OUTPUT_TOKENS,
    abortSignal: request.signal,
    onFinish: ({ totalUsage }) =>
      recordTokenUsage(userId, quota.day, totalUsage.inputTokens ?? 0, totalUsage.outputTokens ?? 0),
    onError: ({ error }) => {
      console.error("[ai] doc (blocknote) stream failed:", error instanceof Error ? error.name : "unknown");
    },
  });
  return result.toUIMessageStreamResponse({ onError: () => "AI request failed" });
}
