import http from "node:http";
import https from "node:https";
import { isIP, type LookupFunction } from "node:net";
import { createVettedLookup, isPrivateAddress } from "~/lib/net-guard.server";
import { isLocalDevUrl, parseWebhookUrl, UNREACHABLE_HOST_MESSAGE } from "./url.server";

export const WEBHOOK_TIMEOUT_MS = 10_000;

const HOST_LOOKUP_CODES = new Set(["EBLOCKEDADDRESS", "ENOTFOUND", "EAI_AGAIN", "EAI_FAIL", "ENODATA"]);

export type PostResult = { status: number | null; error: string | null; durationMs: number };

export type PostJsonArgs = {
  url: string;
  headers: Record<string, string>;
  body: string;
  timeoutMs?: number;
  lookup?: LookupFunction;
};

/**
 * POSTs a JSON body without following redirects. The connection goes only to an address that was
 * resolved and vetted at connect time, so a host that later resolves to a private address is refused.
 */
export function postJson(args: PostJsonArgs): Promise<PostResult> {
  const started = Date.now();
  const finish = (status: number | null, error: string | null): PostResult => ({
    status,
    error,
    durationMs: Date.now() - started,
  });

  let url: URL;
  try {
    url = parseWebhookUrl(args.url);
  } catch (err) {
    return Promise.resolve(finish(null, err instanceof Error ? err.message : "Invalid URL"));
  }
  const local = isLocalDevUrl(url);
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (!local && isIP(host) && isPrivateAddress(host)) {
    return Promise.resolve(finish(null, UNREACHABLE_HOST_MESSAGE));
  }

  return new Promise((resolve) => {
    let settled = false;
    const settle = (result: PostResult) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(result);
    };
    const request = (url.protocol === "https:" ? https.request : http.request) as typeof https.request;
    const req = request(
      {
        method: "POST",
        hostname: host,
        port: url.port || undefined,
        path: `${url.pathname}${url.search}`,
        headers: { ...args.headers, "Content-Length": String(Buffer.byteLength(args.body)) },
        agent: false,
        ...(local ? {} : { lookup: args.lookup ?? createVettedLookup() }),
      },
      (res) => {
        settle(finish(res.statusCode ?? null, null));
        res.resume();
        req.destroy();
      },
    );
    const timer = setTimeout(
      () => req.destroy(new Error(`Timed out after ${(args.timeoutMs ?? WEBHOOK_TIMEOUT_MS) / 1000}s`)),
      args.timeoutMs ?? WEBHOOK_TIMEOUT_MS,
    );
    req.on("error", (err: NodeJS.ErrnoException) =>
      settle(
        finish(null, HOST_LOOKUP_CODES.has(err.code ?? "") ? UNREACHABLE_HOST_MESSAGE : (err.message || err.code || "Connection failed").slice(0, 200)),
      ),
    );
    req.end(args.body);
  });
}
