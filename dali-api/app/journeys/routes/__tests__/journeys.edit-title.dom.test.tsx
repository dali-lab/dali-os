// @vitest-environment jsdom
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { RouterProvider, createMemoryRouter } from "react-router";
import { describe, expect, it, vi } from "vitest";

vi.mock("~/journeys/lib/journeys.server", () => ({}));
vi.mock("~/journeys/components/AccessDialog", () => ({ AccessButton: () => null }));
const edit = vi.fn();
vi.mock("~/journeys/components/editor/useDraftAutosave", () => ({
  useDraftAutosave: (draft: unknown) => ({ draft, edit, state: "saved", pending: null, mergedCount: 0, published: 0, publishing: false }),
}));
vi.mock("~/journeys/components/editor/EditorModuleList", () => ({ EditorModuleList: () => null }));

import JourneyEditorRoute from "../journeys.$domain.$journeyId.edit";
import { DialogProvider } from "~/components/ui/dialog";
import { ToastProvider } from "~/components/ui/toast";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("journey editor title", () => {
  it("renames an unpublished draft in place", async () => {
    const draft = { id: "j1", title: "Old name", description: "", modules: [] };
    const loaderData = { domain: { slug: "eng", name: "Engineering" }, editor: { role: "owner", draft, published: null, version: "1" } };
    const router = createMemoryRouter(
      [
        {
          path: "/",
          element: (
            <ToastProvider>
              <DialogProvider>
                <JourneyEditorRoute {...({ loaderData } as unknown as React.ComponentProps<typeof JourneyEditorRoute>)} />
              </DialogProvider>
            </ToastProvider>
          ),
        },
      ],
      { initialEntries: ["/?layout=list"] },
    );
    const host = document.body.appendChild(document.createElement("div"));
    const root = createRoot(host);
    await act(async () => root.render(<RouterProvider router={router} />));

    const input = host.querySelector<HTMLInputElement>("h1 input[aria-label='Journey title']")!;
    expect(input.value).toBe("Old name");
    await act(async () => {
      input.focus();
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "New name");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => input.blur());

    expect(edit).toHaveBeenCalledTimes(1);
    expect(edit.mock.calls[0]![0](draft).title).toBe("New name");
    act(() => root.unmount());
    host.remove();
  });
});
