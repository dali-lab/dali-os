import type { ReactNode } from "react";
import { formatDateShort } from "~/lib/display";
import { SortableTh } from "~/components/ui/SortableTh";
import { Table } from "~/components/ui/Table";
import { Link, useNavigate } from "react-router";
import { LoadMore } from "~/components/ui/Pager";
import { useClientSlice } from "~/hooks/useClientSlice";
import { Pill } from "~/components/ui/Pill";
import { applicationStatusLook, type ApplicationSort, type ApplicationSortKey } from "~/hiring/lib/application-filters";

export interface ApplicationTableRow {
  id: string;
  name: string;
  domain: string;
  status: string;
  submittedAt: string | null;
  reviewsIn: string | null;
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
      <Table card={false} minWidth={columns.length > 5 ? 960 : 640}>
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
          {visible.map((r) => {
            const status = applicationStatusLook(r.status);
            const cells: Record<ApplicationSortKey, ReactNode> = {
              name: (
                <Link to={`/hiring/applications/${r.id}`} onClick={(e) => e.stopPropagation()} className="font-medium hover:underline">
                  {r.name}
                </Link>
              ),
              domain: r.domain,
              status: <Pill dot={status.dot}>{status.label}</Pill>,
              reviewsIn: r.reviewsIn,
              reviewers: r.reviewers,
              interviewers: r.interviewers,
              submittedAt: r.submittedAt && (
                <span className="inline-flex items-center gap-2 whitespace-nowrap">
                  {formatDateShort(r.submittedAt)}
                  {r.lateBy && <Pill dot="waiting">{r.lateBy}</Pill>}
                </span>
              ),
            };
            return (
              <tr key={r.id} onClick={() => navigate(`/hiring/applications/${r.id}`)} className="cursor-pointer">
                {columns.map((c) => (
                  <td key={c.key} className={c.key === "name" || c.key === "domain" ? "text-foreground" : "text-muted-foreground"}>
                    {cells[c.key]}
                  </td>
                ))}
              </tr>
            );
          })}
        </tbody>
      </Table>
      <LoadMore {...pager} />
    </div>
  );
}
