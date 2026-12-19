// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { act, createElement, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createRoutesStub } from "react-router";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { MembersTable, type MemberRow } from "~/members/components/MembersTable";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const member = (n: number): MemberRow => ({
  id: `m${n}`,
  firstName: `Ada${n}`,
  lastName: "Tester",
  email: `ada${n}@example.edu`,
  pronouns: null,
  classYear: 2020,
  gradProgram: null,
  photoUrl: null,
  isStaff: false,
  coreTitles: [],
  domainRoles: [],
  createdAt: "2020-01-01T00:00:00Z",
  onboardedAt: null,
  birthday: null,
  cells: {},
});
const many = (count: number) => Array.from({ length: count }, (_, i) => member(i));

let container: HTMLDivElement;
let root: Root;

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

async function mount(Component: () => ReturnType<typeof createElement>) {
  const Stub = createRoutesStub([{ path: "/", Component }]);
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => {
    root.render(createElement(Stub, { initialEntries: ["/"] }));
  });
}

const table = (props: { rows: MemberRow[]; status?: "active" | "alumni"; resetKey: string }) => () =>
  createElement(MembersTable, { status: "active", ...props });

function FilterHarness() {
  const [query, setQuery] = useState("");
  const rows = query ? many(80) : many(120);
  return createElement(
    "div",
    null,
    createElement("button", { id: "narrow", onClick: () => setQuery("ada") }, "narrow"),
    createElement(MembersTable, { rows, status: "active", resetKey: query }),
  );
}

const bodyRows = () => container.querySelectorAll("tbody tr");
const loadMore = () =>
  [...container.querySelectorAll("button")].find((b) => b.textContent === "Load more") as HTMLButtonElement | undefined;

describe("MembersTable", () => {
  it("renders every row and no pager when everything fits", async () => {
    await mount(table({ rows: many(10), resetKey: "a" }));
    expect(bodyRows()).toHaveLength(10);
    expect(loadMore()).toBeUndefined();
  });

  it("slices to 50 and Load more reveals the next slice on the active tab", async () => {
    await mount(table({ rows: many(120), resetKey: "a" }));
    expect(bodyRows()).toHaveLength(50);
    expect(container.textContent).toContain("Showing 50 of 120");
    await act(async () => loadMore()!.click());
    expect(bodyRows()).toHaveLength(100);
    await act(async () => loadMore()!.click());
    expect(bodyRows()).toHaveLength(120);
    expect(loadMore()).toBeUndefined();
  });

  it("slices the alumni view the same way and shows the class column", async () => {
    await mount(table({ rows: many(60), status: "alumni", resetKey: "alumni" }));
    expect(bodyRows()).toHaveLength(50);
    expect(container.textContent).toContain("Class of 2020");
  });

  it("returns to the first slice when the filter changes", async () => {
    await mount(FilterHarness);
    await act(async () => loadMore()!.click());
    expect(bodyRows()).toHaveLength(100);
    await act(async () => (container.querySelector("#narrow") as HTMLButtonElement).click());
    expect(bodyRows()).toHaveLength(50);
    expect(container.textContent).toContain("Showing 50 of 80");
  });

  it("links each member's name to their profile and keeps the actions menu from navigating", async () => {
    const Stub = createRoutesStub([
      { path: "/", Component: table({ rows: many(2), resetKey: "a" }) },
      { path: "/members/:id", Component: () => createElement("p", { id: "profile" }, "profile") },
    ]);
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => {
      root.render(createElement(Stub, { initialEntries: ["/"] }));
    });
    const links = [...container.querySelectorAll("tbody a")];
    expect(links.map((a) => [a.textContent, a.getAttribute("href")])).toEqual([
      ["Ada0 Tester", "/members/m0"],
      ["Ada1 Tester", "/members/m1"],
    ]);
    await act(async () =>
      container.querySelector<HTMLButtonElement>('button[aria-label="Actions for Ada0 Tester"]')!.click(),
    );
    expect(container.querySelector("#profile")).toBeNull();
    await act(async () => (links[1] as HTMLAnchorElement).click());
    expect(container.querySelector("#profile")).not.toBeNull();
  });
});

