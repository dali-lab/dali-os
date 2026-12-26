import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("~/lib/db.server", () => ({ prisma: {} }));
vi.mock("~/lib/os-shell", () => ({ useOsShellRoot: vi.fn() }));

import { GMAIL_MODIFY_SCOPE } from "~/email/lib/gmail-mailbox.server";
import { GMAIL_READONLY_SCOPE, GMAIL_SEND_SCOPE, GOOGLE_CALENDAR_SCOPE } from "~/lib/google-oauth";
import PrivacyPolicy from "../privacy";
import TermsOfService from "../terms";

const privacy = renderToStaticMarkup(<PrivacyPolicy />);
const terms = renderToStaticMarkup(<TermsOfService />);

describe("privacy policy", () => {
  it.each([GOOGLE_CALENDAR_SCOPE, GMAIL_SEND_SCOPE, GMAIL_READONLY_SCOPE, GMAIL_MODIFY_SCOPE])(
    "discloses the Google scope %s",
    (scope) => {
      expect(privacy).toContain(`>${scope}<`);
    },
  );

  it.each(["Anthropic", "Dartmouth Chat", "Modal", "Neon", "Fly.io", "AWS S3", "Slack", "GitHub", "Zoom", "OpenStreetMap"])(
    "names %s as a service that handles data",
    (service) => {
      expect(privacy).toContain(service);
    },
  );

  it("keeps the anchor the Chrome Web Store listing links to", () => {
    expect(privacy).toContain('id="ems-extension"');
  });
});

describe("terms of service", () => {
  it("covers recording, AI and API keys, and links to the privacy policy", () => {
    expect(terms).toContain("before you record it");
    expect(terms).toContain("AI features");
    expect(terms).toContain("API keys");
    expect(terms).toContain('href="/privacy"');
  });
});
