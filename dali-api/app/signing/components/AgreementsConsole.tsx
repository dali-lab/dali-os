import { Notice } from "~/components/ui/Notice";
import { PageTitle } from "~/components/PageTitle";
import { useState } from "react";
import { Link, useFetcher, useLoaderData } from "react-router";
import { TermPicker } from "~/components/TermPicker";
import { IssueTermAgreementsButton } from "~/signing/components/IssueTermAgreementsButton";
import { Button, buttonClasses } from "~/components/ui/Button";
import { Pill, StatusTag } from "~/components/ui/Pill";
import { Table } from "~/components/ui/Table";
import { LINKED_ROW_CLASS, RowLink } from "~/components/ui/RowLink";
import { Avatar } from "~/components/ui/Avatar";
import { FilterBar } from "~/components/FilterBar";
import { SectionHeading } from "~/components/SectionHeading";
import { cycleLabel } from "~/lib/terms.shared";
import { ProgressBar } from "~/components/ui/ProgressBar";
import { EmptyState } from "~/components/ui/empty-state/EmptyState";
import { relativeTime } from "~/lib/relative-time";
import { FileText, HardDrive, Zap, Send, Clock, CheckCircle2, ChevronRight, PenLine } from "lucide-react";
import type { loader } from "~/signing/routes/core.agreements";
import {
  SCOPE_SHORT,
  AUDIENCE_SHORT,
  CADENCE_SHORT,
  AUDIENCE_OPTIONS,
  REMIND_THROTTLE_MS,
} from "~/signing/lib/document-config";
import { useConfirmSubmit } from "~/components/ui/dialog";
import { formatDateTime } from "~/lib/display";
import { Tooltip } from "~/components/ui/floating";
import { recipientSummary } from "~/signing/lib/recipient-summary";
import { NeedsCoreList } from "~/components/NeedsCoreList";
import { useUserTimeZone } from "~/hooks/useUserTimeZone";

// Derived from the loader so no server module crosses into the client bundle.
type ConsoleData = Exclude<Awaited<ReturnType<typeof loader>>, Response>;
type ConsoleAgreement = ConsoleData["agreements"][number];
type ConsoleBinding = ConsoleAgreement["bindings"][number];

const driveHref = (id: string) => `/documents/agreement/${id}`;

function recentlyReminded(at: string | Date | null): boolean {
  if (!at) return false;
  return Date.now() - new Date(at).getTime() < REMIND_THROTTLE_MS;
}

const timeAgo = (at: string | Date) => relativeTime(new Date(at).toISOString());

function completionPct(b: ConsoleBinding): number | null {
  if (b.total == null || b.total === 0) return null;
  return Math.round((b.signedCount / b.total) * 100);
}

