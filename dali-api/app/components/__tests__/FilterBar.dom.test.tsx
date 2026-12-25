// @vitest-environment jsdom
import { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FilterBar, choiceFilter, dateRangeFilter, filterCountText, listFilter } from "../FilterBar";

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

type State = { q: string; status: "open" | "closed" | null; domains: string[]; term: string | null };
let state: State;
function Page({ initial }: { initial: Partial<State> }) {
  const [s, set] = useState<State>({ q: "", status: null, domains: [], term: null, ...initial });
  state = s;
  return (
    <FilterBar
      search={{ value: s.q, onChange: (q) => set((p) => ({ ...p, q })), placeholder: "Search tasks" }}
      columns={[
        choiceFilter({
          key: "status",
          label: "Status",
          value: s.status,
          options: [
            { value: "open", label: "Open", count: 3 },
            { value: "closed", label: "Closed" },
          ],
          onChange: (status) => set((p) => ({ ...p, status })),
        }),
        listFilter({
          key: "domain",
          label: "Domain",
          values: s.domains,
          options: ["Design", "Dev", "PM"].map((v) => ({ value: v, label: v })),
          onChange: (domains) => set((p) => ({ ...p, domains })),
        }),
        choiceFilter({
          key: "term",
          label: "Term",
          scope: true,
          value: s.term,
          options: [{ value: "26F", label: "26F" }],
          onChange: (term) => set((p) => ({ ...p, term })),
        }),
      ]}
      count={filterCountText(4, 18, ["task", "tasks"])}
      end={<button type="button">New task</button>}
    />
  );
}
const mount = (initial: Partial<State> = {}) => act(() => root.render(<Page initial={initial} />));
const button = (name: string) =>
  [...document.querySelectorAll("button, [role=option], [role=menuitem]")].find(
    (b) => b.getAttribute("aria-label") === name || b.textContent === name,
  ) as HTMLElement | undefined;
const click = (name: string) => act(() => button(name)!.click());

describe("FilterBar", () => {
  it("picks a value from the menu and shows it as a chip", () => {
    mount();
    click("Filter");
    click("Status");
    click("Open3");
    expect(state.status).toBe("open");
    expect(button("Status: Open. Edit")).toBeTruthy();
  });

  it("a choice filter holds one value, and picking it again clears it", () => {
    mount({ status: "open" });
    click("Filter1");
    click("Status1");
    click("Closed");
    expect(state.status).toBe("closed");
    click("Closed");
    expect(state.status).toBeNull();
  });

  it("the x on a chip removes that filter only", () => {
    mount({ status: "open", domains: ["Dev", "PM"] });
    click("Remove Domain filter");
    expect(state).toMatchObject({ status: "open", domains: [] });
  });

  it("Clear removes the filters and the search, and leaves the term", () => {
    mount({ q: "ada", status: "open", domains: ["Dev"], term: "26F" });
    click("Clear");
    expect(state).toEqual({ q: "", status: null, domains: [], term: "26F" });
    expect(button("Clear")).toBeUndefined();
  });

  it("offers Clear for a search alone, and not for a term alone", () => {
    mount({ q: "ada" });
    expect(button("Clear")).toBeTruthy();
    act(() => root.unmount());
    root = createRoot(host);
    mount({ term: "26F" });
    expect(button("Clear")).toBeUndefined();
  });

  it("puts the count and the page's action after the filters", () => {
    mount({ status: "open" });
    expect(host.textContent).toMatch(/4 of 18 tasksNew task$/);
  });

  it("abbreviates a long set but names all of it for screen readers", () => {
    mount({ domains: ["Design", "Dev", "PM"] });
    expect(button("Domain: Design, Dev, PM. Edit")?.textContent).toBe("Design +2");
  });
});

describe("dateRangeFilter", () => {
  beforeEach(() => vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} }));
  afterEach(() => vi.unstubAllGlobals());

  it("reports only the day that was picked, so it can't undo one still loading", () => {
    const onChange = vi.fn();
    const column = dateRangeFilter({ key: "date", label: "Date", from: "", to: "2026-01-09", onChange });
    act(() => root.render(<>{column.renderPicker({ autoFocus: false })}</>));
    click("Date from");
    act(() => [...document.querySelectorAll("button")].find((b) => b.textContent === "15")!.click());
    expect(onChange).toHaveBeenCalledExactlyOnceWith({ from: expect.stringMatching(/^\d{4}-\d{2}-15$/) });
  });

  it("clears both days", () => {
    const onChange = vi.fn();
    dateRangeFilter({ key: "date", label: "Date", from: "2026-01-05", to: "", onChange }).onClear();
    expect(onChange).toHaveBeenCalledWith({ from: "", to: "" });
  });
});

describe("filterCountText", () => {
  it.each([
    [18, 18, "18 tasks"],
    [4, 18, "4 of 18 tasks"],
    [1, 1, "1 task"],
    [0, 1, "0 of 1 task"],
  ])("%i of %i reads %s", (shown, total, text) => {
    expect(filterCountText(shown, total, ["task", "tasks"])).toBe(text);
  });
});
