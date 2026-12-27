// @vitest-environment jsdom
import { act } from "react";
import { createRoutesStub, Link, Outlet, ScrollRestoration, useNavigate, type NavigateOptions } from "react-router";
import { File } from "lucide-react";
import { beforeEach, expect, it, vi } from "vitest";
import { renderDom } from "~/test-utils/render";
import { Tabs } from "~/components/ui/Tabs";
import { DocsOutline } from "~/components/docs/DocsOutline";
import { usePageScrollMemory } from "../usePageScrollMemory";

const scrollTo = vi.fn();
const intoView = vi.fn();
let panelOpen = false;
let navigate: ReturnType<typeof useNavigate>;

function Shell() {
  usePageScrollMemory();
  navigate = useNavigate();
  return (
    <>
      <div data-side-panel-page style={panelOpen ? { overflowY: "auto" } : undefined}>
        <Outlet />
      </div>
      <ScrollRestoration />
    </>
  );
}

const Stub = createRoutesStub([
  {
    path: "/",
    Component: Shell,
    children: [
      {
        path: "a",
        Component: () => (
          <>
            <Tabs
              label="Page"
              items={[
                { icon: File, label: "One", href: "/a", active: true },
                { icon: File, label: "Two", href: "/a?tab=two", active: false },
              ]}
            />
            <Link to="/b">Other page</Link>
            <Link to="/b#target">To a section</Link>
            <Link to="/b#nothing">To no section</Link>
            <DocsOutline items={[{ id: "here", text: "Here" }]} />
            <h2 id="here">Here</h2>
          </>
        ),
      },
      { path: "b", Component: () => <h2 id="target">Target</h2> },
    ],
  },
]);

const frame = () => act(async () => void (await new Promise((r) => setTimeout(r, 40))));
const follow = async (label: string) => {
  act(() => [...document.querySelectorAll("a")].find((a) => a.textContent === label)!.click());
  await frame();
};
const scrollPage = (y: number) => {
  Object.assign(window, { scrollY: y });
  act(() => void document.dispatchEvent(new Event("scroll")));
};
const go = async (to: string | number, options?: NavigateOptions) => {
  await act(async () => void (typeof to === "number" ? navigate(to) : navigate(to, options)));
  await frame();
};
const start = async (at = "/a") => {
  renderDom(<Stub initialEntries={[at]} />);
  await frame();
  scrollTo.mockClear();
  intoView.mockClear();
};

beforeEach(() => {
  panelOpen = false;
  sessionStorage.clear();
  scrollTo.mockClear();
  Object.assign(window, { scrollY: 0 });
  window.scrollTo = scrollTo.mockImplementation((_x: number, y: number) => void Object.assign(window, { scrollY: y })) as never;
  Element.prototype.scrollIntoView = intoView;
});

it("a page tab leaves the scroll alone", async () => {
  await start();
  scrollPage(400);
  await follow("Two");
  expect(scrollTo).not.toHaveBeenCalled();
  expect(window.scrollY).toBe(400);
});

it("a page tab leaves the page beside a side panel alone", async () => {
  panelOpen = true;
  await start();
  const page = document.querySelector("[data-side-panel-page]")!;
  page.scrollTop = 400;
  await follow("Two");
  expect(page.scrollTop).toBe(400);
});

it("another page starts at the top, and Back returns to where you were", async () => {
  await start();
  scrollPage(500);
  await follow("Other page");
  expect(window.scrollY).toBe(0);
  await go(-1);
  expect(window.scrollY).toBe(500);
});

it.each([
  ["a filter that replaced the address", () => go("/a?q=x", { replace: true, preventScrollReset: true })],
  ["a page tab", () => follow("Two")],
])("Back finds its place after %s with no scrolling since", async (_what, change) => {
  await start();
  scrollPage(400);
  await change();
  await go("/b");
  await go(-1);
  expect(window.scrollY).toBe(400);
});

it("a link to a section lands on it, and one that names nothing at the top", async () => {
  await start();
  scrollPage(500);
  await follow("To a section");
  expect(intoView).toHaveBeenCalled();
  expect(scrollTo).not.toHaveBeenCalledWith(0, 0);
  await go(-1);
  expect(window.scrollY).toBe(500);
  await follow("To no section");
  expect(window.scrollY).toBe(0);
});

it("an address with a section opens on it, once the page bar has its height", async () => {
  intoView.mockClear();
  renderDom(<Stub initialEntries={["/b#target"]} />);
  const early = intoView.mock.calls.length;
  await frame();
  expect(intoView.mock.calls.length).toBeGreaterThan(early);
  expect(scrollTo).not.toHaveBeenCalledWith(0, 0);
});

it("On this page adds a history entry, so Back returns to where you were", async () => {
  await start("/a?tab=two");
  scrollPage(500);
  const link = [...document.querySelectorAll("nav[aria-label='On this page'] a")][0]!;
  expect(link.getAttribute("href")).toBe("/a?tab=two#here");
  act(() => (link as HTMLElement).click());
  await frame();
  expect(intoView).toHaveBeenCalled();
  scrollPage(900);
  await go(-1);
  expect(window.scrollY).toBe(500);
});
