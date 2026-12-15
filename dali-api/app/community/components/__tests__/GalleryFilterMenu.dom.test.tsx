// @vitest-environment jsdom
import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";

const navigate = vi.fn();
const load = vi.fn();
const close = vi.fn();
const fetcher = vi.hoisted(() => ({ data: undefined as unknown }));
vi.mock("react-router", () => ({
  useFetcher: () => ({ load, data: fetcher.data }),
  useNavigate: () => navigate,
}));
vi.mock("~/components/ui/Avatar", () => ({ Avatar: () => null }));
vi.mock("~/components/ui/floating", () => ({
  Popover: ({ trigger, children }: { trigger: (open: boolean) => React.ReactNode; children: (close: () => void) => React.ReactNode }) => (
    <div>
      {trigger(true)}
      {children(close)}
    </div>
  ),
}));

import { GalleryFilterMenu, type ActiveFilters } from "../GalleryFilterMenu";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const person = (id: string, name: string, postCount: number) => ({ id, name, postCount, classYear: null, photoUrl: null });
const filters = {
  people: [person("me", "Ada Lovelace", 27), person("u1", "Maya Reyes", 41), person("u2", "Sean Hughes", 132)],
  terms: [
    { code: "26F", count: 186 },
    { code: "24S", count: 268 },
  ],
};

let container: HTMLDivElement;
let root: Root;
beforeEach(() => {
  navigate.mockReset();
  load.mockReset();
  close.mockReset();
  fetcher.data = filters;
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const mount = (active: ActiveFilters = { by: null, term: null, q: "" }) =>
  act(() => root.render(<GalleryFilterMenu active={active} userId="me" />));
const rows = (group: string) =>
  [...container.querySelectorAll(`[role=group][aria-label=${group}] button`)].map((b) => b.textContent);
const row = (label: string) =>
  [...container.querySelectorAll("[role=group] button")].find((b) => b.textContent?.startsWith(label)) as HTMLButtonElement;
const find = (text: string) => {
  const input = container.querySelector("input")!;
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, text);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
};

describe("GalleryFilterMenu", () => {
  it("loads the options narrowed to the filters that are on", () => {
    mount({ by: "u1", term: "24S", q: "lab" });
    expect(load).toHaveBeenCalledWith("/community/gallery/filters?by=u1&term=24S");
  });

  it("loads everything when nothing is on", () => {
    mount();
    expect(load).toHaveBeenCalledWith("/community/gallery/filters?");
  });

  it("shows a spinner until the options arrive", () => {
    fetcher.data = undefined;
    mount();
    expect(container.querySelector("[aria-label='Loading filters']")).not.toBeNull();
    expect(rows("People")).toEqual([]);
  });

  it("lists you first as You, then people and terms with counts", () => {
    mount();
    expect(rows("People")).toEqual(["You27", "Maya Reyes41", "Sean Hughes132"]);
    expect(rows("Term")).toEqual(["26F186", "24S268"]);
  });

  it("picks a person, keeping the term and search", () => {
    mount({ by: null, term: "24S", q: "lab" });
    act(() => row("Maya").click());
    expect(close).toHaveBeenCalled();
    expect(navigate).toHaveBeenCalledWith("/community/gallery?by=u1&term=24S&q=lab");
  });

  it("picks yourself as a person filter", () => {
    mount();
    act(() => row("You").click());
    expect(navigate).toHaveBeenCalledWith("/community/gallery?by=me");
  });

  it("picks a term, keeping the person", () => {
    mount({ by: "u1", term: null, q: "" });
    act(() => row("26F").click());
    expect(navigate).toHaveBeenCalledWith("/community/gallery?by=u1&term=26F");
  });

  it("marks the filters that are on", () => {
    mount({ by: "u1", term: "24S", q: "" });
    expect(row("Maya").getAttribute("aria-pressed")).toBe("true");
    expect(row("24S").getAttribute("aria-pressed")).toBe("true");
    expect(row("26F").getAttribute("aria-pressed")).toBe("false");
  });

  it("finds a person by any part of their name and hides terms while finding", () => {
    mount();
    find("hugh");
    expect(rows("People")).toEqual(["Sean Hughes132"]);
    expect(rows("Term")).toEqual([]);
    find("you");
    expect(rows("People")).toEqual(["You27"]);
  });

  it("says so when no one matches", () => {
    mount();
    find("zed");
    expect(container.textContent).toContain("No one by that name has posted.");
  });
});
