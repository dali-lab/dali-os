import { useSearchParamChoice } from "~/hooks/useSearchParamState";
import { DECISION_TONES, DECISION_STATUS_LABELS } from "~/hiring/lib/labels";
import { useRef, useState } from "react";
import { Eye } from "lucide-react";
import { cn } from "~/lib/cn";
import { Select, Tooltip } from "~/components/ui/floating";
import { NoResults } from "~/components/ui/empty-state/NoResults";
import { useOsChrome } from "~/components/os-chrome";
import { Button, buttonClasses } from "~/components/ui/Button";
import { useToast } from "~/components/ui/toast";
import { useDialog } from "~/components/ui/dialog";
import { Pill, StatusTag } from "~/components/ui/Pill";
import { SetupCard } from "~/hiring/components/cycle-setup/SetupCard";
import { NavSection } from "~/components/SectionNav";
import { ConfidentialityGate } from "~/hiring/components/ConfidentialityGate";
import { FilterBar, choiceFilter, filterCountText } from "~/components/FilterBar";
import { Gavel, Layers } from "lucide-react";
import { DecisionEmailPreviewModal, decisionPreviewRecipient } from "~/hiring/components/lead-cycle/LeadCycleModals";
import { sendJson } from "~/hiring/lib/lead-cycle-fetch";
import { joinNames, acceptPreemptionWarning } from "~/hiring/components/lead-cycle/DomainOverridePanel";
import { FIRST_INTERVIEW_ROUND_ID } from "~/hiring/lib/cycle-timeline";
import type { TemplateSlot } from "~/hiring/lib/email-variables";
import { type DecisionSlice, DECISION_SLICES } from "~/hiring/lib/decision-slices";
import type { PendingDecision } from "~/hiring/lib/lead-cycle-types";
import type { LeadCycleData } from "~/hiring/lib/lead-cycle.server";
import { effectiveStartTermId, eligibleStartTerms, type StartTermOption } from "~/hiring/lib/start-terms";
import { extractPlaceholders } from "~/lib/template-variables";
import { AcceptAfterCycleSection } from "~/hiring/components/lead-cycle/AcceptAfterCycleSection";
import type { AddedAfterCycleRow } from "~/hiring/lib/post-cycle-accept.server";
import { IconButton } from "~/components/ui/IconButton";

async function postRelease(id: string): Promise<string | null> {
  const sent = await sendJson(`/api/hiring/decisions/${id}/release`, "Couldn't release. Try again.");
  return sent.ok || sent.body?.alreadyReleased ? null : sent.error;
}

