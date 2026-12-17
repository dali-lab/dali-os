// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { renderDom } from "~/test-utils/render";
import { BasedInField, BasedInFeedback, structuredPlace, type BasedInValue } from "./BasedInField";

beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const empty: BasedInValue = {
  currentLocation: null,
  currentLocationGeonameId: null,
  currentLocationLat: null,
  currentLocationCity: null,
  currentLocationRegion: null,
  currentLocationCountry: null,
};

const freeFound: BasedInValue = {
  ...empty,
  currentLocation: "hanover nh",
  currentLocationLat: 43.7,
  currentLocationCity: "Hanover",
  currentLocationRegion: "New Hampshire",
  currentLocationCountry: "United States",
};

describe("BasedInFeedback", () => {
  it("names where free text landed on the map", () => {
    const { container } = renderDom(<BasedInFeedback value={freeFound} />);
    expect(container.textContent).toBe("On the map as Hanover, New Hampshire, United States");
    expect(container.querySelector("strong")?.textContent).toBe("Hanover, New Hampshire, United States");
  });

  it("warns when free text has no coordinates", () => {
    const { container } = renderDom(
      <BasedInFeedback value={{ ...freeFound, currentLocationLat: null }} />,
    );
    expect(container.textContent).toBe("Not found on the map. Try a city and country.");
    expect(container.querySelector("p")?.className).toContain("text-os-amber");
  });

  it("shows nothing for a picked city or an empty field", () => {
    const picked = renderDom(<BasedInFeedback value={{ ...freeFound, currentLocationGeonameId: 5 }} />);
    expect(picked.container.textContent).toBe("");
    const none = renderDom(<BasedInFeedback value={empty} />);
    expect(none.container.textContent).toBe("");
  });
});

describe("structuredPlace", () => {
  it("prefers City, Region and falls back to the raw text", () => {
    expect(structuredPlace(freeFound)).toBe("Hanover, New Hampshire");
    expect(structuredPlace({ ...freeFound, currentLocationCity: null, currentLocationRegion: null })).toBe("hanover nh");
    expect(structuredPlace(empty)).toBeNull();
  });
});

