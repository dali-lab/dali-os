import { afterEach, expect, it, vi } from "vitest";
import { postPartnerApplicationIntent } from "../partner-detail-fetch";

const answer = (respond: () => Response) => {
  const fetchMock = vi.fn(async (_url: string, _init: { body: FormData }) => respond());
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
};
afterEach(() => vi.unstubAllGlobals());

it("posts the fields to the route that answers in JSON", async () => {
  const sent = answer(() => Response.json({ ok: true, url: "/projects/p1" }));
  expect(await postPartnerApplicationIntent("a1", "details", { targetTermId: ["t1", "t2"], summary: "", pi: null })).toEqual({ ok: true, url: "/projects/p1" });
  const [url, init] = sent.mock.calls[0]!;
  expect(url).toBe("/api/partner-applications/a1");
  expect([...init.body.entries()]).toEqual([["intent", "details"], ["targetTermId", "t1"], ["targetTermId", "t2"], ["summary", ""]]);
});

it("reports a refusal with its reason", async () => {
  answer(() => Response.json({ error: "Invalid fee." }, { status: 400 }));
  expect(await postPartnerApplicationIntent("a1", "deal-terms")).toEqual({ ok: false, error: "Invalid fee." });
});

it("never takes a page of HTML for a save", async () => {
  answer(() => new Response("<!DOCTYPE html>", { headers: { "content-type": "text/html" } }));
  expect((await postPartnerApplicationIntent("a1", "summary")).ok).toBe(false);
});

it("reports a request that never got through", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("offline"); }));
  expect((await postPartnerApplicationIntent("a1", "summary")).error).toContain("Network error");
});
