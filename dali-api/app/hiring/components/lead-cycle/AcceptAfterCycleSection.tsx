import { useState } from "react";
import { Link, useRevalidator } from "react-router";
import { useOsChrome } from "~/components/os-chrome";
import { Button } from "~/components/ui/Button";
import { useToast } from "~/components/ui/toast";
import { NavSection } from "~/hiring/components/cycle-setup/SectionNav";
import { AddApplicantModal } from "~/hiring/components/lead-cycle/AddApplicantModal";
import type { DecisionListContext } from "~/hiring/components/lead-cycle/DecisionsTab";
import type { AddedAfterCycleRow } from "~/hiring/lib/post-cycle-accept.server";
import { formatDateShort } from "~/lib/display";

export function AcceptAfterCycleSection({ ctx, added }: { ctx: DecisionListContext; added: AddedAfterCycleRow[] }) {
  const os = useOsChrome();
  const toast = useToast();
  const revalidator = useRevalidator();
  const [open, setOpen] = useState(false);

  return (
    <NavSection id="accept-after-cycle" title="Accept after the cycle">
      <section className={`${os.panel} ${os.panelPad} flex flex-wrap items-center justify-between gap-3`}>
        <div className="flex max-w-xl flex-col gap-1">
          <h3 className={os.sectionTitle}>Add and accept an applicant</h3>
          <p className={os.bodyText}>
            For someone who applied outside the portal, such as when a domain is short after the cycle. Their
            application is saved to this cycle and they get the Accepted email.
          </p>
        </div>
        <Button onClick={() => setOpen(true)}>Add applicant</Button>
      </section>
      {added.length > 0 && (
        <div className="mt-4 flex flex-col gap-2">
          <h4 className="text-sm font-semibold text-muted-foreground">Added after the cycle</h4>
          {added.map((row) => (
            <div key={row.domainApplicationId} className={`${os.panel} flex flex-wrap items-center gap-x-4 gap-y-1 px-6 py-3.5 text-sm`}>
              <span className="w-56 font-semibold text-foreground">{row.name}</span>
              <span className="w-40 text-muted-foreground">{row.domain}</span>
              <span className="flex-1 text-muted-foreground">
                Accepted {formatDateShort(row.acceptedAt)}{row.acceptedBy ? ` by ${row.acceptedBy}` : ""}
              </span>
              <Link to={`/hiring/applications/${row.domainApplicationId}`} className="font-semibold text-os-accent-ink hover:underline">
                View application
              </Link>
            </div>
          ))}
        </div>
      )}
      {open && (
        <AddApplicantModal
          ctx={ctx}
          onClose={() => setOpen(false)}
          onAccepted={(name) => {
            setOpen(false);
            toast.success(`${name} was accepted and emailed.`);
            revalidator.revalidate();
          }}
        />
      )}
    </NavSection>
  );
}
