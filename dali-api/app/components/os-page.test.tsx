// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, type ReactElement } from "react";
import { Download, List, Plus, Search, LayoutGrid } from "lucide-react";
import { MemoryRouter } from "react-router";
import { renderDom as renderBare, click, typeInto } from "~/test-utils/render";
import { PageBarSlotProvider, usePageMenu } from "~/components/shell/page-bar-slot";
import type { PageMenuItems } from "~/components/shell/page-menu";
import { Modal } from "./Modal";
import {
  PageRowControls,
  PageRowControlsScope,
  PageRowButton, PageTabRow,
  usePageRowScoped,
  type PageRowControl,
} from "./os-page";

function renderDom(ui: ReactElement) {
  const { rerender, ...rest } = renderBare(<MemoryRouter>{ui}</MemoryRouter>);
  return { ...rest, rerender: (next: ReactElement) => rerender(<MemoryRouter>{next}</MemoryRouter>) };
}

let resize: ((width: number) => void) | null = null;

beforeEach(() => {
  resize = null;
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(private cb: (entries: { contentRect: { width: number } }[]) => void) {}
      observe(el: Element) {
        if (el.hasAttribute("data-density")) resize = (width) => act(() => this.cb([{ contentRect: { width } }]));
      }
      disconnect() {}
    },
  );
});
afterEach(() => vi.unstubAllGlobals());

const TABS = [
  { label: "Progress", icon: Plus, active: true, href: "/p?tab=progress" },
  { label: "Drive", icon: Download, href: "/p?tab=drive" },
];

const PANEL_TABS = TABS.map(({ icon: _, ...tab }) => tab);

const WIDTHS = { tabs: 200, controls: { full: 400, icons: 250, menu: 120 } as Record<string, number> };
let spy: ReturnType<typeof vi.spyOn> | null = null;

function mockWidths(widths = WIDTHS) {
  spy = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
    const slot = this.dataset.slot;
    const density = this.closest("[data-density]")?.getAttribute("data-density") ?? "full";
    const width =
      slot === "tabs" ? widths.tabs : slot === "settings" ? 40 : slot === "controls" ? (widths.controls[density] ?? 0) : 0;
    return { width, height: 28, top: 0, left: 0, right: width, bottom: 28, x: 0, y: 0, toJSON() {} } as DOMRect;
  });
}
afterEach(() => spy?.mockRestore());

const controls = (onNew = vi.fn()): PageRowControl[] => [
  { kind: "search", key: "search", label: "Search files", value: "", onChange: () => {} },
  { key: "export", label: "Export", icon: Download, onClick: () => {} },
  {
    kind: "toggle",
    key: "view",
    label: "View",
    value: "list",
    onChange: () => {},
    options: [
      { value: "list", label: "List view", icon: List },
      { value: "grid", label: "Grid view", icon: LayoutGrid },
    ],
  },
  { key: "new", label: "New", icon: Plus, primary: true, onClick: onNew },
];

const buttonLabels = (c: HTMLElement) =>
  [...c.querySelectorAll("button")].map((b) => b.textContent?.trim() || b.getAttribute("aria-label"));
const densityOf = (c: HTMLElement) => c.firstElementChild!.getAttribute("data-density");
const byText = (c: HTMLElement, text: string) =>
  [...c.querySelectorAll("button")].find((b) => b.textContent?.trim() === text);

function mountRow() {
  return renderDom(<PageTabRow label="Sections" tabs={TABS} controls={controls()} />);
}

