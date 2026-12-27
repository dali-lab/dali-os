// @vitest-environment jsdom
import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";

const navigate = vi.fn();
const load = vi.fn();
const fetcher = vi.hoisted(() => ({ data: undefined as unknown }));
vi.mock("react-router", () => ({
  useFetcher: () => ({ load, data: fetcher.data }),
  useNavigate: () => navigate,
}));
vi.mock("~/components/ui/Avatar", () => ({ Avatar: () => null }));

import { GalleryPicker, useGalleryFilterColumns, type ActiveFilters } from "../GalleryFilterMenu";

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
  fetcher.data = filters;
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const NONE: ActiveFilters = { by: null, term: null, q: "" };
const onPick = vi.fn();
const mount = (kind: "by" | "term", active = NONE) =>
  act(() => root.render(<GalleryPicker kind={kind} active={active} userId="me" autoFocus={false} onPick={onPick} />));
const options = () => [...container.querySelectorAll<HTMLElement>("[role=option]")];
const find = (text: string) => {
  const input = container.querySelector("input")!;
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, text);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
};

describe("GalleryPicker", () => {
  it("loads the options narrowed to the filters that are on", () => {
    mount("by", { by: "u1", term: "24S", q: "lab" });
    expect(load).toHaveBeenCalledWith("/community/gallery/filters?by=u1&term=24S");
  });

  it("shows a spinner until the options arrive", () => {
    fetcher.data = undefined;
    mount("by");
    expect(container.querySelector("[aria-label='Loading filters']")).not.toBeNull();
  });

  it("lists people with their post counts, marking you", () => {
    mount("by");
    expect(options().map((o) => o.textContent)).toEqual(["Ada Lovelace (you)27", "Maya Reyes41", "Sean Hughes132"]);
  });

  it("lists terms with their counts, and marks the one that is on", () => {
    mount("term", { ...NONE, term: "24S" });
    expect(options().map((o) => o.textContent)).toEqual(["26F186", "24S268"]);
    expect(options().map((o) => o.getAttribute("aria-selected"))).toEqual(["false", "true"]);
  });

  it("finds a person by any part of their name, and says so when no one matches", () => {
    mount("by");
    find("hugh");
    expect(options().map((o) => o.textContent)).toEqual(["Sean Hughes132"]);
    find("zed");
    expect(container.textContent).toContain("No one by that name has posted.");
  });

  it("hands back the pick", () => {
    mount("by");
    act(() => options()[1].click());
    expect(onPick).toHaveBeenLastCalledWith("u1");
  });
});

describe("useGalleryFilterColumns", () => {
  let columns: ReturnType<typeof useGalleryFilterColumns>;
  function Probe({ active, who }: { active: ActiveFilters; who: { id: string; name: string } | null }) {
    columns = useGalleryFilterColumns({ active, person: who, userId: "me" });
    return null;
  }
  const probe = (active: ActiveFilters, who: { id: string; name: string } | null = null) =>
    act(() => root.render(<Probe active={active} who={who} />));

  it("names the person who is on, and you as You", () => {
    probe({ by: "u1", term: null, q: "" }, { id: "u1", name: "Maya Reyes" });
    expect(columns[0]).toMatchObject({ label: "Person", count: 1, summary: "Maya Reyes" });
    probe({ by: "me", term: null, q: "" }, { id: "me", name: "Ada Lovelace" });
    expect(columns[0].summary).toBe("You");
  });

  it("clears one filter and keeps the other and the search", () => {
    probe({ by: "u1", term: "24S", q: "lab" }, { id: "u1", name: "Maya Reyes" });
    columns[0].onClear();
    expect(navigate).toHaveBeenLastCalledWith("/community/gallery?term=24S&q=lab");
    columns[1].onClear();
    expect(navigate).toHaveBeenLastCalledWith("/community/gallery?by=u1&q=lab");
  });
});
