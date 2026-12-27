// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createMemoryRouter, RouterProvider, useRouteError } from "react-router";

vi.mock("~/components/dino/DinoGame", () => ({ DinoGame: () => null }));

import { ApplicantErrorBoundary } from "../ApplicantErrorBoundary";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

function throwing(status: number, statusText: string) {
  return () => {
    throw new Response(null, { status, statusText });
  };
}

async function renderError(loader: () => unknown) {
  const router = createMemoryRouter([
    {
      path: "/",
      loader,
      Component: () => null,
      ErrorBoundary: () => createElement(ApplicantErrorBoundary, { error: useRouteError() }),
    },
  ]);
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => root.render(createElement(RouterProvider, { router })));
  return container;
}

const links = () => [...container.querySelectorAll("a")].map((a) => [a.textContent, a.getAttribute("href")]);

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe("ApplicantErrorBoundary", () => {
  it("explains a 404 and offers a way home, not a retry", async () => {
    await renderError(throwing(404, "Not Found"));
    expect(container.textContent).toContain("Page not found");
    expect(container.textContent).not.toContain("Try again");
    expect(links()).toContainEqual(["Back to home", "/portal"]);
  });

  it("explains a 403 without the raw status", async () => {
    await renderError(throwing(403, "Forbidden"));
    expect(container.textContent).toContain("You don't have access to this page");
    expect(container.textContent).not.toContain("403");
    expect(container.textContent).not.toContain("Forbidden");
    expect(links()).toContainEqual(["Back to home", "/portal"]);
  });

  it("treats any other status as unexpected, with a retry", async () => {
    await renderError(throwing(500, "Internal Server Error"));
    expect(container.textContent).toContain("Something went wrong");
    expect(container.textContent).not.toContain("Internal Server Error");
    expect(container.textContent).toContain("Try again");
  });
});
