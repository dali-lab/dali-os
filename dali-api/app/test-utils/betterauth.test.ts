import { describe, expect, it, vi } from "vitest";
import { getSessionApi } from "./betterauth";

describe("getSessionApi", () => {
  it("returns the session alone when headers aren't asked for", async () => {
    const api = getSessionApi(vi.fn(async () => ({ session: { id: "s1" } })));
    expect(await api({ headers: new Headers() })).toEqual({ session: { id: "s1" } });
  });

  it("wraps the session with response headers when they are", async () => {
    const api = getSessionApi(vi.fn(async () => null), () => ["dali.session_token=t; Max-Age=60"]);
    const out = (await api({ headers: new Headers(), returnHeaders: true })) as { headers: Headers; response: unknown };
    expect(out.response).toBeNull();
    expect(out.headers.getSetCookie()).toEqual(["dali.session_token=t; Max-Age=60"]);
  });
});
