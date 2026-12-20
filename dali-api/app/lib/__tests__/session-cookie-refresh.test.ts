import { describe, expect, it } from "vitest";
import { holdRefreshedSessionCookies, withRefreshedSessionCookies } from "~/lib/session-cookie-refresh.server";

const ROLLED = "__Secure-dali.session_token=tok.sig; Max-Age=2592000; Path=/; HttpOnly; Secure; SameSite=Lax";

const rolled = () => {
  const headers = new Headers();
  headers.append("Set-Cookie", ROLLED);
  return headers;
};

const browser = () => new Request("https://os.test/home", { headers: { cookie: "__Secure-dali.session_token=tok.sig" } });

describe("session cookie refresh", () => {
  it("carries a rolled session cookie onto the response", () => {
    const request = browser();
    holdRefreshedSessionCookies(request, rolled());
    const response = withRefreshedSessionCookies(request, new Response("ok"));
    expect(response.headers.getSetCookie()).toEqual([ROLLED]);
  });

  it("adds the cookie once, even if the response passes through again", () => {
    const request = browser();
    holdRefreshedSessionCookies(request, rolled());
    const response = withRefreshedSessionCookies(request, new Response("ok"));
    withRefreshedSessionCookies(request, response);
    expect(response.headers.getSetCookie()).toEqual([ROLLED]);
  });

  it("leaves a response alone when nothing was rolled", () => {
    const request = browser();
    holdRefreshedSessionCookies(request, new Headers());
    holdRefreshedSessionCookies(request, null);
    const original = new Response("ok", { headers: { "Set-Cookie": "theme=dark" } });
    expect(withRefreshedSessionCookies(request, original).headers.getSetCookie()).toEqual(["theme=dark"]);
  });

  it.each([
    ["signs in or impersonates", "__Secure-dali.session_token=new.sig; Max-Age=3600; Path=/"],
    ["signs out", "__Secure-dali.session_token=; Max-Age=0; Path=/"],
    ["sets it without the secure prefix in dev", "dali.session_token=new.sig; Path=/"],
  ])("never overrides the session cookie a route sets when it %s", (_, routeCookie) => {
    const request = browser();
    holdRefreshedSessionCookies(request, rolled());
    const response = new Response(null, { status: 302, headers: { "Set-Cookie": routeCookie } });
    expect(withRefreshedSessionCookies(request, response).headers.getSetCookie()).toEqual([routeCookie]);
  });

  it("holds nothing for a bearer-token client", () => {
    const request = new Request("https://os.test/api/mobile/me", { headers: { Authorization: "Bearer tok" } });
    holdRefreshedSessionCookies(request, rolled());
    expect(withRefreshedSessionCookies(request, new Response("ok")).headers.getSetCookie()).toEqual([]);
  });

  it("copies a response whose headers can't change", async () => {
    const request = browser();
    holdRefreshedSessionCookies(request, rolled());
    const frozen = Response.redirect("https://os.test/next", 302);
    const out = withRefreshedSessionCookies(request, frozen);
    expect(out).not.toBe(frozen);
    expect(out.status).toBe(302);
    expect(out.headers.get("Location")).toBe("https://os.test/next");
    expect(out.headers.getSetCookie()).toEqual([ROLLED]);
  });
});
