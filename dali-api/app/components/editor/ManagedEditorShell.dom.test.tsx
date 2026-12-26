// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createRoutesStub } from "react-router";
import { ManagedEditorShell } from "./ManagedEditorShell";
import { PageBarSlotProvider, usePageBarTargetSetters } from "~/components/shell/page-bar-slot";
import { OverflowMenu } from "~/components/shell/OverflowMenu";
import { DialogProvider } from "~/components/ui/dialog";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;
const posted: Record<string, string>[] = [];

function Bar() {
  const { statusRef, actionsRef } = usePageBarTargetSetters();
  return createElement(
    "header",
    null,
    createElement("div", { "data-testid": "status", ref: statusRef }),
    createElement("div", { "data-testid": "actions", ref: actionsRef }),
    createElement(OverflowMenu),
  );
}

async function mount(props: Record<string, unknown> = {}) {
  const Stub = createRoutesStub([
    {
      path: "*",
      action: async ({ request }) => {
        posted.push(Object.fromEntries(await request.formData()) as Record<string, string>);
        return null;
      },
      Component: () =>
        createElement(
          DialogProvider,
          null,
          createElement(PageBarSlotProvider, {
            children: createElement(
              "div",
              null,
              createElement(Bar),
              createElement(
                ManagedEditorShell as never,
                {
                  name: "Mentor agreement",
                  status: "v4 · In force",
                  headerActions: createElement("button", { type: "button" }, "Preview"),
                  primaryAction: createElement("button", { type: "button" }, "New version"),
                  menuItems: [{ group: "end", key: "archive", label: "Archive", safety: "asks", onSelect: () => {} }],
                  rename: { name: "Mentor agreement", renameIntent: "rename" },
                  ...props,
                },
                createElement("p", null, "body"),
              ),
            ),
          }),
        ),
    },
  ]);
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => {
    root.render(createElement(Stub, { initialEntries: ["/core/agreements/a1"] }));
  });
}

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  document.body.innerHTML = "";
  posted.length = 0;
  vi.restoreAllMocks();
});

describe("ManagedEditorShell", () => {
  it("shows the name on the page, with the main action beside it", async () => {
    await mount();
    const title = container.querySelector("h1")!;
    expect(title.textContent).toBe("Mentor agreement");
    expect(title.parentElement!.textContent).toContain("New version");
  });

  it("keeps the editor mounted, but hidden, behind another tab", async () => {
    await mount({ tabRow: createElement("nav", null, "tabs"), panel: createElement("p", null, "settings panel") });
    const body = [...container.querySelectorAll("p")].find((p) => p.textContent === "body")!;
    expect(body.closest("[hidden]")).not.toBeNull();
    expect(container.textContent).toContain("settings panel");
  });

  it("puts the status and Preview in the page bar", async () => {
    await mount();
    expect(container.querySelector("[data-testid=status]")!.textContent).toBe("v4 · In force");
    expect(container.querySelector("[data-testid=actions]")!.textContent).toBe("Preview");
  });

  it("lists only the page's own rows in the overflow, with no Rename row", async () => {
    await mount();
    await act(async () => container.querySelector<HTMLElement>("[aria-label='More actions']")!.click());
    expect([...document.body.querySelectorAll('[role="menuitem"]')].map((e) => e.textContent)).toEqual(["Archive"]);
  });
});