export function usePendingDecisions(initial: PendingDecision[], onChanged?: () => void) {
  const toast = useToast();
  const dialog = useDialog();
  const [pendingDecisions, setPendingDecisions] = useState<PendingDecision[]>(initial);
  const [releasing, setReleasing] = useState<string[]>([]);
  const [releasingAll, setReleasingAll] = useState(false);
  const [finalizing, setFinalizing] = useState(false);
  const [previewDecisionId, setPreviewDecisionId] = useState<string | null>(null);
  const loaded = JSON.stringify(initial);
  const [seen, setSeen] = useState(loaded);
  if (loaded !== seen) {
    setSeen(loaded);
    if (releasing.length === 0 && !releasingAll && !finalizing) setPendingDecisions(initial);
  }
  const waiting = useRef(pendingDecisions);
  waiting.current = pendingDecisions;
  const sending = useRef(new Set<string>());
  const canRelease = (id: string) => !sending.current.has(id) && waiting.current.some((d) => d.id === id);

  async function release(id: string) {
    sending.current.add(id);
    const error = await postRelease(id);
    sending.current.delete(id);
    return error;
  }

  async function confirmReleaseOne(d: PendingDecision) {
    if (!canRelease(d.id)) return;
    const warning = acceptPreemptionWarning(d);
    if (
      !(await dialog.confirm(
        warning
          ? { title: warning.title, description: warning.description, confirmLabel: "Accept and close", tone: "destructive" }
          : {
              title: `Release this decision to ${d.domainApplication.application.user.firstName}?`,
              description: "This emails the applicant their decision. It can't be undone.",
              confirmLabel: "Release",
              tone: "destructive",
            },
      ))
    )
      return;
    if (!canRelease(d.id)) return;
    setReleasing((prev) => [...prev, d.id]);
    const error = await release(d.id);
    if (error) toast.error(error);
    else setPendingDecisions((prev) => prev.filter((p) => p.id !== d.id));
    setReleasing((prev) => prev.filter((id) => id !== d.id));
    onChanged?.();
  }

  async function releaseMany(requested: string[]) {
    const ids = requested.filter(canRelease);
    const released = new Set<string>();
    const errors: string[] = [];
    for (const id of ids) {
      if (!canRelease(id)) continue;
      const error = await release(id);
      if (error) errors.push(error);
      else released.add(id);
    }
    setPendingDecisions((prev) => prev.filter((p) => !released.has(p.id)));
    if (errors.length > 0) {
      const reasons = Array.from(new Set(errors)).join(" ");
      toast.error(`Released ${released.size} of ${released.size + errors.length}. ${errors.length} couldn't be released: ${reasons}`);
    }
    onChanged?.();
  }

  async function setStartTerm(d: PendingDecision, termId: string) {
    const applicationId = d.domainApplication.application.id;
    try {
      const res = await fetch(`/api/hiring/decisions/${d.id}/start-term`, {
        method: "POST",
        credentials: "include",
        body: new URLSearchParams({ termId }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(body.error ?? `Couldn't set the start term (HTTP ${res.status}).`);
        return;
      }
      const startTermId: string | null = body.startTermId ?? null;
      setPendingDecisions((prev) =>
        prev.map((p) =>
          p.domainApplication.application.id === applicationId
            ? { ...p, domainApplication: { ...p.domainApplication, application: { ...p.domainApplication.application, startTermId } } }
            : p,
        ),
      );
    } catch {
      toast.error("Couldn't reach the server.");
    }
  }

  async function finalizeDecisions(ids: string[]) {
    if (finalizing || ids.length === 0) return;
    setFinalizing(true);
    const errors: string[] = [];
    for (const id of ids) {
      const sent = await sendJson<{ id: string }>(`/api/hiring/decisions/${id}/finalize`, "Couldn't finalize. Try again.");
      if (sent.ok) {
        setPendingDecisions((prev) => prev.map((p) => (p.id === id ? { ...p, id: sent.body.id, stage: "Final" } : p)));
      } else if (sent.body?.alreadyFinalized) {
        setPendingDecisions((prev) => prev.filter((p) => p.id !== id));
      } else {
        errors.push(sent.error);
      }
    }
    if (errors.length > 0) toast.error(Array.from(new Set(errors)).join(" "));
    setFinalizing(false);
    onChanged?.();
  }

  return {
    pendingDecisions,
    setPendingDecisions,
    releasing,
    releasingAll,
    setReleasingAll,
    finalizing,
    previewDecisionId,
    setPreviewDecisionId,
    confirmReleaseOne,
    releaseMany,
    finalizeDecisions,
    setStartTerm,
  };
}

export type PendingDecisionsState = ReturnType<typeof usePendingDecisions>;

export type DecisionListContext = {
  cycleId: string;
  tab: string;
  confidentialityRequired: LeadCycleData["confidentialityRequired"];
  hiringEmails: Record<string, { subject: string; body: string }>;
  termId: string | null;
  startTermIds: string[];
  /** Every term; empty on cycles whose decisions carry no start term (Lab members). */
  startTermCandidates: StartTermOption[];
  offerRespondBy: Date | string | null;
  waitlistRespondBy: Date | string | null;
  activeRoundInterviewRoundId: string | null | undefined;
  slotFor: (d: { type: string; interviewRoundId?: string | null }) => TemplateSlot;
};

type SliceContext = Pick<DecisionListContext, "activeRoundInterviewRoundId" | "confidentialityRequired">;

function inSlice(d: PendingDecision, kind: DecisionSlice, ctx: SliceContext): boolean {
  return (
    DECISION_SLICES[kind].include(d) &&
    (kind !== "invites" || (d.interviewRoundId ?? FIRST_INTERVIEW_ROUND_ID) === ctx.activeRoundInterviewRoundId)
  );
}

/** Whether these lists show a Release button, which is then the tab's one main button. */
export function hasDecisionsToRelease(pending: PendingDecision[], kinds: DecisionSlice[], ctx: SliceContext): boolean {
  return (
    !ctx.confidentialityRequired &&
    pending.some((d) => d.stage === "Final" && kinds.some((kind) => inSlice(d, kind, ctx)))
  );
}

export function DecisionList({ kind, decisions, ctx }: { kind: DecisionSlice; decisions: PendingDecisionsState; ctx: DecisionListContext }) {
  const dialog = useDialog();
  const {
    pendingDecisions, releasing, releasingAll, setReleasingAll, finalizing,
    previewDecisionId, setPreviewDecisionId,
    confirmReleaseOne, releaseMany, finalizeDecisions, setStartTerm,
  } = decisions;

  const { slotFor } = ctx;
  const scoped = pendingDecisions.filter((d) => inSlice(d, kind, ctx));
  const isBound = (d: PendingDecision) => !!ctx.hiringEmails[slotFor(d)];
  const termById = new Map(ctx.startTermCandidates.map((t) => [t.id, t]));
  const cycleTermSortKey = ctx.termId ? (termById.get(ctx.termId)?.sortKey ?? null) : null;
  const codeFor = (startTermId: string | null) => {
    const id = effectiveStartTermId({ startTermId }, { termId: ctx.termId, startTermIds: ctx.startTermIds });
    return id ? (termById.get(id)?.code ?? null) : null;
  };
  const startTermCodeOf = (d: PendingDecision) => codeFor(d.domainApplication.application.startTermId);
  const missingStartTerm = (d: PendingDecision) => {
    if (d.type !== "Accepted" || ctx.startTermCandidates.length === 0) return false;
    const email = ctx.hiringEmails[slotFor(d)];
    if (!email || !extractPlaceholders(`${email.subject} ${email.body}`).includes("startTerm")) return false;
    return startTermCodeOf(d) === null;
  };
  const domainNameOf = (d: PendingDecision) => d.domainApplication.domain?.name ?? "";
  const availableDomains = Array.from(new Set(scoped.map(domainNameOf))).sort();
  const availableTypes = Array.from(new Set(scoped.map((d) => d.type as string))).sort();
  const [domainFilter, setDomainFilter] = useSearchParamChoice<string>("domain", availableDomains, "all");
  const [typeFilter, setTypeFilter] = useSearchParamChoice<string>("decision", availableTypes, "all");
  if (ctx.confidentialityRequired) {
    return (
      <ConfidentialityGate
        cycleId={ctx.cycleId}
        reason={ctx.confidentialityRequired}
        next={`/hiring/lead/cycle/${ctx.cycleId}?tab=${ctx.tab}`}
      />
    );
  }
  const clearFilters = () => {
    setDomainFilter("all");
    setTypeFilter("all");
  };
  const filtersActive = domainFilter !== "all" || typeFilter !== "all";
  const filteredDecisions = scoped.filter((d) => {
    if (domainFilter !== "all" && domainNameOf(d) !== domainFilter) return false;
    if (typeFilter !== "all" && d.type !== typeFilter) return false;
    return true;
  });
  const drafts = filteredDecisions.filter((d) => d.stage === "Draft");
  const finals = filteredDecisions.filter((d) => d.stage === "Final");
  const releasable = finals.filter((d) => isBound(d) && !missingStartTerm(d) && !releasing.includes(d.id));
  const skippedNoEmail = finals.filter((d) => !isBound(d)).length;
  const skippedNoTerm = finals.filter(missingStartTerm).length;
  const skippedNote = [
    skippedNoEmail > 0 && `${skippedNoEmail} skipped, no email written`,
    skippedNoTerm > 0 && `${skippedNoTerm} skipped, no start term`,
  ].filter(Boolean).join(". ");
  const releaseAll = async () => {
    if (releasingAll) return;
    const ids = releasable.map((d) => d.id);
    if (ids.length === 0) return;
    const preemptions = releasable.filter((d) => acceptPreemptionWarning(d) !== null);
    const preemptionNote =
      preemptions.length > 0
        ? ` ${preemptions.length} of these acceptance${preemptions.length === 1 ? "" : "s"} will also close a still-open sibling application: ${joinNames(
            preemptions.map(
              (d) =>
                `${d.domainApplication.application.user.firstName} (${joinNames((d.openSiblingDomains ?? []).map((s) => s.name))})`,
            ),
          )}.`
        : "";
    if (
      !(await dialog.confirm({
        title: `Release ${ids.length} decision${ids.length === 1 ? "" : "s"}?`,
        description: `This emails ${ids.length === 1 ? "this applicant" : `all ${ids.length} applicants`} their decision right now. It can't be undone.${preemptionNote}`,
        confirmLabel: "Release",
        tone: "destructive",
      }))
    )
      return;
    setReleasingAll(true);
    try {
      await releaseMany(ids);
    } finally {
      setReleasingAll(false);
    }
  };
  const rowActions = (d: PendingDecision) => {
    if (d.stage === "Draft") {
      return (
        <button type="button" onClick={() => finalizeDecisions([d.id])} disabled={finalizing} className={buttonClasses("secondary")}>
          Finalize
        </button>
      );
    }
    const hasBinding = isBound(d);
    const noTerm = missingStartTerm(d);
    return (
      <>
        <IconButton label="Preview email" icon={Eye} size="md" onClick={() => setPreviewDecisionId(d.id)} />
        <Button
          variant="secondary"
          onClick={() => confirmReleaseOne(d)}
          pending={releasing.includes(d.id)}
          disabled={releasingAll}
          disabledReason={!hasBinding ? "Write this decision's email on Setup first." : noTerm && "Set a start term first."}
        >
          Release
        </Button>
      </>
    );
  };
  const showDomainFilter = availableDomains.length > 1;
  const showTypeFilter = availableTypes.length > 1;
  const previewed = previewDecisionId ? scoped.find((x) => x.id === previewDecisionId) : undefined;
  return (
    <>
      <SetupCard
        title={DECISION_SLICES[kind].title}
        description={
          scoped.length === 0
            ? DECISION_SLICES[kind].empty
            : filtersActive
              ? `Showing ${filteredDecisions.length} of ${scoped.length}.`
              : `${scoped.length} waiting.`
        }
        action={
          <>
            {drafts.length > 0 && (
              <Button
                onClick={() => finalizeDecisions(drafts.map((d) => d.id))}
                pending={finalizing}
                variant="secondary"
              >
                {`Finalize all (${drafts.length})`}
              </Button>
            )}
            {finals.length > 0 && (
              <Tooltip content={skippedNote || null}>
                <span>
                  <Button
                    onClick={releaseAll}
                    pending={releasingAll} disabled={releasable.length === 0 || releasing.length > 0}
                  >
                    {`Release ${filtersActive ? "shown" : "all"} (${releasable.length})`}
                  </Button>
                </span>
              </Tooltip>
            )}
          </>
        }
      >
        {(showDomainFilter || showTypeFilter) && (
          <FilterBar
            columns={[
              ...(showDomainFilter
                ? [choiceFilter({ key: "domain", label: "Domain", icon: Layers, value: domainFilter === "all" ? null : domainFilter, options: availableDomains.map((v) => ({ value: v, label: v })), onChange: (v) => setDomainFilter(v ?? "all") })]
                : []),
              ...(showTypeFilter
                ? [choiceFilter({ key: "type", label: "Decision", icon: Gavel, value: typeFilter === "all" ? null : typeFilter, options: availableTypes.map((v) => ({ value: v, label: v })), onChange: (v) => setTypeFilter(v ?? "all") })]
                : []),
            ]}
            count={filterCountText(filteredDecisions.length, scoped.length, ["decision", "decisions"])}
          />
        )}
        {scoped.length > 0 && (
          <div className="flex flex-col gap-2">
            {filteredDecisions.map((d) => (
              <div key={d.id} className="flex flex-wrap items-center justify-between gap-3 rounded-os-item bg-popover px-4 py-3 border border-border">
                <div className="flex min-w-0 flex-col gap-0.5">
                  <span className="truncate text-sm font-semibold text-foreground">
                    {d.domainApplication.application.user.firstName} {d.domainApplication.application.user.lastName}
                  </span>
                  <span className="text-sm text-muted-foreground">
                    {[domainNameOf(d), `by ${d.madeBy.firstName} ${d.madeBy.lastName}`].filter(Boolean).join(" · ")}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {d.type === "Accepted" && ctx.startTermCandidates.length > 0 && (
                    <StartTermSelect
                      decision={d}
                      defaultCode={codeFor(null)}
                      missing={missingStartTerm(d)}
                      options={eligibleStartTerms(ctx.startTermCandidates, cycleTermSortKey)}
                      onChange={(termId) => setStartTerm(d, termId)}
                    />
                  )}
                  {kind !== "invites" && <Pill dot={DECISION_TONES[d.type] ?? "unset"}>{DECISION_STATUS_LABELS[d.type] ?? d.type}</Pill>}
                  {d.stage === "Draft" && <StatusTag word="Draft" />}
                  {rowActions(d)}
                </div>
              </div>
            ))}
            {filteredDecisions.length === 0 && (
              <NoResults title="No decisions match" onClear={clearFilters} className="py-6" />
            )}
          </div>
        )}
      </SetupCard>
      {previewed && (
        <DecisionEmailPreviewModal
          recipient={decisionPreviewRecipient(previewed)}
          type={previewed.type}
          email={ctx.hiringEmails[slotFor(previewed)] ?? null}
          slot={slotFor(previewed)}
          dates={{
            startTermCode: startTermCodeOf(previewed),
            offerRespondBy: ctx.offerRespondBy ? new Date(ctx.offerRespondBy) : null,
            waitlistRespondBy: ctx.waitlistRespondBy ? new Date(ctx.waitlistRespondBy) : null,
          }}
          onClose={() => setPreviewDecisionId(null)}
        />
      )}
    </>
  );
}

function StartTermSelect({
  decision,
  defaultCode,
  missing,
  options,
  onChange,
}: {
  decision: PendingDecision;
  defaultCode: string | null;
  missing: boolean;
  options: StartTermOption[];
  onChange: (termId: string) => void;
}) {
  const own = decision.domainApplication.application.startTermId ?? "";
  return (
    <Select
      ariaLabel={`Start term for ${decision.domainApplication.application.user.firstName}`}
      value={own}
      onChange={onChange}
      options={[
        { value: "", label: defaultCode ? `Cycle default (${defaultCode})` : "No start term" },
        ...options.map((t) => ({ value: t.id, label: t.code })),
      ]}
      size="sm"
      buttonClassName={cn("w-36", missing ? "text-destructive" : !own && "text-muted-foreground")}
    />
  );
}

export function DecisionsTab({
  cycleStatus,
  showFinalize,
  decisions,
  ctx,
  onComplete,
  acceptAfterCycle,
}: {
  cycleStatus: string;
  showFinalize: boolean;
  decisions: PendingDecisionsState;
  ctx: DecisionListContext;
  onComplete: () => void;
  /** Rows already added after the cycle; null hides the section. */
  acceptAfterCycle?: AddedAfterCycleRow[] | null;
}) {
  const os = useOsChrome();
  return (
    <>
      {showFinalize && (
        <NavSection id="finalize" title="Draft decisions">
          <DecisionList kind="finalize" decisions={decisions} ctx={ctx} />
        </NavSection>
      )}
      <NavSection id="release" title="Decisions to release">
        <DecisionList kind="outcomes" decisions={decisions} ctx={ctx} />
      </NavSection>
      {cycleStatus === "UnderReview" && (
        <NavSection id="complete" title="Complete the cycle">
          <section className={`${os.panel} ${os.panelPad} flex flex-wrap items-center justify-between gap-3`}>
            <div className="flex flex-col gap-1">
              <h3 className={os.sectionTitle}>Complete the cycle</h3>
              <p className={os.bodyText}>Once every decision is out, mark the cycle complete.</p>
            </div>
            <button type="button" onClick={onComplete} className={buttonClasses("secondary")}>
              Complete cycle
            </button>
          </section>
        </NavSection>
      )}
      {acceptAfterCycle && !ctx.confidentialityRequired && <AcceptAfterCycleSection ctx={ctx} added={acceptAfterCycle} />}
    </>
  );
}
