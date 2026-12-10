import { useState } from "react";
import { Link, useFetcher, useLoaderData } from "react-router";
import { TermFilter } from "~/components/TermFilter";
import { IssueTermAgreementsButton } from "~/signing/components/IssueTermAgreementsButton";
import { Button, buttonClasses } from "~/components/ui/Button";
import { Pill } from "~/components/ui/Pill";
import { ProgressBar } from "~/components/ui/ProgressBar";
import { EmptyState } from "~/components/ui/empty-state/EmptyState";
import { useOsChrome } from "~/components/os-chrome";
import { relativeTime } from "~/lib/relative-time";
import {
  FileSignature,
  Zap,
  Send,
  Clock,
  CheckCircle2,
  AlertTriangle,
  ChevronRight,
  PenLine,
} from "lucide-react";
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
import { Tooltip, InfoTip } from "~/components/ui/floating";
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
  const chrome = useOsChrome();
  const [showPast, setShowPast] = useState(false);

  const { agreements, activity, termId, termCode, terms, selected } = data;

  const needsAttention = agreements.filter((a) => a.needsActivation || a.draftPending);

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
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className={chrome.pageTitle}>Agreements</h1>
          <p className={`mt-1 ${chrome.bodyText}`}>
            Signing status across every agreement
            {termCode ? ` · ${termCode}` : ""}. Author versions, place fields and publish in the{" "}
            <Link to="/drive?type=agreement" className="text-os-accent hover:underline">
              Drive
            </Link>
            ; issue, track completion and nudge signers here.
          </p>
        </div>
        <div className="flex items-center gap-2 flex-wrap shrink-0">
          {terms.length > 0 && termId && (
            <TermFilter terms={terms} selected={selected} includeAll={false} replace />
          )}
          {termId && (
            <IssueTermAgreementsButton
              termId={termId}
              label={`Issue all${termCode ? ` for ${termCode}` : ""}`}
            />
          )}
          <Link to="/drive?type=agreement" className={buttonClasses("secondary", "sm")}>
            <FileSignature className="w-4 h-4" /> Open in Drive
          </Link>
        </div>
      </div>

      {needsAttention.length > 0 && (
        <section className="space-y-3">
          <h2 className={chrome.heading}>Needs attention</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            {needsAttention.map((a) => (
              <NeedsAttentionCard key={a.id} agreement={a} termCode={termCode} termId={termId} />
            ))}
          </div>
        </section>
      )}

      <section className="space-y-3">
        <div className="flex items-center justify-between gap-3">
          <h2 className={chrome.heading}>
            Completion
            <InfoTip content="Percentage of the audience who have signed each in-force version. Only enumerable audiences (returning members, mentors, new members) show a progress bar; non-enumerable ones show a raw count." />
          </h2>
          {pastCount > 0 && (
            <Button variant="ghost" size="xs" onClick={() => setShowPast((v) => !v)}>
              {showPast ? "Hide past terms" : `Show past terms (${pastCount})`}
            </Button>
          )}
        </div>
        {rows.length === 0 ? (
          <EmptyState art="page-seal" title={`Nothing in force${termCode ? ` for ${termCode}` : ""} yet`}>
            Agreements published in the Drive and put in force for this term show up here.
          </EmptyState>
        ) : (
          <div className="space-y-2">
            {rows.map(({ agreement, binding }) => (
              <BindingRow key={binding.bindingId} agreement={agreement} binding={binding} tz={tz} />
            ))}
          </div>
        )}
      </section>

      <div className="grid gap-8 lg:grid-cols-2">
        <section className="space-y-3">
          <h2 className={chrome.heading}>Recent activity</h2>
          {activity.length === 0 ? (
            <EmptyState art="page-seal" title="No signatures yet" />
          ) : (
            <ul className="space-y-1.5">
              {activity.map((s) => (
                <li key={s.signatureId} className="text-sm text-muted-foreground">
                  <span className="text-foreground">{s.signerName}</span> signed{" "}
                  <Link to={driveHref(s.documentId)} className="text-os-accent hover:underline">
                    {s.documentName}
                  </Link>{" "}
                  · <Tooltip content={formatDateTime(s.signedAt, tz)}><span>{timeAgo(s.signedAt)}</span></Tooltip>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="space-y-3">
          <h2 className={chrome.heading}>All agreements</h2>
          {agreements.length === 0 ? (
            <EmptyState art="page-seal" title="No agreements yet">Create one in the Drive.</EmptyState>
          ) : (
            <ul className="space-y-2">
              {agreements.map((a) => (
                <li key={a.id}>
                  <Link
                    to={driveHref(a.id)}
                    className="flex items-center justify-between gap-3 rounded-lg border border-border bg-card px-3 py-2 hover:bg-muted/40 group"
                  >
                    <div className="min-w-0">
                      <p className="font-medium text-foreground truncate group-hover:text-os-accent transition-colors">
                        {a.name}
                      </p>
                      <div className="mt-1 flex flex-wrap items-center gap-1">
                        <Tooltip
                          content={AUDIENCE_OPTIONS.find((o) => o.value === a.audience)?.label ?? a.audience}
                          variant="rich"
                        >
                          <span><Pill size="xs">{AUDIENCE_SHORT[a.audience] ?? a.audience}</Pill></span>
                        </Tooltip>
                        <Pill size="xs">{CADENCE_SHORT[a.cadence] ?? a.cadence}</Pill>
                        <Pill size="xs">{SCOPE_SHORT[a.gateScope] ?? a.gateScope}</Pill>
                        {a.draftPending && <Pill size="xs" tone="warning">Draft pending</Pill>}
                        {!a.needsActivation && a.bindings.some((b) => b.isCurrent) && (
                          <Pill size="xs" tone="success">Issued</Pill>
                        )}
                      </div>
                    </div>
                    <ChevronRight className="w-4 h-4 text-muted-foreground/40 group-hover:text-os-accent transition-colors shrink-0" />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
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
    <div className="rounded-xl border border-os-amber/30 bg-os-amber/10 p-4">
      <div className="flex items-start gap-2">
        <AlertTriangle className="w-4 h-4 text-os-amber shrink-0 mt-0.5" />
        <div className="min-w-0 flex-1">
          <Link
            to={driveHref(agreement.id)}
            className="font-medium text-foreground hover:text-os-accent truncate block"
          >
            {agreement.name}
          </Link>
          {agreement.needsActivation ? (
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
                  <Button type="submit" size="sm" disabled={activating}>
                    <Zap className="w-3.5 h-3.5" /> {activating ? "Activating…" : "Put in force"}
                  </Button>
                </Tooltip>
              </fetcher.Form>
            ) : (
              <Link to={driveHref(agreement.id)} className={buttonClasses("secondary", "sm")}>
                <PenLine className="w-3.5 h-3.5" /> Open in Drive
              </Link>
            )}
          </div>
          {fetcher.data?.error && (
            <p className="mt-1.5 text-xs text-os-red">{fetcher.data.error}</p>
          )}
        </div>
      </div>
    </div>
  );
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
  const chrome = useOsChrome();
  const pct = completionPct(binding);
  return (
    <div className={`${chrome.card} ${chrome.cardPad}`}>
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <Link
            to={driveHref(agreement.id)}
            className="font-medium text-foreground hover:text-os-accent truncate"
          >
            {agreement.name}
          </Link>
          <div className="mt-0.5 flex items-center gap-1.5 text-xs text-muted-foreground">
            <Pill size="xs">{binding.scopeLabel}</Pill>
            <span>v{binding.versionNumber}</span>
          </div>
        </div>
        <RemindButton binding={binding} tz={tz} />
      </div>

      <div className="mt-3 flex items-center gap-3">
        {pct == null ? (
          <p className="text-sm text-muted-foreground">
            {binding.signedCount} signature{binding.signedCount !== 1 ? "s" : ""}
          </p>
        ) : (
          <>
            <ProgressBar pct={pct} tone={pct === 100 ? "success" : "accent"} className="flex-1" />
            <p className="text-sm text-foreground/80 shrink-0 tabular-nums">
              {binding.signedCount}/{binding.total}{" "}
              <span className="text-muted-foreground">({pct}%)</span>
            </p>
          </>
        )}
      </div>

      {binding.outstanding.length > 0 && (
        <details className="mt-2 group">
          <summary className="cursor-pointer text-xs font-medium text-os-amber marker:content-none inline-flex items-center gap-1">
            <ChevronRight className="w-3 h-3 transition-transform group-open:rotate-90" />
            {binding.outstanding.length} outstanding
          </summary>
          <ul className="mt-1.5 pl-4 space-y-0.5">
            {binding.outstanding.map((n) => (
              <li key={n} className="text-xs text-muted-foreground truncate">
                {n}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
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
    <div className="shrink-0 text-right">
      <fetcher.Form method="post">
        <input type="hidden" name="intent" value="remind" />
        <input type="hidden" name="bindingId" value={binding.bindingId} />
        <Tooltip
          content={
            throttled && binding.lastRemindedAt
              ? `Already reminded ${timeAgo(binding.lastRemindedAt)}. Reminders are limited to once every 24 hours.`
              : `Send a reminder to the ${binding.outstanding.length} outstanding signer${
                  binding.outstanding.length !== 1 ? "s" : ""
                }.`
          }
          variant="rich"
        >
          <span>
            <Button type="submit" variant="secondary" size="sm" disabled={sending || throttled || justSent}>
              {justSent ? <CheckCircle2 className="w-3.5 h-3.5 text-os-green" /> : <Send className="w-3.5 h-3.5" />}
              {sending ? "Sending…" : justSent ? "Sent" : "Remind"}
            </Button>
          </span>
        </Tooltip>
      </fetcher.Form>
      {throttled && binding.lastRemindedAt && !justSent && (
        <p className="mt-1 text-[11px] text-muted-foreground inline-flex items-center gap-1">
          <Clock className="w-3 h-3" /> {timeAgo(binding.lastRemindedAt)}
        </p>
      )}
      {fetcher.data?.error && <p className="mt-1 text-[11px] text-os-red">{fetcher.data.error}</p>}
    </div>
  );
}
