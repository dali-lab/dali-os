// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { UNSAFE_ErrorResponseImpl as ErrorResponseImpl } from "react-router";
import { expect, it, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/components/dino/DinoGame", () => ({ DinoGame: () => null }));

import { ErrorBoundary } from "../root";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

it("dresses dialogs opened over the not-found page in the os shell too", async () => {
  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);
  await act(async () =>
    root.render(createElement(ErrorBoundary as never, { error: new ErrorResponseImpl(404, "Not Found", null) })),
  );
  expect(container.querySelector("h1")).not.toBeNull();
  expect(document.documentElement.classList.contains("os-shell")).toBe(true);
  act(() => root.unmount());
});
