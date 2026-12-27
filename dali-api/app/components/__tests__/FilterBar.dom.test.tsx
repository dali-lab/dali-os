// @vitest-environment jsdom
import { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Modal } from "../Modal";
import { FilterBar, choiceFilter, dateRangeFilter, filterCountText, listFilter } from "../FilterBar";

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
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
  [...document.querySelectorAll("[role=option]"), ...document.querySelectorAll("button")].find(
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

describe("the Filter panel from the keyboard", () => {
  const press = async (key: string) => {
    act(() => void document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true })));
    await settle();
  };
  const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 0))));
  const focused = () => document.activeElement?.textContent;
  const open = async () => {
    act(() => button("Filter")!.focus());
    click("Filter");
    await settle();
  };

  it("moves through the columns, into one, back to its row, and out to the button", async () => {
    mount();
    await open();
    expect(focused()).toBe("Status");
    await press("ArrowDown");
    expect(focused()).toBe("Domain");
    await press("End");
    expect(focused()).toBe("Term");
    await press("ArrowDown");
    expect(focused()).toBe("Status");
    await press("ArrowUp");
    await press("ArrowUp");
    click("Domain");
    await settle();
    expect(document.activeElement?.getAttribute("role")).toBe("combobox");
    click("Filters /");
    await settle();
    expect(focused()).toBe("Domain");
    await press("Escape");
    expect(document.querySelector("[data-column]")).toBeNull();
    expect(focused()).toBe("Filter");
  });

  it("closes on a press outside inside a dialog, and Escape leaves the dialog open", async () => {
    const onClose = vi.fn();
    act(() =>
      root.render(
        <Modal open onClose={onClose} labelledBy="t">
          <h2 id="t">Trash</h2>
          <Page initial={{}} />
        </Modal>,
      ),
    );
    await settle();
    await open();
    await press("Escape");
    expect(document.querySelector("[data-column]")).toBeNull();
    expect(onClose).not.toHaveBeenCalled();
    await open();
    act(() => void document.querySelector("#t")!.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true })));
    await settle();
    expect(document.querySelector("[data-column]")).toBeNull();
  });
});

describe("a term", () => {
  it("can be removed to see everything, and isn't counted as a filter", () => {
    mount({ term: "26F", status: "open" });
    expect(button("Remove Term filter")).toBeTruthy();
    expect(button("Remove Status filter")).toBeTruthy();
    expect(button("Filter1")).toBeTruthy();
  });
});

describe("a required column", () => {
  it("has no x, since the page always has one", () => {
    const column = choiceFilter({
      key: "term",
      label: "Term",
      scope: true,
      required: true,
      value: "26F",
      options: [{ value: "26F", label: "26F" }],
      onChange: () => {},
    });
    act(() => root.render(<FilterBar columns={[column]} />));
    expect(button("Term: 26F. Edit")).toBeTruthy();
    expect(button("Remove Term filter")).toBeUndefined();
  });
});

describe("dateRangeFilter", () => {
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

it.each([
  ["2026-12-01T10:00:00Z", "From Dec 1"],
  ["2026-13-01", "From 2026-13-01"],
  ["lastweek", "From lastweek"],
])("a from date of %s in the URL doesn't break the page", (from, summary) => {
  expect(dateRangeFilter({ key: "when", label: "When", from, to: "", onChange: () => {} }).summary).toBe(summary);
});
