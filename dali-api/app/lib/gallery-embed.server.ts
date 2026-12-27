import { GALLERY_VECTOR_MIN_SIM_DEFAULT } from "~/community/lib/gallery";

export const GALLERY_EMBED_DIMS = 768;
export const DEFAULT_EMBED_MODEL = "siglip2-base-p16-224@1";
export const IMAGE_TIMEOUT_MS = 240_000;
export const TEXT_TIMEOUT_MS = 800;
export const TEXT_PAGED_TIMEOUT_MS = 3_000;
export const TEXT_CACHE_SIZE = 500;
export const TEXT_CACHE_TTL_MS = 10 * 60_000;

const env = (name: string) => process.env[name]?.trim() || null;

export const isImageEmbedConfigured = () => Boolean(env("GALLERY_EMBED_IMAGE_URL") && env("GALLERY_EMBED_SECRET"));
export const isTextEmbedConfigured = () => Boolean(env("GALLERY_EMBED_TEXT_URL") && env("GALLERY_EMBED_SECRET"));

export const currentEmbedModel = () => env("GALLERY_EMBED_MODEL") ?? DEFAULT_EMBED_MODEL;

export function galleryVectorMinSim(): number {
  const parsed = Number(env("GALLERY_VECTOR_MIN_SIM"));
  return env("GALLERY_VECTOR_MIN_SIM") !== null && Number.isFinite(parsed) ? parsed : GALLERY_VECTOR_MIN_SIM_DEFAULT;
}

export const vectorLiteral = (vector: number[]) => `[${vector.join(",")}]`;

export const isEmbedding = (v: unknown): v is number[] =>
  Array.isArray(v) && v.length === GALLERY_EMBED_DIMS && v.every((x) => typeof x === "number" && Number.isFinite(x));

type PostResult = { ok: true; json: unknown } | { ok: false; error: string };

async function post(url: string, body: unknown, timeoutMs: number): Promise<PostResult> {
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${env("GALLERY_EMBED_SECRET")}` },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) return { ok: false, error: `embedding service answered HTTP ${res.status}` };
    return { ok: true, json: await res.json() };
  } catch (err) {
    return { ok: false, error: `embedding service unreachable: ${err instanceof Error ? err.message : String(err)}` };
  }
}

/** One vector per url, null where the service couldn't read that image. Throws when unconfigured or the call fails. */
export async function embedImages(urls: string[]): Promise<{ model: string; vectors: (number[] | null)[] }> {
  const url = env("GALLERY_EMBED_IMAGE_URL");
  if (!url || !env("GALLERY_EMBED_SECRET")) throw new Error("GALLERY_EMBED_IMAGE_URL or GALLERY_EMBED_SECRET is not set");
  const res = await post(url, { urls }, IMAGE_TIMEOUT_MS);
  if (!res.ok) throw new Error(res.error);
  const json = res.json as { model?: unknown; vectors?: unknown } | null;
  if (!json || typeof json.model !== "string" || !Array.isArray(json.vectors)) {
    throw new Error("embedding service sent no model or vectors");
  }
  if (json.vectors.length !== urls.length) {
    throw new Error(`embedding service sent ${json.vectors.length} vectors for ${urls.length} photos`);
  }
  return { model: json.model, vectors: json.vectors.map((v) => (isEmbedding(v) ? v : null)) };
}

const textCache = new Map<string, { at: number; value: { model: string; vector: number[] } }>();

export function resetEmbedTextCache() {
  textCache.clear();
}

/** The query's vector, cached per machine; null when unconfigured, slow or failing. */
export async function embedText(
  text: string,
  { timeoutMs = TEXT_TIMEOUT_MS, now = Date.now }: { timeoutMs?: number; now?: () => number } = {},
): Promise<{ model: string; vector: number[] } | null> {
  const url = env("GALLERY_EMBED_TEXT_URL");
  if (!url || !env("GALLERY_EMBED_SECRET")) return null;
  const key = text.trim().toLowerCase();
  const hit = textCache.get(key);
  if (hit && now() - hit.at < TEXT_CACHE_TTL_MS) {
    textCache.delete(key);
    textCache.set(key, hit);
    return hit.value;
  }
  textCache.delete(key);
  const res = await post(url, { text: text.trim() }, timeoutMs);
  const json = (res.ok ? res.json : null) as { model?: unknown; vector?: unknown } | null;
  if (!json || typeof json.model !== "string" || !isEmbedding(json.vector)) return null;
  const value = { model: json.model, vector: json.vector };
  textCache.set(key, { at: now(), value });
  while (textCache.size > TEXT_CACHE_SIZE) textCache.delete(textCache.keys().next().value as string);
  return value;
}
