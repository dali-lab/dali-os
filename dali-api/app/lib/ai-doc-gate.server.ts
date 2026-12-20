import { requireAuth } from "~/lib/auth";
import { resolveAiProvider, type AiProvider } from "~/lib/ai.server";
import { checkRateLimit } from "~/lib/rate-limit";

const AI_BURST_MAX = 10;
const AI_BURST_WINDOW_MS = 60_000;

export type AiDocGate = { ok: true; userId: string; provider: AiProvider } | { ok: false; response: Response };

/** Sign-in, POST only, the per-user burst limit, then a provider; the caller validates its body before claiming the daily quota. */
export async function gateAiDocRequest(request: Request): Promise<AiDocGate> {
  const auth = await requireAuth(request);
  if (!auth.ok) return { ok: false, response: auth.response };
  if (request.method !== "POST") {
    return { ok: false, response: Response.json({ error: "Method not allowed" }, { status: 405 }) };
  }
  const burstLimited = checkRateLimit(request, { max: AI_BURST_MAX, windowMs: AI_BURST_WINDOW_MS }, `ai:${auth.user.sub}`);
  if (burstLimited) {
    const retryAfter = burstLimited.headers.get("Retry-After") ?? "60";
    return {
      ok: false,
      response: Response.json(
        { error: `You're sending AI requests too quickly — try again in ${retryAfter}s.` },
        { status: 429, headers: { "Retry-After": retryAfter } },
      ),
    };
  }
  const provider = resolveAiProvider();
  if (!provider) return { ok: false, response: Response.json({ aiEnabled: false }, { status: 503 }) };
  return { ok: true, userId: auth.user.sub, provider };
}
