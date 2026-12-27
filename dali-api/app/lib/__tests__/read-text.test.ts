import { afterEach, describe, expect, it, vi } from "vitest";
import { readText } from "~/lib/read-text";

const respond = (body: BodyInit | null, init?: ResponseInit) => vi.stubGlobal("fetch", vi.fn(async () => new Response(body, init)));

afterEach(() => vi.unstubAllGlobals());

describe("readText", () => {
  it("reads UTF-8 and drops the byte order mark", async () => {
    respond("\uFEFFname,café");
    expect(await readText("/f")).toEqual({ text: "name,café", truncated: false });
  });

  it("reads the Windows encoding Excel saves", async () => {
    respond(new Uint8Array([0x63, 0x61, 0x66, 0xe9]));
    expect((await readText("/f")).text).toBe("café");
  });

  it("does not call a file of exactly the limit truncated", async () => {
    respond("abcd");
    expect(await readText("/f", undefined, 4)).toEqual({ text: "abcd", truncated: false });
  });

  it("stops at the limit, cancels the rest and keeps UTF-8 when the cut lands inside a character", async () => {
    const cancel = vi.fn();
    const bytes = new TextEncoder().encode("abcé and more");
    respond(new ReadableStream({ pull: (c) => c.enqueue(bytes), cancel }));
    expect(await readText("/f", undefined, 4)).toEqual({ text: "abc", truncated: true });
    expect(cancel).toHaveBeenCalled();
  });

  it("rejects on an error response", async () => {
    respond("expired", { status: 403 });
    await expect(readText("/f")).rejects.toThrow("403");
  });
});
