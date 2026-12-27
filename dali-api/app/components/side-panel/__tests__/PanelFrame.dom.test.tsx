// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router";
import { PanelFrame } from "~/components/side-panel/PanelFrame";
import { Menu } from "~/components/ui/floating";
import { PageBarMenuItems, PageBarPortal } from "~/components/shell/page-bar-slot";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;
const onClose = vi.fn();

function Contribution() {
  return (
    <>
      <PageBarPortal slot="actions">
        <span>Edited today</span>
      </PageBarPortal>
      <PageBarMenuItems items={[{ group: "contents", key: "pdf", label: "Download PDF", onSelect: () => {} }]} />
    </>
  );
}

function mount(icon: string | null = null, contribute = false) {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() =>
    root.render(
      <MemoryRouter>
        <PanelFrame panel={{ type: "doc", id: "p1" }} title="Notes" icon={icon} onClose={onClose}>
          {contribute && <Contribution />}
          <Menu trigger={<button type="button">Menu</button>} ariaLabel="Actions">
            <Menu.Item>Rename</Menu.Item>
          </Menu>
        </PanelFrame>
      </MemoryRouter>,
    ),
  );
}

const escape = (target: EventTarget = document.body) =>
  act(() => {
    target.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
  });

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  onClose.mockClear();
});

describe("PanelFrame sizing", () => {
  afterEach(() => {
    window.localStorage.removeItem("dali:side-panel:share");
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 1024 });
  });

  const publishedWidth = () => document.documentElement.style.getPropertyValue("--side-panel-w");

  it("keeps a saved share as the window resizes", () => {
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 1000 });
    window.localStorage.setItem("dali:side-panel:share", "0.5");
    mount();
    expect(publishedWidth()).toBe("500px");
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 1600 });
    act(() => {
      window.dispatchEvent(new Event("resize"));
    });
    expect(publishedWidth()).toBe("800px");
  });

  it("saves a drag as a share of the window", () => {
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 1000 });
    mount();
    const handle = container.querySelector<HTMLElement>("[role='separator']")!;
    handle.setPointerCapture = vi.fn();
    act(() => {
      handle.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true, clientX: 600 }));
      handle.dispatchEvent(new MouseEvent("pointermove", { bubbles: true, clientX: 500 }));
    });
    act(() => {
      handle.dispatchEvent(new MouseEvent("pointerup", { bubbles: true }));
    });
    expect(window.localStorage.getItem("dali:side-panel:share")).toBe("0.46");
  });

  it("writes the width once per frame while dragging and keeps the page attribute steady", () => {
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 1000 });
    const frames: FrameRequestCallback[] = [];
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => frames.push(cb));
    vi.stubGlobal("cancelAnimationFrame", vi.fn());
    mount();
    frames.length = 0;
    const root = document.documentElement;
    const setProperty = vi.spyOn(root.style, "setProperty");
    const attrChanges: string[] = [];
    const observer = new MutationObserver((records) => records.forEach((r) => attrChanges.push(r.attributeName ?? "")));
    observer.observe(root, { attributes: true, attributeFilter: ["data-side-panel-open"] });
    const handle = container.querySelector<HTMLElement>("[role='separator']")!;
    handle.setPointerCapture = vi.fn();
    act(() => {
      handle.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true, clientX: 600 }));
      for (let x = 599; x >= 500; x--) handle.dispatchEvent(new MouseEvent("pointermove", { bubbles: true, clientX: x }));
    });
    expect(frames).toHaveLength(1);
    expect(setProperty).not.toHaveBeenCalled();
    act(() => frames[0](0));
    expect(setProperty).toHaveBeenCalledTimes(1);
    expect(root.style.getPropertyValue("--side-panel-w")).toBe("460px");
    act(() => {
      handle.dispatchEvent(new MouseEvent("pointerup", { bubbles: true }));
    });
    expect(root.style.getPropertyValue("--side-panel-w")).toBe("460px");
    expect(window.localStorage.getItem("dali:side-panel:share")).toBe("0.46");
    observer.takeRecords().forEach((r) => attrChanges.push(r.attributeName ?? ""));
    observer.disconnect();
    expect(attrChanges).toHaveLength(0);
    setProperty.mockRestore();
    vi.unstubAllGlobals();
  });
});

