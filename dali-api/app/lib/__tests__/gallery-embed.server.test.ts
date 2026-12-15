import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  IMAGE_TIMEOUT_MS,
  TEXT_CACHE_SIZE,
  TEXT_CACHE_TTL_MS,
  currentEmbedModel,
  embedImages,
  embedText,
  galleryVectorMinSim,
  isImageEmbedConfigured,
  resetEmbedTextCache,
  vectorLiteral,
} from "../gallery-embed.server";

const vec = (x = 0.1) => Array.from({ length: 768 }, () => x);
const ok = (body: unknown) => ({ ok: true, json: async () => body });
const fetchMock = vi.fn();

beforeEach(() => {
  vi.stubGlobal("fetch", fetchMock);
  vi.stubEnv("GALLERY_EMBED_IMAGE_URL", "https://img.test/embed");
  vi.stubEnv("GALLERY_EMBED_TEXT_URL", "https://txt.test/embed");
  vi.stubEnv("GALLERY_EMBED_SECRET", "s3cret");
  vi.stubEnv("GALLERY_EMBED_MODEL", "");
  vi.stubEnv("GALLERY_VECTOR_MIN_SIM", "");
  fetchMock.mockReset();
  resetEmbedTextCache();
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("config", () => {
  it("defaults the model and the cutoff", () => {
    expect(currentEmbedModel()).toBe("siglip2-base-p16-224@1");
    expect(galleryVectorMinSim()).toBe(0.06);
    vi.stubEnv("GALLERY_VECTOR_MIN_SIM", "0.12");
    vi.stubEnv("GALLERY_EMBED_MODEL", "other@2");
    expect(galleryVectorMinSim()).toBe(0.12);
    expect(currentEmbedModel()).toBe("other@2");
  });

  it("is unconfigured without the url or the secret", () => {
    vi.stubEnv("GALLERY_EMBED_SECRET", "");
    expect(isImageEmbedConfigured()).toBe(false);
  });

  it("formats a vector for pgvector", () => {
    expect(vectorLiteral([1, 0.5])).toBe("[1,0.5]");
  });
});

describe("embedImages", () => {
  it("posts the urls with the bearer secret and maps unreadable images to null", async () => {
    fetchMock.mockResolvedValue(ok({ model: "m@1", vectors: [vec(), null] }));
    const result = await embedImages(["https://a", "https://b"]);
    expect(result?.model).toBe("m@1");
    expect(result?.vectors[0]).toHaveLength(768);
    expect(result?.vectors[1]).toBeNull();
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://img.test/embed");
    expect(init.headers.authorization).toBe("Bearer s3cret");
    expect(JSON.parse(init.body)).toEqual({ urls: ["https://a", "https://b"] });
  });

  it("gives an image batch 240s, inside the 5 minute job lease", () => {
    expect(IMAGE_TIMEOUT_MS).toBe(240_000);
  });

  it("treats a wrong-length vector as unreadable", async () => {
    fetchMock.mockResolvedValue(ok({ model: "m@1", vectors: [[1, 2, 3]] }));
    expect((await embedImages(["https://a"]))?.vectors).toEqual([null]);
  });

  it("throws when unconfigured without calling out", async () => {
    vi.stubEnv("GALLERY_EMBED_IMAGE_URL", "");
    await expect(embedImages(["https://a"])).rejects.toThrow("GALLERY_EMBED_IMAGE_URL or GALLERY_EMBED_SECRET is not set");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("throws with the HTTP status on an error status", async () => {
    fetchMock.mockResolvedValueOnce({ ok: false, status: 401, json: async () => ({}) });
    await expect(embedImages(["https://a"])).rejects.toThrow("embedding service answered HTTP 401");
  });

  it("throws with the cause on a network failure", async () => {
    fetchMock.mockRejectedValueOnce(new Error("connect ECONNREFUSED"));
    await expect(embedImages(["https://a"])).rejects.toThrow("embedding service unreachable: connect ECONNREFUSED");
  });

  it("throws on a malformed body or a mismatched count", async () => {
    fetchMock.mockResolvedValueOnce(ok({ vectors: [] }));
    await expect(embedImages(["https://a"])).rejects.toThrow("sent no model or vectors");
    fetchMock.mockResolvedValueOnce(ok({ model: "m@1", vectors: [] }));
    await expect(embedImages(["https://a"])).rejects.toThrow("sent 0 vectors for 1 photos");
  });
});

describe("embedText", () => {
  it("returns the vector and model, and sends the text with a timeout signal", async () => {
    fetchMock.mockResolvedValue(ok({ model: "m@1", vector: vec() }));
    const result = await embedText("whiteboard");
    expect(result?.model).toBe("m@1");
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://txt.test/embed");
    expect(JSON.parse(init.body)).toEqual({ text: "whiteboard" });
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });

  it("returns null when the call fails or times out", async () => {
    fetchMock.mockRejectedValue(new DOMException("timed out", "TimeoutError"));
    expect(await embedText("pizza")).toBeNull();
  });

  it("aborts at its timeout and falls back to null", async () => {
    vi.useFakeTimers();
    try {
      fetchMock.mockImplementation(
        (_url: string, init: { signal: AbortSignal }) =>
          new Promise((_resolve, reject) => init.signal.addEventListener("abort", () => reject(init.signal.reason))),
      );
      const pending = embedText("slow query", { timeoutMs: 800 });
      await vi.advanceTimersByTimeAsync(799);
      expect(fetchMock.mock.calls[0][1].signal.aborted).toBe(false);
      await vi.advanceTimersByTimeAsync(2);
      expect(await pending).toBeNull();
      expect(fetchMock.mock.calls[0][1].signal.aborted).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it("returns null when unconfigured", async () => {
    vi.stubEnv("GALLERY_EMBED_TEXT_URL", "");
    expect(await embedText("pizza")).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("serves a repeat query from the cache until it expires", async () => {
    fetchMock.mockResolvedValue(ok({ model: "m@1", vector: vec() }));
    let clock = 1_000;
    const now = () => clock;
    await embedText("Pizza", { now });
    await embedText(" pizza ", { now });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    clock += TEXT_CACHE_TTL_MS + 1;
    await embedText("pizza", { now });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("keeps at most 500 entries, dropping the least recently used", async () => {
    fetchMock.mockResolvedValue(ok({ model: "m@1", vector: vec() }));
    for (let i = 0; i <= TEXT_CACHE_SIZE; i++) await embedText(`query ${i}`);
    expect(fetchMock).toHaveBeenCalledTimes(TEXT_CACHE_SIZE + 1);
    await embedText("query 1");
    expect(fetchMock).toHaveBeenCalledTimes(TEXT_CACHE_SIZE + 1);
    await embedText("query 0");
    expect(fetchMock).toHaveBeenCalledTimes(TEXT_CACHE_SIZE + 2);
  });
});
