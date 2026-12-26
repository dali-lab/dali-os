// @vitest-environment jsdom
import { act } from "react";
import { createRoutesStub } from "react-router";
import { expect, it, vi } from "vitest";
import { DialogProvider } from "~/components/ui/dialog";
import { ToastProvider } from "~/components/ui/toast";
import { renderDom } from "~/test-utils/render";

vi.mock("~/components/alumni-game/CoinBadge", () => ({ CoinBadge: () => null }));

import { NewGalleryPostsDialog } from "../NewGalleryPostsDialog";

it("opens with Choose photos ready to press", async () => {
  const Stub = createRoutesStub([
    { path: "/", Component: () => <ToastProvider><DialogProvider><NewGalleryPostsDialog userId="u1" onClose={() => {}} /></DialogProvider></ToastProvider> },
  ]);
  renderDom(<Stub />);
  await act(async () => void (await new Promise((r) => setTimeout(r, 20))));
  expect(document.activeElement?.textContent).toContain("Choose photos");
});
