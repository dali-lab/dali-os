// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createMemoryRouter, RouterProvider } from "react-router";
import { AlumniOpenToCard } from "~/components/home/AlumniOpenToCard";
import { NOTHING_OPEN, type OpenToChoices } from "~/members/lib/open-to";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let host: HTMLDivElement | null = null;

async function mount(openTo: OpenToChoices) {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  const router = createMemoryRouter([{ path: "/", element: createElement(AlumniOpenToCard, { openTo }) }]);
  await act(async () => {
    root!.render(createElement(RouterProvider, { router }));
  });
  return host;
}

afterEach(async () => {
  if (root) await act(async () => root!.unmount());
  host?.remove();
  root = null;
  host = null;
});

describe("AlumniOpenToCard", () => {
  it("says nothing is on and what that means, with four empty tiles", async () => {
    const el = await mount(NOTHING_OPEN);
    expect(el.textContent).toContain("Nothing is turned on yet");
    expect(el.textContent).toContain("Students can ask for a coffee chat, a resume review, mentoring or a talk only after one of them is on.");
    expect(el.querySelectorAll("[data-on]")).toHaveLength(0);
  });

  it("lists what is on, fills those tiles and drops the explainer", async () => {
    const el = await mount({ ...NOTHING_OPEN, coffeeChats: true, mentoring: true });
    expect(el.textContent).toContain("Coffee chats and mentoring");
    expect(el.textContent).not.toContain("Nothing is turned on yet");
    expect(el.querySelectorAll("[data-on]")).toHaveLength(2);
  });

  it("links Change to the profile", async () => {
    const el = await mount(NOTHING_OPEN);
    const link = [...el.querySelectorAll("a")].find((a) => a.textContent === "Change");
    expect(link?.getAttribute("href")).toBe("/profile");
  });
});
