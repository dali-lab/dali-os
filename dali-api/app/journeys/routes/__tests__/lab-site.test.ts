import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/auth", () => ({ requireAuth: vi.fn() }));
vi.mock("~/journeys/lib/lab-site.server", () => ({ renderLabSitePage: vi.fn() }));

import { requireAuth } from "~/lib/auth";
import { renderLabSitePage } from "~/journeys/lib/lab-site.server";
import { loader } from "../lab-site.$siteId";

const get = (path: string, splat = "") =>
  loader({ request: new Request(`http://localhost${path}`), params: { siteId: "s1", "*": splat } } as never) as Promise<Response>;

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(requireAuth).mockResolvedValue({ ok: true, user: { sub: "u1" } } as never);
  vi.mocked(renderLabSitePage).mockResolvedValue("<p>hi</p>");
});

describe("lab site page", () => {
  it("serves the signed-in viewer's page", async () => {
    const res = await get("/lab-site/s1/about.html", "about.html");
    expect(renderLabSitePage).toHaveBeenCalledWith("u1", "s1", "about.html");
    expect(res.headers.get("Content-Type")).toContain("text/html");
    expect(await res.text()).toBe("<p>hi</p>");
  });
  it("isolates learner code from the app and keeps it out of caches", async () => {
    const res = await get("/lab-site/s1/");
    const csp = res.headers.get("Content-Security-Policy")!;
    expect(csp).toMatch(/^sandbox .*allow-scripts/);
    expect(csp).not.toContain("allow-same-origin");
    expect(csp).not.toContain("allow-top-navigation");
    expect(res.headers.get("Cache-Control")).toBe("private, no-store");
  });
  it("sends a signed-out visitor to sign in without looking the site up", async () => {
    vi.mocked(requireAuth).mockResolvedValue({ ok: false, response: new Response(null, { status: 401 }) } as never);
    const res = await get("/lab-site/s1/");
    expect(res.headers.get("Location")).toContain("/login");
    expect(renderLabSitePage).not.toHaveBeenCalled();
  });
  it("adds the slash relative links need", async () => {
    const res = await get("/lab-site/s1").catch((r: Response) => r);
    expect(res.headers.get("Location")).toBe("/lab-site/s1/");
  });
  it("answers 404 for a page that isn't there or isn't theirs", async () => {
    vi.mocked(renderLabSitePage).mockResolvedValue(null);
    const res = await get("/lab-site/s1/");
    expect(res.status).toBe(404);
    expect(res.headers.get("Content-Security-Policy")).toContain("sandbox");
  });
});
