// The application record's editable properties, the first sections of the
// Details tab in both PartnerApplicationModal and the full detail page. Saves route through
// the detail route's action intents (see partner-detail-fetch.ts for why a
// plain fetch(), not a <Form>/fetcher, is what lets this work from the modal
// too) except Stage, which the design calls out as posting straight to the
// status endpoint, and Domains, which go through their own existing API
// routes.

import { EMPTY_VALUE } from "~/components/ui/EmptyValue";
import { useEffect, useRef, useState } from "react";
import { personOption } from "~/components/ui/PersonPicker";
import { Link } from "react-router";
import { Plus, X } from "lucide-react";
import { Select, MultiSelect } from "~/components/ui/floating";
import { DateField } from "~/components/ui/DateField";
import { Button } from "~/components/ui/Button";
import { IconButton } from "~/components/ui/IconButton";
import { useDialog } from "~/components/ui/dialog";
import { useToast } from "~/components/ui/toast";
import {
  PARTNER_SOURCE_LABELS,
  PARTNER_STAGES,
  PARTNER_STAGE_LABELS,
  type PartnerStage,
} from "../../lib/partner-application";
import type { ApplicationDetail } from "../../lib/partner-application-detail";
import type { PartnerContractStatus } from "../../lib/partner-contract.server";
import type { ProjectFundingType } from "~/lib/chart-string";
import { postPartnerApplicationIntent } from "../../lib/partner-detail-fetch";
import { ContractPanel } from "./ContractPanel";
import { FinancePanel } from "./FinancePanel";
import { RAIL_CONTROL, RAIL_LINK, RailField, RailGroup } from "./rail";
import { PANEL_FIELD, PanelFact, PanelRow } from "~/components/PanelField";
import { formatDateShort } from "~/lib/display";
import { cn } from "~/lib/cn";
import { TextInput } from "~/components/ui/TextInput";

// Moving here skips the stage's email, unlike the Accept and Reject actions.
const SILENT_DECISION_STAGES = new Set<PartnerStage>(["Accepted", "Rejected"]);

// Only the fields this panel actually reads — a Pick rather than the full
// ApplicationDetail so the full detail page (whose loader shapes target
// terms differently — {termId, code} there, {id, code} here) can adapt a
// small projection instead of reshaping its own loader return for every
// other consumer in that file.
export type PropertyRailApplication = Pick<
  ApplicationDetail,
  | "id"
  | "stage"
  | "applicant"
  | "partner"
  | "resultingProjectId"
  | "piUserId"
  | "source"
  | "nextStep"
  | "nextStepDueAt"
  | "holdUntil"
  | "targetTerms"
  | "summary"
  | "domains"
  | "fundingType"
  | "feeCents"
  | "legalEntityName"
  | "legalEntityAddress"
  | "paymentSchedule"
  | "sowState"
  | "contractBindingId"
>;

