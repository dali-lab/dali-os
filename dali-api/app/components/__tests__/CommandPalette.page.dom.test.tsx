// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { Home } from "lucide-react";
import { PageBarMenuItems, PageBarSlotProvider, PageBarTitle, PageBarVisibility } from "~/components/shell/page-bar-slot";
import { CommandPalette } from "../CommandPalette";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
Element.prototype.scrollIntoView ??= () => {};

let container: HTMLDivElement;
let root: Root;
const find = vi.fn();
const remove = vi.fn();
const onOpen = vi.fn();
const onCopyLink = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ results: [] })));
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

function mount({ hidden = false, portal = false } = {}) {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() =>
    root.render(
      <PageBarSlotProvider>
        <PageBarVisibility hidden={hidden}>
          <PageBarTitle title="Notes" onRename={() => {}} />
          <PageBarMenuItems
            items={[
              { group: "end", key: "delete", label: "Delete", destructive: true, safety: "asks", onSelect: remove },
              { group: "contents", key: "find", label: "Find and replace", onSelect: find },
              { group: "contents", key: "download", label: "Download", rows: [{ key: "pdf", label: "PDF", onSelect: () => {} }] },
              { group: "overflow", key: "view", label: "Partner view", to: "/p" },
            ]}
          />
        </PageBarVisibility>
        <CommandPalette
          open
          onClose={() => {}}
          focusMode={false}
          onOpen={onOpen}
          onCopyLink={onCopyLink}
          portalNav={portal ? [{ label: "Home", href: "/portal", icon: Home }] : undefined}
        />
      </PageBarSlotProvider>,
    ),
  );
}

const section = () => [...document.body.querySelectorAll("p")].find((p) => p.textContent === "On this page")?.parentElement;
const titles = () => [...(section()?.querySelectorAll("button") ?? [])].map((b) => b.querySelector(".truncate")!.textContent);
const click = (title: string) =>
  act(async () => {
    [...section()!.querySelectorAll("button")].find((b) => b.querySelector(".truncate")!.textContent === title)!.click();
    await new Promise((r) => setTimeout(r, 5));
  });
const search = (value: string) =>
  act(async () => {
    const input = document.body.querySelector<HTMLInputElement>("input")!;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });

describe("CommandPalette on this page", () => {
  it.each([false, true])("lists the page's menu first, in the menu's order (portal: %s)", (portal) => {
    mount({ portal });
    expect(titles()).toEqual(["Partner view", "Copy link", "Rename", "Find and replace", "Delete"]);
    expect(document.body.querySelector("button[data-idx='0']")!.textContent).toContain("Partner view");
  });

  it("finds submenu rows by typing", async () => {
    mount();
    await search("download");
    expect(titles()).toEqual(["Download › PDF"]);
  });

  it("puts pages ahead of page actions once someone types", async () => {
    mount();
    await search("e");
    const headings = [...document.body.querySelectorAll("p")].map((p) => p.textContent);
    expect(headings.indexOf("Go to")).toBeLessThan(headings.indexOf("On this page"));
  });

  it("runs a row, opens a link row and copies the link", async () => {
    mount();
    await click("Find and replace");
    expect(find).toHaveBeenCalledTimes(1);
    await click("Partner view");
    expect(onOpen).toHaveBeenCalledWith("/p", "Partner view", false);
    await click("Copy link");
    expect(onCopyLink).toHaveBeenCalledTimes(1);
  });

  it("keeps destructive rows red", () => {
    mount();
    const row = [...section()!.querySelectorAll("button")].at(-1)!;
    expect(row.className).toContain("text-destructive");
  });

  it("leaves out a page kept alive in another tab", () => {
    mount({ hidden: true });
    expect(titles()).toEqual(["Copy link"]);
  });
});
