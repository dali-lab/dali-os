// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, useState, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { Outlet, RouterProvider, createMemoryRouter } from "react-router";
import { useDesktopTabs, DesktopTabStrip } from "~/components/DesktopTabs";
import * as store from "~/lib/desktop-tabs-store";
import { TabKeepAlive, TabsShowingProvider } from "~/components/shell/TabKeepAlive";
import { PageBarSlotProvider } from "~/components/shell/page-bar-slot";
import { SidePanelSlotProvider } from "~/components/side-panel/slot";
import { LeaveGuard } from "~/components/leave-guard";
import { DialogProvider } from "~/components/ui/dialog";
import { SaveBar } from "~/components/ui/SaveBar";
import { useFormDirty } from "~/hooks/useFormDirty";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const wait = (ms: number) => act(async () => void (await new Promise((r) => setTimeout(r, ms))));

let container: HTMLDivElement;
let root: Root;
let router: ReturnType<typeof createMemoryRouter>;
const saves: string[] = [];

function FormPage() {
  const [saving, setSaving] = useState(false);
  const form = useFormDirty({ saving, error: null });
  return (
    <form
      data-page="/a"
      key={form.formKey}
      ref={form.formRef}
      onSubmit={(e) => {
        e.preventDefault();
        saves.push(String(new FormData(e.currentTarget).get("name")));
        setSaving(true);
        setTimeout(() => setSaving(false), 0);
      }}
    >
      <input id="name" name="name" aria-label="Name" defaultValue="Ada" />
      <SaveBar dirty={form.dirty} changed={form.changed} saving={saving} error={form.error} onDiscard={form.discard} />
    </form>
  );
}
function Shell() {
  const show = useDesktopTabs(true, false);
  return (
    <PageBarSlotProvider>
      <DesktopTabStrip /><TabsShowingProvider value={show}>
        <SidePanelSlotProvider>
          <TabKeepAlive>{(<Outlet />) as ReactNode}</TabKeepAlive>
        </SidePanelSlotProvider>
      </TabsShowingProvider>
    </PageBarSlotProvider>
  );
}
const hidden = (el: Element | null) => {
  for (let n = el as HTMLElement | null; n && n !== container; n = n.parentElement) {
    if (n.style?.display === "none") return true;
  }
  return false;
};
const visible = (p: string) => { const el = container.querySelector(`[data-page="${p}"]`); return !!el && !hidden(el); };
const dialog = () => document.querySelector('[role="dialog"]');
const btn = (name: string) => [...document.querySelectorAll("button")].find((b) => b.textContent === name)!;
const type = (v: string) =>
  act(() => {
    const el = container.querySelector<HTMLInputElement>("#name")!;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(el, v);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
const snap = () => {
  const s = store.getTabsSnapshot();
  return {
    active: s.tabs.find((t) => t.id === s.activeId)?.url,
    tabs: s.tabs.map((t) => t.url),
    router: router.state.location.pathname,
    aVisible: visible("/a"),
    bVisible: visible("/b"),
    dialog: dialog()?.textContent ?? null,
    bar: !!container.querySelector("[data-save-bar]"),
  };
};

beforeEach(async () => {
  window.localStorage.clear(); saves.length = 0; window.scrollTo = vi.fn() as never;
  (window as never as { __DALI_DESKTOP: unknown }).__DALI_DESKTOP = { version: "1.0.0" };
  router = createMemoryRouter([
    { path: "/", element: <DialogProvider><Shell /><LeaveGuard /></DialogProvider>, children: [
      { path: "a", element: <FormPage /> },
      { path: "c", element: <p data-page="/c">c</p> },
      { path: "b", element: <p data-page="/b">b</p> },
    ] },
  ], { initialEntries: ["/a"] });
  container = document.createElement("div"); document.body.appendChild(container); root = createRoot(container);
  await act(async () => root.render(<RouterProvider router={router} />));
  await wait(60);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  delete (window as { __DALI_DESKTOP?: unknown }).__DALI_DESKTOP;
});

const two = async () => {
  await act(async () => store.tabActions.open({ url: "/b", label: "B" }));
    await wait(60);
  const [a, b] = store.getTabsSnapshot().tabs;
  await act(async () => store.tabActions.activate(a!.id));
    await wait(60);
  type("Ada P"); await wait(10);
  return [a!, b!];
};
const val = () => container.querySelector<HTMLInputElement>("#name")!.value;
const mod = (k: string) => act(async () => void window.dispatchEvent(new KeyboardEvent("keydown", { key: k, ctrlKey: true, metaKey: true, shiftKey: true })));
describe("edits on a page in a desktop tab", () => {
  it("survive a switch to another tab and back", async () => {
    const [a, b] = await two();
    await act(async () => store.tabActions.activate(b.id));
    await wait(60);
    expect(snap()).toMatchObject({ active: "/b", router: "/b", dialog: null, bVisible: true });
    await act(async () => store.tabActions.activate(a.id));
    await wait(60);
    expect(snap()).toMatchObject({ active: "/a", router: "/a", dialog: null, aVisible: true, bar: true });
    expect(val()).toBe("Ada P");
    const e = new Event("beforeunload", { cancelable: true }); window.dispatchEvent(e); expect(e.defaultPrevented).toBe(true);
    await act(async () => btn("Discard").click());
    await wait(20);
    expect(val()).toBe("Ada"); expect(snap().bar).toBe(false);
  });
  it("save once after coming back", async () => {
    const [a, b] = await two();
    await act(async () => store.tabActions.activate(b.id));
    await wait(60);
    await act(async () => store.tabActions.activate(a.id));
    await wait(60);
    await act(async () => btn("Save changes").click());
    await wait(60);
    expect(saves).toEqual(["Ada P"]); expect(snap().bar).toBe(false);
  });
  it("are asked about before the tab closes", async () => {
    await two();
    await mod("K"); await wait(60);
    expect(snap().dialog).toContain("Discard changes?");
    expect(snap().tabs).toEqual(["/a", "/b"]);
    await act(async () => btn("Keep editing").click());
    await wait(60);
    expect(snap()).toMatchObject({ active: "/a", router: "/a", aVisible: true, bar: true, dialog: null });
    await mod("K"); await wait(60);
    await act(async () => [...document.querySelectorAll<HTMLElement>("[role=dialog] button")].find((b) => b.textContent === "Discard")!.click());
    await wait(60);
    expect(snap()).toMatchObject({ active: "/b", router: "/b", tabs: ["/b"], dialog: null });
  });
  it("stay when Back is called off, and the tab keeps its history", async () => {
    await act(async () => void router.navigate("/c"));
    await wait(60);
    await act(async () => void router.navigate("/a"));
    await wait(60);
    type("Ada P"); await wait(10);
    const before = store.getTabsSnapshot().tabs[0]!;
    await act(async () => store.tabActions.step("back"));
    await wait(60);
    expect(snap().dialog).toContain("Save your changes?");
    await act(async () => btn("Keep editing").click());
    await wait(60);
    const after = store.getTabsSnapshot().tabs[0]!;
    expect([after.url, after.backStack, after.forwardStack]).toEqual([before.url, before.backStack, before.forwardStack]);
    expect(snap()).toMatchObject({ router: "/a", aVisible: true, bar: true });
    await act(async () => store.tabActions.step("back"));
    await wait(60);
    await act(async () => btn("Save and leave").click());
    await wait(400);
    expect(saves).toEqual(["Ada P"]);
    expect(snap()).toMatchObject({ active: "/c", router: "/c", dialog: null });
    expect(store.getTabsSnapshot().tabs[0]).toMatchObject({ backStack: ["/a"], forwardStack: ["/a"] });
  });
  it("are asked about on an ordinary link", async () => {
    await two();
    await act(async () => void router.navigate("/c"));
    await wait(60);
    expect(snap().dialog).toContain("Save your changes?");
  });
  it("are asked about before the tab's X or Close other tabs drops the page", async () => {
    const [, b] = await two();
    const strip = container.querySelector<HTMLElement>("[aria-label^='Close']")!;
    await act(async () => strip.click());
    await wait(60);
    expect(snap().dialog).toContain("Discard changes?");
    await act(async () => btn("Keep editing").click());
    await wait(60);
    expect(snap()).toMatchObject({ tabs: ["/a", "/b"], active: "/a" });
    await act(async () => store.tabActions.close(b.id));
    expect(snap().tabs).toEqual(["/a"]);
  });
  it("are asked about before a background tab closes, and only while there are some", async () => {
    const [a, b] = await two();
    await act(async () => store.tabActions.activate(b.id));
    await wait(60);
    const x = () => container.querySelector<HTMLElement>(`[aria-label='Close ${store.getTabsSnapshot().tabs.find((t) => t.id === a.id)!.label}']`)!;
    await act(async () => x().click());
    await wait(60);
    expect(snap()).toMatchObject({ tabs: ["/a", "/b"], active: "/b" });
    expect(snap().dialog).toContain("Discard changes?");
    await act(async () => btn("Keep editing").click());
    await wait(60);
    await act(async () => store.tabActions.activate(a.id));
    await wait(60);
    expect(val()).toBe("Ada P");
    await act(async () => btn("Discard").click());
    await wait(20);
    await act(async () => store.tabActions.activate(b.id));
    await wait(60);
    await act(async () => x().click());
    await wait(60);
    expect(snap()).toMatchObject({ tabs: ["/b"], dialog: null });
  });
  it("in a background tab are asked about by Close other tabs", async () => {
    const [, b] = await two();
    await act(async () => store.tabActions.activate(b.id));
    await wait(60);
    const tab = [...container.querySelectorAll<HTMLElement>("nav[aria-label='Open tabs'] button[aria-current='page']")][0]!;
    await act(async () => void tab.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true })));
    await wait(60);
    await act(async () => [...document.querySelectorAll<HTMLElement>("[role=menuitem]")].find((el) => el.textContent === "Close other tabs")!.click());
    await wait(60);
    expect(snap().dialog).toContain("Discard changes?");
    expect(snap().tabs).toEqual(["/a", "/b"]);
  });
  it("aren't asked about in a tab whose form has gone", async () => {
    const [a, b] = await two();
    await act(async () => void router.navigate("/c"));
    await wait(60);
    await act(async () => btn("Leave without saving").click());
    await wait(60);
    expect(snap().active).toBe("/c");
    await act(async () => store.tabActions.activate(b.id));
    await wait(60);
    await act(async () => container.querySelector<HTMLElement>("[aria-label^='Close']")!.click());
    await wait(60);
    expect(snap().dialog).toBeNull();
    expect(store.getTabsSnapshot().tabs.some((t) => t.id === a.id)).toBe(false);
  });
  it("keep their tab when one more than the limit opens, and the next oldest goes", async () => {
    await two();
    for (let i = 2; i <= 21; i++) await act(async () => store.tabActions.open({ url: `/c?n=${i}`, label: `C${i}` }));
    await wait(60);
    const urls = snap().tabs;
    expect(urls).toHaveLength(20);
    expect(urls).toContain("/a");
    expect(urls).not.toContain("/b");
    expect(urls).not.toContain("/c?n=2");
  });
});