describe("MembersTable selection", () => {
  it("renders no checkboxes without a selection prop", async () => {
    await mount(table({ rows: many(2), resetKey: "k" }));
    expect(container.querySelectorAll('input[type="checkbox"]')).toHaveLength(0);
  });

  it("reports toggles and select-all, and shows selected state", async () => {
    const calls: string[] = [];
    const selection = {
      ids: new Set(["m0"]),
      onToggle: (id: string, shift: boolean) => calls.push(`toggle:${id}:${shift}`),
      onToggleAll: (c: boolean) => calls.push(`all:${c}`),
    };
    await mount(() => createElement(MembersTable, { rows: many(2), status: "active", resetKey: "k", selection }));
    const boxes = container.querySelectorAll<HTMLInputElement>('input[type="checkbox"]');
    expect(boxes).toHaveLength(3);
    expect(boxes[0].checked).toBe(false);
    expect(boxes[1].checked).toBe(true);
    await act(async () => {
      boxes[2].click();
      boxes[0].click();
    });
    expect(calls).toEqual(["toggle:m1:false", "all:true"]);
  });

  const sel = (ids: string[]) => ({ ids: new Set(ids), onToggle: () => undefined, onToggleAll: () => undefined });
  const mountSel = (ids: string[]) =>
    mount(() => createElement(MembersTable, { rows: many(3), status: "active", resetKey: "k", selection: sel(ids) }));
  const wrapOf = (name: string) =>
    container.querySelector(`input[aria-label="${name}"]`)!.closest("span.flex") as HTMLElement;

  it("labels the boxes, squares them, and hides them until hover when nothing is selected", async () => {
    await mountSel([]);
    expect(container.querySelector('input[aria-label="Select all"]')).not.toBeNull();
    expect(container.querySelector('input[aria-label="Select Ada0 Tester"]')).not.toBeNull();
    expect(container.querySelectorAll(".dali-check.rounded-\\[4px\\]")).toHaveLength(4);
    expect(wrapOf("Select Ada0 Tester").className).toContain("opacity-0");
    expect(wrapOf("Select Ada0 Tester").className).toContain("group-hover/row:opacity-100");
    expect(wrapOf("Select all").className).toContain("group-hover/head:opacity-100");
  });

  it("puts the boxes in the left margin and leaves the first column flush left", async () => {
    await mountSel([]);
    for (const name of ["Select all", "Select Ada0 Tester"]) {
      const cls = wrapOf(name).className;
      expect(cls).toContain("absolute");
      expect(cls).toContain("end-full");
    }
    expect(container.querySelectorAll("colgroup col")).toHaveLength(3);
    const cells = [container.querySelector("thead th"), container.querySelector("tbody td")] as HTMLElement[];
    for (const c of cells) {
      expect(c.className).toContain("pl-0");
      expect(c.className).not.toMatch(/\bpx-3\b/);
    }
  });

  it("keeps every box visible once something is selected", async () => {
    await mountSel(["m1"]);
    expect(wrapOf("Select Ada0 Tester").className).not.toContain("opacity-0");
    expect(wrapOf("Select all").className).not.toContain("opacity-0");
  });

  it("marks select-all as partial only for a partial selection", async () => {
    await mountSel(["m1"]);
    const all = container.querySelector<HTMLInputElement>('input[aria-label="Select all"]')!;
    expect(all.getAttribute("aria-checked")).toBe("mixed");
    expect(all.indeterminate).toBe(true);
    act(() => root.unmount());
    container.remove();
    await mountSel(["m0", "m1", "m2"]);
    const all2 = container.querySelector<HTMLInputElement>('input[aria-label="Select all"]')!;
    expect(all2.getAttribute("aria-checked")).toBeNull();
    expect(all2.checked).toBe(true);
  });

  it("does not navigate when a row checkbox is clicked", async () => {
    const Stub = createRoutesStub([
      { path: "/", Component: () => createElement(MembersTable, { rows: many(1), status: "active", resetKey: "k", selection: sel([]) }) },
      { path: "/members/:id", Component: () => createElement("p", { id: "profile" }, "profile") },
    ]);
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => {
      root.render(createElement(Stub, { initialEntries: ["/"] }));
    });
    await act(async () => container.querySelector<HTMLInputElement>('input[aria-label="Select Ada0 Tester"]')!.click());
    expect(container.querySelector("#profile")).toBeNull();
  });

  it("puts the gutter checkboxes on the logical start side so RTL keeps them in the margin", async () => {
    await mountSel(["m1"]);
    const wraps = container.querySelectorAll('[data-testid="select-all-wrap"], [data-row-control]:not(td)');
    expect(wraps.length).toBeGreaterThan(0);
    for (const w of wraps) {
      expect(w.className).toContain("end-full");
      expect(w.className).not.toContain("right-full");
    }
  });

  it("hides select-all when there are no rows", async () => {
    await mount(() => createElement(MembersTable, { rows: [], status: "active", resetKey: "k", selection: sel([]) }));
    expect(container.querySelector('input[aria-label="Select all"]')).toBeNull();
  });

  it("survives a null last name, a one-letter name and no email, and exposes the full name as a title", async () => {
    const rows: MemberRow[] = [
      { ...member(1), firstName: "Cher", lastName: null as unknown as string, email: null },
      { ...member(2), firstName: "J", lastName: "O" },
      { ...member(3), firstName: "\u{1F338}Mika", lastName: "Tanaka" },
    ];
    await mount(() => createElement(MembersTable, { rows, status: "active", resetKey: "k", selection: sel([]) }));
    expect(container.querySelectorAll("tbody tr")).toHaveLength(3);
    expect(container.querySelector('a[title="J O"]')).not.toBeNull();
  });
});

