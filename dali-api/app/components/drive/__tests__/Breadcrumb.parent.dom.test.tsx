// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { DndContext } from "@dnd-kit/core";
import { describe, expect, it, vi } from "vitest";
import { Breadcrumb } from "../Breadcrumb";
import type { DriveTreeScope } from "~/drive/lib/drive-scopes.server";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("Breadcrumb in a project's drive tab", () => {
  it("reads Drive, Projects, then the project, and leaves through the first two", async () => {
    const onNavigate = vi.fn();
    const onSelect = vi.fn();
    const host = document.body.appendChild(document.createElement("div"));
    const root = createRoot(host);
    const scope = { id: "project:p1", label: "DALI OS", iconEmoji: null, items: [] } as unknown as DriveTreeScope;

    await act(async () =>
      root.render(
        <DndContext>
          <Breadcrumb
            currentScope={scope}
            folderCrumbs={[]}
            onNavigate={onNavigate}
            dragging={false}
            showRoot
            parentCrumb={{ label: "Projects", onSelect }}
          />
        </DndContext>,
      ),
    );
    const crumbs = [...host.querySelectorAll<HTMLButtonElement>("nav button")];
    expect(crumbs.map((c) => c.textContent)).toEqual(["Drive", "Projects", "DALI OS"]);

    await act(async () => crumbs[0]!.click());
    expect(onNavigate).toHaveBeenCalledWith(null, null);
    await act(async () => crumbs[1]!.click());
    expect(onSelect).toHaveBeenCalledTimes(1);

    act(() => root.unmount());
    host.remove();
  });
});