describe("BasedInField", () => {
  function typeInto(input: HTMLInputElement, value: string) {
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")!.set!;
    act(() => {
      setter.call(input, value);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
  }
  const hidden = (c: HTMLElement, name: string) =>
    c.querySelector<HTMLInputElement>(`input[name='${name}']`)!.value;

  it("starts from the saved value with its feedback line", () => {
    const { container } = renderDom(<BasedInField value={freeFound} />);
    expect(hidden(container, "currentLocation")).toBe("hanover nh");
    expect(hidden(container, "currentLocationGeonameId")).toBe("");
    expect(container.textContent).toContain("On the map as");
  });

  it("posts the picked city's label and geoname id", async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        places: [
          {
            geonameId: 5110302,
            name: "Brooklyn",
            region: "New York",
            country: "United States",
            label: "Brooklyn, New York, United States",
          },
        ],
      }),
    });
    vi.stubGlobal("fetch", fetchMock);
    const { container } = renderDom(<BasedInField value={empty} />);
    const input = container.querySelector<HTMLInputElement>("input[role='combobox']")!;
    act(() => input.dispatchEvent(new MouseEvent("click", { bubbles: true })));
    typeInto(input, "brook");
    await act(async () => {
      await vi.advanceTimersByTimeAsync(300);
    });
    expect(fetchMock).toHaveBeenCalledWith("/api/places/search?q=brook", expect.anything());
    const rows = Array.from(document.querySelectorAll<HTMLButtonElement>("button[role='option']"));
    expect(rows[0].textContent).toContain("Brooklyn");
    expect(rows[0].textContent).toContain("New York, United States");
    expect(rows[1].textContent).toContain("Use “brook”");
    act(() => rows[0].click());
    expect(hidden(container, "currentLocation")).toBe("Brooklyn, New York, United States");
    expect(hidden(container, "currentLocationGeonameId")).toBe("5110302");
    expect(container.textContent).not.toContain("On the map");
  });

  it("posts only the text, with no geoname id, for a Use row", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, json: async () => ({ places: [] }) }));
    const { container } = renderDom(
      <BasedInField value={{ ...empty, currentLocation: "Old", currentLocationGeonameId: 7 }} />,
    );
    const input = container.querySelector<HTMLInputElement>("input[role='combobox']")!;
    act(() => input.dispatchEvent(new MouseEvent("click", { bubbles: true })));
    typeInto(input, "My village");
    await act(async () => {
      await vi.advanceTimersByTimeAsync(300);
    });
    const rows = Array.from(document.querySelectorAll<HTMLButtonElement>("button[role='option']"));
    // A place is already set, so the list also opens on the "No location" row.
    const use = rows.filter((r) => /My village/.test(r.textContent ?? ""));
    expect(use).toHaveLength(1);
    act(() => use[0].click());
    expect(hidden(container, "currentLocation")).toBe("My village");
    expect(hidden(container, "currentLocationGeonameId")).toBe("");
  });

  it("clears both fields", () => {
    const { container } = renderDom(
      <BasedInField value={{ ...empty, currentLocation: "Hanover, New Hampshire, United States", currentLocationGeonameId: 7 }} />,
    );
    const input = container.querySelector<HTMLInputElement>("input[role='combobox']")!;
    act(() => input.dispatchEvent(new MouseEvent("click", { bubbles: true })));
    const none = Array.from(document.querySelectorAll<HTMLButtonElement>("button[role='option']")).find((r) => /No location/.test(r.textContent ?? ""))!;
    act(() => none.click());
    expect(hidden(container, "currentLocation")).toBe("");
    expect(hidden(container, "currentLocationGeonameId")).toBe("");
  });

  it("does not search for fewer than two characters", async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const { container } = renderDom(<BasedInField value={empty} />);
    const input = container.querySelector<HTMLInputElement>("input[role='combobox']")!;
    act(() => input.dispatchEvent(new MouseEvent("click", { bubbles: true })));
    typeInto(input, "b");
    await act(async () => {
      await vi.advanceTimersByTimeAsync(300);
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  describe("Escape", () => {
    const esc = (el: Element) => {
      const e = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
      act(() => el.dispatchEvent(e));
    };

    it("does not open the list on focus alone", () => {
      const { container } = renderDom(<BasedInField value={empty} />);
      const input = container.querySelector<HTMLInputElement>("input[role='combobox']")!;
      act(() => input.focus());
      expect(document.querySelector("[role='listbox']")).toBeNull();
    });

    it("closes an open list, keeps focus and stops there", () => {
      const reached = vi.fn();
      document.addEventListener("keydown", reached);
      const { container } = renderDom(<BasedInField value={empty} />);
      const input = container.querySelector<HTMLInputElement>("input[role='combobox']")!;
      act(() => input.focus());
      act(() => input.dispatchEvent(new MouseEvent("click", { bubbles: true })));
      expect(document.querySelector("[role='listbox']")).not.toBeNull();
      esc(input);
      expect(document.querySelector("[role='listbox']")).toBeNull();
      expect(document.activeElement).toBe(input);
      expect(reached).not.toHaveBeenCalled();
      document.removeEventListener("keydown", reached);
    });

    it("lets Escape through to a surrounding dialog when the list is closed", () => {
      const reached = vi.fn();
      document.addEventListener("keydown", reached);
      const { container } = renderDom(<BasedInField value={freeFound} />);
      const input = container.querySelector<HTMLInputElement>("input[role='combobox']")!;
      act(() => input.focus());
      esc(input);
      expect(reached).toHaveBeenCalledTimes(1);
      document.removeEventListener("keydown", reached);
    });

    it("draws its affordances inside the field box", () => {
      const { container } = renderDom(<BasedInField value={empty} />);
      const box = container.querySelector("[data-combobox]")!;
      expect(box.querySelector("input[role='combobox']")).not.toBeNull();
      expect(box.querySelector("svg")).not.toBeNull();
    });
  });
});
