import { SortableTh } from "~/components/ui/SortableTh";
import { Table } from "~/components/ui/Table";
import type { StatusMeaning } from "~/lib/status-meaning";
import { Link, useNavigate } from "react-router";
import { LoadMore } from "~/components/ui/Pager";
import { useClientSlice } from "~/hooks/useClientSlice";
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
    <div>
      <Table card={false} minWidth={640}>
        <thead>
          <tr>
            {columns.map((col) => (
              <SortableTh
                key={col.key}
                label={col.label}
                sortKey={col.key}
                sort={activeSort}
                onSort={(key) =>
                  onSort({ key, dir: activeSort.key === key && activeSort.dir === "asc" ? "desc" : "asc" })
                }
              />
            ))}
          </tr>
        </thead>
        <tbody>
          {visible.map((r) => (
            <tr
              key={r.id}
              onClick={() => navigate(`/hiring/applications/${r.id}`)}
              className="cursor-pointer"
            >
              <td>
                <Link to={`/hiring/applications/${r.id}`} onClick={(e) => e.stopPropagation()} className="hover:underline">
                  {r.name}
                </Link>
              </td>
              <td className="text-foreground">{r.domain}</td>
              <td>
                <Pill dot={STATUS_DOT[r.status] ?? "unset"}>{r.status}</Pill>
              </td>
              {columns.some((c) => c.key === "submittedAt") && (
                <td className="text-muted-foreground">
                  <span className="inline-flex items-center gap-2">
                    {r.submittedAt ? formatDate(r.submittedAt) : "—"}
                    {r.lateBy && <Pill dot="waiting">{r.lateBy}</Pill>}
                  </span>
                </td>
              )}
              {columns.some((c) => c.key === "reviewers") && (
                <td className="text-muted-foreground">{r.reviewers ?? "—"}</td>
              )}
              {columns.some((c) => c.key === "interviewers") && (
                <td className="text-muted-foreground">{r.interviewers ?? "—"}</td>
              )}
            </tr>
          ))}
        </tbody>
      </Table>
      <LoadMore {...pager} />
    </div>
  );
}
