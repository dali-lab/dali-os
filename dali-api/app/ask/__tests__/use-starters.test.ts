import { beforeEach, describe, expect, it, vi } from "vitest";
import { loadStarterIndex, resetStarterIndexCache } from "../components/use-starters";

const INDEX = { audience: "member", articles: [], docs: [] };

beforeEach(() => resetStarterIndexCache());

describe("loadStarterIndex", () => {
  it("fetches the index once and shares it", async () => {
    const fetcher = vi.fn().mockResolvedValue(Response.json(INDEX));
    expect(await loadStarterIndex(fetcher)).toEqual(INDEX);
    expect(await loadStarterIndex(fetcher)).toEqual(INDEX);
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(fetcher).toHaveBeenCalledWith("/api/ask/starters", { credentials: "include" });
  });

  it("returns null on a failed response or network error and tries again next time", async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(new Response("no", { status: 403 }))
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce(Response.json(INDEX));
    expect(await loadStarterIndex(fetcher)).toBeNull();
    expect(await loadStarterIndex(fetcher)).toBeNull();
    expect(await loadStarterIndex(fetcher)).toEqual(INDEX);
  });
});
