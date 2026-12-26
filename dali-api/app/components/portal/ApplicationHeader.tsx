import type { ReactNode } from "react";
import { Link } from "react-router";
import { ClipboardList, FileText, Pencil, Plus } from "lucide-react";
import { PageTitle } from "~/components/PageTitle";
import { PageTabRow } from "~/components/os-page";
import { buttonClasses } from "~/components/ui/Button";

/** The top of one application: the cycle, when it was sent, and its Status and Answers tabs. */
export function ApplicationHeader({
  cycleId,
  cycleName,
  tab,
  edit,
  children,
  picker,
}: {
  cycleId: string;
  cycleName: string;
  /** Null when there is nothing sent to show answers for. */
  tab: "status" | "answers" | null;
  edit?: { label: string; href: string; adds?: boolean } | null;
  children?: ReactNode;
  picker?: ReactNode;
}) {
  const EditIcon = edit?.adds ? Plus : Pencil;
  return (
    <div className="max-w-reading">
      <header>
        <PageTitle>{cycleName}</PageTitle>
        {children && (
          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted-foreground">{children}</div>
        )}
        {picker && <div className="mt-4 w-64 max-w-full">{picker}</div>}
      </header>
      {tab && (
        <PageTabRow
          label="Application"
          controls={
            edit
              ? [
                  {
                    kind: "custom",
                    key: "edit",
                    label: edit.label,
                    icon: EditIcon,
                    render: () => (
                      <Link to={edit.href} className={buttonClasses("secondary")}>
                        <EditIcon className="size-icon-sm" aria-hidden />
                        {edit.label}
                      </Link>
                    ),
                  },
                ]
              : []
          }
          className="mt-5"
          tabs={[
            { label: "Status", icon: ClipboardList, href: `/portal/hiring?cycle=${cycleId}`, active: tab === "status" },
            { label: "Answers", icon: FileText, href: `/portal/application?cycle=${cycleId}`, active: tab === "answers" },
          ]}
        />
      )}
    </div>
  );
}
