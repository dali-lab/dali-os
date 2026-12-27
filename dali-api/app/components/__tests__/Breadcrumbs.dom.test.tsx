// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createRoutesStub } from "react-router";
import { PageBarTrail, resolveHandleTrail, usePageTrail } from "~/components/Breadcrumbs";

function RouteTrail() {
  const trail = usePageTrail();
  return trail && trail.crumbs.length > 1 ? createElement(PageBarTrail, { crumbs: trail.crumbs }) : null;
}

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

async function mount(path: string, handle: Record<string, unknown>, data: unknown = { ok: true }) {
  const Stub = createRoutesStub([
    { path, handle, loader: () => data, Component: RouteTrail },
  ]);
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => {
    root.render(createElement(Stub, { initialEntries: [path] }));
  });
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });
}
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const crumbs = () =>
  Array.from(container.querySelectorAll("nav[aria-label='Breadcrumb'] a, nav[aria-label='Breadcrumb'] span.font-semibold")).map(
    (el) => [el.textContent, el.getAttribute("href")],
  );

describe("Page trail with hideBreadcrumbs", () => {
  it("shows nothing from the path", async () => {
    await mount("/documents/abc", { hideBreadcrumbs: true });
    expect(container.querySelector("nav")).toBeNull();
  });

  it("still shows a trail the route builds from its own data", async () => {
    await mount("/documents/abc", {
      hideBreadcrumbs: true,
      breadcrumbTrail: (d: { title: string }) => [
        { label: "Projects", to: "/drive?scope=projects" },
        { label: "Weekly sync", to: "/documents/nb1" },
        { label: d.title },
      ],
    }, { title: "Oct 14, 2026" });
    expect(crumbs()).toEqual([
      ["Projects", "/drive?scope=projects"],
      ["Weekly sync", "/documents/nb1"],
      ["Oct 14, 2026", null],
    ]);
  });

  it("stays hidden when the route's trail comes back empty", async () => {
    await mount("/documents/abc", { hideBreadcrumbs: true, breadcrumbTrail: () => null });
    expect(container.querySelector("nav")).toBeNull();
  });
});

const longTrail = (d: { title: string }) => [
  { label: "Drive", to: "/drive" },
  { label: "Lab", to: "/drive?scope=lab" },
  { label: "Projects", to: "/drive?scope=lab&folder=f1" },
  { label: "Fall", to: "/drive?scope=lab&folder=f2" },
  { label: "Notes", to: "/drive?scope=lab&folder=f3" },
  { label: d.title },
];

async function openOverflow() {
  const button = container.querySelector<HTMLButtonElement>("button[aria-label='Show hidden path segments']")!;
  await act(async () => {
    button.click();
  });
  return Array.from(document.querySelectorAll("[role='menuitem']")).map((el) => [el.textContent, el.getAttribute("href")]);
}

describe("Page trail overflow", () => {
  it("keeps the first and last two crumbs and folds the rest behind a menu", async () => {
    await mount("/documents/abc", { breadcrumbTrail: longTrail }, { title: "Kickoff" });
    expect(crumbs()).toEqual([
      ["Drive", "/drive"],
      ["Notes", "/drive?scope=lab&folder=f3"],
      ["Kickoff", null],
    ]);
    expect(await openOverflow()).toEqual([
      ["Lab", "/drive?scope=lab"],
      ["Projects", "/drive?scope=lab&folder=f1"],
      ["Fall", "/drive?scope=lab&folder=f2"],
    ]);
  });

  it("shows a four-crumb trail whole", async () => {
    await mount("/documents/abc", {
      breadcrumbTrail: () => [
        { label: "Drive", to: "/drive" },
        { label: "Lab", to: "/drive?scope=lab" },
        { label: "Notes", to: "/drive?scope=lab&folder=f3" },
        { label: "Kickoff" },
      ],
    });
    expect(crumbs().map(([label]) => label)).toEqual(["Drive", "Lab", "Notes", "Kickoff"]);
    expect(container.querySelector("button[aria-label='Show hidden path segments']")).toBeNull();
  });

  it("lists a hidden crumb with no page as a disabled entry", async () => {
    await mount("/documents/abc", {
      breadcrumbTrail: () => [
        { label: "Education", to: "/education" },
        { label: "Course" },
        { label: "Assignments" },
        { label: "Week 1", to: "/education/x" },
        { label: "Essay" },
      ],
    });
    await openOverflow();
    const items = Array.from(document.querySelectorAll<HTMLButtonElement>("button[role='menuitem']"));
    expect(items.map((el) => [el.textContent, el.disabled])).toEqual([
      ["Course", true],
      ["Assignments", true],
    ]);
  });
});

