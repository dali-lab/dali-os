// @vitest-environment jsdom
import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { AlbumCombobox, albumOptionsFor, newAlbumOption } from "../AlbumCombobox";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const hits = [
  { id: "a1", title: "Technigala 26F", count: 117 },
  { id: "a2", title: "Kickoff!", count: 12 },
];

describe("album options", () => {
  it("offers a new album for unmatched text", () => {
    expect(newAlbumOption("Tech", hits)?.label).toBe('New album "Tech"');
  });

  it("offers no new album on an exact, case-insensitive match, and lists only that album", () => {
    expect(newAlbumOption("technigala 26f", hits)).toBeNull();
    expect(albumOptionsFor(hits, "technigala 26f", null).map((o) => o.value)).toEqual(["id:a1"]);
  });

  it("offers no new album for blank or over-long text", () => {
    expect(newAlbumOption("   ", hits)).toBeNull();
    expect(newAlbumOption("x".repeat(81), hits)).toBeNull();
  });

  it("lets a chosen album be cleared", () => {
    expect(albumOptionsFor(hits, "", { id: "a1", title: "Technigala 26F" })[0]).toMatchObject({ label: "No album" });
    expect(albumOptionsFor(hits, "", null)[0].value).toBe("id:a1");
  });
});

let container: HTMLDivElement;
let root: Root;
beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => ({ ok: true, json: async () => ({ albums: hits }) })),
  );
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function typeInto(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")!.set!;
  act(() => {
    setter.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
const flush = () => act(async () => void (await vi.advanceTimersByTimeAsync(300)));
const rows = () => [...document.querySelectorAll("[role=option]")].map((o) => o.textContent);

describe("AlbumCombobox", () => {
  it("shows matching albums with counts and a create row, searching the server", async () => {
    act(() => root.render(<AlbumCombobox value={null} onChange={() => {}} />));
    const input = container.querySelector("input")!;
    expect(input.placeholder).toBe("Optional");
    act(() => input.focus());
    typeInto(input, "Tech");
    await flush();
    expect(vi.mocked(fetch).mock.calls.at(-1)![0]).toBe("/community/gallery/albums?q=Tech");
    expect(rows().some((r) => r?.includes("Technigala 26F") && r.includes("117 photos"))).toBe(true);
    expect(rows()).toContain('New album "Tech"');
  });

  it("hides the create row on an exact match", async () => {
    act(() => root.render(<AlbumCombobox value={null} onChange={() => {}} />));
    const input = container.querySelector("input")!;
    act(() => input.focus());
    typeInto(input, "kickoff!");
    await flush();
    expect(rows()).toHaveLength(1);
    expect(rows()[0]).toContain("Kickoff!");
  });

  it("reports a typed new album by title and an existing one by id", async () => {
    const onChange = vi.fn();
    act(() => root.render(<AlbumCombobox value={null} onChange={onChange} />));
    const input = container.querySelector("input")!;
    act(() => input.focus());
    typeInto(input, "Tech");
    await flush();
    const option = (text: string) =>
      [...document.querySelectorAll<HTMLElement>("[role=option]")].find((o) => o.textContent?.includes(text))!;
    act(() => option("New album").click());
    expect(onChange).toHaveBeenLastCalledWith({ title: "Tech" });

    act(() => input.focus());
    typeInto(input, "Tech");
    await flush();
    act(() => option("Technigala").click());
    expect(onChange).toHaveBeenLastCalledWith({ id: "a1", title: "Technigala 26F" });
  });
});