export function PropertyRail({
  application,
  canEdit,
  domainOptions,
  termOptions,
  contract,
  contractDocuments,
  coreMembers = [],
  onChanged,
  sections = "all",
}: {
  application: PropertyRailApplication;
  canEdit: boolean;
  /** Domains not yet attached to this application — the "add scope" picker. */
  domainOptions: { id: string; name: string }[];
  termOptions: { id: string; code: string }[];
  contract: PartnerContractStatus;
  /** PartnerContract-kind SigningDocuments with a published version — empty when the viewer can't edit. */
  contractDocuments: { id: string; title: string }[];
  /** PI picker options; only the "status" sections read them. */
  coreMembers?: { userId: string; name: string; photoUrl?: string | null }[];
  onChanged: () => void;
  /** Which groups to render: the modal keeps "status" (Status / People /
   *  Terms and team) in its sidebar and mounts "deal" (Contract / Deal terms)
   *  in the Details tab so the sidebar stays short. */
  sections?: "all" | "status" | "deal";
}) {
  const [stageBusy, setStageBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const dialog = useDialog();

  async function changeStage(next: PartnerStage) {
    if (SILENT_DECISION_STAGES.has(next)) {
      const ok = await dialog.confirm({
        title: `Move to ${PARTNER_STAGE_LABELS[next]}?`,
        description: "This doesn't email the partner. Use Accept or Reject to notify them.",
        confirmLabel: "Move anyway",
      });
      if (!ok) return;
    }
    setStageBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/partner-applications/${application.id}/status`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ stage: next }),
      });
      if (!res.ok) {
        const j = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(j.error ?? `Request failed: ${res.status}`);
      }
      onChanged();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't change stage.");
    } finally {
      setStageBusy(false);
    }
  }

  async function run(intent: string, fields: Record<string, string | string[] | null>) {
    setError(null);
    const res = await postPartnerApplicationIntent(application.id, intent, fields);
    if (!res.ok) {
      setError(res.error ?? "Couldn't save.");
      return false;
    }
    onChanged();
    return true;
  }

  const showStatus = sections !== "deal";
  const showDeal = sections !== "status";

  return (
    <>
      {showStatus && (
      <>
      <RailGroup title="Status">
        {error && <p className="text-sm text-destructive">{error}</p>}
        <PanelRow label="Stage">
          <Select
            value={application.stage}
            disabled={!canEdit || stageBusy}
            onChange={(v) => void changeStage(v as PartnerStage)}
            options={PARTNER_STAGES.map((s) => ({ value: s, label: PARTNER_STAGE_LABELS[s] }))}
            ariaLabel="Stage"
            buttonClassName={PANEL_FIELD}
            bare
          />
        </PanelRow>
        <NextStepField application={application} canEdit={canEdit} run={run} />
        <PausedUntilField application={application} canEdit={canEdit} run={run} />
        {application.resultingProjectId && (
          <PanelRow label="Project">
            <Link to={`/projects/${application.resultingProjectId}`} className={cn("min-w-0 truncate text-sm", RAIL_LINK)}>
              Open project
            </Link>
          </PanelRow>
        )}
      </RailGroup>

      <RailGroup title="People">
        <PanelRow label="Contact">
          <div className="flex min-w-0 flex-col">
          <Link to={`/core/partners/contacts/${application.applicant.id}`} className={cn("min-w-0 truncate text-sm", RAIL_LINK)}>
            {application.applicant.name}
          </Link>
          {application.applicant.email && (
            <span className="min-w-0 truncate text-xs text-muted-foreground">{application.applicant.email}</span>
          )}
          </div>
        </PanelRow>
        <PanelRow label="Organization">
          {application.partner ? (
            <Link to={`/core/partners/orgs/${application.partner.id}`} className={cn("min-w-0 truncate text-sm", RAIL_LINK)}>
              {application.partner.name}
            </Link>
          ) : (
            <PanelFact />
          )}
        </PanelRow>
        {!application.resultingProjectId && (
          <PanelRow label="PI">
            <Select
              value={application.piUserId ?? ""}
              disabled={!canEdit}
              onChange={(v) => void run("pi", { piUserId: v || null })}
              options={[
                { value: "", label: "No PI" },
                ...coreMembers.map((m) => personOption({ id: m.userId, name: m.name, photoUrl: m.photoUrl })),
              ]}
              ariaLabel="PI"
              buttonClassName={PANEL_FIELD}
              bare
            />
          </PanelRow>
        )}
        <PanelRow label="Source">
          <PanelFact>{PARTNER_SOURCE_LABELS[application.source] ?? application.source}</PanelFact>
        </PanelRow>
      </RailGroup>

      <RailGroup title="Terms and team">
        <PanelRow label="Target terms">
          <TargetTermsSelect application={application} canEdit={canEdit} termOptions={termOptions} run={run} />
        </PanelRow>
        <DomainsField
          applicationId={application.id}
          domains={application.domains}
          availableDomains={domainOptions}
          canEdit={canEdit}
          onChanged={onChanged}
        />
      </RailGroup>
      </>
      )}

      {showDeal && (
      <>
      <RailGroup title="Contract">
        <ContractPanel
          applicationId={application.id}
          status={contract}
          documents={contractDocuments}
          canSend={canEdit}
          onChanged={onChanged}
          compact
        />
      </RailGroup>

      <RailGroup title="Deal terms">
        <FinancePanel
          applicationId={application.id}
          fundingType={application.fundingType as ProjectFundingType | null}
          feeCents={application.feeCents}
          legalEntityName={application.legalEntityName}
          legalEntityAddress={application.legalEntityAddress}
          paymentSchedule={application.paymentSchedule}
          canEdit={canEdit}
          onChanged={onChanged}
        />
      </RailGroup>
      </>
      )}
    </>
  );
}

type RunFn = (intent: string, fields: Record<string, string | string[] | null>) => Promise<boolean>;

const sameIds = (a: string[], b: string[]) => a.length === b.length && a.every((id) => b.includes(id));

function TargetTermsSelect({
  application,
  canEdit,
  termOptions,
  run,
}: {
  application: PropertyRailApplication;
  canEdit: boolean;
  termOptions: { id: string; code: string }[];
  run: RunFn;
}) {
  const toast = useToast();
  const saved = application.targetTerms.map((t) => t.id);
  const [picked, setPicked] = useState<string[] | null>(null);
  const queued = useRef<string[] | null>(null);
  const [saving, setSaving] = useState(false);

  // A reload from an earlier save can land after a later pick, so the picks stay until the server has them.
  const caughtUp = picked !== null && sameIds(picked, saved);
  useEffect(() => {
    if (caughtUp && !saving) setPicked(null);
  }, [caughtUp, saving]);

  async function pick(ids: string[]) {
    setPicked(ids);
    queued.current = ids;
    if (saving) return;
    setSaving(true);
    while (queued.current) {
      const next: string[] = queued.current;
      queued.current = null;
      const ok = await run("details", { summary: application.summary ?? "", targetTermId: next });
      if (!ok && !queued.current) {
        toast.error("Couldn't save target terms.");
        setPicked(null);
      }
    }
    setSaving(false);
  }

  return (
    <MultiSelect
      values={picked ?? saved}
      disabled={!canEdit}
      onChange={(ids) => void pick(ids)}
      options={termOptions.map((t) => ({ value: t.id, label: t.code }))}
      ariaLabel="Target terms"
      placeholder="None"
      emptyLabel="No terms"
      buttonClassName={PANEL_FIELD}
      bare
    />
  );
}

function NextStepField({
  application,
  canEdit,
  run,
}: {
  application: PropertyRailApplication;
  canEdit: boolean;
  run: RunFn;
}) {
  const [nextStep, setNextStep] = useState(application.nextStep ?? "");
  const [dueDate, setDueDate] = useState(
    application.nextStepDueAt ? application.nextStepDueAt.slice(0, 10) : "",
  );
  const [busy, setBusy] = useState(false);
  // Remounts the field once it saves, so the dialog stops counting its text as unsaved.
  const [saves, setSaves] = useState(0);

  async function save() {
    setBusy(true);
    setSaves((n) => n + 1);
    await run("next-step", {
      nextStep: nextStep.trim() || null,
      nextStepDueAt: dueDate ? `${dueDate}T00:00:00.000Z` : null,
    });
    setBusy(false);
  }

  if (!canEdit) {
    return (
      <PanelRow label="Next step">
        <PanelFact>
          {application.nextStep &&
            `${application.nextStep}${application.nextStepDueAt ? `, due ${formatDateShort(application.nextStepDueAt, "UTC")}` : ""}`}
        </PanelFact>
      </PanelRow>
    );
  }

  return (
    <>
      <PanelRow label="Next step">
        <TextInput
          key={saves}
          size="sm"
          variant="quiet"
          type="text"
          value={nextStep}
          onChange={(e) => setNextStep(e.target.value)}
          onBlur={save}
          disabled={busy}
          placeholder="What's next?"
          aria-label="Next step"
          className="-ml-2"
        />
      </PanelRow>
      <PanelRow label="Due">
        <DateField
          mode="date"
          value={dueDate}
          onChange={(v) => {
            setDueDate(v);
            void run("next-step", {
              nextStep: nextStep.trim() || null,
              nextStepDueAt: v ? `${v}T00:00:00.000Z` : null,
            });
          }}
          ariaLabel="Next step due date"
          placeholder="Set a date"
          className="w-52 max-w-full"
          buttonClassName={PANEL_FIELD}
          bare
        />
      </PanelRow>
    </>
  );
}

function PausedUntilField({
  application,
  canEdit,
  run,
}: {
  application: PropertyRailApplication;
  canEdit: boolean;
  run: RunFn;
}) {
  const [holdUntil, setHoldUntil] = useState(
    application.holdUntil ? application.holdUntil.slice(0, 10) : "",
  );

  if (!canEdit) {
    return (
      <PanelRow label="Paused until">
        <PanelFact>{application.holdUntil && formatDateShort(application.holdUntil, "UTC")}</PanelFact>
      </PanelRow>
    );
  }

  return (
    <PanelRow label="Paused until">
        <DateField
          mode="date"
          value={holdUntil}
          onChange={(v) => {
            setHoldUntil(v);
            void run("hold", { holdUntil: v ? `${v}T00:00:00.000Z` : null });
          }}
          ariaLabel="Paused until"
          placeholder="Not paused"
          className="w-52 max-w-full"
          buttonClassName={PANEL_FIELD}
          bare
        />
        {holdUntil && (
          <IconButton
            label="Resume now"
            icon={X}
            className="relative z-10"
            onClick={() => {
              setHoldUntil("");
              void run("hold", { holdUntil: null });
            }}
          />
        )}
    </PanelRow>
  );
}

function TeamSizeInput({
  domain,
  disabled,
  onSave,
}: {
  domain: ApplicationDetail["domains"][number];
  disabled: boolean;
  onSave: (expectedMembers: number) => void;
}) {
  const [sent, setSent] = useState<number | null>(null);
  useEffect(() => setSent(null), [domain.expectedMembers]);
  const shown = sent ?? domain.expectedMembers;
  return (
    <TextInput
      key={shown}
      size="sm"
      variant="quiet"
      align="right"
      type="number"
      min={0}
      defaultValue={shown}
      disabled={disabled}
      onBlur={(e) => {
        const n = Math.max(0, Math.floor(Number(e.target.value) || 0));
        setSent(n);
        if (n !== domain.expectedMembers) onSave(n);
      }}
      aria-label={`Expected members for ${domain.domainName}`}
      className="w-14"
    />
  );
}

export function DomainsField({
  applicationId,
  domains,
  availableDomains,
  canEdit,
  onChanged,
}: {
  applicationId: string;
  domains: ApplicationDetail["domains"];
  availableDomains: { id: string; name: string }[];
  canEdit: boolean;
  onChanged: () => void;
}) {
  const dialog = useDialog();
  const [adding, setAdding] = useState(false);
  const [newDomainId, setNewDomainId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function addDomain() {
    if (!newDomainId) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/partner-applications/${applicationId}/domains`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ domainId: newDomainId }),
      });
      if (!res.ok) {
        const j = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(j.error ?? `Request failed: ${res.status}`);
      }
      setAdding(false);
      setNewDomainId("");
      onChanged();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't add that domain.");
    } finally {
      setBusy(false);
    }
  }

  async function setExpectedMembers(domainRowId: string, expectedMembers: number, expectedChallenges: unknown) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/partner-application-domains/${domainRowId}`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ expectedMembers, expectedChallenges }),
      });
      if (!res.ok) {
        const j = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(j.error ?? `Request failed: ${res.status}`);
      }
      onChanged();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't save.");
    } finally {
      setBusy(false);
    }
  }

  async function removeDomain(domainRowId: string, name: string) {
    const ok = await dialog.confirm({
      title: `Remove ${name}?`,
      description: "Its team size and challenge count are removed too.",
      confirmLabel: "Remove",
      tone: "destructive",
    });
    if (!ok) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/partner-application-domains/${domainRowId}`, {
        method: "DELETE",
        credentials: "include",
      });
      if (!res.ok) {
        const j = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(j.error ?? `Request failed: ${res.status}`);
      }
      onChanged();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't remove that domain.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <RailField label="Domains and team size">
      <div className="flex flex-col gap-2">
        {error && <p className="text-xs text-destructive">{error}</p>}
        {domains.length === 0 && <p>{EMPTY_VALUE}</p>}
        {domains.map((d) => (
          <div key={d.id} className="flex items-center gap-2">
            <span className="min-w-0 flex-1 truncate">{d.domainName}</span>
            {canEdit ? (
              <TeamSizeInput domain={d} disabled={busy} onSave={(n) => void setExpectedMembers(d.id, n, d.expectedChallenges)} />
            ) : (
              <span className="text-muted-foreground">{d.expectedMembers}</span>
            )}
            {canEdit && (
              <IconButton
                label={`Remove ${d.domainName}`}
                icon={X}
                tone="destructive"
                onClick={() => void removeDomain(d.id, d.domainName)}
                disabled={busy}
              />
            )}
          </div>
        ))}
        {canEdit && availableDomains.length > 0 && (
          adding ? (
            <div className="flex items-center gap-2">
              <Select
                value={newDomainId}
                onChange={setNewDomainId}
                placeholder="Choose a domain"
                options={availableDomains.map((d) => ({ value: d.id, label: d.name }))}
                ariaLabel="Domain to add"
                buttonClassName={RAIL_CONTROL} bare
              />
              <Button variant="secondary" size="sm" onClick={() => void addDomain()} pending={busy} disabled={!newDomainId}>
                Add
              </Button>
              <IconButton label="Cancel" icon={X} onClick={() => setAdding(false)} />
            </div>
          ) : (
            <Button variant="secondary" size="sm" className="self-start" onClick={() => setAdding(true)}>
              <Plus className="size-icon-sm" aria-hidden /> Add domain
            </Button>
          )
        )}
      </div>
    </RailField>
  );
}
