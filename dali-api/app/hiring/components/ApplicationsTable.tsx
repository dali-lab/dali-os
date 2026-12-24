import type { StatusMeaning } from "~/lib/status-meaning";
import { ChevronDown, ChevronUp } from "lucide-react";
import { Link, useNavigate } from "react-router";
import { LoadMore } from "~/components/ui/Pager";
import { useClientSlice } from "~/hooks/useClientSlice";
import { cn } from "~/lib/cn";
import { Pill } from "~/components/ui/Pill";
import type { ApplicationSort, ApplicationSortKey } from "~/hiring/lib/application-filters";

function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

const STATUS_DOT: Record<string, StatusMeaning> = {
  Submitted: "active",
  Draft: "unset",
  Withdrawn: "unset",
};

const SORT_DIRECTIONS = [
  { dir: "asc", Icon: ChevronUp, label: "ascending" },
  { dir: "desc", Icon: ChevronDown, label: "descending" },
] as const;

export interface ApplicationTableRow {
  id: string;
  name: string;
  domain: string;
  status: string;
  submittedAt: string | null;
  lateBy: string | null;
  reviewers: string | null;
  interviewers: string | null;
}

export function ApplicationsTable({
  rows,
  columns,
  activeSort,
  onSort,
  resetKey,
}: {
  rows: ApplicationTableRow[];
  columns: readonly { key: ApplicationSortKey; label: string }[];
  activeSort: ApplicationSort;
  onSort: (sort: ApplicationSort) => void;
  resetKey: string;
}) {
  const navigate = useNavigate();
  const { visible, pager } = useClientSlice(rows, { resetKey });
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm min-w-[640px]">
        <thead className="text-muted-foreground text-xs">
          <tr>
            {columns.map((col) => (
              <th
                key={col.key}
                aria-sort={
                  activeSort.key !== col.key
                    ? undefined
                    : activeSort.dir === "asc"
                      ? "ascending"
                      : "descending"
                }
                className="text-left font-medium px-6 py-4"
              >
                <span className="inline-flex items-center gap-1.5">
                  {col.label}
                  <span className="inline-flex flex-col">
                    {SORT_DIRECTIONS.map(({ dir, Icon, label }) => {
                      const active = activeSort.key === col.key && activeSort.dir === dir;
                      return (
                        <button
                          key={dir}
                          type="button"
                          title={`Sort ${label}`}
                          aria-label={`Sort by ${col.label}, ${label}`}
                          aria-pressed={active}
                          onClick={() => onSort({ key: col.key, dir })}
                          className={cn(
                            "-my-0.5 rounded-md transition-colors hover:text-foreground",
                            active ? "text-os-accent-ink" : "text-muted-foreground/50",
                          )}
                        >
                          <Icon className="h-3 w-3" strokeWidth={3} aria-hidden />
                        </button>
                      );
                    })}
                  </span>
                </span>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {visible.map((r) => (
            <tr
              key={r.id}
              onClick={() => navigate(`/hiring/applications/${r.id}`)}
              className="border-t border-border hover:bg-os-card-hover cursor-pointer transition-colors"
            >
              <td className="px-6 py-3.5 font-medium text-foreground">
                <Link to={`/hiring/applications/${r.id}`} onClick={(e) => e.stopPropagation()} className="hover:underline">
                  {r.name}
                </Link>
              </td>
              <td className="px-6 py-3.5 text-foreground">{r.domain}</td>
              <td className="px-6 py-3.5">
                <Pill dot={STATUS_DOT[r.status] ?? "unset"}>{r.status}</Pill>
              </td>
              {columns.some((c) => c.key === "submittedAt") && (
                <td className="px-6 py-3.5 text-muted-foreground">
                  <span className="inline-flex items-center gap-2">
                    {r.submittedAt ? formatDate(r.submittedAt) : "—"}
                    {r.lateBy && <Pill dot="waiting">{r.lateBy}</Pill>}
                  </span>
                </td>
              )}
              {columns.some((c) => c.key === "reviewers") && (
                <td className="px-6 py-3.5 text-muted-foreground">{r.reviewers ?? "—"}</td>
              )}
              {columns.some((c) => c.key === "interviewers") && (
                <td className="px-6 py-3.5 text-muted-foreground">{r.interviewers ?? "—"}</td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
      <LoadMore {...pager} />
    </div>
  );
}
