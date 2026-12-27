export const MAX_PREVIEW_BYTES = 2 * 1024 * 1024;

export type LoadedText = { text: string; truncated: boolean };

function decode(bytes: Uint8Array, truncated: boolean): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes, { stream: truncated });
  } catch {
    return new TextDecoder("windows-1252").decode(bytes);
  }
}

/** Reads a text file for a preview, and stops the download once it has `maxBytes`. */
export async function readText(url: string, signal?: AbortSignal, maxBytes = MAX_PREVIEW_BYTES): Promise<LoadedText> {
  const res = await fetch(url, { signal });
  if (!res.ok || !res.body) throw new Error(`Could not read the file (${res.status})`);
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (size <= maxBytes) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    size += value.byteLength;
  }
  const truncated = size > maxBytes;
  if (truncated) await reader.cancel();
  const bytes = new Uint8Array(size);
  let at = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, at);
    at += chunk.byteLength;
  }
  return { text: decode(bytes.subarray(0, Math.min(size, maxBytes)), truncated), truncated };
}
