import { describe, expect, it } from "vitest";
import { adminTable } from "~/admin/components/console-ui";

describe("adminTable.wrap", () => {
  it("positions the table scroller so screen-reader-only header text can't widen the page on a phone", () => {
    expect(adminTable.wrap.split(" ")).toEqual(expect.arrayContaining(["relative", "overflow-x-auto"]));
  });
});
