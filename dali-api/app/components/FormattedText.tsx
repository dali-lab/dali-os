import { useEffect, useState, type ReactNode } from "react";
import { Markdown } from "~/components/Markdown";
import { SkeletonRows, SkeletonText } from "~/components/ui/Skeleton";
import { Table } from "~/components/ui/Table";
import { cn } from "~/lib/cn";
import type { TextFormat } from "~/lib/file-type";
import { parseTable, MAX_TABLE_COLUMNS, type ParsedTable } from "~/lib/parse-table";
import { readText } from "~/lib/read-text";

type Content =
  | { state: "loading" }
  | { state: "failed" }
  | { state: "table"; table: ParsedTable }
  | { state: "markdown"; text: string; truncated: boolean };

/** A CSV as a table or Markdown as formatted text. Shows `fallback` when the file can't be read from the page. */
export function FormattedText({
  url,
  format,
  tabSeparated = false,
  fullscreen = false,
  fallback,
}: {
  url: string;
  format: Exclude<TextFormat, "plain">;
  tabSeparated?: boolean;
  fullscreen?: boolean;
  fallback: ReactNode;
}) {
  const [content, setContent] = useState<Content>({ state: "loading" });

  useEffect(() => {
    const abort = new AbortController();
    setContent({ state: "loading" });
    (async (): Promise<Content> => {
      const { text, truncated } = await readText(url, abort.signal);
      if (format === "markdown") return { state: "markdown", text, truncated };
      return { state: "table", table: await parseTable(text, { tabSeparated, truncated }) };
    })()
      .catch((): Content => ({ state: "failed" }))
      .then((next) => {
        if (!abort.signal.aborted) setContent(next);
      });
    return () => abort.abort();
  }, [url, format, tabSeparated]);

  if (content.state === "failed") return fallback;
  if (content.state === "loading") {
    return format === "table" ? <SkeletonRows lines={1} rows={8} label="Loading the preview" /> : <SkeletonText lines={8} label="Loading the preview" />;
  }

  const height = fullscreen ? "min-h-0 flex-1" : "max-h-[70vh]";
  const isEmpty = content.state === "table" ? content.table.header.length === 0 : !content.text.trim();
  if (isEmpty) return <p className="py-10 text-center text-sm text-muted-foreground">This file is empty.</p>;

  const note = content.state === "table" ? tableNote(content.table) : content.truncated ? "Showing the start of this file. Download it to see the rest." : null;

  return (
    <div className={cn("flex w-full min-w-0 flex-col gap-2", fullscreen && "h-full")}>
      {content.state === "table" ? (
        <TableBody table={content.table} className={height} />
      ) : (
        <div className={cn("overflow-auto rounded-os-card border border-border bg-card p-6", height)}>
          <div className="mx-auto max-w-reading">
            <Markdown>{content.text}</Markdown>
          </div>
        </div>
      )}
      {note && <p className="text-xs text-muted-foreground">{note}</p>}
    </div>
  );
}

function tableNote({ moreRows, moreColumns, rows }: ParsedTable): string | null {
  const shown = [
    moreRows && `${rows.length} rows`,
    moreColumns && `${MAX_TABLE_COLUMNS} columns`,
  ].filter(Boolean);
  return shown.length > 0 ? `Showing the first ${shown.join(" and ")}. Download the file to see the rest.` : null;
}

function TableBody({ table, className }: { table: ParsedTable; className: string }) {
  return (
    <Table wrapClassName={className}>
      <thead>
        <tr>
          {table.header.map((label, i) => (
            <th key={i} scope="col" className="sticky top-0">
              {label}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {table.rows.map((row, r) => (
          <tr key={r}>
            {row.map((cell, c) => (
              <td key={c} className="min-w-24 max-w-96 break-words">
                {cell}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </Table>
  );
}
