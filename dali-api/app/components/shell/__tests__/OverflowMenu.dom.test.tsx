// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router";
import { OverflowMenu } from "~/components/shell/OverflowMenu";
import { PageBarMenuItems, PageBarSlotProvider } from "~/components/shell/page-bar-slot";
import type { PageMenuItems } from "~/components/shell/page-menu";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

function mount(node: React.ReactNode) {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() =>
    root.render(
      <MemoryRouter>
        <PageBarSlotProvider>{node}</PageBarSlotProvider>
      </MemoryRouter>,
    ),
  );
}

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  document.body.innerHTML = "";
});

const run = vi.fn();
const copyLink: PageMenuItems = [{ group: "link", key: "copy", label: "Copy link", onSelect: run }];
const trigger = () => container.querySelector<HTMLElement>("[aria-label='More actions']");
const open = () => act(async () => trigger()!.click());
const menu = () => document.body.querySelector("[role='menu']")!;
const rows = () => [...menu().querySelectorAll<HTMLElement>("[role^='menuitem'], hr")].map((el) => (el.tagName === "HR" ? "-" : el.textContent));
const row = (label: string) => [...document.body.querySelectorAll<HTMLElement>("[role^='menuitem']")].find((el) => el.textContent === label)!;

describe("OverflowMenu", () => {
  it("renders nothing when it has no entries", () => {
    mount(<OverflowMenu shellItems={[null, false]} />);
    expect(trigger()).toBeNull();
  });

  it("shows for shell entries alone", () => {
    mount(<OverflowMenu shellItems={copyLink} />);
    expect(trigger()).not.toBeNull();
  });

  it("shows once a page registers entries", () => {
    mount(
      <>
        <PageBarMenuItems items={[{ group: "contents", key: "pdf", label: "Download PDF", onSelect: run }]} />
        <OverflowMenu />
      </>,
    );
    expect(trigger()).not.toBeNull();
  });

  it("stays put with its sticky header while the page scrolls, submenus included", async () => {
    mount(
      <OverflowMenu
        shellItems={[{ group: "contents", key: "export", label: "Export", rows: [{ key: "pdf", label: "PDF", onSelect: run }] }]}
      />,
    );
    await open();
    expect((menu() as HTMLElement).style.position).toBe("fixed");
    await act(async () => row("Export").click());
    expect(document.body.querySelector<HTMLElement>("[data-menu-sub]")!.style.position).toBe("fixed");
  });

  it("puts groups in the fixed order whatever order the page adds them in, facts last", async () => {
    mount(
      <>
        <PageBarMenuItems
          facts={["3 words"]}
          items={[
            { group: "end", key: "archive", label: "Archive", safety: "undo", onSelect: run },
            { group: "contents", key: "find", label: "Find and replace", onSelect: run },
          ]}
        />
        <PageBarMenuItems
          items={[
            { group: "place", key: "duplicate", label: "Duplicate", onSelect: run },
            { group: "overflow", key: "view", label: "Partner view", to: "/p" },
          ]}
        />
        <OverflowMenu shellItems={copyLink} />
      </>,
    );
    await open();
    expect(rows()).toEqual(["Partner view", "-", "Copy link", "-", "Duplicate", "-", "Find and replace", "-", "Archive", "-"]);
    expect(menu().lastElementChild!.textContent).toBe("3 words");
    expect(row("Partner view").getAttribute("href")).toBe("/p");
  });

  it("colors only a row marked destructive", async () => {
    mount(
      <OverflowMenu
        shellItems={[
          { group: "end", key: "archive", label: "Archive", safety: "undo", onSelect: run },
          { group: "end", key: "delete", label: "Delete", safety: "asks", destructive: true, onSelect: run },
        ]}
      />,
    );
    await open();
    expect(row("Archive").className).not.toContain("text-destructive");
    expect(row("Delete").className).toContain("text-destructive");
  });

  it("opens a submenu, and keeps the menu open after a setting", async () => {
    const set = vi.fn();
    mount(
      <OverflowMenu
        shellItems={[
          {
            group: "contents",
            key: "style",
            label: "Page style",
            rows: [
              { key: "small", label: "Small text", checked: true, keepOpen: true, onSelect: set },
              { key: "wide", label: "Full width", checked: false, onSelect: set },
              { key: "print", label: "Print", onSelect: set },
            ],
          },
        ]}
      />,
    );
    await open();
    await act(async () => row("Page style").click());
    expect(row("Small text").getAttribute("aria-checked")).toBe("true");
    expect(row("Full width").firstElementChild!.className).toContain("size-icon");
    await act(async () => row("Small text").click());
    expect(set).toHaveBeenCalledTimes(1);
    expect(row("Print")).toBeDefined();
    await act(async () => row("Print").click());
    expect(document.body.querySelector("[role='menu']")).toBeNull();
  });
});