describe("PageTabRow", () => {
  it("renders the tabs and the controls", () => {
    const { container } = mountRow();
    const list = container.querySelector('nav')!;
    expect(list.getAttribute("aria-label")).toBe("Sections");
    expect(list.querySelectorAll('a')).toHaveLength(2);
    expect(buttonLabels(container)).toEqual(expect.arrayContaining(["Export", "New"]));
  });

  it("caps the tab row at the row width so a long tab strip scrolls instead of running off the page", () => {
    const { container } = renderDom(<PageTabRow label="Sections" tabs={TABS} />);
    expect(container.querySelector('[data-slot="tabs"]')!.classList).toContain("max-w-full");
  });

  it("hides an empty controls slot so it takes no gap", () => {
    const { container } = renderDom(<PageTabRow label="Sections" tabs={TABS} />);
    expect(container.querySelector('[data-slot="controls"]')!.classList).toContain("empty:hidden");
  });

  it("shows every control with its label when they fit", () => {
    mockWidths();
    const { container } = mountRow();
    resize!(700);
    expect(densityOf(container)).toBe("full");
    expect(byText(container, "Export")).toBeDefined();
    expect(container.querySelector('input[aria-label="Search files"]')).not.toBeNull();
    expect(container.querySelector('[role="radiogroup"][aria-label="View"]')).not.toBeNull();
  });

  it("drops secondary controls to icons when the labeled set no longer fits", () => {
    mockWidths();
    const { container } = mountRow();
    resize!(600);
    expect(densityOf(container)).toBe("icons");
    const exportBtn = container.querySelector<HTMLElement>('button[aria-label="Export"]')!;
    expect(exportBtn.textContent).toBe("");
    expect(container.querySelector('input[aria-label="Search files"]')).not.toBeNull();
    expect(byText(container, "New")).toBeDefined();
  });

  it("folds into a menu, search becomes an icon and the primary keeps its label", () => {
    mockWidths();
    const onNew = vi.fn();
    const { container } = renderDom(<PageTabRow label="Sections" tabs={TABS} controls={controls(onNew)} />);
    resize!(400);
    expect(densityOf(container)).toBe("menu");
    expect(container.querySelector('input[aria-label="Search files"]')).toBeNull();
    expect(container.querySelector('button[aria-label="Search files"]')).not.toBeNull();
    expect(container.querySelector('button[aria-label="Export"]')).toBeNull();
    expect(container.querySelector('[role="radiogroup"][aria-label="View"]')).toBeNull();
    expect(container.querySelector('button[aria-label="Actions for Sections"]')).not.toBeNull();
    click(byText(container, "New")!);
    expect(onNew).toHaveBeenCalledOnce();
  });

  it("opens the folded menu with the secondary actions and the view choices", () => {
    mockWidths();
    const { container } = mountRow();
    resize!(400);
    click(container.querySelector('button[aria-label="Actions for Sections"]')!);
    const items = [...document.querySelectorAll('[role^="menuitem"]')].map((e) => e.textContent?.trim());
    expect(items).toEqual(expect.arrayContaining(["Export", "List view", "Grid view"]));
  });

  it("folds into the page's own ⋯ in the shell, so a page never has two", () => {
    mockWidths();
    let rows: PageMenuItems = [];
    const Seen = () => {
      rows = usePageMenu().items;
      return null;
    };
    const page = (size?: "sm") => (
      <PageBarSlotProvider>
        {size ? (
          <PageTabRow label="Sections" size="sm" tabs={PANEL_TABS} controls={controls()} />
        ) : (
          <PageTabRow label="Sections" tabs={TABS} controls={controls()} />
        )}
        <Seen />
      </PageBarSlotProvider>
    );
    const labels = () => rows.map((r) => r && r.label);
    const { container, rerender } = renderDom(page());
    resize!(900);
    expect(labels()).toEqual([]);
    resize!(400);
    expect(container.querySelector('button[aria-label="Actions for Sections"]')).toBeNull();
    expect(labels()).toEqual(["Export", "List view", "Grid view"]);
    resize!(900);
    expect(labels()).toEqual([]);
    rerender(page("sm"));
    resize!(400);
    expect(container.querySelector('button[aria-label="Actions for Sections"]')).not.toBeNull();
    expect(labels()).toEqual([]);
  });

  it("moves the controls to their own row when even the menu does not fit, leaving the tabs on the first", () => {
    mockWidths();
    const { container } = mountRow();
    resize!(300);
    const row = container.firstElementChild!;
    expect(row.getAttribute("data-density")).toBe("stacked");
    const controlsWrap = row.querySelector('[data-slot="controls"]')!;
    const line = row.querySelector('[data-slot="line"]')!;
    expect(line.classList).toContain("order-1");
    expect(controlsWrap.classList).toContain("order-2");
    expect(controlsWrap.className).toContain("w-full");
    expect(container.querySelector('nav')).not.toBeNull();
  });

  it("steps down and back up as the row resizes, settling on the same step each time", () => {
    mockWidths();
    const { container } = mountRow();
    const seen: (string | null)[] = [];
    for (const width of [900, 600, 400, 300, 400, 600, 900, 900]) {
      resize!(width);
      seen.push(densityOf(container));
    }
    expect(seen).toEqual(["full", "icons", "menu", "stacked", "menu", "icons", "full", "full"]);
  });

  it("shrinks a button that asks for it to its icon before it wraps under the tabs", () => {
    mockWidths({ tabs: 200, controls: { full: 170, icons: 170, menu: 70 } });
    const control: PageRowControl = { key: "new", label: "New task", icon: Plus, primary: true, shrinks: true, shortcut: "C", onClick: () => {} };
    const { container } = renderDom(<PageTabRow label="Sections" tabs={TABS} controls={[control]} />);
    resize!(500);
    expect(container.querySelector("button")!.textContent).toBe("New taskC");
    resize!(300);
    expect(densityOf(container)).toBe("menu");
    expect(container.querySelector("button")!.textContent).toBe("");
    expect(container.querySelector("button")!.getAttribute("aria-label")).toBe("New task");
    resize!(230);
    expect(densityOf(container)).toBe("stacked");
    expect(container.querySelector("button")!.textContent).toBe("New taskC");
  });

  it("measures again when the controls change", () => {
    mockWidths();
    const { container, rerender } = mountRow();
    resize!(600);
    expect(densityOf(container)).toBe("icons");
    rerender(<PageTabRow label="Sections" tabs={TABS} controls={[{ key: "x", label: "X", icon: Plus, onClick: () => {} }]} />);
    expect(densityOf(container)).toBe("icons");
    expect(buttonLabels(container)).toContain("X");
  });

  it("swaps controls with the tab", () => {
    const { container, rerender } = mountRow();
    expect(buttonLabels(container)).toContain("Export");
    rerender(<PageTabRow label="Sections" tabs={TABS} controls={[]} />);
    expect(buttonLabels(container)).not.toContain("Export");
  });

  it("shows a running primary as busy, with its words kept", () => {
    const run = vi.fn();
    const { container } = renderDom(
      <PageTabRow label="Form" tabs={TABS} controls={[{ key: "publish", label: "Publish", icon: Plus, primary: true, pending: true, hint: "Makes it live.", onClick: run }]} />
    );
    const button = byText(container, "Publish")!;
    expect(button.getAttribute("aria-busy")).toBe("true");
    click(button);
    expect(run).not.toHaveBeenCalled();
  });

  it("keeps buttons off the tab line, and adds no space without tabs", () => {
    const space = (tabs: typeof TABS) =>
      renderDom(<PageTabRow label="Form" tabs={tabs} controls={controls()} />)
        .container.querySelector("[data-slot='controls']")!.classList.contains("mb-1.5");
    expect(space(TABS)).toBe(true);
    expect(space([])).toBe(false);
  });

  it("shows a rejecting secondary in red and a running one as busy", () => {
    const { container } = renderDom(
      <PageTabRow
          label="Application"
          tabs={TABS}
          controls={[
            { key: "reject", label: "Reject", icon: Plus, tone: "danger", onClick: () => {} },
            { key: "move", label: "Move", icon: Plus, pending: true, onClick: () => {} },
          ]}
        />
    );
    expect(byText(container, "Reject")!.className).toContain("dali-btn--danger");
    expect(byText(container, "Move")!.getAttribute("aria-busy")).toBe("true");
  });

  it("keeps the words on a red button when the rest shrink to icons", () => {
    const words = (tone?: "danger") =>
      renderDom(<PageRowButton iconOnly control={{ key: "x", label: "Reject", icon: Plus, tone, onClick: () => {} }} />).container.textContent;
    expect(words("danger")).toBe("Reject");
    expect(words()).toBe("");
  });

  it("always renders the primary after the other controls", () => {
    const { container } = renderDom(
      <PageTabRow
        label="Sections"
        tabs={TABS}
       
        controls={[
          { key: "new", label: "New", icon: Plus, primary: true, onClick: () => {} },
          { key: "export", label: "Export", icon: Download, onClick: () => {} },
          { kind: "search", key: "s", label: "Search files", value: "", onChange: () => {} },
        ]}
      />,
    );
    const order = [...container.querySelectorAll("button, input")].map(
      (e) => e.textContent?.trim() || e.getAttribute("aria-label"),
    );
    expect(order.slice(-3)).toEqual(["Export", "Search files", "New"]);
  });

  it("renders a menu control labeled when wide, as an icon when narrower, and inside the overflow menu when folded", () => {
    mockWidths();
    const onSelect = vi.fn();
    const menu: PageRowControl = {
      kind: "menu",
      key: "add",
      label: "Add",
      icon: Plus,
      items: [{ key: "doc", label: "Document", onSelect }],
    };
    const { container } = renderDom(<PageTabRow label="Sections" tabs={TABS} controls={[menu]} />);
    WIDTHS.controls = { full: 400, icons: 250, menu: 120 };
    resize!(900);
    expect(byText(container, "Add")).toBeDefined();
    resize!(600);
    expect(densityOf(container)).toBe("icons");
    expect(byText(container, "Add")).toBeUndefined();
    expect(container.querySelector('button[aria-label="Add"]')).not.toBeNull();
    resize!(400);
    expect(densityOf(container)).toBe("menu");
    expect(container.querySelector('button[aria-label="Add"]')).toBeNull();
    click(container.querySelector('button[aria-label="Actions for Sections"]')!);
    expect(document.body.textContent).toContain("Add");
  });

  it("keeps a primary menu labeled in every step and opens its items", () => {
    mockWidths();
    const onSelect = vi.fn();
    const menu: PageRowControl = {
      kind: "menu",
      key: "new",
      label: "New",
      icon: Plus,
      primary: true,
      items: [{ key: "doc", label: "Document", onSelect }],
    };
    const { container } = renderDom(<PageTabRow label="Sections" tabs={TABS} controls={[menu]} />);
    for (const width of [900, 600, 400]) {
      resize!(width);
      expect(byText(container, "New")).toBeDefined();
    }
    click(byText(container, "New")!);
    const item = [...document.querySelectorAll('[role="menuitem"]')].find((e) => e.textContent === "Document")!;
    click(item);
    expect(onSelect).toHaveBeenCalledOnce();
  });
});

