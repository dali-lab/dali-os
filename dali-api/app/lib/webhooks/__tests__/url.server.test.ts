import { afterEach, describe, expect, it } from "vitest";
import { allowsLocalWebhooks, parseWebhookUrl } from "../url.server";

const original = process.env.WEBHOOKS_ALLOW_LOCAL;
afterEach(() => {
  if (original === undefined) delete process.env.WEBHOOKS_ALLOW_LOCAL;
  else process.env.WEBHOOKS_ALLOW_LOCAL = original;
});

describe("parseWebhookUrl", () => {
  it("accepts an https URL", () => {
    expect(parseWebhookUrl("https://hooks.example.com/dali?x=1").toString()).toBe("https://hooks.example.com/dali?x=1");
  });

  it.each(["http://hooks.example.com/dali", "ftp://hooks.example.com", "javascript:alert(1)", "not a url", ""])(
    "refuses %s",
    (raw) => {
      expect(() => parseWebhookUrl(raw)).toThrow();
    },
  );

  it.each(["https://127.0.0.1/hook", "https://10.0.0.4/hook", "https://[::1]/hook", "https://169.254.169.254/latest", "https://[fdaa::2]/x", "https://localhost/hook", "https://app.localhost/hook", "https://db.internal/hook", "https://app.flycast/hook", "https://printer.local/hook", "https://[fec0::1]/hook"])(
    "refuses the private or local address %s",
    (raw) => {
      expect(() => parseWebhookUrl(raw)).toThrow(/reachable/);
    },
  );

  it("refuses credentials in the URL and overlong URLs", () => {
    expect(() => parseWebhookUrl("https://user:pw@hooks.example.com/x")).toThrow(/username/);
    expect(() => parseWebhookUrl(`https://hooks.example.com/${"a".repeat(2100)}`)).toThrow(/too long/);
  });

  it("refuses http://localhost unless WEBHOOKS_ALLOW_LOCAL=1", () => {
    delete process.env.WEBHOOKS_ALLOW_LOCAL;
    expect(allowsLocalWebhooks()).toBe(false);
    expect(() => parseWebhookUrl("http://localhost:4000/hook")).toThrow();
    process.env.WEBHOOKS_ALLOW_LOCAL = "true";
    expect(() => parseWebhookUrl("http://localhost:4000/hook")).toThrow();
    process.env.WEBHOOKS_ALLOW_LOCAL = "1";
    expect(parseWebhookUrl("http://localhost:4000/hook").hostname).toBe("localhost");
  });

  it("only opens http for localhost, not for other hosts or private IPs", () => {
    process.env.WEBHOOKS_ALLOW_LOCAL = "1";
    expect(() => parseWebhookUrl("http://example.com/hook")).toThrow();
    expect(() => parseWebhookUrl("http://127.0.0.1:4000/hook")).toThrow();
    expect(() => parseWebhookUrl("https://localhost/hook")).toThrow();
  });
});
