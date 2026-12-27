// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createRoutesStub } from "react-router";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

vi.mock("~/components/doc", () => ({ IMAGE_UPLOAD_ACCEPT: "image/*", uploadEditorImage: vi.fn(), uploadErrorMessage: vi.fn() }));

import { PageBarSlotProvider, usePageMenu } from "~/components/shell/page-bar-slot";
import type { PageMenuItem } from "~/components/shell/page-menu";
import { DialogProvider } from "~/components/ui/dialog";
import { ToastProvider } from "~/components/ui/toast";
import { StoryMenu } from "../StoryMenu";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
let menu: PageMenuItem[] = [];
function Menu() {
  menu = usePageMenu().items.filter(Boolean) as PageMenuItem[];
  return null;
}
beforeEach(() => {
  root = createRoot(document.body.appendChild(document.createElement("div")));
});
afterEach(async () => {
  await act(async () => root.unmount());
  document.body.innerHTML = "";
});

it("scrolls the story settings when the window is too short for them", async () => {
  const post = {
    id: "p1",
    title: "Story",
    status: "published",
    summary: "",
    derivedExcerpt: "",
    coverImageUrl: null,
    customCoverUrl: null,
    isPublic: false,
    audienceLocked: false,
    canPin: true,
    pinned: false,
  } as unknown as Parameters<typeof StoryMenu>[0]["post"];
  const Stub = createRoutesStub([{ path: "/", Component: () => <StoryMenu post={post} /> }]);
  await act(async () =>
    root.render(
      <ToastProvider>
        <DialogProvider>
          <PageBarSlotProvider>
            <Menu />
            <Stub />
          </PageBarSlotProvider>
        </DialogProvider>
      </ToastProvider>,
    ),
  );
  await act(async () => (menu.find((i) => i.key === "settings") as { onSelect: () => void }).onSelect());
  const pin = [...document.querySelectorAll<HTMLElement>("[role=dialog] label")].find((l) => l.textContent!.includes("Pin to top"))!;
  expect(pin.closest(".overflow-y-auto")).not.toBeNull();
});
