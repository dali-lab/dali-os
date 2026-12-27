// @vitest-environment jsdom
import { act } from "react";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { renderDom, typeInto } from "~/test-utils/render";
import { CommandPalette, paletteSearchCache, TYPE_META } from "../CommandPalette";

Element.prototype.scrollIntoView ??= () => {};
beforeEach(() => paletteSearchCache.clear());
afterEach(() => vi.unstubAllGlobals());

it.each(Object.keys(TYPE_META))("shows a %s result", async (type) => {
  const results = [{ type, id: "1", title: "Zebra crossing", subtitle: "", url: "/somewhere" }];
  vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, json: async () => ({ results }) })));
  renderDom(
    <MemoryRouter>
      <CommandPalette open onClose={() => {}} focusMode={false} onOpen={() => {}} />
    </MemoryRouter>,
  );
  typeInto(document.querySelector<HTMLInputElement>("input")!, "zebra");
  await act(async () => void (await new Promise((r) => setTimeout(r, 300))));
  expect([...document.querySelectorAll("button[data-idx]")].some((row) => row.textContent?.includes("Zebra crossing"))).toBe(true);
});
