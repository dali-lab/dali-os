import { PageTitle } from "~/components/PageTitle";
import { Link, useLoaderData } from "react-router";
import { useOsChrome } from "~/components/os-chrome";
import { FileText, Home } from "lucide-react";
import type { Route } from "./+types/partner.documents";
import { requirePartnerAccount } from "~/partners/lib/partner-auth.server";
import { loadPartnerDocuments } from "~/partners/lib/partner-home.server";
import { SectionHeading } from "~/partners/components/PartnerHomeSections";
import { Pill } from "~/components/ui/Pill";
import { formatCents, formatDay } from "~/partners/lib/partner-home";

export const meta: Route.MetaFunction = () => [{ title: "Documents · DALI OS" }];

export const handle = {
  breadcrumbTrail: () => [
    { label: "Home", to: "/partner", icon: <Home className="size-icon-sm" /> },
    { label: "Documents", icon: <FileText className="size-icon-sm" /> },
  ],
};

export async function loader({ request }: Route.LoaderArgs) {
  const ctx = await requirePartnerAccount(request);
  return loadPartnerDocuments({
    contactId: ctx.contact.id,
    orgIds: ctx.memberships.map((m) => m.orgId),
  });
}

type Data = Awaited<ReturnType<typeof loader>>;

function InvoiceRows({ invoices }: { invoices: Data["invoices"] }) {
  if (invoices.length === 0) {
    return <p className="rounded-os-card bg-card p-4 text-sm text-muted-foreground border border-border">No invoices have been issued yet.</p>;
  }
  return (
    <ul className="flex flex-col gap-2">
      {invoices.map((inv) => {
        const title = [inv.reference ?? "Invoice", inv.projectName].filter(Boolean).join(" · ");
        const detail = [inv.note, inv.issuedAt ? `issued ${formatDay(inv.issuedAt)}` : null]
          .filter(Boolean)
          .join(" · ");
        return (
          <li key={inv.id} className="flex items-center gap-4 rounded-os-card bg-card p-4 border border-border">
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium text-foreground">{title}</p>
              {detail && <p className="truncate text-xs text-muted-foreground">{detail}</p>}
            </div>
            <span className="shrink-0 text-sm font-medium text-foreground">{formatCents(inv.amountCents)}</span>
            {inv.status === "Paid" ? (
              <Pill dot="done">
                {inv.paidAt ? `Paid ${formatDay(inv.paidAt)}` : "Paid"}
              </Pill>
            ) : (
              <Pill dot="waiting">
                {inv.dueAt ? `Due ${formatDay(inv.dueAt)}` : "Due"}
              </Pill>
            )}
          </li>
        );
      })}
    </ul>
  );
}

function AgreementRows({ agreements }: { agreements: Data["agreements"] }) {
  if (agreements.length === 0) {
    return (
      <p className="rounded-os-card bg-card p-4 text-sm text-muted-foreground border border-border">
        Statements of work and contracts appear here once the DALI team shares them.
      </p>
    );
  }
  return (
    <ul className="flex flex-col gap-2">
      {agreements.map((a) => (
        <li key={a.key} className="flex items-center gap-4 rounded-os-card bg-card p-4 border border-border">
          <div className="min-w-0 flex-1">
            <p className="flex items-center gap-2 truncate text-sm font-medium text-foreground">
              {a.iconEmoji && <span aria-hidden>{a.iconEmoji}</span>}
              <span className="truncate">{a.title}</span>
            </p>
          </div>
          <Pill dot={a.tone === "done" ? "done" : "waiting"}>
            {a.statusLabel}
          </Pill>
          {a.href && a.linkLabel && (
            <Link to={a.href} className="shrink-0 text-sm font-medium text-os-accent-ink hover:underline">
              {a.linkLabel}
            </Link>
          )}
          {a.pdfUrl && (
            <a href={a.pdfUrl} className="shrink-0 text-sm font-medium text-os-accent-ink hover:underline">
              PDF
            </a>
          )}
        </li>
      ))}
    </ul>
  );
}

export default function PartnerDocuments() {
  const chrome = useOsChrome();
  const { invoices, agreements, dueCents } = useLoaderData<typeof loader>();
  return (
    <div className="flex max-w-5xl flex-col gap-8">
      <PageTitle hidden>Documents</PageTitle>
      <section>
        <SectionHeading
          aside={dueCents > 0 ? <span className="text-sm text-muted-foreground">{formatCents(dueCents)} due</span> : undefined}
        >
          Invoices
        </SectionHeading>
        <InvoiceRows invoices={invoices} />
      </section>
      <section>
        <SectionHeading>Agreements</SectionHeading>
        <AgreementRows agreements={agreements} />
      </section>
    </div>
  );
}
