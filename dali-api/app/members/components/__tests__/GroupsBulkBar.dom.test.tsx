// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createRoutesStub } from "react-router";
import { ToastProvider } from "~/components/ui/toast";
import { GroupsBulkBar } from "~/members/components/GroupsBulkBar";
import type { MemberCardData } from "~/members/components/GroupRoster";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const person = (id: string): MemberCardData => ({
  id,
  firstName: id,
  lastName: "X",
  daliEmail: `${id}@x.edu`,
  photoUrl: null,
  coreTitles: [],
  domainRoles: [],
  isCurrentMember: true,
});

async function mount(props: { groupCount: number; memberIds: string[]; onClear?: () => void }) {
  const membersById = new Map(["a", "b"].map((id) => [id, person(id)]));
  const Stub = createRoutesStub([
    {
      path: "/",
      Component: () =>
        createElement(
          ToastProvider,
          null,
          createElement(GroupsBulkBar, { membersById, onClear: props.onClear ?? (() => undefined), ...props }),
        ),
    },
  ]);
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => {
    root.render(createElement(Stub, { initialEntries: ["/"] }));
  });
}

describe("GroupsBulkBar", () => {
  it("renders nothing with no groups selected", async () => {
    await mount({ groupCount: 0, memberIds: [] });
    expect(container.querySelector("[data-testid='groups-bulk-bar']")).toBeNull();
  });

  it("shows group and distinct people counts and enables the actions", async () => {
    await mount({ groupCount: 2, memberIds: ["a", "b"] });
    const bar = container.querySelector("[data-testid='groups-bulk-bar']")!;
    expect(bar.textContent).toContain("2 groups · 2 people");
    const buttons = [...bar.querySelectorAll<HTMLButtonElement>("button")].filter((b) => b.textContent?.trim());
    expect(buttons.map((b) => b.textContent!.trim())).toEqual(["Email", "Schedule", "Copy emails", "Export CSV"]);
    expect(buttons.every((b) => !b.disabled)).toBe(true);
  });

  it("greys the actions, still reachable to say why, when the selected groups have no people", async () => {
    await mount({ groupCount: 1, memberIds: [] });
    const buttons = [...container.querySelectorAll<HTMLButtonElement>("[data-testid='groups-bulk-bar'] button")].filter(
      (b) => b.textContent?.trim(),
    );
    expect(buttons).toHaveLength(4);
    expect(buttons.every((b) => b.getAttribute("aria-disabled") === "true")).toBe(true);
  });

  it("clears the selection from the close button", async () => {
    let cleared = 0;
    await mount({ groupCount: 1, memberIds: ["a"], onClear: () => cleared++ });
    await act(async () => {
      container.querySelector<HTMLButtonElement>("button[aria-label='Clear selection']")!.click();
    });
    expect(cleared).toBe(1);
  });
});
