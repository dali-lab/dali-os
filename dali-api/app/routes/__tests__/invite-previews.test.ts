import { describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/auth", () => ({ requireAuth: vi.fn() }));
vi.mock("~/lib/login-session.server", () => ({ startLoginSession: vi.fn() }));
vi.mock("~/lib/betterauth-session.server", () => ({ mintBetterAuthSession: vi.fn() }));
vi.mock("~/lib/betterauth-cookie.server", () => ({ appendBetterAuthSessionCookie: vi.fn() }));
vi.mock("~/partners/lib/invites.server", () => ({ acceptPartnerInvite: vi.fn(), peekPartnerInvite: vi.fn() }));
vi.mock("~/alumni/lib/alumni-invite.server", () => ({}));
vi.mock("~/alumni/lib/alumni-onboarding.server", () => ({}));
vi.mock("~/members/lib/contact-email.server", () => ({}));

import { meta as partner } from "~/partners/routes/partner.invite.$token";
import { meta as alumni } from "../alumni.invite.$token";

describe("invite link previews", () => {
  it.each([
    ["partner", partner, "You're invited to DALI OS"],
    ["alumni", alumni, "Welcome back to DALI"],
  ])("%s invites never name the person or repeat the link", (_, meta, title) => {
    const data = { invite: { email: "ada@example.edu", orgName: "Lovelace Labs" }, firstName: "Ada" };
    const tags = meta({ data, params: { token: "secret-token" } } as never);
    expect(tags).toContainEqual({ property: "og:title", content: title });
    expect(tags).toContainEqual({ name: "robots", content: "noindex" });
    expect(JSON.stringify(tags)).not.toMatch(/Ada|Lovelace|example|secret-token/);
  });
});
