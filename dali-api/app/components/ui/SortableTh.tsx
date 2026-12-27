import { ArrowDown, ArrowUp, ArrowUpDown } from "lucide-react";
import { cn } from "~/lib/cn";
import { TOUCH_HIT_AREA } from "~/components/ui/touch-target";

export type SortDir = "asc" | "desc";

export function SortableTh<K extends string>({
  label,
  sortKey,
  sort,
  onSort,
  className,
}: {
  label: string;
  sortKey: K;
  sort: { key: K; dir: SortDir };
  onSort: (key: K) => void;
  className?: string;
}) {
  const active = sort.key === sortKey;
  const Icon = active ? (sort.dir === "asc" ? ArrowUp : ArrowDown) : ArrowUpDown;
  return (
    <th className={className} aria-sort={active ? (sort.dir === "asc" ? "ascending" : "descending") : "none"}>
      <button
        type="button"
        onClick={() => onSort(sortKey)}
        className={cn(
          "group/sort inline-flex items-center gap-1 transition-colors",
          TOUCH_HIT_AREA,
          active ? "text-foreground" : "hover:text-foreground",
        )}
      >
        {label}
        <Icon
          className={cn(
            "size-icon-sm",
            active ? "text-os-accent-ink" : "opacity-0 group-hover/sort:opacity-60 focus-visible:opacity-60 touch:opacity-40",
          )}
          aria-hidden
        />
      </button>
    </th>
  );
}
