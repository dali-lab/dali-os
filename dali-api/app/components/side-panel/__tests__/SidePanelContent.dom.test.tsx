// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, createContext, useContext, useState, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { RouterProvider, createMemoryRouter, useNavigate } from "react-router";
import { renderToString } from "react-dom/server";
import { StaticRouter } from "react-router";
import { SidePanelContent, type SidePanelContentProps } from "~/components/side-panel/SidePanelContent";
import { SidePanelHost } from "~/components/side-panel/SidePanel";
import { SidePanelSlotProvider, SidePanelSlotVisibility } from "~/components/side-panel/slot";
import { LeaveGuard } from "~/components/leave-guard";
import { DialogProvider } from "~/components/ui/dialog";
import { ToastProvider } from "~/components/ui/toast";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const PageContext = createContext("none");

let container: HTMLDivElement;
let root: Root;

type Opts = {
  url?: string;
  hidden?: boolean;
  panel?: Partial<SidePanelContentProps>;
  dirty?: boolean;
};

const onClose = vi.fn();
const step = { prev: vi.fn(), next: vi.fn() };
let dirty = false;
let router: ReturnType<typeof createMemoryRouter>;

function Page({ panel }: { panel?: Partial<SidePanelContentProps> }) {
  const navigate = useNavigate();
  const [open, setOpen] = useState(true);
  return (
    <PageContext.Provider value="from page">
      <button type="button" data-row onClick={() => setOpen(true)}>
        row
      </button>
      <button type="button" data-leave onClick={() => navigate("/other")}>
        leave
      </button>
      {open && (
        <SidePanelContent
          type="task"
          id="t1"
          title="Task"
          nav={step}
          isDirty={() => dirty}
          onClose={() => {
            onClose();
            setOpen(false);
          }}
          {...panel}
        >
          <Body />
        </SidePanelContent>
      )}
    </PageContext.Provider>
  );
}

function Body() {
  return <p data-body>{useContext(PageContext)}</p>;
}

async function mount({ url = "/?side=task:t1", hidden = false, panel }: Opts = {}) {
  router = createMemoryRouter(
    [
      {
        path: "/",
        element: (
          <ToastProvider>
            <DialogProvider>
              <SidePanelSlotProvider>
                <SidePanelSlotVisibility hidden={hidden}>
                  <Page panel={panel} />
                  <LeaveGuard />
                </SidePanelSlotVisibility>
              </SidePanelSlotProvider>
            </DialogProvider>
          </ToastProvider>
        ),
      },
      { path: "/other", element: <p data-other>other</p> },
    ],
    { initialEntries: [url] },
  );
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => {
    root.render(<RouterProvider router={router} />);
  });
  await act(async () => {});
}

const press = (key: string) =>
  act(() => {
    document.body.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
  });
const click = async (el: Element | null) => {
  await act(async () => (el as HTMLElement).click());
  await act(async () => {});
};
const buttonText = (text: string) =>
  [...document.querySelectorAll<HTMLButtonElement>("button")].find((b) => b.textContent?.trim() === text) ?? null;
const closeButton = () => document.querySelector("[aria-label='Close panel']");

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  document.body.innerHTML = "";
  dirty = false;
  onClose.mockClear();
  step.prev.mockClear();
  step.next.mockClear();
});

