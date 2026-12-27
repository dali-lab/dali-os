import { PageTitle } from "~/components/PageTitle";
import type { ReactNode } from "react";
import { useOsChrome } from "~/components/os-chrome";

/** The top of every page about one application: name, status, then "Engineering, Fall 2026. Submitted Sep 12". */
export function ApplicantDetailHeader({
  name,
  domainName,
  cycleName,
  note,
  status,
  actions,
}: {
  name: string;
  domainName?: string | null;
  cycleName: string;
  note?: ReactNode;
  status?: ReactNode;
  actions?: ReactNode;
}) {
  const { bodyText } = useOsChrome();
  return (
    <header className="flex flex-wrap items-start justify-between gap-4">
      <div className="flex min-w-0 flex-col gap-1">
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
          <PageTitle>{name}</PageTitle>
          {status}
        </div>
        <p className={bodyText}>
          {[domainName, cycleName].filter(Boolean).join(", ")}
          {note && <>. {note}</>}
        </p>
      </div>
      {actions && <div className="flex shrink-0 items-center gap-3">{actions}</div>}
    </header>
  );
}
