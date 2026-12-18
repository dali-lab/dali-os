// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter, Navigate, Route, Routes, useLocation, useParams } from "react-router";
import { PanelFrame } from "~/components/side-panel/PanelFrame";
import { useKeepSidePanel, useSidePanel } from "~/components/side-panel/use-side-panel";
import { getKeptSidePanel, setKeptSidePanel, tabUrlWithSidePanel } from "~/lib/side-panel";

vi.mock("~/components/FeatureFlags", () => ({ useFeatureFlag: () => true }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;
let api: { open: (id: string) => void };

function Page() {
  const { id } = useParams();
  const location = useLocation();
  const { panel, open, close } = useSidePanel();
  useKeepSidePanel();
  api = { open: (panelId) => open({ type: "doc", id: panelId }) };
  const tabUrl = tabUrlWithSidePanel(location.pathname + location.search, panel);
  return (
    <>
      <output data-testid="page">{id}</output>
      <output data-testid="tab-url">{tabUrl}</output>
      {panel && (
        <PanelFrame panel={panel} title="Nov 9, 2026" onClose={close}>
          body
        </PanelFrame>
      )}
    </>
  );
}

function mount(entry: string) {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() =>
    root.render(
      <MemoryRouter initialEntries={[entry]}>
        <Routes>
          <Route path="/documents/notebook-1" element={<Navigate to="/documents/note-9" replace />} />
          <Route path="/documents/:id" element={<Page />} />
        </Routes>
      </MemoryRouter>,
    ),
  );
}

const panelOpen = () => container.querySelector("aside[data-side-panel]") !== null;
const openFullPage = () =>
  act(() => {
    container.querySelector<HTMLAnchorElement>("a[aria-label='Open full page']")!.click();
  });

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  act(() => setKeptSidePanel(null));
  window.history.replaceState(null, "", "/");
});

describe("Open full page in the side panel", () => {
  it("closes the panel when the full page is already the page open beside it (a notebook that redirects to the note on screen)", () => {
    mount("/documents/note-9");
    act(() => api.open("notebook-1"));
    expect(panelOpen()).toBe(true);
    openFullPage();
    expect(container.querySelector("[data-testid=page]")!.textContent).toBe("note-9");
    expect(panelOpen()).toBe(false);
    expect(getKeptSidePanel()).toBeNull();
  });

  it("records the full page as the tab's url, with no side param left over", () => {
    mount("/documents/note-9");
    act(() => api.open("notebook-1"));
    openFullPage();
    expect(container.querySelector("[data-testid=tab-url]")!.textContent).toBe("/documents/note-9");
  });

  it("closes the panel when it opens a different document as the page", () => {
    mount("/documents/other");
    act(() => api.open("note-9"));
    openFullPage();
    expect(container.querySelector("[data-testid=page]")!.textContent).toBe("note-9");
    expect(panelOpen()).toBe(false);
  });
});
