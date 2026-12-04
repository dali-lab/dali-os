import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { docsUpstreamHost, isDocsPath, proxyDocsRequest } from "~/lib/docs-proxy.server";

const fetchImpl = vi.fn<typeof fetch>();

beforeEach(() => {
  process.env.DOCS_UPSTREAM_HOST = "dali.mintlify.site";
  fetchImpl.mockReset();
  fetchImpl.mockResolvedValue(new Response("<html>docs</html>", { status: 200, headers: { "content-type": "text/html" } }));
});

afterEach(() => {
  delete process.env.DOCS_UPSTREAM_HOST;
});

const sentTo = () => fetchImpl.mock.calls[0]![0] as string;
const sentInit = () => fetchImpl.mock.calls[0]![1] as RequestInit & { headers: Headers };

describe("docsUpstreamHost", () => {
  it("strips a scheme and trailing slash, and is null when unset", () => {
    process.env.DOCS_UPSTREAM_HOST = "https://dali.mintlify.site/";
    expect(docsUpstreamHost()).toBe("dali.mintlify.site");
    delete process.env.DOCS_UPSTREAM_HOST;
    expect(docsUpstreamHost()).toBeNull();
  });
});

describe("isDocsPath", () => {
  it("matches the docs pages and Mintlify's root asset paths only", () => {
    expect(isDocsPath("/docs")).toBe(true);
    expect(isDocsPath("/docs/building/webhooks")).toBe(true);
    expect(isDocsPath("/_mintlify/api/event")).toBe(true);
    expect(isDocsPath("/mintlify-assets/logo.svg")).toBe(true);
    expect(isDocsPath("/documents/abc")).toBe(false);
    expect(isDocsPath("/docsx")).toBe(false);
  });
});

describe("proxyDocsRequest", () => {
  it("is a 404 when no upstream is configured", async () => {
    delete process.env.DOCS_UPSTREAM_HOST;
    const res = await proxyDocsRequest(new Request("https://os.example/docs"), fetchImpl);
    expect(res.status).toBe(404);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("forwards the path and query to the Mintlify host and marks pages uncached", async () => {
    const res = await proxyDocsRequest(new Request("https://os.example/docs/building/http-api?x=1"), fetchImpl);
    expect(sentTo()).toBe("https://dali.mintlify.site/docs/building/http-api?x=1");
    expect(sentInit().redirect).toBe("manual");
    expect(res.headers.get("cache-control")).toBe("no-cache, no-store, must-revalidate");
    expect(await res.text()).toBe("<html>docs</html>");
  });

  it("keeps the origin's cache headers on Mintlify assets", async () => {
    fetchImpl.mockResolvedValue(new Response("x", { headers: { "cache-control": "public, max-age=31536000" } }));
    const res = await proxyDocsRequest(new Request("https://os.example/_mintlify/assets/a.js"), fetchImpl);
    expect(sentTo()).toBe("https://dali.mintlify.site/_mintlify/assets/a.js");
    expect(res.headers.get("cache-control")).toBe("public, max-age=31536000");
  });

  it("sets Origin, drops the Host and never forwards the member's cookies or bearer token", async () => {
    await proxyDocsRequest(
      new Request("https://os.example/docs", {
        headers: { cookie: "dali_session=secret", authorization: "Bearer dali_pat_x", "user-agent": "Ada" },
      }),
      fetchImpl,
    );
    const headers = sentInit().headers;
    expect(headers.get("origin")).toBe("dali.mintlify.site");
    expect(headers.get("host")).toBeNull();
    expect(headers.get("cookie")).toBeNull();
    expect(headers.get("authorization")).toBeNull();
    expect(headers.get("user-agent")).toBe("Ada");
    expect(headers.get("x-forwarded-proto")).toBe("https");
  });

  it("forwards POST bodies so analytics and the playground work", async () => {
    await proxyDocsRequest(
      new Request("https://os.example/_mintlify/api/event", { method: "POST", body: '{"a":1}' }),
      fetchImpl,
    );
    expect(sentInit().method).toBe("POST");
    expect(new TextDecoder().decode(sentInit().body as ArrayBuffer)).toBe('{"a":1}');
  });

  it("rewrites redirects from the Mintlify host to this origin", async () => {
    fetchImpl.mockResolvedValue(
      new Response(null, { status: 308, headers: { location: "https://dali.mintlify.site/docs/building/overview" } }),
    );
    const res = await proxyDocsRequest(new Request("https://os.example/docs/building"), fetchImpl);
    expect(res.status).toBe(308);
    expect(res.headers.get("location")).toBe("https://os.example/docs/building/overview");
  });
});