describe("the settings tab", () => {
  const settingsTab = (c: HTMLElement) => c.querySelector<HTMLElement>('[data-slot="settings"] a')!;

  it("is an icon with a name, after the controls and outside the scrolling tabs", () => {
    const { container } = renderDom(
      <PageTabRow label="Sections" tabs={TABS} controls={controls()} settings={{ active: false, href: "/p?tab=settings" }} />,
    );
    const tab = settingsTab(container);
    expect(tab.textContent).toBe("");
    expect(tab.getAttribute("href")).toBe("/p?tab=settings");
    expect(container.querySelector('[data-slot="tabs"]')!.contains(tab)).toBe(false);
    const slots = [...container.querySelectorAll("[data-slot]")].map((e) => e.getAttribute("data-slot"));
    expect(slots.indexOf("settings")).toBeGreaterThan(slots.indexOf("controls"));
  });

  it("shows its name on focus", () => {
    const { container } = renderDom(<PageTabRow label="Sections" tabs={TABS} settings={{ active: false, href: "/p?tab=settings" }} />);
    act(() => settingsTab(container).focus());
    expect(document.querySelector('[role="tooltip"]')?.textContent).toBe("Settings");
  });

  it("looks like any open tab when it is open", () => {
    const { container } = renderDom(
      <PageTabRow label="Sections" tabs={TABS} settings={{ active: true, href: "/p?tab=settings" }} />,
    );
    const open = container.querySelector('[data-slot="tabs"] [aria-current="page"]')!;
    const tab = settingsTab(container);
    expect(tab.getAttribute("aria-current")).toBe("page");
    for (const c of ["bg-os-tab", "after:h-[2px]", "after:bg-[var(--os-accent-ink)]"]) {
      expect(open.classList).toContain(c);
      expect(tab.classList).toContain(c);
    }
  });

  it("takes a name of its own", () => {
    const { container } = renderDom(
      <PageTabRow label="Sections" tabs={TABS} settings={{ active: true, href: "/x/settings", label: "Listserv settings" }} />,
    );
    expect(settingsTab(container).getAttribute("aria-label")).toBe("Listserv settings");
  });

  it("is left out when the page has none", () => {
    const { container } = renderDom(<PageTabRow label="Sections" tabs={TABS} settings={false} />);
    expect(container.querySelector('[data-slot="settings"]')).toBeNull();
  });

  it("keeps room beside a long tab strip", () => {
    const { container } = renderDom(<PageTabRow label="Sections" tabs={TABS} settings={{ active: false, href: "/p?tab=settings" }} />);
    expect(container.querySelector('[data-slot="tabs"]')!.classList).toContain("max-w-[calc(100%-3.5rem)]");
    expect(container.querySelector('[data-slot="settings"]')!.classList).toContain("ml-auto");
  });

  it("counts toward what fits, and stays with the tabs when the controls drop to their own row", () => {
    mockWidths();
    const { container } = renderDom(
      <PageTabRow label="Sections" tabs={TABS} controls={controls()} settings={{ active: false, href: "/p?tab=settings" }} />,
    );
    resize!(200 + 400 + 12 + 40 + 12);
    expect(densityOf(container)).toBe("full");
    resize!(200 + 400 + 12 + 40);
    expect(densityOf(container)).toBe("icons");
    resize!(300);
    expect(densityOf(container)).toBe("stacked");
    expect(container.querySelector('[data-slot="controls"]')!.classList).toContain("order-2");
    expect(container.querySelector('[data-slot="settings"]')!.classList).toContain("ml-auto");
  });
});

