import { Table } from "~/components/ui/Table";
import { type ReactNode } from "react";
import { Link } from "react-router";
import { ChevronRight } from "lucide-react";
import { LoadMore } from "~/components/ui/Pager";
import { SortableTh } from "~/components/ui/SortableTh";
import { useClientSlice } from "~/hooks/useClientSlice";
import { relativeTime } from "~/lib/relative-time";
import { ContactAvatar } from "./contact/ContactAvatar";
import { OrgAvatar } from "./org/OrgAvatar";
import { OrgStatusPill } from "./org/OrgStatusPill";
import {
  DIRECTORY_KIND_LABELS,
  DIRECTORY_ROW_CLASS,
  directoryRowHref,
  type DirectorySort,
  type DirectorySortKey,
  type PartnerDirectoryRow,
} from "../lib/partner-directory";
import { PARTNER_ORG_TYPE_LABELS } from "../lib/partner-org";


function RowLink({ to, children }: { to: string; children: ReactNode }) {
  return (
    <Link
      to={to}
      className="flex min-w-0 items-center gap-3 after:absolute after:inset-0 after:content-[''] focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-os-accent-ink"
    >
      {children}
    </Link>
  );
}

function rowSubtitle(row: PartnerDirectoryRow): string | null {
  if (row.kind === "person") return row.title;
  if (row.kind === "individual") return row.email;
  return row.website?.replace(/^https?:\/\//, "").replace(/\/$/, "") ?? null;
}

export function DirectoryTable({
  rows,
  sort,
  onSort,
  resetKey,
}: {
  rows: PartnerDirectoryRow[];
  sort: DirectorySort;
  onSort: (key: DirectorySortKey) => void;
  resetKey: string;
}) {
  const { visible, pager } = useClientSlice(rows, { resetKey });
  const dash = <span aria-hidden>—</span>;
  return (
    <>
      <Table card={false} minWidth={760}>
          <thead>
            <tr>
              <SortableTh label="Name" sortKey="name" sort={sort} onSort={onSort} />
              <th>Kind</th>
              <th>Organization</th>
              <th>Status</th>
              <th>Active projects</th>
              <SortableTh label="Last activity" sortKey="activity" sort={sort} onSort={onSort} />
              <th className="w-10" aria-label="Open" />
            </tr>
          </thead>
          <tbody>
            {visible.map((r) => {
              const subtitle = rowSubtitle(r);
              return (
                <tr key={`${r.kind}-${r.id}`} className={DIRECTORY_ROW_CLASS}>
                  <td>
                    <RowLink to={directoryRowHref(r)}>
                      {r.kind === "person" ? (
                        <ContactAvatar contact={r} />
                      ) : (
                        <OrgAvatar org={{ name: r.name, logoUrl: r.logoUrl }} />
                      )}
                      <span className="min-w-0">
                        <span className="block truncate font-medium text-foreground">{r.name}</span>
                        {subtitle && (
                          <span className="block truncate text-xs text-muted-foreground">
                            {subtitle}
                          </span>
                        )}
                      </span>
                    </RowLink>
                  </td>
                  <td className="whitespace-nowrap text-muted-foreground">
                    {r.kind === "org" && r.type
                      ? PARTNER_ORG_TYPE_LABELS[r.type]
                      : DIRECTORY_KIND_LABELS[r.kind]}
                  </td>
                  <td className="max-w-[220px] truncate text-muted-foreground">
                    {r.orgNames.length > 0 ? r.orgNames.join(", ") : dash}
                  </td>
                  <td>{r.status ? <OrgStatusPill status={r.status} /> : dash}</td>
                  <td className="tabular-nums text-muted-foreground">
                    {r.activeProjectCount ?? dash}
                  </td>
                  <td className="whitespace-nowrap text-muted-foreground">
                    {r.lastActivityAt ? relativeTime(r.lastActivityAt) : dash}
                  </td>
                  <td className="w-10 text-right text-muted-foreground">
                    <ChevronRight
                      className="ml-auto size-icon opacity-60 group-hover:opacity-100"
                      aria-hidden
                    />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </Table>
      <LoadMore {...pager} />
    </>
  );
}
