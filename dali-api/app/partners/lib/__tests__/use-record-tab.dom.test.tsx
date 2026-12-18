// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createMemoryRouter, RouterProvider } from "react-router";
import { useRecordTab } from "../use-record-tab";
import type { RecordTab } from "../record-tab";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;
let router: ReturnType<typeof createMemoryRouter>;
let current: [RecordTab, (next: RecordTab) => void];

function Probe() {
  current = useRecordTab();
  return null;
}

async function mount(entry: string) {
  router = createMemoryRouter([{ path: "/record", Component: Probe }], { initialEntries: [entry] });
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => root.render(createElement(RouterProvider, { router })));
}

const search = () => router.state.location.search;

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe("useRecordTab", () => {
  it("opens the tab named in the link", async () => {
    await mount("/record?tab=meetings");
    expect(current[0]).toBe("meetings");
  });

  it("reads the modal's activity link as Overview", async () => {
    await mount("/record?tab=activity");
    expect(current[0]).toBe("overview");
  });

  it("writes the chosen tab to the URL so a refresh or a shared link keeps it", async () => {
    await mount("/record");
    await act(async () => current[1]("sow"));
    expect(current[0]).toBe("sow");
    expect(search()).toBe("?tab=sow");
  });

  it("keeps Overview, the default, out of the URL", async () => {
    await mount("/record?tab=email&cycle=1");
    await act(async () => current[1]("overview"));
    expect(current[0]).toBe("overview");
    expect(search()).toBe("?cycle=1");
  });
});
