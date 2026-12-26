// @vitest-environment jsdom
import { act } from "react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { describe, expect, it, vi } from "vitest";
import { renderDom } from "~/test-utils/render";

vi.mock("~/lib/db.server");
vi.mock("~/lib/auth", () => ({ requireAuth: vi.fn() }));
vi.mock("~/lib/betterauth.server", () => ({ auth: { api: {} } }));
vi.mock("~/partners/lib/magic-link.server", () => ({}));
vi.mock("~/partners/lib/partner-emails.server", () => ({}));
vi.mock("~/components/auth/AnimatedTileCluster", () => ({ AnimatedTileCluster: () => null }));

import Signup from "../signup";

async function links(door: string | null, next: string | null) {
  const router = createMemoryRouter([{ id: "signup", path: "/signup", Component: Signup }], {
    initialEntries: ["/signup"],
    hydrationData: { loaderData: { signup: { door, next } } },
  });
  const { container } = renderDom(<RouterProvider router={router} />);
  await act(async () => {});
  return Object.fromEntries([...container.querySelectorAll("a")].map((a) => [a.textContent, a.getAttribute("href")]));
}

describe("where you were going", () => {
  it("stays on every link that leaves the account type list or a sign-up form", async () => {
    expect(await links(null, "/forms/1?a=b")).toMatchObject({ "Sign in": "/login?next=%2Fforms%2F1%3Fa%3Db" });
    expect(await links("partner", "/forms/1?a=b")).toMatchObject({
      "Sign in": "/login?next=%2Fforms%2F1%3Fa%3Db",
      "Choose a different account type": "/signup?next=%2Fforms%2F1%3Fa%3Db",
    });
  });

  it("leaves the links plain when there is nowhere to go back to", async () => {
    expect(await links(null, null)).toMatchObject({ "Sign in": "/login" });
    expect(await links("partner", null)).toMatchObject({ "Sign in": "/login", "Choose a different account type": "/signup" });
  });
});
