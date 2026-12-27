import { describe, expect, it } from "vitest";
import { MAX_TABLE_COLUMNS, MAX_TABLE_ROWS, parseTable } from "~/lib/parse-table";

const lines = (n: number) => ["h", ...Array.from({ length: n }, (_, i) => `r${i}`)].join("\n");

describe("parseTable", () => {
  it("reads quoted commas and line breaks", async () => {
    expect(await parseTable('Name,Note\n"Lee, Sam","two\nlines"\n')).toEqual({
      header: ["Name", "Note"],
      rows: [["Lee, Sam", "two\nlines"]],
      moreRows: false,
      moreColumns: false,
    });
  });

  it("finds a semicolon separator, and keeps commas in a tab-separated file", async () => {
    expect((await parseTable("a;b\n1;2")).rows).toEqual([["1", "2"]]);
    expect((await parseTable("a,b\tc\n1,2\t3", { tabSeparated: true })).rows).toEqual([["1,2", "3"]]);
  });

  it("pads short rows to the widest one", async () => {
    const table = await parseTable("a,b\n1\n1,2,3");
    expect(table.header).toEqual(["a", "b", ""]);
    expect(table.rows).toEqual([["1", "", ""], ["1", "2", "3"]]);
  });

  it("returns no header for an empty or blank file", async () => {
    expect((await parseTable("")).header).toEqual([]);
    expect((await parseTable("\n \n")).header).toEqual([]);
  });

  it("caps rows only past the limit", async () => {
    expect(await parseTable(lines(MAX_TABLE_ROWS))).toMatchObject({ moreRows: false });
    const over = await parseTable(lines(MAX_TABLE_ROWS + 1));
    expect(over.rows).toHaveLength(MAX_TABLE_ROWS);
    expect(over.moreRows).toBe(true);
  });

  it("caps columns", async () => {
    const wide = await parseTable(Array.from({ length: MAX_TABLE_COLUMNS + 1 }, (_, i) => `c${i}`).join(","));
    expect(wide.header).toHaveLength(MAX_TABLE_COLUMNS);
    expect(wide.moreColumns).toBe(true);
  });

  it("drops the last row of a file that was cut off, since it may be half a row", async () => {
    const table = await parseTable("a,b\n1,2\n3", { truncated: true });
    expect(table.rows).toEqual([["1", "2"]]);
    expect(table.moreRows).toBe(true);
  });
});
