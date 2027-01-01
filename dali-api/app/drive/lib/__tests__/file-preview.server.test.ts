import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/pageAccess.server", () => ({ PAGE_ACCESS_SELECT: {}, getPageAccessBulk: vi.fn() }));
vi.mock("~/collab/read", () => ({ readDocAsBlocks: vi.fn() }));
vi.mock("~/lib/s3.server", () => ({ isS3Configured: vi.fn(), getObjectStart: vi.fn() }));

import { getObjectStart, isS3Configured } from "~/lib/s3.server";
import { csvTable, loadFilePreview } from "../card-preview.server";

const bytes = (text: string) => new TextEncoder().encode(text);
const file = (fileName: string, contentType: string | null) => ({ id: "f1", currentVersion: { s3Key: "uploads/f1", fileName, contentType } });

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(isS3Configured).mockReturnValue(true);
  vi.mocked(getObjectStart).mockResolvedValue(bytes("Name,Hours\nAda,12\n"));
});

describe("csvTable", () => {
  it("reads quoted cells, skips blank rows and fills short ones", () => {
    expect(csvTable(bytes('\uFEFFName,Note\n\n"Ada, L","two\nlines"\nTheo\n'), false)).toEqual({
      type: "table",
      rows: [["Name", "Note"], ["Ada, L", "two lines"], ["Theo", ""]],
    });
  });

  it("keeps the first nine rows and four columns", () => {
    const table = csvTable(bytes("a,b,c,d,e\n".repeat(30)), false) as { rows: string[][] };
    expect(table.rows).toHaveLength(9);
    expect(table.rows[0]).toEqual(["a", "b", "c", "d"]);
  });

  it("drops the last row when the file was cut partway", () => {
    expect(csvTable(bytes("a,b\n1,2\n3,"), true)).toEqual({ type: "table", rows: [["a", "b"], ["1", "2"]] });
  });

  it("is null for an empty or binary file", () => {
    expect(csvTable(bytes(""), false)).toBeNull();
    expect(csvTable(bytes("\n , \n"), false)).toBeNull();
    expect(csvTable(new Uint8Array([0x50, 0, 0x4b, 0]), false)).toBeNull();
  });
});

describe("loadFilePreview", () => {
  it.each([
    ["data.csv", "text/csv"],
    ["data.csv", "application/vnd.ms-excel"],
    ["upload", "text/csv"],
  ])("reads the start of %s stored as %s", async (name, type) => {
    expect(await loadFilePreview(file(name, type))).toEqual({ type: "table", rows: [["Name", "Hours"], ["Ada", "12"]] });
    expect(getObjectStart).toHaveBeenCalledWith("uploads/f1", 16 * 1024);
  });

  it("splits a TSV on tabs", async () => {
    vi.mocked(getObjectStart).mockResolvedValue(bytes("Name\tHours\nAda\t12\n"));
    expect(await loadFilePreview(file("data.tsv", null))).toEqual({ type: "table", rows: [["Name", "Hours"], ["Ada", "12"]] });
  });

  it("never fetches other files, a missing version, or anything without storage", async () => {
    expect(await loadFilePreview(file("book.xlsx", "application/vnd.ms-excel"))).toBeNull();
    expect(await loadFilePreview({ id: "f1", currentVersion: null })).toBeNull();
    vi.mocked(isS3Configured).mockReturnValue(false);
    expect(await loadFilePreview(file("data.csv", "text/csv"))).toBeNull();
    expect(getObjectStart).not.toHaveBeenCalled();
  });

  it("keeps the drawing when the file can't be read", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(getObjectStart).mockRejectedValue(new Error("gone"));
    expect(await loadFilePreview(file("data.csv", "text/csv"))).toBeNull();
    expect(logged).toHaveBeenCalled();
    logged.mockRestore();
  });
});
