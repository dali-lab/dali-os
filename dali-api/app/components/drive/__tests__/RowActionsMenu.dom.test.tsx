// @vitest-environment jsdom
import { createRoutesStub } from "react-router";
import { expect, it, vi } from "vitest";
import type { DriveItem } from "~/drive/lib/drive.server";
import { ToastProvider } from "~/components/ui/toast";
import { click, renderDom } from "~/test-utils/render";
import { RowActionsMenu } from "../RowActionsMenu";

it("shows Delete in red, after the other actions", () => {
  const item = { type: "doc", id: "d1", title: "Notes", parentFolderId: null, iconEmoji: null, updatedAt: new Date(0), href: "/documents/d1" } as unknown as DriveItem;
  const actions = { onRename: vi.fn(), onRequestMove: vi.fn(), onDelete: vi.fn() } as unknown as Parameters<typeof RowActionsMenu>[0]["actions"];
  const Stub = createRoutesStub([{ path: "/", Component: () => <ToastProvider><RowActionsMenu item={item} actions={actions} onOpen={vi.fn()} /></ToastProvider> }]);
  const { container } = renderDom(<Stub />);
  click(container.querySelector('[aria-label="Actions for Notes"]')!);
  const rows = [...document.querySelectorAll<HTMLElement>("[role=menuitem]")];
  expect(rows.filter((r) => r.className.includes("text-destructive")).map((r) => r.textContent)).toEqual(["Delete"]);
  expect(rows.at(-1)!.textContent).toBe("Delete");
});
