// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createMemoryRouter, RouterProvider } from "react-router";
import { CyclePicker, TermPicker } from "../TermPicker";
import type { TermOption } from "~/lib/terms.shared";
import { useSearchParamState } from "~/hooks/useSearchParamState";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const TERMS: TermOption[] = [
  { id: "t-27w", code: "27W" },
  { id: "t-26f", code: "26F", isCurrent: true },
  { id: "t-26x", code: "26X" },
];

let container: HTMLDivElement;
let root: Root;
let router: ReturnType<typeof createMemoryRouter>;

async function mount(props: Partial<Parameters<typeof TermPicker>[0]> = {}, entry = "/list?q=ada") {
  router = createMemoryRouter(
    [
      {
        path: "/list",
        Component: () => createElement(TermPicker, { terms: TERMS, selected: "t-26f", ...props }),
      },
    ],
    { initialEntries: ["/start", entry] },
  );
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => root.render(createElement(RouterProvider, { router })));
}

const trigger = () => document.querySelector<HTMLButtonElement>("button[aria-label='Term']")!;

async function open() {
  await act(async () => {
    trigger().click();
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  return Array.from(document.querySelectorAll<HTMLElement>("[role='option']"));
}

async function pick(label: string) {
  const option = (await open()).find((o) => o.textContent!.startsWith(label))!;
  await act(async () => option.click());
}

const params = () => new URLSearchParams(router.state.location.search);

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe("TermPicker", () => {
  it("lists All terms, then every term newest first with the current one marked", async () => {
    await mount();
    expect((await open()).map((o) => o.textContent)).toEqual(["All terms", "27WWinter 2027", "26FFall 2026Current", "26XSummer 2026"]);
  });

  it("shows the selected term on the trigger", async () => {
    await mount({ selected: "t-26x" });
    expect(trigger().textContent).toContain("26X");
  });

  it("leaves out All terms for a single-term switcher", async () => {
    await mount({ includeAll: false });
    expect((await open()).map((o) => o.textContent)).toEqual(["27WWinter 2027", "26FFall 2026Current", "26XSummer 2026"]);
  });

  it("offers Current & upcoming when asked", async () => {
    await mount({ includeUpcoming: true });
    expect((await open())[0].textContent).toBe("Current & upcoming");
  });

  it("writes ?term=<id> and keeps the other params", async () => {
    await mount();
    await pick("27W");
    expect(params().get("term")).toBe("t-27w");
    expect(params().get("q")).toBe("ada");
  });

  it("writes the all sentinel for All terms", async () => {
    await mount();
    await pick("All terms");
    expect(params().get("term")).toBe("all");
  });

  it("adds a history entry by default", async () => {
    await mount();
    await pick("27W");
    expect(router.state.historyAction).toBe("PUSH");
  });

  it("replaces the history entry when asked", async () => {
    await mount({ replace: true });
    await pick("27W");
    expect(router.state.historyAction).toBe("REPLACE");
  });

  it("words the trigger with formatLabel and keeps the rows plain", async () => {
    await mount({ includeAll: false, formatLabel: (label) => `Active in ${label}` });
    expect((await open()).map((o) => o.textContent)).toEqual([
      "27WWinter 2027",
      "26FFall 2026Current",
      "26XSummer 2026",
    ]);
    expect(trigger().textContent).toContain("Active in 26F (current)");
  });

  it("drops the clearOnChange params on a switch", async () => {
    await mount({ clearOnChange: ["domain", "termId"] }, "/list?q=ada&domain=d1&termId=t-old");
    await pick("27W");
    expect(params().get("term")).toBe("t-27w");
    expect(params().has("domain")).toBe(false);
    expect(params().has("termId")).toBe(false);
    expect(params().get("q")).toBe("ada");
  });

  it("hands the choice to onChange and leaves the URL alone", async () => {
    const picked: string[] = [];
    await mount({ onChange: (v) => picked.push(v) });
    await pick("27W");
    expect(picked).toEqual(["t-27w"]);
    expect(params().has("term")).toBe(false);
  });

  it("spells terms out for people outside the lab", async () => {
    await mount({ fullNames: true });
    expect(trigger().textContent).toBe("Fall 2026");
  });

  it("picks a hiring cycle into ?cycle=", async () => {
    router = createMemoryRouter([
      {
        path: "/list",
        Component: () =>
          createElement(CyclePicker, {
            cycles: [{ id: "c1", name: "Fall 2026" }, { id: "c2", name: "Winter 2027", hint: "Not opened yet" }],
            selected: "c1",
          }),
      },
    ], { initialEntries: ["/list"] });
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => root.render(createElement(RouterProvider, { router })));
    const button = container.querySelector("button")!;
    expect(button.textContent).toBe("26F");
    await act(async () => button.click());
    const rows = [...document.querySelectorAll<HTMLElement>("[role='option']")];
    expect(rows.map((r) => r.textContent)).toEqual(["27WWinter 2027Not opened yet", "26FFall 2026"]);
    await act(async () => rows[0].click());
    expect(params().get("cycle")).toBe("c2");
  });

  describe("next to a search that is still on its way to the URL", () => {
    let search: (next: string) => void;

    async function mountWithSearch() {
      let release = () => {};
      const loaded = new Promise<void>((resolve) => { release = resolve; });
      let first = true;
      const Page = () => {
        search = useSearchParamState("q")[1];
        return createElement(TermPicker, { terms: TERMS, selected: "t-26f", replace: true });
      };
      await mount();
      act(() => root.unmount());
      router = createMemoryRouter([
        {
          path: "/",
          Component: Page,
          HydrateFallback: () => null,
          loader: async () => {
            if (!first) await loaded;
            first = false;
            return null;
          },
        },
      ]);
      root = createRoot(container);
      await act(async () => root.render(createElement(RouterProvider, { router })));
      return () => act(async () => release());
    }

    it("keeps the search when the term changes while it loads", async () => {
      const finishLoading = await mountWithSearch();
      await act(async () => search("maya"));
      await pick("27W");
      await finishLoading();
      expect(Object.fromEntries(params())).toEqual({ q: "maya", term: "t-27w" });
    });

    it("keeps the term when the search is written while it loads", async () => {
      const finishLoading = await mountWithSearch();
      await pick("27W");
      await act(async () => search("maya"));
      await finishLoading();
      expect(Object.fromEntries(params())).toEqual({ q: "maya", term: "t-27w" });
    });
  });
});
