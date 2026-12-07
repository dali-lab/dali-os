import { beforeEach, describe, expect, it, vi } from "vitest";
import { loadPageHelpIndex, resetPageHelpIndexCache } from "../use-page-help";

const ARTICLES = [{ slug: "drive", title: "Using Drive", paths: ["/drive"] }];

beforeEach(() => resetPageHelpIndexCache());

describe("loadPageHelpIndex", () => {
  it("fetches the index once and shares it", async () => {
    const fetcher = vi.fn().mockResolvedValue(Response.json({ articles: ARTICLES }));
    expect(await loadPageHelpIndex(fetcher)).toEqual(ARTICLES);
    expect(await loadPageHelpIndex(fetcher)).toEqual(ARTICLES);
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(fetcher).toHaveBeenCalledWith("/api/help/pages", { credentials: "include" });
  });

  it("returns null on a failed response or network error and tries again next time", async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(new Response("no", { status: 401 }))
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce(Response.json({ articles: ARTICLES }));
    expect(await loadPageHelpIndex(fetcher)).toBeNull();
    expect(await loadPageHelpIndex(fetcher)).toBeNull();
    expect(await loadPageHelpIndex(fetcher)).toEqual(ARTICLES);
  });
});
