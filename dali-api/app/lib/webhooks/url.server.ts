import { isIP } from "node:net";
import { BadRequestError } from "~/lib/http-error";
import { getEnv } from "~/lib/env.server";
import { isPrivateAddress } from "~/lib/net-guard.server";

export const MAX_WEBHOOK_URL_LENGTH = 2048;

export const UNREACHABLE_HOST_MESSAGE = "That address isn't reachable from the internet.";

const INTERNAL_SUFFIXES = [".localhost", ".internal", ".flycast", ".local"];

export function allowsLocalWebhooks(): boolean {
  return getEnv().WEBHOOKS_ALLOW_LOCAL === "1";
}

export function isLocalDevUrl(url: URL): boolean {
  return allowsLocalWebhooks() && url.protocol === "http:" && url.hostname === "localhost";
}

export function parseWebhookUrl(raw: string): URL {
  if (raw.length > MAX_WEBHOOK_URL_LENGTH) throw new BadRequestError("That URL is too long.");
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    throw new BadRequestError("Enter a full URL, like https://example.com/hooks/dali.");
  }
  if (isLocalDevUrl(url)) return url;
  if (url.protocol !== "https:") throw new BadRequestError("Webhook URLs must start with https://.");
  if (url.username || url.password) throw new BadRequestError("Webhook URLs can't include a username or password.");
  const host = url.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (host === "localhost" || INTERNAL_SUFFIXES.some((s) => host.endsWith(s)) || (isIP(host) && isPrivateAddress(host))) {
    throw new BadRequestError(UNREACHABLE_HOST_MESSAGE);
  }
  return url;
}