describe("PageBarTrail overflow", () => {
  async function mountBar(trail: { label: string; to?: string }[]) {
    const Stub = createRoutesStub([
      { path: "/", Component: () => createElement(PageBarTrail, { crumbs: trail }) },
    ]);
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => {
      root.render(createElement(Stub, { initialEntries: ["/"] }));
    });
  }
  const barCrumbs = () =>
    Array.from(container.querySelectorAll("nav a, nav span.font-semibold")).map((el) => el.textContent);

  it("folds the middle of a long trail", async () => {
    await mountBar(longTrail({ title: "Kickoff" }));
    expect(barCrumbs()).toEqual(["Drive", "Notes", "Kickoff"]);
    expect((await openOverflow()).map(([label]) => label)).toEqual(["Lab", "Projects", "Fall"]);
  });

  it("shows a short trail whole", async () => {
    await mountBar([{ label: "Notebook", to: "/n" }, { label: "Tab" }]);
    expect(barCrumbs()).toEqual(["Notebook", "Tab"]);
  });
});

describe("PageBarTrail crumb glyphs", () => {
  async function mountBar(trail: { label: string; to?: string; emoji?: string | null; icon?: React.ReactNode }[]) {
    const Stub = createRoutesStub([
      { path: "/", Component: () => createElement(PageBarTrail, { crumbs: trail }) },
    ]);
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => {
      root.render(createElement(Stub, { initialEntries: ["/"] }));
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
  }
  const icon = (id: string) => createElement("svg", { "data-testid": id });
  const glyphs = () =>
    Array.from(container.querySelectorAll("nav > span")).map(
      (el) => el.querySelector("span[aria-hidden]:not(.text-os-container-hi)")?.textContent ?? el.querySelector("svg")?.getAttribute("data-testid"),
    );

  it("renders the emoji on a linked crumb in place of its icon", async () => {
    await mountBar([
      { label: "Atlas", to: "/p", emoji: "🚀", icon: icon("folder") },
      { label: "Notes", emoji: "📝", icon: icon("file") },
    ]);
    expect(glyphs()).toEqual(["🚀", "📝"]);
    expect(container.querySelector("svg")).toBeNull();
  });

  it("falls back to the icon when no emoji is set", async () => {
    await mountBar([
      { label: "Atlas", to: "/p", emoji: null, icon: icon("folder") },
      { label: "Notes", icon: icon("file") },
    ]);
    expect(glyphs()).toEqual(["folder", "file"]);
  });
});

describe("resolveHandleTrail", () => {
  const match = (handle: unknown, data: unknown = {}) => ({ pathname: "/x", handle, data });

  it("returns null when no route declares a trail", () => {
    expect(resolveHandleTrail([match({}), match(undefined)])).toBeNull();
  });

  it("uses the deepest declared trail and never links the leaf", () => {
    const trail = resolveHandleTrail([
      match({ breadcrumbTrail: () => [{ label: "Outer" }] }),
      match({ breadcrumbTrail: () => [{ label: "Home", to: "/partner" }, { label: "Docs", to: "/partner/docs" }] }),
    ]);
    expect(trail).toEqual([{ label: "Home", to: "/partner" }, { label: "Docs", to: undefined }]);
  });

  it("ignores a trail whose route has no loader data or returns nothing", () => {
    expect(resolveHandleTrail([match({ breadcrumbTrail: () => [{ label: "A" }] }, null)])).toBeNull();
    expect(resolveHandleTrail([match({ breadcrumbTrail: () => [] })])).toBeNull();
  });
});
