import { describe, expect, it, vi } from "vitest";
import { DEFAULT_BOARD_PREFS } from "../../lib/partner-board";
import { boardMenuItems } from "../board-menu";

const items = (prefs = DEFAULT_BOARD_PREFS) => {
  const onChange = vi.fn();
  const rows = new Map(boardMenuItems(prefs, onChange).map((item) => [item.key, item]));
  return { onChange, rows };
};
const select = (row: unknown) => (row as { onSelect: () => void }).onSelect();

describe("the partner board's menu rows", () => {
  it("ticks the current order and changes only that", () => {
    const { onChange, rows } = items();
    const sort = rows.get("sort")!;
    if (!("rows" in sort)) throw new Error("Order cards by should be a submenu");
    expect(sort.rows.filter((r) => "checked" in r && r.checked).map((r) => r.label)).toEqual(["Manual"]);
    select(sort.rows.find((r) => r.label === "Fee"));
    expect(onChange).toHaveBeenCalledWith({ sort: "fee" });
  });

  it("turns each group of hidden cards on and off by itself", () => {
    const { onChange, rows } = items({ ...DEFAULT_BOARD_PREFS, showPaused: true, showRejectedPastTerms: false });
    select(rows.get("paused"));
    select(rows.get("rejected"));
    expect(onChange.mock.calls).toEqual([[{ showPaused: false }], [{ showRejectedPastTerms: true }]]);
  });
});
