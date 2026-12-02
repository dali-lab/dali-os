// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createMemoryRouter, RouterProvider } from "react-router";
import { AlumniProfileCard, type AlumniProfileState } from "~/components/home/AlumniProfileCard";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let host: HTMLDivElement | null = null;

async function mount(profile: AlumniProfileState) {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  const router = createMemoryRouter([{ path: "/", element: createElement(AlumniProfileCard, { profile }) }]);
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

const cases: [AlumniProfileState["step"], string, string][] = [
  [null, "Two ways to finish your profile", "Your alumni profile starts from what DALI already has on record."],
  ["email", "Your email is next", "Step 1 of 3 follows it."],
  ["details", "Step 1 of 3 is next", "The screens before it are saved."],
  ["about", "Step 2 of 3 is next", "The screens before it are saved."],
  ["openTo", "Step 3 of 3 is next", "The screens before it are saved."],
  ["lab", "Your quest with Tim is saved so far", "The lab opens on the questions still to answer."],
];

describe("AlumniProfileCard", () => {
  it.each(cases)("reads right for saved step %s", async (step, heading, line) => {
    const el = await mount({ step });
    expect(el.textContent).toContain("Alumni profile");
    expect(el.textContent).toContain(heading);
    expect(el.textContent).toContain(line);
    const link = el.querySelector("a")!;
    expect(link.textContent).toBe("Continue");
    expect(link.getAttribute("href")).toBe("/alumni/onboarding");
  });

  it("shows three filled tiles and three empty slots, with no dismiss", async () => {
    const el = await mount({ step: null });
    expect(el.querySelectorAll("[data-empty]")).toHaveLength(3);
    expect(el.querySelectorAll("button")).toHaveLength(0);
  });
});
