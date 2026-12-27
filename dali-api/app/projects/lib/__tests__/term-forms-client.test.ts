import { afterEach, describe, expect, it, vi } from "vitest";
import { postTermFormAction } from "../term-forms-client";

afterEach(() => vi.unstubAllGlobals());

describe("postTermFormAction", () => {
  it("posts the fields it has and skips undefined ones", async () => {
    const fetchMock = vi.fn().mockResolvedValue(Response.json({ sent: 3 }));
    vi.stubGlobal("fetch", fetchMock);
    const res = await postTermFormAction({ intent: "remind", slot: "intent-to-work", message: "Hi", formId: undefined });
    expect(res).toEqual({ ok: true, sent: 3 });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("/api/core/term-forms");
    const body = init.body as FormData;
    expect(body.get("intent")).toBe("remind");
    expect(body.has("formId")).toBe(false);
  });

  it("posts a list as one field per value, and an empty list as nothing", async () => {
    const fetchMock = vi.fn().mockResolvedValue(Response.json({}));
    vi.stubGlobal("fetch", fetchMock);
    await postTermFormAction({ intent: "other-bid-forms", formId: ["a", "b"] });
    expect((fetchMock.mock.calls[0][1].body as FormData).getAll("formId")).toEqual(["a", "b"]);
    await postTermFormAction({ intent: "other-bid-forms", formId: [] });
    expect((fetchMock.mock.calls[1][1].body as FormData).has("formId")).toBe(false);
  });

  it("returns the server's error text", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ error: "A reminder went out in the last 24 hours." }, { status: 429 })));
    expect(await postTermFormAction({ intent: "remind" })).toEqual({ ok: false, error: "A reminder went out in the last 24 hours." });
  });

  it("falls back to a plain message when the request fails", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));
    expect(await postTermFormAction({ intent: "close" })).toEqual({ ok: false, error: "Something went wrong. Try again." });
  });
});
