// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { renderDom } from "~/test-utils/render";
import { Table } from "~/components/ui/Table";
import { APP_CSS } from "~/__tests__/guards/lib/contrast";

const rows = (
  <tbody>
    <tr>
      <td>Ada</td>
    </tr>
  </tbody>
);

describe("Table", () => {
  it("draws its own card, and none inside a card that holds it", () => {
    const own = renderDom(<Table>{rows}</Table>).container.firstElementChild!;
    expect(own.className).toContain("bg-card");
    const bare = renderDom(<Table card={false}>{rows}</Table>).container.firstElementChild!;
    expect(bare.className).not.toContain("bg-card");
  });

  it("scrolls sideways itself, and positions the scroller so hidden header text can't widen the page", () => {
    const wrap = renderDom(<Table minWidth={640}>{rows}</Table>).container.firstElementChild!;
    expect(wrap.className.split(" ")).toEqual(expect.arrayContaining(["relative", "overflow-x-auto"]));
    expect(wrap.querySelector("table")!.style.minWidth).toBe("640px");
  });

  it("has two row heights", () => {
    expect(renderDom(<Table dense>{rows}</Table>).container.querySelector("table")!.className).toContain("os-table--dense");
    expect(APP_CSS).toMatch(/\.os-table > :where\(tbody, tfoot\) > tr > :where\(td, th\) \{\s*height: 44px/);
    expect(APP_CSS).toMatch(/\.os-table--dense > :where\(tbody, tfoot\) > tr > :where\(td, th\) \{\s*height: 36px/);
  });
});
