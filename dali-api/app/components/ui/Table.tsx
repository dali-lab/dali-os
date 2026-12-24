import type { ReactNode, TableHTMLAttributes } from "react";
import { cn } from "~/lib/cn";

/** A list of rows that isn't a table: the same card, header and lines. Rows bring their own columns. */
export const ROWS_CLASS = "overflow-hidden rounded-os-card border border-border bg-card";
export const ROWS_HEAD_CLASS = "os-rows-head";
export const ROW_CLASS = "os-row";

/**
 * The one table. It draws the card, the sideways scroll and every row; a page
 * writes plain `tr`, `th` and `td`. `text-right` marks a number column, and
 * `data-selected` a picked row, `data-check` the checkbox cell.
 */
export function Table({
  card = true,
  dense = false,
  minWidth,
  fixed = false,
  className,
  wrapClassName,
  children,
  ...rest
}: TableHTMLAttributes<HTMLTableElement> & {
  /** False inside a card that already holds the table. */
  card?: boolean;
  /** 36px rows, for numbers and lists people scan in bulk. */
  dense?: boolean;
  minWidth?: number;
  fixed?: boolean;
  wrapClassName?: string;
  children: ReactNode;
}) {
  return (
    <div
      className={cn(
        "os-scroll relative overflow-x-auto",
        card && "rounded-os-card border border-border bg-card",
        wrapClassName,
      )}
    >
      <table
        className={cn("os-table", dense && "os-table--dense", fixed && "table-fixed", className)}
        style={minWidth ? { minWidth } : undefined}
        {...rest}
      >
        {children}
      </table>
    </div>
  );
}
