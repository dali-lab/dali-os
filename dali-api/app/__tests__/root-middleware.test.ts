import { describe, expect, it, vi } from "vitest";

vi.mock("~/lib/request-origin.server", () => ({
  rejectCrossOriginRequest: vi.fn((request: Request) =>
    request.headers.get("origin") === "https://evil.test" ? new Response(null, { status: 403 }) : null,
  ),
}));

import { middleware } from "~/root";
import { holdRefreshedSessionCookies } from "~/lib/session-cookie-refresh.server";

const ROLLED = "dali.session_token=tok.sig; Max-Age=2592000; Path=/";
const run = (request: Request, next: () => Promise<Response>) =>
  (middleware[0] as unknown as (args: { request: Request }, next: () => Promise<Response>) => Promise<Response>)(
    { request },
    next,
  );

describe("root middleware", () => {
  it("sends a rolled session cookie with whatever the route returns", async () => {
    const request = new Request("https://os.test/home", { headers: { cookie: "dali.session_token=tok.sig" } });
    const response = await run(request, async () => {
      const headers = new Headers();
      headers.append("Set-Cookie", ROLLED);
      holdRefreshedSessionCookies(request, headers);
      return new Response("page");
    });
    expect(response.headers.getSetCookie()).toEqual([ROLLED]);
    expect(await response.text()).toBe("page");
  });

  it("refuses a cross-origin request before running the route", async () => {
    const next = vi.fn(async () => new Response("page"));
    const response = await run(new Request("https://os.test/x", { method: "POST", headers: { origin: "https://evil.test" } }), next);
    expect(response.status).toBe(403);
    expect(next).not.toHaveBeenCalled();
  });
});
