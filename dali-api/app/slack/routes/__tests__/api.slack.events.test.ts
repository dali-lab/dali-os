import crypto from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ mention: vi.fn(), shared: vi.fn(), details: vi.fn() }));
vi.mock("../../lib/handle-mention", () => ({ handleAppMention: h.mention }));
vi.mock("~/lib/slack-link-cards/handle-link-events.server", () => ({
  handleLinkShared: h.shared,
  handleEntityDetailsRequested: h.details,
}));

import { action } from "../api.slack.events";

const SECRET = "shh";
const send = (payload: unknown, secret = SECRET) => {
  const body = JSON.stringify(payload);
  const ts = String(Math.floor(Date.now() / 1000));
  const signature = `v0=${crypto.createHmac("sha256", secret).update(`v0:${ts}:${body}`).digest("hex")}`;
  const request = new Request("https://x.test/api/slack/events", {
    method: "POST",
    body,
    headers: { "x-slack-request-timestamp": ts, "x-slack-signature": signature },
  });
  return (action as (a: unknown) => Promise<Response>)({ request });
};
const event = (type: string) => ({ type: "event_callback", is_ext_shared_channel: true, event: { type, user: "U1" } });

beforeEach(() => {
  vi.resetAllMocks();
  for (const fn of Object.values(h)) fn.mockResolvedValue(undefined);
  vi.stubEnv("SLACK_SIGNING_SECRET", SECRET);
});
afterEach(() => vi.unstubAllEnvs());

describe("Slack events", () => {
  it("rejects a request Slack didn't sign", async () => {
    expect((await send(event("link_shared"), "wrong")).status).toBe(401);
    expect(h.shared).not.toHaveBeenCalled();
  });

  it("hands a shared link over with whether the channel is shared outside the workspace", async () => {
    expect((await send(event("link_shared"))).status).toBe(200);
    expect(h.shared).toHaveBeenCalledWith({ type: "link_shared", user: "U1" }, true);
  });

  it("hands over a panel request and a mention", async () => {
    await send(event("entity_details_requested"));
    expect(h.details).toHaveBeenCalledWith({ type: "entity_details_requested", user: "U1" });
    await send(event("app_mention"));
    expect(h.mention).toHaveBeenCalledTimes(1);
  });

  it("still acknowledges when a handler fails or the event is unknown", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    h.shared.mockRejectedValue(new Error("cannot_unfurl_url"));
    expect((await send(event("link_shared"))).status).toBe(200);
    expect((await send(event("reaction_added"))).status).toBe(200);
  });
});
