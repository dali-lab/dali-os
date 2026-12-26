// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { renderDom } from "~/test-utils/render";

vi.mock("~/lib/db.server");
vi.mock("~/lib/auth", () => ({ requireAuth: vi.fn() }));
vi.mock("~/lib/betterauth.server", () => ({ auth: { api: {} } }));
vi.mock("~/lib/member-landing.server", () => ({}));
vi.mock("~/alumni/lib/alumni-onboarding.server", () => ({}));
vi.mock("~/education/lib/offering-preview.server", () => ({}));
vi.mock("~/lib/impersonation-restore.server", () => ({}));
vi.mock("~/lib/user-email.server", () => ({}));
vi.mock("~/components/auth/AnimatedTileCluster", () => ({ AnimatedTileCluster: () => null }));

import Login from "../login";

async function render(actionData: unknown, search = "?error=session_expired") {
  const router = createMemoryRouter([{ id: "login", path: "/login", Component: Login }], {
    initialEntries: [`/login${search}`],
    hydrationData: { loaderData: { login: null }, actionData: actionData ? { login: actionData } : null },
  });
  const { container } = renderDom(<RouterProvider router={router} />);
  await act(async () => {});
  return container;
}

async function mount(actionData: unknown) {
  const container = await render(actionData);
  return [...container.querySelectorAll("[data-notice]")].map((n) => n.textContent);
}

describe("sign-in messages", () => {
  it("says the session expired when the page opens", async () => {
    expect(await mount(null)).toEqual(["Session expired. Please try again."]);
  });

  it("drops that message once a code was asked for, leaving only what a wrong code says", async () => {
    const notices = await mount({
      codeSent: true,
      email: "pat@example.com",
      identifier: "pat@example.com",
      error: "That code didn't match.",
    });
    expect(notices.join(" ")).not.toContain("Session expired");
    expect(notices.join(" ")).toContain("That code didn't match.");
  });
});

it.each([
  ["?next=%2Fforms%2F1%3Fa%3Db", "/login?next=%2Fforms%2F1%3Fa%3Db"],
  ["", "/login"],
])("keeps where you were going on Use a different email (%s)", async (search, href) => {
  const page = await render({ codeSent: true, email: "pat@example.com", identifier: "pat@example.com" }, search);
  const link = [...page.querySelectorAll("a")].find((a) => a.textContent?.includes("Use a different email"))!;
  expect(link.getAttribute("href")).toBe(href);
});
