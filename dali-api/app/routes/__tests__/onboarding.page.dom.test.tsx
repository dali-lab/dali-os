// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";

const state = vi.hoisted(() => ({ data: { form: null as unknown, userId: "u1" } }));
const shell = vi.hoisted(() => vi.fn());

vi.mock("react-router", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react-router")>()),
  useLoaderData: () => state.data,
}));
vi.mock("~/lib/os-shell", () => ({ useOsShellRoot: shell }));
vi.mock("~/lib/db.server");
vi.mock("~/lib/auth", () => ({ requireAuth: vi.fn() }));
vi.mock("~/forms/lib/public-form", () => ({ loadPublicForm: vi.fn() }));
vi.mock("~/members/lib/onboarding-form.server", () => ({ getOnboardingFormBinding: vi.fn() }));
vi.mock("~/forms/components/MemberFormFillView", () => ({
  MemberFormShell: ({ children }: { children: React.ReactNode }) => createElement("div", { "data-shell": true }, children),
  MemberFormFillView: () => createElement("div", null, "fill-view"),
}));

import { MemoryRouter } from "react-router";
import OnboardingPage from "../onboarding";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

function mount() {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => root.render(createElement(MemoryRouter, null, createElement(OnboardingPage as never))));
}

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe("onboarding page", () => {
  it("sits in the os shell like the fill route", () => {
    state.data = { form: { name: "Profile" }, userId: "u1" };
    mount();
    expect(shell).toHaveBeenCalledWith(true);
    expect(container.querySelector(".os-shell [data-shell]")).not.toBeNull();
    expect(container.textContent).toContain("fill-view");
  });

  it("says plainly when the form isn't published, without greeting copy", () => {
    state.data = { form: null, userId: "u1" };
    mount();
    expect(container.textContent).toContain("Your onboarding form isn't ready");
    expect(container.textContent).not.toContain("Welcome to DALI!");
    expect(container.textContent).not.toContain("Please check back");
  });

  it("offers a way into the app when the form isn't published", () => {
    state.data = { form: null, userId: "u1" };
    mount();
    const link = [...container.querySelectorAll("a")].find((a) => a.textContent === "Continue to DALI OS");
    expect(link?.getAttribute("href")).toBe("/");
  });
});
