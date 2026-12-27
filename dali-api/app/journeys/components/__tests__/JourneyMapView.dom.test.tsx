// @vitest-environment jsdom
import { act, useState, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createRoutesStub, data } from "react-router";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

vi.mock("~/journeys/components/AccessDialog", () => ({ AccessDialog: () => null }));
vi.mock("~/journeys/components/graph/JourneyGraph", () => ({ JourneyGraph: () => null }));

import { PageBarSlotProvider } from "~/components/shell/page-bar-slot";
import { DialogProvider } from "~/components/ui/dialog";
import { ToastProvider } from "~/components/ui/toast";
import { FullscreenEditor } from "../editor/FullscreenEditor";
import { JourneyMapView } from "../JourneyMapView";
import { JourneyRowActions } from "../JourneyRowActions";
import { mod } from "~/journeys/lib/__tests__/fixtures";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
beforeEach(() => {
  root = createRoot(document.body.appendChild(document.createElement("div")));
});
afterEach(async () => {
  await act(async () => root.unmount());
  document.body.innerHTML = "";
});

async function open(element: () => ReactElement, entry = "/") {
  const Stub = createRoutesStub([{ path: "/", Component: element, action: () => data({ ok: false, error: "Journey not found." }, { status: 404 }) }]);
  await act(async () =>
    root.render(
      <ToastProvider>
        <DialogProvider>
          <PageBarSlotProvider>
            <Stub initialEntries={[entry]} />
          </PageBarSlotProvider>
        </DialogProvider>
      </ToastProvider>,
    ),
  );
}
const click = async (name: string) => {
  const matches = [...document.querySelectorAll<HTMLElement>("button, [role=menuitem]")].filter((b) => b.textContent === name || b.getAttribute("aria-label") === name);
  await act(async () => matches.at(-1)!.click());
};
const saysWhy = () => vi.waitFor(() => act(async () => expect(document.body.textContent).toContain("Journey not found.")));

const map = (
  <JourneyMapView
    data={{
      journey: { id: "j1", title: "J", description: "", modules: [mod("a"), mod("b")] },
      role: null,
      creator: null,
      completed: ["a"],
      preview: false,
      updateAvailable: true,
    }}
    links={{ base: "/journeys/eng/j1", edit: null }}
  />
);

it("says why a journey couldn't be duplicated from its row", async () => {
  await open(() => <JourneyRowActions journeyId="j1" title="J" canDuplicate canManage={false} moveTargets={[]} />);
  await click("Actions for J");
  await click("Duplicate");
  await saysWhy();
});

it("says why progress couldn't be reset", async () => {
  await open(() => map, "/?layout=list");
  await click("Reset");
  await click("Reset");
  await saysWhy();
});

it("says why the newest version couldn't be opened", async () => {
  await open(() => map, "/?layout=list");
  await click("Switch to the newest version");
  await click("Switch");
  await saysWhy();
});

it("keeps the page locked until the last full screen layer closes, whichever opened first", async () => {
  let show: (layers: { map: boolean; editor: boolean }) => void;
  function Layers() {
    const [layers, setLayers] = useState({ map: true, editor: false });
    show = setLayers;
    return (
      <>
        {layers.map && map}
        <FullscreenEditor open={layers.editor} title="Pages" onClose={() => undefined}>
          <p>Pages</p>
        </FullscreenEditor>
      </>
    );
  }
  await open(() => <Layers />);
  await click("Full screen");
  await act(async () => show({ map: true, editor: true }));
  await act(async () => show({ map: false, editor: true }));
  expect(document.body.style.overflow).toBe("hidden");
  await act(async () => show({ map: false, editor: false }));
  expect(document.body.style.overflow).toBe("");
});
