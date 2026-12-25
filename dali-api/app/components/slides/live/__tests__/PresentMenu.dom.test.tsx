// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

vi.mock("~/components/ui/toast", () => ({ useToast: () => ({ info: vi.fn(), error: vi.fn() }) }));

import { PresentMenu } from "../PresentMenu";

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

it.each([null, "s1"])("keeps its name but shows only the icon on a phone (slide %s)", (slide) => {
  act(() =>
    root.render(
      <MemoryRouter>
        <PresentMenu pageId="p1" currentSlideId={slide} />
      </MemoryRouter>,
    ),
  );
  const present = host.querySelector("button")!;
  expect(present.textContent?.trim()).toBe("Present");
  expect(present.querySelector("span")?.className).toContain("max-sm:sr-only");
});
