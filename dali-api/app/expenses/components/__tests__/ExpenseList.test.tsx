import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ExpenseList } from "../ExpenseList";
import { row } from "./fixtures";

describe("ExpenseList", () => {
  it("drops the category and card when the list itself is narrow, so the merchant keeps its room", () => {
    const html = renderToStaticMarkup(<ExpenseList rows={[row({ merchant: "Amtrak" })]} onOpen={() => {}} empty={null} />);
    expect(html).toMatch(/^<ul class="@container /);
    expect(html).toContain("Amtrak");
    expect(html).toContain("@2xl:block");
    expect(html).toContain("@3xl:block");
    expect(html).not.toMatch(/ (sm|md|lg):block/);
  });
});
