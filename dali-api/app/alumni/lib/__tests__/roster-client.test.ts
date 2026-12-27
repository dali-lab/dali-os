import { afterEach, describe, expect, it, vi } from "vitest";
import { chunkIds, plural, postRosterAction, sumChunks } from "../roster-client";

afterEach(() => vi.unstubAllGlobals());

describe("chunkIds", () => {
  it("splits into chunks of 100 by default, keeping order", () => {
    const ids = Array.from({ length: 250 }, (_, i) => i);
    const chunks = chunkIds(ids);
    expect(chunks.map((c) => c.length)).toEqual([100, 100, 50]);
    expect(chunks.flat()).toEqual(ids);
  });

  it("returns nothing for no ids and one chunk for a few", () => {
    expect(chunkIds([])).toEqual([]);
    expect(chunkIds(["a", "b"])).toEqual([["a", "b"]]);
  });
});

describe("sumChunks", () => {
  it("adds every counter across chunks", () => {
    const a = { queued: 100, noAddress: 1, dartmouthOnlySkipped: 2, alreadyInvited: 0, notInvitable: 3 };
    const b = { queued: 50, noAddress: 0, dartmouthOnlySkipped: 1, alreadyInvited: 4, notInvitable: 0 };
    expect(sumChunks([a, b])).toEqual({ queued: 150, noAddress: 1, dartmouthOnlySkipped: 3, alreadyInvited: 4, notInvitable: 3 });
    expect(sumChunks([]).queued).toBe(0);
  });
});

describe("plural", () => {
  it("counts with the right noun", () => {
    expect(plural(1, "invite", "invites")).toBe("1 invite");
    expect(plural(0, "invite", "invites")).toBe("0 invites");
    expect(plural(2, "alum", "alumni")).toBe("2 alumni");
  });
});

describe("postRosterAction", () => {
  it("posts JSON to the roster endpoint and returns the body", async () => {
    const fetchMock = vi.fn(async () => ({ ok: true, json: async () => ({ queued: 1 }) }));
    vi.stubGlobal("fetch", fetchMock);
    expect(await postRosterAction({ intent: "newLinks", userIds: ["a"] })).toEqual({ queued: 1 });
    expect(fetchMock).toHaveBeenCalledWith("/api/alumni-roster", expect.objectContaining({ method: "POST" }));
  });

  it("throws the server's message on a failure and a generic one when there is none", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: false, json: async () => ({ error: "Forbidden" }) })));
    await expect(postRosterAction({})).rejects.toThrow("Forbidden");
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: false, json: async () => { throw new Error("bad json"); } })));
    await expect(postRosterAction({})).rejects.toThrow("Something went wrong");
  });
});