describe("custom controls", () => {
  const custom = (): PageRowControl[] => [
    { kind: "custom", key: "filters", label: "Filters", icon: Search, render: () => <span data-testid="filters-pill">pill</span> },
    { key: "backlog", label: "Include backlog", icon: Download, pressed: true, onClick: () => {} },
  ];

  it("renders its own element in the row while the controls fit", () => {
    mockWidths();
    const { container } = renderDom(<PageTabRow label="Sections" tabs={TABS} controls={custom()} />);
    resize!(1000);
    expect(container.querySelector('[data-slot="controls"] [data-testid="filters-pill"]')).not.toBeNull();
    expect(container.querySelector('button[aria-label="Filters"]')).toBeNull();
  });

  it("keeps its element in the icons step and collapses it to a labeled icon when folded", () => {
    mockWidths();
    const { container } = renderDom(<PageTabRow label="Sections" tabs={TABS} controls={custom()} />);
    resize!(550);
    expect(densityOf(container)).toBe("icons");
    expect(container.querySelector('[data-testid="filters-pill"]')).not.toBeNull();
    resize!(400);
    expect(densityOf(container)).toBe("menu");
    expect(container.querySelector('[data-testid="filters-pill"]')).toBeNull();
    click(container.querySelector('button[aria-label="Filters"]')!);
    expect(document.querySelector('[data-testid="filters-pill"]')).not.toBeNull();
  });

  it("shows a pressed button as a checked item in the folded menu", () => {
    mockWidths();
    const { container } = renderDom(<PageTabRow label="Sections" tabs={TABS} controls={custom()} />);
    resize!(400);
    click(container.querySelector('button[aria-label="Actions for Sections"]')!);
    const item = [...document.querySelectorAll('[role="menuitemcheckbox"]')].find((e) => e.textContent?.includes("Include backlog"));
    expect(item?.getAttribute("aria-checked")).toBe("true");
  });
});