describe("PanelFrame header", () => {
  it("is one header row: close, open full page, then the overflow menu", () => {
    mount(null, true);
    expect(container.textContent).not.toContain("Side view");
    expect(container.textContent).not.toContain("Esc");
    const header = container.querySelector("aside > div:nth-of-type(2)")!;
    const labels = [...header.querySelectorAll("a, button")].map((el) => el.getAttribute("aria-label"));
    expect(labels).toEqual(["Close panel", "Open full page", "More actions"]);
    const link = container.querySelector("a[aria-label='Open full page']");
    expect(link?.getAttribute("href")).toBe("/documents/p1");
  });

  it("shows the document title, with its icon when it has one", () => {
    mount();
    const aside = container.querySelector("aside")!;
    expect(aside.querySelector("span.truncate")?.textContent).toBe("Notes");
    expect(aside.querySelector("span.truncate")?.parentElement?.className).toContain("text-muted-foreground");
    expect(aside.textContent).not.toContain("📓");
    act(() => root.unmount());
    root = createRoot(container);
    mount("📓");
    expect(container.querySelector("aside")!.textContent).toContain("📓");
  });

  it("keeps the overflow menu, with Copy link, when nothing has added to it", async () => {
    mount();
    await act(async () => container.querySelector<HTMLElement>("[aria-label='More actions']")!.click());
    expect([...document.body.querySelectorAll("[role='menuitem']")].map((el) => el.textContent)).toEqual(["Copy link"]);
  });

  it("runs the full height of the main area from the page bar's top", () => {
    mount();
    const cls = container.querySelector("aside")!.className;
    expect(cls).toContain("md:top-[var(--panel-top)]");
    expect(cls).toContain("md:bottom-0");
    expect(cls).toContain("md:right-0");
  });

  it("shares the page bar's row and bottom line", () => {
    const bar = document.createElement("div");
    bar.setAttribute("data-page-bar", "");
    bar.getBoundingClientRect = () => ({ top: 40, height: 54 }) as DOMRect;
    document.body.appendChild(bar);
    mount();
    const aside = container.querySelector<HTMLElement>("aside")!;
    const header = aside.querySelector<HTMLElement>("div:nth-of-type(2)")!;
    expect(header.style.height).toBe("54px");
    expect(header.className).toContain("border-b");
    expect(aside.style.getPropertyValue("--panel-top")).toBe("40px");
    bar.remove();
  });

  describe("when the page bar was measured mid-scroll", () => {
    let bar: HTMLElement;
    let top: number;
    const panelTop = () => container.querySelector<HTMLElement>("aside")!.style.getPropertyValue("--panel-top");

    beforeEach(() => {
      top = 176;
      bar = document.createElement("div");
      bar.setAttribute("data-page-bar", "");
      bar.getBoundingClientRect = () => ({ top, height: 54 }) as DOMRect;
      document.body.appendChild(bar);
    });
    afterEach(() => {
      bar.remove();
      vi.unstubAllGlobals();
    });

    it("moves back to the bar on the next frame", () => {
      const frames: FrameRequestCallback[] = [];
      vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => frames.push(cb));
      vi.stubGlobal("cancelAnimationFrame", vi.fn());
      mount();
      expect(panelTop()).toBe("176px");
      top = 0;
      act(() => frames.forEach((frame) => frame(0)));
      expect(panelTop()).toBe("0px");
    });

    it("follows the bar as the window scrolls", () => {
      vi.stubGlobal("requestAnimationFrame", vi.fn());
      vi.stubGlobal("cancelAnimationFrame", vi.fn());
      mount();
      top = 0;
      act(() => {
        window.dispatchEvent(new Event("scroll"));
      });
      expect(panelTop()).toBe("0px");
    });
  });

  it("marks the page to leave room for it, and clears the mark on close", () => {
    mount();
    expect(document.documentElement.dataset.sidePanelOpen).toBe("md");
    act(() => root.unmount());
    expect(document.documentElement.dataset.sidePanelOpen).toBeUndefined();
    root = createRoot(container);
  });

  it("is a raised layer over the page", () => {
    mount();
    const cls = container.querySelector("aside")!.className;
    expect(cls).toContain("bg-popover");
    expect(cls).toContain("md:shadow-[-8px_0_24px_var(--color-os-hover)]");
    expect(cls).toContain("md:border-l");
  });

  it("closes from the close button", () => {
    mount();
    act(() => container.querySelector<HTMLButtonElement>("[aria-label='Close panel']")!.click());
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("hints Esc in the close tooltip", async () => {
    mount();
    const close = container.querySelector<HTMLButtonElement>("[aria-label='Close panel']")!;
    await act(async () => {
      close.dispatchEvent(new FocusEvent("focus"));
      close.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
    });
    expect(document.body.querySelector("[role='tooltip']")?.textContent).toContain("Esc");
  });

  it("publishes its width for the feedback button and clears it on close", () => {
    mount();
    expect(document.documentElement.style.getPropertyValue("--side-panel-w")).toMatch(/^\d+px$/);
    act(() => root.unmount());
    expect(document.documentElement.style.getPropertyValue("--side-panel-w")).toBe("");
    root = createRoot(container);
  });

  it("puts a page's registered entries in the overflow menu and its slot content in the header", async () => {
    mount(null, true);
    expect(container.textContent).toContain("Edited today");
    await act(async () => {
      container.querySelector<HTMLElement>("[aria-label='More actions']")!.click();
    });
    expect([...document.body.querySelectorAll("[role='menuitem']")].map((el) => el.textContent)).toEqual(["Copy link", "Download PDF"]);
  });

  it("closes on Escape", () => {
    mount();
    escape();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("leaves Escape to a handler that already claimed it", () => {
    mount();
    const claim = (e: Event) => e.preventDefault();
    document.body.addEventListener("keydown", claim);
    act(() => {
      document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    });
    document.body.removeEventListener("keydown", claim);
    expect(onClose).not.toHaveBeenCalled();
  });

  it.each([
    [
      "the document editor",
      () => {
        const editor = document.createElement("div");
        editor.setAttribute("contenteditable", "true");
        editor.tabIndex = 0;
        return editor;
      },
    ],
    ["a text field", () => document.createElement("textarea")],
  ])("first Escape in %s leaves it, the next one closes", (_, make) => {
    mount();
    const field = make() as HTMLElement;
    container.querySelector("[aria-label]")!.appendChild(field);
    act(() => field.focus());
    escape(field);
    expect(onClose).not.toHaveBeenCalled();
    expect(document.activeElement).not.toBe(field);
    escape();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("does not close when Escape is pressed inside an open menu", () => {
    mount();
    act(() => container.querySelector<HTMLButtonElement>("button:not([aria-label])")!.click());
    const item = document.body.querySelector<HTMLElement>("[role='menuitem']")!;
    act(() => item.focus());
    escape(item);
    expect(onClose).not.toHaveBeenCalled();
  });
});

describe("PanelFrame footer", () => {
  it("pins a footer below the scrolling body", () => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    act(() =>
      root.render(
        <MemoryRouter>
          <PanelFrame panel={{ type: "ask", id: "dali" }} title="Ask DALI" onClose={onClose} footer={<p>Footer</p>}>
            <p>Body</p>
          </PanelFrame>
        </MemoryRouter>,
      ),
    );
    const aside = container.querySelector("aside")!;
    const body = [...aside.children].find((el) => el.className.includes("overflow-y-auto"))!;
    const footer = aside.lastElementChild!;
    expect(body.textContent).toBe("Body");
    expect(footer.textContent).toBe("Footer");
    expect(footer.className).toContain("shrink-0");
    expect(body.contains(footer)).toBe(false);
    expect(container.querySelector("a[aria-label='Open full page']")).toBeNull();
  });

  it("renders no footer area without one", () => {
    mount();
    const aside = container.querySelector("aside")!;
    expect(aside.lastElementChild!.className).toContain("overflow-y-auto");
  });
});

describe("PanelFrame record panels", () => {
  const RECORD_KEY = "dali:side-panel:record-share";
  const step = { prev: vi.fn(), next: vi.fn() };

  function mountRecord(nav?: { prev?: () => void; next?: () => void; position?: string }, crumbs?: never) {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    act(() =>
      root.render(
        <MemoryRouter>
          <PanelFrame panel={{ type: "task", id: "t1" }} title="Task" nav={nav} crumbs={crumbs} onClose={onClose}>
            <input aria-label="Field" />
          </PanelFrame>
        </MemoryRouter>,
      ),
    );
  }

  const press = (key: string, target: EventTarget = document.body) =>
    act(() => {
      target.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
    });

  afterEach(() => {
    window.localStorage.removeItem(RECORD_KEY);
    window.localStorage.removeItem("dali:side-panel:share");
    step.prev.mockClear();
    step.next.mockClear();
    vi.useRealTimers();
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 1024 });
  });

  it("opens at 480px with its own saved share, apart from documents", () => {
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 1600 });
    window.localStorage.setItem("dali:side-panel:share", "0.5");
    mountRecord();
    expect(document.documentElement.style.getPropertyValue("--side-panel-w")).toBe("480px");
    expect(document.documentElement.dataset.sidePanelOpen).toBe("lg");
    expect(container.querySelector("aside")!.getAttribute("data-side-panel")).toBe("task");
  });

  it("saves a drag under the record key", () => {
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 1000 });
    mountRecord();
    const handle = container.querySelector<HTMLElement>("[role='separator']")!;
    handle.setPointerCapture = vi.fn();
    act(() => {
      handle.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true, clientX: 600 }));
      handle.dispatchEvent(new MouseEvent("pointermove", { bubbles: true, clientX: 500 }));
    });
    act(() => {
      handle.dispatchEvent(new MouseEvent("pointerup", { bubbles: true }));
    });
    expect(window.localStorage.getItem(RECORD_KEY)).toBe("0.58");
    expect(window.localStorage.getItem("dali:side-panel:share")).toBeNull();
  });

  it("covers the page below lg", () => {
    mountRecord();
    const cls = container.querySelector("aside")!.className;
    expect(cls).toContain("fixed inset-0");
    expect(cls).toContain("lg:w-[var(--side-panel-w)]");
    expect(cls).not.toContain("md:w-[var(--side-panel-w)]");
  });

  it("shows the position and previous and next buttons with their keys", () => {
    mountRecord({ ...step, position: "3 of 24" });
    expect(container.textContent).toContain("3 of 24");
    expect(container.querySelector("[aria-label='Previous']")!.getAttribute("aria-keyshortcuts")).toBe("k");
    expect(container.querySelector("[aria-label='Next']")!.getAttribute("aria-keyshortcuts")).toBe("j");
    act(() => container.querySelector<HTMLButtonElement>("[aria-label='Next']")!.click());
    expect(step.next).toHaveBeenCalledTimes(1);
  });

  it("disables the buttons at either end", () => {
    mountRecord({ next: step.next, position: "1 of 2" });
    expect(container.querySelector<HTMLButtonElement>("[aria-label='Previous']")!.disabled).toBe(true);
    expect(container.querySelector<HTMLButtonElement>("[aria-label='Next']")!.disabled).toBe(false);
  });

  it("has no step buttons without nav", () => {
    mountRecord();
    expect(container.querySelector("[aria-label='Previous']")).toBeNull();
  });

  it("steps with j and k", () => {
    vi.useFakeTimers();
    vi.setSystemTime(1000);
    mountRecord(step);
    press("j");
    vi.setSystemTime(2000);
    press("k");
    expect(step.next).toHaveBeenCalledTimes(1);
    expect(step.prev).toHaveBeenCalledTimes(1);
  });

  it("ignores a second step inside 150ms", () => {
    vi.useFakeTimers();
    vi.setSystemTime(1000);
    mountRecord(step);
    press("j");
    vi.setSystemTime(1100);
    press("j");
    expect(step.next).toHaveBeenCalledTimes(1);
    vi.setSystemTime(1200);
    press("j");
    expect(step.next).toHaveBeenCalledTimes(2);
  });

  it("ignores j and k typed in a field", () => {
    mountRecord(step);
    const field = container.querySelector<HTMLInputElement>("input")!;
    field.focus();
    press("j", field);
    expect(step.next).not.toHaveBeenCalled();
  });

  it("ignores j and k while a modal is open", () => {
    mountRecord(step);
    const modal = document.createElement("div");
    modal.setAttribute("role", "dialog");
    modal.setAttribute("aria-modal", "true");
    document.body.appendChild(modal);
    press("j");
    expect(step.next).not.toHaveBeenCalled();
    modal.remove();
  });

  it("ignores j and k from a floating layer", () => {
    mountRecord(step);
    const layer = document.createElement("button");
    layer.setAttribute("data-floating-ui-portal", "");
    document.body.appendChild(layer);
    layer.focus();
    press("j", layer);
    expect(step.next).not.toHaveBeenCalled();
    layer.remove();
  });

  it("ignores j and k with a modifier", () => {
    mountRecord(step);
    act(() => {
      document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "j", metaKey: true, bubbles: true }));
    });
    expect(step.next).not.toHaveBeenCalled();
  });

  it("renders breadcrumbs, linking all but the current one", () => {
    const select = vi.fn();
    mountRecord(undefined, [
      { id: "e1", label: "Accounts", onSelect: select },
      { id: "t1", label: "Wire it" },
    ] as never);
    const nav = container.querySelector("nav[aria-label='Breadcrumb']")!;
    expect(nav.textContent).toBe("AccountsWire it");
    act(() => nav.querySelector<HTMLButtonElement>("button")!.click());
    expect(select).toHaveBeenCalledTimes(1);
    expect(nav.querySelectorAll("button")).toHaveLength(1);
  });

  it("moves focus to the heading when asked", () => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    act(() =>
      root.render(
        <MemoryRouter>
          <PanelFrame panel={{ type: "task", id: "t1" }} title="Task" focusHeading onClose={onClose}>
            body
          </PanelFrame>
        </MemoryRouter>,
      ),
    );
    expect(document.activeElement?.getAttribute("role")).toBe("heading");
  });

  it("copies the link and confirms it", async () => {
    const writeText = vi.fn(async () => {});
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
    mountRecord();
    await act(async () => container.querySelector<HTMLElement>("[aria-label='More actions']")!.click());
    await act(async () => document.body.querySelector<HTMLElement>("[role='menuitem']")!.click());
    expect(writeText).toHaveBeenCalledWith(window.location.href);
  });
});