export function AgreementsConsole() {
  const data = useLoaderData<typeof loader>();
  const tz = useUserTimeZone();
  const [showPast, setShowPast] = useState(false);

  const { agreements, activity, termId, termCode, terms, selected } = data;

  const needsAttention = agreements.filter((a) => a.needsActivation || a.draftPending || a.rescinded);

  // Least-complete first; term-scoped bindings for past terms stay hidden until "Show past terms".
  type Row = { agreement: ConsoleAgreement; binding: ConsoleBinding };
  const rows: Row[] = agreements
    .flatMap((agreement) => agreement.bindings.map((binding) => ({ agreement, binding })))
    .filter((r) => showPast || r.binding.isCurrent)
    .sort((a, z) => {
      const pa = completionPct(a.binding);
      const pz = completionPct(z.binding);
      const ka = pa == null ? 101 : pa;
      const kz = pz == null ? 101 : pz;
      if (ka !== kz) return ka - kz;
      return a.agreement.name.localeCompare(z.agreement.name);
    });
  const pastCount = agreements.reduce(
    (n, a) => n + a.bindings.filter((b) => !b.isCurrent).length,
    0,
  );

  return (
    <div className="space-y-8">
      {data.needsCore && data.needsCore.items.length > 0 && (
        <NeedsCoreList
          count={data.needsCore.count}
          emptyNote=""
          items={data.needsCore.items.map((i) => ({
            key: `${i.kind}:${i.documentId}:${i.term.id}`,
            text: i.text,
            href: `/core/agreements/${i.documentId}`,
            action: i.kind === "not-set-up" ? "Set up" : "See who",
            icon: "other" as const,
          }))}
        />
      )}
      <PageTitle hidden>Agreements</PageTitle>

      <FilterBar
        columns={[]}
        lead={
          terms.length > 0 &&
          termId && <TermPicker terms={terms} selected={selected} includeAll={false} replace />
        }
        end={
          <>
            <Link to="/drive?scope=core&type=agreement" className={buttonClasses("secondary")}>
              <HardDrive className="size-icon" aria-hidden /> Open in Drive
            </Link>
            {termId && (
              <IssueTermAgreementsButton
                termId={termId}
                variant="primary"
                label={`Issue all${termCode ? ` for ${termCode}` : ""}`}
              />
            )}
          </>
        }
      />

      {needsAttention.length > 0 && (
        <section className="space-y-2">
          <SectionHeading title="Needs attention" count={needsAttention.length} />
          <div className="grid gap-3 sm:grid-cols-2">
            {needsAttention.map((a) => (
              <NeedsAttentionCard key={a.id} agreement={a} termCode={termCode} termId={termId} />
            ))}
          </div>
        </section>
      )}

      <section className="space-y-2">
        <SectionHeading
          title="Completion"
          info="How many people have signed each agreement in force. Agreements for returning members, mentors and new members show a progress bar. The others show only the number of signatures."
          actions={
            pastCount > 0 && (
              <Button variant="secondary" size="sm" onClick={() => setShowPast((v) => !v)}>
                {showPast ? "Hide past terms" : `Show past terms (${pastCount})`}
              </Button>
            )
          }
        />
        {rows.length === 0 ? (
          <EmptyState art="page-seal" title={`Nothing in force${termCode ? ` for ${termCode}` : ""} yet`}>
            Agreements published in the Drive and put in force for this term show up here.
          </EmptyState>
        ) : (
          <Table minWidth={680}>
            <thead>
              <tr>
                <th>Agreement</th>
                <th className="w-24">Version</th>
                <th className="w-[280px]">Signatures</th>
                <th className="w-32" aria-label="Remind" />
              </tr>
            </thead>
            <tbody>
              {rows.map(({ agreement, binding }) => (
                <BindingRow key={binding.bindingId} agreement={agreement} binding={binding} tz={tz} />
              ))}
            </tbody>
          </Table>
        )}
      </section>

      <section className="space-y-2">
        <SectionHeading title="Recent activity" />
        {activity.length === 0 ? (
          <EmptyState art="page-seal" title="No signatures yet">
            Signatures on member agreements show up here.
          </EmptyState>
        ) : (
          <Table minWidth={560}>
            <tbody>
              {activity.map((s) => (
                <tr key={s.signatureId}>
                  <td className="w-[240px]">
                    <span className="flex items-center gap-2">
                      <Avatar name={s.signerName} size="compact" />
                      <span className="truncate">{s.signerName}</span>
                    </span>
                  </td>
                  <td className="text-muted-foreground">
                    Signed{" "}
                    <Link to={driveHref(s.documentId)} className="text-os-accent-ink hover:underline">
                      {s.documentName}
                    </Link>
                  </td>
                  <td className="w-32 whitespace-nowrap text-muted-foreground">
                    <Tooltip content={formatDateTime(s.signedAt, tz)}>
                      <span>{timeAgo(s.signedAt)}</span>
                    </Tooltip>
                  </td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </section>

      <section className="space-y-2">
        <SectionHeading title="All agreements" count={agreements.length || undefined} />
        {agreements.length === 0 ? (
          <EmptyState art="page-seal" title="No agreements yet">
            Create one in the Drive.
          </EmptyState>
        ) : (
          <Table minWidth={680}>
            <thead>
              <tr>
                <th>Name</th>
                <th>For</th>
                <th>Asked</th>
                <th>Gate</th>
                <th>Status</th>
                <th className="w-10" aria-label="Open" />
              </tr>
            </thead>
            <tbody>
              {agreements.map((a) => (
                <tr key={a.id} className={LINKED_ROW_CLASS}>
                  <td>
                    <RowLink to={driveHref(a.id)} className="gap-2">
                      <FileText className="size-icon shrink-0 text-muted-foreground" aria-hidden />
                      {a.name}
                    </RowLink>
                  </td>
                  <td className="text-muted-foreground">
                    <Tooltip
                      content={AUDIENCE_OPTIONS.find((o) => o.value === a.audience)?.label ?? a.audience}
                      variant="rich"
                    >
                      <span className="relative z-10">{AUDIENCE_SHORT[a.audience] ?? a.audience}</span>
                    </Tooltip>
                  </td>
                  <td className="text-muted-foreground">{CADENCE_SHORT[a.cadence] ?? a.cadence}</td>
                  <td className="text-muted-foreground">{SCOPE_SHORT[a.gateScope] ?? a.gateScope}</td>
                  <td>
                    <span className="flex flex-wrap gap-1">
                      {!a.needsActivation && a.bindings.some((b) => b.isCurrent) && <StatusTag word="Issued" />}
                      {a.draftPending && <StatusTag word="Changes not published" />}
                    </span>
                  </td>
                  <td>
                    <ChevronRight className="ml-auto size-icon text-muted-foreground" aria-hidden />
                  </td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </section>
    </div>
  );
}

function NeedsAttentionCard({
  agreement,
  termCode,
  termId,
}: {
  agreement: ConsoleAgreement;
  termCode: string | null;
  termId: string | null;
}) {
  const fetcher = useFetcher<{ error?: string; ok?: boolean }>();
  const activating = fetcher.state !== "idle";
  const confirmSubmit = useConfirmSubmit();
  const scopeSuffix =
    agreement.cadence === "PerTerm" && termCode ? ` for ${termCode}` : "";
  return (
    <Notice tone="warning">
          <Link
            to={driveHref(agreement.id)}
            className="font-medium text-foreground hover:text-os-accent-ink truncate block"
          >
            {agreement.name}
          </Link>
          {agreement.rescinded && !agreement.draftPending ? (
            <p className="mt-0.5 text-xs text-os-amber">
              Revoked{termCode ? ` for ${termCode}` : ""}.{" "}
              {agreement.needsActivation
                ? "A corrected version is ready to put in force."
                : "Publish a corrected version, or archive it if it's no longer needed."}
            </p>
          ) : agreement.needsActivation ? (
            <p className="mt-0.5 text-xs text-os-amber">
              Nothing in force{termCode ? ` for ${termCode}` : ""}.
            </p>
          ) : (
            <p className="mt-0.5 text-xs text-os-amber">
              An unpublished draft is waiting to be published.
            </p>
          )}
          <div className="mt-2">
            {agreement.needsActivation && agreement.latestPublishedVersionId ? (
              <fetcher.Form
                method="post"
                onSubmit={confirmSubmit({
                  title: "Put in force and send sign requests?",
                  description: `“${agreement.name}” will go in force${scopeSuffix} and send a sign request to ${recipientSummary(agreement.pendingRecipients)}.`,
                  confirmLabel: "Send",
                })}
              >
                <input type="hidden" name="intent" value="activate" />
                <input type="hidden" name="documentId" value={agreement.id} />
                <input type="hidden" name="termId" value={termId ?? ""} />
                <input
                  type="hidden"
                  name="versionId"
                  value={agreement.latestPublishedVersionId}
                />
                <Tooltip
                  content="Puts this version in force: sends a sign request to everyone in the agreement's audience and starts tracking completion."
                  variant="rich"
                >
                  <Button type="submit" variant="secondary" pending={activating}>
                    <Zap className="size-icon-sm" /> Put in force
                  </Button>
                </Tooltip>
              </fetcher.Form>
            ) : (
              <Link to={driveHref(agreement.id)} className={buttonClasses("secondary")}>
                <PenLine className="size-icon-sm" /> Open in Drive
              </Link>
            )}
          </div>
          {fetcher.data?.error && (
            <p className="mt-1.5 text-xs text-destructive">{fetcher.data.error}</p>
          )}
    </Notice>
  );
}

function scopeTag(binding: ConsoleBinding): string {
  if (binding.termId || binding.scopeLabel === "Lab-wide") return binding.scopeLabel;
  return `Hiring ${cycleLabel(binding.scopeLabel)}`;
}

function BindingRow({
  agreement,
  binding,
  tz,
}: {
  agreement: ConsoleAgreement;
  binding: ConsoleBinding;
  tz: string;
}) {
  const pct = completionPct(binding);
  return (
    <tr>
      <td>
        <span className="flex flex-wrap items-center gap-2">
          <span className="flex min-w-0 items-center gap-2">
            <FileText className="size-icon shrink-0 text-muted-foreground" aria-hidden />
            <Link to={driveHref(agreement.id)} className="hover:text-os-accent-ink">
              {agreement.name}
            </Link>
          </span>
          <Pill>{scopeTag(binding)}</Pill>
        </span>
        {binding.outstanding.length > 0 && (
          <details className="group mt-1 pl-6 text-xs">
            <summary className="inline-flex cursor-pointer items-center gap-1 text-muted-foreground marker:content-none">
              <ChevronRight className="size-icon-sm transition-transform group-open:rotate-90" aria-hidden />
              {binding.outstanding.length} still to sign
            </summary>
            <ul className="mt-1 space-y-0.5 pl-5">
              {binding.outstanding.map((n) => (
                <li key={n} className="truncate text-xs text-muted-foreground">
                  {n}
                </li>
              ))}
            </ul>
          </details>
        )}
      </td>
      <td className="text-muted-foreground">v{binding.versionNumber}</td>
      <td className="tabular-nums text-muted-foreground">
        {pct == null ? (
          binding.signedCount
        ) : (
          <span className="flex items-center gap-3">
            <ProgressBar label="Signed" pct={pct} tone={pct === 100 ? "success" : "accent"} className="flex-1" />
            {binding.signedCount} of {binding.total}
          </span>
        )}
      </td>
      <td>
        <RemindButton binding={binding} tz={tz} />
      </td>
    </tr>
  );
}

function RemindButton({ binding, tz }: { binding: ConsoleBinding; tz: string }) {
  const fetcher = useFetcher<{ error?: string; ok?: boolean }>();
  const sending = fetcher.state !== "idle";
  const throttled = recentlyReminded(binding.lastRemindedAt);
  const canRemind = binding.total != null && binding.outstanding.length > 0;
  const justSent = fetcher.data?.ok;

  if (!canRemind) return null;

  return (
    <div className="whitespace-nowrap text-right">
      <fetcher.Form method="post">
        <input type="hidden" name="intent" value="remind" />
        <input type="hidden" name="bindingId" value={binding.bindingId} />
        <Tooltip
          content={
            throttled
              ? null
              : `Send a reminder to the ${binding.outstanding.length} outstanding signer${
                  binding.outstanding.length !== 1 ? "s" : ""
                }.`
          }
          variant="rich"
        >
          <span>
            <Button
              type="submit"
              variant="secondary"
              size="sm"
              pending={sending}
              disabled={justSent}
              disabledReason={
                throttled &&
                !justSent &&
                `Already reminded ${binding.lastRemindedAt ? timeAgo(binding.lastRemindedAt) : "today"}. Reminders are limited to once every 24 hours.`
              }
            >
              {justSent ? <CheckCircle2 className="size-icon-sm text-os-green" /> : <Send className="size-icon-sm" />}
              {justSent ? "Sent" : "Remind"}
            </Button>
          </span>
        </Tooltip>
      </fetcher.Form>
      {throttled && binding.lastRemindedAt && !justSent && (
        <p className="mt-1 text-xs text-muted-foreground inline-flex items-center gap-1">
          <Clock className="size-icon-sm" /> {timeAgo(binding.lastRemindedAt)}
        </p>
      )}
      {fetcher.data?.error && <p className="mt-1 text-xs text-destructive">{fetcher.data.error}</p>}
    </div>
  );
}