describe("SidePanelContent", () => {
  it("portals a full frame into the shell slot and keeps the page's context", async () => {
    await mount();
    const slot = document.querySelector("[data-side-panel-slot]")!;
    expect(slot.querySelector("aside[data-side-panel=task]")).not.toBeNull();
    expect(slot.querySelector("[data-body]")?.textContent).toBe("from page");
  });

  it("renders nothing in a hidden kept-alive tab", async () => {
    await mount({ hidden: true });
    expect(document.querySelector("aside")).toBeNull();
  });

  it("renders nothing while the url names a global panel", async () => {
    await mount({ url: "/?side=ask:dali" });
    expect(document.querySelector("aside")).toBeNull();
  });

  it("closes on Escape and puts focus back where it was", async () => {
    await mount({ panel: { returnFocus: () => document.querySelector<HTMLElement>("[data-row]") } });
    press("Escape");
    await act(async () => {});
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(document.querySelector("[data-row]"));
  });

  it("puts focus on the heading when it opens", async () => {
    await mount();
    expect(document.activeElement?.getAttribute("role")).toBe("heading");
  });

  it("steps through the order the page gave", async () => {
    await mount();
    await click(document.querySelector("[aria-label='Next']"));
    expect(step.next).toHaveBeenCalledTimes(1);
  });

  it("shows Not in this list when the page says so", async () => {
    await mount({ panel: { nav: { position: "Not in this list" } } });
    expect(document.querySelector("aside")!.textContent).toContain("Not in this list");
  });

  it("closes without asking when nothing changed", async () => {
    await mount();
    await click(closeButton());
    expect(document.body.textContent).not.toContain("Discard changes?");
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  describe("with unsaved changes", () => {
    it("asks before closing, and Keep editing leaves the panel open", async () => {
      dirty = true;
      await mount();
      await click(closeButton());
      expect(document.body.textContent).toContain("Discard changes?");
      expect(document.body.textContent).toContain("Your changes haven't been saved.");
      await click(buttonText("Keep editing"));
      expect(onClose).not.toHaveBeenCalled();
      expect(document.querySelector("aside")).not.toBeNull();
    });

    it("closes after Discard", async () => {
      dirty = true;
      await mount();
      await click(closeButton());
      await click(buttonText("Discard"));
      expect(onClose).toHaveBeenCalledTimes(1);
    });

    it("asks before Escape closes", async () => {
      dirty = true;
      await mount();
      press("Escape");
      await act(async () => {});
      expect(document.body.textContent).toContain("Discard changes?");
      expect(onClose).not.toHaveBeenCalled();
    });

    it("asks before stepping", async () => {
      dirty = true;
      await mount();
      await click(document.querySelector("[aria-label='Next']"));
      expect(step.next).not.toHaveBeenCalled();
      await click(buttonText("Discard"));
      expect(step.next).toHaveBeenCalledTimes(1);
    });

    it("blocks router navigation until the change is discarded", async () => {
      dirty = true;
      await mount();
      await click(document.querySelector("[data-leave]"));
      expect(router.state.location.pathname).toBe("/");
      expect(document.body.textContent).toContain("Discard changes?");
      await click(buttonText("Keep editing"));
      expect(router.state.location.pathname).toBe("/");
      await click(document.querySelector("[data-leave]"));
      await click(buttonText("Discard"));
      expect(router.state.location.pathname).toBe("/other");
    });

    it("blocks a url change that opens another record", async () => {
      dirty = true;
      await mount();
      await act(async () => {
        void router.navigate("/?side=task:t2", { replace: true });
      });
      await act(async () => {});
      expect(router.state.location.search).toBe("?side=task:t1");
      expect(document.body.textContent).toContain("Discard changes?");
    });

    it("warns before the tab closes", async () => {
      dirty = true;
      await mount();
      const event = new Event("beforeunload", { cancelable: true });
      window.dispatchEvent(event);
      expect(event.defaultPrevented).toBe(true);
    });
  });

  it("lets navigation and unload through when clean", async () => {
    await mount();
    const event = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(false);
    await click(document.querySelector("[data-leave]"));
    expect(router.state.location.pathname).toBe("/other");
  });

  it("lets a page without isDirty navigate without any guard", async () => {
    await mount({ panel: { isDirty: undefined } });
    await click(document.querySelector("[data-leave]"));
    expect(router.state.location.pathname).toBe("/other");
  });
});

describe("SidePanelHost first paint", () => {
  function html(url: string, child: ReactNode = null) {
    return renderToString(
      <StaticRouter location={url}>
        <ToastProvider>
          <SidePanelHost>{child}</SidePanelHost>
        </ToastProvider>
      </StaticRouter>,
    );
  }

  it("renders an empty frame at record width when the url names a record", () => {
    const out = html("/p?side=task:t1");
    expect(out).toContain('data-side-panel="task"');
    expect(out).toContain("lg:w-[var(--side-panel-w)]");
    expect(out).toContain("lg:mr-[var(--side-panel-w,480px)]");
  });

  it("renders no frame when the url names none", () => {
    expect(html("/p")).not.toContain("data-side-panel=");
  });
});

describe("SidePanelContent closing transition", () => {
  const closeButton = () => document.querySelector<HTMLButtonElement>("[aria-label='Close panel']")!;

  afterEach(() => {
    delete (HTMLElement.prototype as { animate?: unknown }).animate;
    vi.unstubAllGlobals();
    onClose.mockClear();
  });

  function stubAnimation() {
    let finish!: () => void;
    const finished = new Promise<void>((r) => (finish = r));
    const animate = vi.fn(() => ({ finished, playState: "running", cancel: vi.fn() }));
    (HTMLElement.prototype as { animate?: unknown }).animate = animate;
    return { animate, finish };
  }

  it("slides out before closing, and only once", async () => {
    const { animate, finish } = stubAnimation();
    await mount();
    expect(document.documentElement.dataset.sidePanelOpen).toBe("lg");
    await act(async () => closeButton().click());
    expect(document.documentElement.dataset.sidePanelOpen).toBeUndefined();
    await act(async () => closeButton().click());
    expect(animate).toHaveBeenCalledTimes(1);
    expect(onClose).not.toHaveBeenCalled();
    await act(async () => finish());
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("closes at once when reduced motion is on", async () => {
    const { animate } = stubAnimation();
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    await mount();
    await act(async () => closeButton().click());
    expect(animate).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
