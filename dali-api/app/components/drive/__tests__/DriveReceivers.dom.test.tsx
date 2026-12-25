// @vitest-environment jsdom
import { act } from "react";
import { beforeEach, expect, it, vi } from "vitest";
import { DialogProvider } from "~/components/ui/dialog";
import { ToastProvider } from "~/components/ui/toast";
import { renderDom } from "~/test-utils/render";

const fetchReceiverSlots = vi.fn();
vi.mock("~/components/drive/receivers-api", async (orig) => ({
  ...(await orig<typeof import("~/components/drive/receivers-api")>()),
  fetchReceiverSlots: () => fetchReceiverSlots(),
}));
vi.mock("~/components/drive/use-drive-destinations", () => ({
  useDriveDestinations: () => ({ rows: { drives: [], folders: [] }, status: "loading" }),
}));

import { DriveReceivers } from "../DriveReceivers";

const slot = (folder: unknown) => [{ folderType: "CertificateBackgrounds", label: "Certificate backgrounds", folder }];

async function show(rowTitle?: string) {
  const { container } = renderDom(
    <ToastProvider>
      <DialogProvider>
        <DriveReceivers processType="Core" only={["CertificateBackgrounds"]} rowTitle={rowTitle} />
      </DialogProvider>
    </ToastProvider>,
  );
  await act(async () => {});
  return container;
}
const labels = (el: HTMLElement) => [...el.querySelectorAll("button")].map((b) => b.textContent);

beforeEach(() => void fetchReceiverSlots.mockReset());

it("shows one folder as a card with its place in Drive", async () => {
  fetchReceiverSlots.mockResolvedValue(slot({ id: "f", title: "Backgrounds", path: [{ id: "c", title: "Core" }, { id: "f", title: "Backgrounds" }] }));
  const card = await show("Backgrounds are saved in Drive");
  expect(card.textContent).toContain("Backgrounds are saved in Drive");
  expect(card.textContent).toContain("Core / Backgrounds");
  expect(card.querySelector("ul")).toBeNull();
  expect(labels(card)).toEqual(["Change folder", "Clear"]);
});

it("says where files go when no folder is set, or that it couldn't load", async () => {
  fetchReceiverSlots.mockResolvedValue(slot(null));
  const card = await show("Backgrounds are saved in Drive");
  expect(card.textContent).toContain("Not set, files go to the");
  expect(labels(card)).toEqual(["Change folder"]);
  fetchReceiverSlots.mockResolvedValue(null);
  expect((await show("Backgrounds are saved in Drive")).textContent).toContain("Couldn't load the folder.");
});

it("keeps the list everywhere else", async () => {
  fetchReceiverSlots.mockResolvedValue(slot(null));
  const list = await show();
  expect(list.querySelector("ul")).not.toBeNull();
  expect(labels(list)).toEqual(["Change"]);
});
