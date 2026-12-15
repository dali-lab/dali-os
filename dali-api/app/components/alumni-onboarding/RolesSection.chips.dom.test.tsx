// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { RouterProvider, createMemoryRouter } from "react-router";
import { RolesSection } from "./RolesSection";
import type { RolesView } from "~/members/lib/legacy-roles.server";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;
const posts: string[] = [];
const waiting: (() => void)[] = [];

const roles: RolesView = {
  options: [
    { id: "d1", label: "Design" },
    { id: "d2", label: "Development" },
    { id: "d3", label: "Product" },
  ],
  selected: [],
  fixed: [],
  coreLine: null,
  rows: [],
};

function mount() {
  posts.length = 0;
  waiting.length = 0;
  const router = createMemoryRouter(
    [
      {
        path: "/",
        loader: () => null,
        element: createElement(RolesSection, { roles }),
        action: async ({ request }) => {
          posts.push(String((await request.formData()).get("domainIds")));
          await new Promise<void>((resolve) => waiting.push(resolve));
          return Response.json({ ok: true });
        },
      },
    ],
    { initialEntries: ["/"] },
  );
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => root.render(createElement(RouterProvider, { router })));
}

const chip = (label: string) =>
  [...container.querySelectorAll<HTMLButtonElement>("button[aria-pressed]")].find((b) => b.textContent === label)!;

const flush = () => act(async () => {});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe("role chips while a save is in flight", () => {
  it("stays clickable and sends the latest selection once the first save finishes", async () => {
    mount();
    await flush();
    await act(async () => chip("Design").click());
    expect(chip("Development").disabled).toBe(false);
    await act(async () => chip("Development").click());
    await act(async () => chip("Product").click());
    expect(chip("Product").getAttribute("aria-pressed")).toBe("true");
    expect(posts).toEqual(['["d1"]']);

    await act(async () => waiting.shift()!());
    await flush();
    expect(posts).toEqual(['["d1"]', '["d1","d2","d3"]']);
    expect(chip("Development").getAttribute("aria-pressed")).toBe("true");
  });
});
