import { getClientIp } from "~/lib/rate-limit";

const DOC_PATH = /^\/docs(\/|$)/;
const ASSET_PATH = /^\/(_mintlify|mintlify-assets)\//;

const DROPPED_REQUEST_HEADERS = ["host", "cookie", "authorization", "connection", "content-length", "accept-encoding"];
const DROPPED_RESPONSE_HEADERS = ["connection", "transfer-encoding", "content-encoding", "content-length", "keep-alive"];

export function docsUpstreamHost(): string | null {
  const host = process.env.DOCS_UPSTREAM_HOST?.trim();
  return host ? host.replace(/^https?:\/\//, "").replace(/\/+$/, "") : null;
}

export function isDocsPath(pathname: string): boolean {
  return DOC_PATH.test(pathname) || ASSET_PATH.test(pathname);
}

export async function proxyDocsRequest(request: Request, fetchImpl: typeof fetch = fetch): Promise<Response> {
  const upstream = docsUpstreamHost();
  const url = new URL(request.url);
  if (!upstream || !isDocsPath(url.pathname)) return new Response("Not found", { status: 404 });

  const headers = new Headers(request.headers);
  for (const name of DROPPED_REQUEST_HEADERS) headers.delete(name);
  headers.set("Origin", upstream);
  headers.set("X-Real-IP", getClientIp(request));
  headers.set("X-Forwarded-For", getClientIp(request));
  headers.set("X-Forwarded-Proto", url.protocol.replace(":", ""));

  const hasBody = request.method !== "GET" && request.method !== "HEAD";
  const res = await fetchImpl(`https://${upstream}${url.pathname}${url.search}`, {
    method: request.method,
    headers,
    body: hasBody ? await request.arrayBuffer() : undefined,
    redirect: "manual",
  });

  const out = new Headers(res.headers);
  for (const name of DROPPED_RESPONSE_HEADERS) out.delete(name);
  const location = out.get("location");
  if (location) out.set("location", location.replace(`https://${upstream}`, url.origin));
  if (DOC_PATH.test(url.pathname)) out.set("Cache-Control", "no-cache, no-store, must-revalidate");

  return new Response(request.method === "HEAD" ? null : res.body, { status: res.status, headers: out });
}
