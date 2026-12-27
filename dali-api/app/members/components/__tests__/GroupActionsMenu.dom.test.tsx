// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createRoutesStub } from "react-router";
import { ToastProvider } from "~/components/ui/toast";
import { GroupActionsMenu } from "~/members/components/GroupActionsMenu";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe("GroupActionsMenu", () => {
  it("offers the four actions from the group's menu", async () => {
    const Stub = createRoutesStub([
      {
        path: "/",
        Component: () =>
          createElement(ToastProvider, null, createElement(GroupActionsMenu, {
            groupName: "Crew",
            memberIds: ["a"],
            people: [{ id: "a", firstName: "A", lastName: "B", daliEmail: "a@x.edu", photoUrl: null, coreTitles: [], domainRoles: [], isCurrentMember: true }],
          })),
      },
    ]);
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => {
      root.render(createElement(Stub, { initialEntries: ["/"] }));
    });
    await act(async () => {
      container.querySelector<HTMLButtonElement>('button[aria-label="Actions for Crew"]')!.click();
    });
    const labels = [...document.querySelectorAll('[role="menuitem"]')].map((e) => e.textContent?.trim());
    expect(labels).toEqual(["Email group", "Schedule meeting", "Copy emails", "Export CSV"]);
  });
});
