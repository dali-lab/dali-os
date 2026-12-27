export const MAX_TABLE_ROWS = 500;
export const MAX_TABLE_COLUMNS = 50;

export type ParsedTable = {
  header: string[];
  rows: string[][];
  moreRows: boolean;
  moreColumns: boolean;
};

export async function parseTable(
  text: string,
  { tabSeparated = false, truncated = false }: { tabSeparated?: boolean; truncated?: boolean } = {},
): Promise<ParsedTable> {
  const { default: Papa } = await import("papaparse");
  const { data, meta } = Papa.parse<string[]>(text, {
    delimiter: tabSeparated ? "\t" : undefined,
    skipEmptyLines: "greedy",
    preview: MAX_TABLE_ROWS + 2,
  });
  const cutMidRow = truncated && !meta.truncated && data.length > 1;
  const lines = cutMidRow ? data.slice(0, -1) : data;
  const width = lines.reduce((max, line) => Math.max(max, line.length), 0);
  const columns = Math.min(width, MAX_TABLE_COLUMNS);
  const [header = [], ...rows] = lines.map((line) => Array.from({ length: columns }, (_, i) => line[i] ?? ""));
  return {
    header,
    rows: rows.slice(0, MAX_TABLE_ROWS),
    moreRows: truncated || rows.length > MAX_TABLE_ROWS,
    moreColumns: width > MAX_TABLE_COLUMNS,
  };
}