describe("row search", () => {
  const searchRow = (value: string, onChange: (v: string) => void) => (
    <PageTabRow label="Sections" tabs={TABS} controls={[{ kind: "search", key: "s", label: "Search alumni", value, onChange }]} />
  );
  const input = (c: HTMLElement) => c.querySelector<HTMLInputElement>('input[aria-label="Search alumni"]')!;

  it("keeps each keystroke while the owner's value lags behind", () => {
    const onChange = vi.fn();
    const { container, rerender } = renderDom(searchRow("", onChange));
    typeInto(input(container), "A");
    typeInto(input(container), "Ac");
    expect(input(container).value).toBe("Ac");
    rerender(searchRow("A", onChange));
    expect(input(container).value).toBe("Ac");
    expect(onChange.mock.calls.map((c) => c[0])).toEqual(["A", "Ac"]);
  });

  it("takes a value set from outside, like Clear search", () => {
    const { container, rerender } = renderDom(searchRow("", vi.fn()));
    typeInto(input(container), "Ada");
    rerender(searchRow("Ada", vi.fn()));
    rerender(searchRow("", vi.fn()));
    expect(input(container).value).toBe("");
  });
});

describe("PageRowControls", () => {
  it("stays out of a tab row inside a modal opened over the page", () => {
    renderDom(
      <PageRowControlsScope>
        <PageTabRow label="Sections" tabs={TABS} />
        <PageRowControls controls={[{ key: "up", label: "Upload", icon: Download, onClick: () => {} }]} />
        <Modal open onClose={() => {}} labelledBy="t">
          <PageTabRow label="Record sections" tabs={TABS} />
        </Modal>
      </PageRowControlsScope>,
    );
    const dialog = document.body.querySelector("[role='dialog']")!;
    expect(dialog.textContent).not.toContain("Upload");
    const pageRow = Array.from(document.body.querySelectorAll("[data-density]")).find((el) => !dialog.contains(el))!;
    expect(pageRow.textContent).toContain("Upload");
  });

  it("does not hand a modal's own PageRowControls to the page row", () => {
    renderDom(
      <PageRowControlsScope>
        <PageTabRow label="Sections" tabs={TABS} />
        <Modal open onClose={() => {}} labelledBy="t">
          <PageRowControls controls={[{ key: "x", label: "Modal action", icon: Download, onClick: () => {} }]} />
        </Modal>
      </PageRowControlsScope>,
    );
    expect(document.body.textContent).not.toContain("Modal action");
  });

  it("renders into the row, outside the page content", () => {
    const { container } = renderDom(
      <PageRowControlsScope>
        <PageTabRow label="Sections" tabs={TABS} />
        <main data-testid="content">
          <PageRowControls controls={[{ key: "up", label: "Upload", icon: Download, onClick: () => {} }]} />
        </main>
      </PageRowControlsScope>,
    );
    const upload = byText(container, "Upload")!;
    expect(upload).toBeDefined();
    expect(container.querySelector('[data-testid="content"]')!.contains(upload)).toBe(false);
    expect(container.querySelector("[data-density]")!.contains(upload)).toBe(true);
  });

  it("puts a slotted primary after the prop's controls and slotted secondaries, labeled in the menu step", () => {
    mockWidths();
    const { container } = renderDom(
      <PageRowControlsScope>
        <PageTabRow
          label="Sections"
          tabs={TABS}
          controls={[{ key: "a", label: "Alpha", icon: Download, onClick: () => {} }]}
        />
        <PageRowControls
          controls={[
            { key: "up", label: "Upload", icon: Download, primary: true, onClick: () => {} },
            { kind: "search", key: "s", label: "Search files", value: "", onChange: () => {} },
          ]}
        />
      </PageRowControlsScope>,
    );
    const order = () =>
      [...container.querySelectorAll("button, input")].map((e) => e.textContent?.trim() || e.getAttribute("aria-label"));
    resize!(900);
    expect(order().slice(-3)).toEqual(["Alpha", "Search files", "Upload"]);
    resize!(400);
    expect(densityOf(container)).toBe("menu");
    expect(byText(container, "Upload")).toBeDefined();
    expect(container.querySelector('button[aria-label="Search files"]')).not.toBeNull();
  });

  it("follows the latest handlers without being re-registered", () => {
    const first = vi.fn();
    const second = vi.fn();
    const Page = ({ onClick }: { onClick: () => void }) => (
      <PageRowControlsScope>
        <PageTabRow label="Sections" tabs={TABS} />
        <PageRowControls controls={[{ key: "up", label: "Upload", icon: Download, onClick }]} />
      </PageRowControlsScope>
    );
    const { container, rerender } = renderDom(<Page onClick={first} />);
    rerender(<Page onClick={second} />);
    click(byText(container, "Upload")!);
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledOnce();
  });

  it("removes the controls when the owner unmounts", () => {
    const Page = ({ show }: { show: boolean }) => (
      <PageRowControlsScope>
        <PageTabRow label="Sections" tabs={TABS} />
        {show && <PageRowControls controls={[{ key: "up", label: "Upload", icon: Download, onClick: () => {} }]} />}
      </PageRowControlsScope>
    );
    const { container, rerender } = renderDom(<Page show />);
    expect(byText(container, "Upload")).toBeDefined();
    rerender(<Page show={false} />);
    expect(byText(container, "Upload")).toBeUndefined();
  });

  it("reports whether a row is listening", () => {
    const Probe = () => <span data-testid="probe">{String(usePageRowScoped())}</span>;
    expect(renderDom(<Probe />).container.textContent).toBe("false");
    expect(renderDom(<PageRowControlsScope><Probe /></PageRowControlsScope>).container.textContent).toBe("true");
  });
});
