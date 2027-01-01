// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { CardPreview } from "~/components/drive/CardPreview";
import type { CardPreview as Preview } from "~/drive/lib/card-preview";
import type { RenderElement } from "~/components/slides/deck/snapshot";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

async function show(preview: Preview) {
  const container = document.body.appendChild(document.createElement("div"));
  await act(async () => createRoot(container).render(createElement(CardPreview, { pageId: "p1", preview })));
  return container;
}
afterEach(() => {
  document.body.innerHTML = "";
});

describe("CardPreview", () => {
  it("numbers lists, ticks finished checks and escapes text", async () => {
    const el = await show({
      type: "text",
      lines: [
        { kind: "number", text: "First", number: 1 },
        { kind: "number", text: "Second", number: 2 },
        { kind: "check", text: "Done", checked: true },
        { kind: "check", text: "Open", checked: false },
        { kind: "text", text: "<img src=x onerror=alert(1)>" },
      ],
    });
    expect(el.textContent).toContain("1.First2.Second");
    expect([...el.querySelectorAll("[data-checked]")].map((c) => c.getAttribute("data-checked"))).toEqual(["true", "false"]);
    expect(el.querySelector("img")).toBeNull();
  });

  it("puts a notebook's tabs above its note", async () => {
    const el = await show({ type: "text", tabs: ["Dec 22", "Dec 15"], lines: [{ kind: "heading", text: "Standup" }] });
    expect(el.textContent).toBe("Dec 22Dec 15Standup");
  });

  it("draws the top of a CSV as a grid, with its first row as the header", async () => {
    const el = await show({ type: "table", rows: [["Name", "Hours"], ["Ada", "12"]] });
    const cells = [...el.querySelectorAll(".grid > span")];
    expect(cells.map((c) => c.textContent)).toEqual(["Name", "Hours", "Ada", "12"]);
    expect(cells.map((c) => c.classList.contains("font-semibold"))).toEqual([true, true, false, false]);
  });

  it("draws a form's questions with their choices, and nothing that can be filled in", async () => {
    const el = await show({ type: "form", questions: [{ label: "Your name?" }, { label: "Which day?", options: ["Tuesday", "Thursday"] }] });
    expect(el.textContent).toBe("Your name?Which day?TuesdayThursday");
    expect(el.querySelector("input, button, a")).toBeNull();
  });

  it("draws the first slide, out of reach of the keyboard and without running its custom HTML", async () => {
    const text = { id: "t", kind: "text", slot: "title", z: 1, blocks: [{ type: "paragraph", content: [{ type: "text", text: "Trail Maps", styles: {} }] }], src: null, alt: null, textStyle: null } as unknown as RenderElement;
    const html = { ...text, id: "h", kind: "html", slot: null, blocks: [], html: "<script>1</script>", x: 0, y: 0, w: 100, h: 100 } as RenderElement;
    const el = await show({ type: "slide", themeId: "dali-dark", slide: { id: "s1", pos: 1, layoutId: "title", elements: [text, html] } });
    await vi.waitFor(async () => {
      await act(async () => {});
      expect(el.textContent).toContain("Trail Maps");
    }, 10_000);
    expect(el.querySelector("[data-testid='card-preview']")!.hasAttribute("inert")).toBe(true);
    expect(el.querySelector("iframe")).toBeNull();
    expect(el.querySelector("img[data-html-preview]")!.getAttribute("src")).toContain("/slides/p1/html-preview/h");
  });
});