describe("role tag", () => {
  const css = readFileSync(join(process.cwd(), "app/app.css"), "utf8");
  const LIGHT = css.indexOf("html.light .os-shell,\n.light {");
  const tok = (name: string, light: boolean) => {
    const m = css.slice(light ? LIGHT : 0).match(new RegExp(`--color-${name}:\\s*(#[0-9a-fA-F]{6})`));
    return [1, 3, 5].map((i) => parseInt(m![1].slice(i, i + 2), 16));
  };
  const lum = (c: number[]) => {
    const [r, g, b] = c.map((v) => ((v / 255) <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };

  it("has no outline and a quiet fill with >= 4.5:1 text in both themes", async () => {
    const row = { ...member(0), domainRoles: [{ domainName: "Design", level: "Lead" }] };
    await mount(() => createElement(MembersTable, { rows: [row], status: "active", resetKey: "k" }));
    const tag = container.querySelector('tbody span[title^="Domain Lead"]') as HTMLElement;
    const cls = tag.className.split(/\s+/);
    expect(cls.some((c) => c.startsWith("border"))).toBe(false);
    const fill = cls.find((c) => /^bg-muted\/\d+$/.test(c));
    expect(fill).toBeDefined();
    const a = Number(fill!.split("/")[1]) / 100;
    for (const light of [true, false]) {
      const bg = tok("os-bg", light);
      const container_ = tok("os-container", light);
      const blended = container_.map((v, i) => v * a + bg[i] * (1 - a));
      const fg = tok("os-grey", light);
      const [hi, lo] = [lum(fg), lum(blended)].sort((x, y) => y - x);
      expect((hi + 0.05) / (lo + 0.05)).toBeGreaterThanOrEqual(4.5);
    }
  });
});
