// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createRoutesStub } from "react-router";
import { ToastProvider } from "~/components/ui/toast";
import { SetupEmptyState } from "../SetupEmptyState";
import { buttonByText, settle } from "./helpers";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;
const onLink = vi.fn();

async function mount(props: Record<string, unknown>) {
  const Stub = createRoutesStub([
    { path: "/", Component: () => createElement(SetupEmptyState, { projectId: "p1", projectName: "Trail conditions map", ...props } as never) },
    {
      path: "/api/infra/setup",
      loader: () => ({
        options: { neonOrgs: ["o"], flyOrgs: [], existing: { database: false, app: false, repo: false }, suggestedName: "trail", rosterCount: 1, githubTeamSlug: null, githubOrg: "dali-lab" },
        templates: [],
      }),
    },
  ]);
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => root.render(createElement(ToastProvider, null, createElement(Stub, { initialEntries: ["/"] }))));
  await settle();
}

beforeEach(() => {
  onLink.mockReset();
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} unobserve() {} });
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
});

describe("SetupEmptyState", () => {
  it("says nothing is set up and lists what setup covers", async () => {
    await mount({ canSetUp: true });
    const text = document.body.textContent ?? "";
    expect(text).toContain("Nothing is set up for this project yet");
    for (const part of ["Database", "App", "Code", "Connected"]) expect(text).toContain(part);
    expect(text).not.toContain("about two minutes");
    expect(text).not.toContain("Nobody copies a password");
  });

  it("opens the setup dialog from Set up infrastructure", async () => {
    await mount({ canSetUp: true });
    await act(async () => buttonByText("Set up infrastructure")!.click());
    await settle(50);
    expect(document.body.textContent).toContain("For Trail conditions map");
  });

  it("offers Link existing only when a handler is given", async () => {
    await mount({ canSetUp: true });
    expect(buttonByText("Link existing")).toBeUndefined();
    act(() => root.unmount());
    container.remove();
    await mount({ canSetUp: true, onLinkExisting: onLink });
    await act(async () => buttonByText("Link existing")!.click());
    expect(onLink).toHaveBeenCalled();
  });

  it("shows no actions to someone who cannot set up", async () => {
    await mount({ canSetUp: false, onLinkExisting: onLink });
    expect(buttonByText("Set up infrastructure")).toBeUndefined();
    expect(buttonByText("Link existing")).toBeUndefined();
  });
});
