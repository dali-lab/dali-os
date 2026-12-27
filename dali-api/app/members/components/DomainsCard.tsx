import { useEffect, useRef, useState } from "react";
import { Link, useFetcher } from "react-router";
import { ArrowRight, MoreHorizontal, Plus } from "lucide-react";
import type { Level } from "~/admin/lib/eligibility";
import { Modal, ModalHeader } from "~/components/Modal";
import { modalCardClass, useOsChrome } from "~/components/os-chrome";
import { SectionHeading } from "~/components/SectionHeading";
import { Button } from "~/components/ui/Button";
import { useDialog } from "~/components/ui/dialog";
import { Menu, Select } from "~/components/ui/floating";
import { IconButton } from "~/components/ui/IconButton";
import { useUserTimeZone } from "~/hooks/useUserTimeZone";
import { cn } from "~/lib/cn";
import { formatDateShort } from "~/lib/display";
import type { LevelUpRequest } from "~/members/lib/level-up-request.server";
import type { ProfileMember } from "~/members/lib/profile-page.server";
import { PROFILE_CARD, TEXT_ACTION, TOUCH_TARGET } from "./profile-styles";

const LEVEL_LADDER = [
  { level: "P1", name: "Learner" },
  { level: "P2", name: "Doer" },
  { level: "P3", name: "Mentor" },
] as const;
type Rung = (typeof LEVEL_LADDER)[number];

const rankOf = (level: string) => LEVEL_LADDER.findIndex((l) => l.level === level);

/** The rung a request asks for in this domain, or null when it isn't above where they are. */
function requestedRung(request: LevelUpRequest | undefined, level: string): Rung | null {
  const rank = rankOf(level);
  if (!request || rank < 0) return null;
  const target = request.targetLevel ? rankOf(request.targetLevel) : rank + 1;
  return target > rank ? (LEVEL_LADDER[target] ?? null) : null;
}

export function DomainsCard({
  memberName,
  levelUpRequest,
  roleLabels = [],
  eligibilities,
  allDomains,
  canManage,
  isSelf = false,
  allowedLevels,
}: {
  memberName: string;
  isSelf?: boolean;
  levelUpRequest: LevelUpRequest | null;
  roleLabels?: string[];
  eligibilities: ProfileMember["domainEligibilities"];
  allDomains: Array<{ id: string; displayName: string }>;
  canManage: boolean;
  allowedLevels: readonly Level[];
}) {
  const [adding, setAdding] = useState(false);
  const addRef = useRef<HTMLButtonElement>(null);
  const wasAdding = useRef(false);
  useEffect(() => {
    if (wasAdding.current && !adding) addRef.current?.focus();
    wasAdding.current = adding;
  }, [adding]);
  const assigned = new Set(eligibilities.map((e) => e.domain.id));
  const available = allDomains.filter((d) => !assigned.has(d.id));
  const canChange = canManage && !isSelf;
  const canAdd = canChange && available.length > 0;
  const requestedIn = levelUpRequest
    ? (levelUpRequest.domainId ?? eligibilities.find((e) => e.level !== "P3")?.domain.id)
    : undefined;

  if (roleLabels.length === 0 && eligibilities.length === 0 && !canAdd) return null;

  return (
    <article className={PROFILE_CARD}>
      <SectionHeading
        title="Roles"
        info="P1 Learner, P2 Doer, P3 Mentor. Core sets the level in each domain, and it is the highest one a member can be staffed at."
        actions={
          canAdd &&
          !adding && (
            <Button ref={addRef} variant="secondary" size="sm" onClick={() => setAdding(true)}>
              <Plus className="size-icon-sm" aria-hidden />
              Add domain
            </Button>
          )
        }
      />
      <div className="flex flex-col">
        {roleLabels.map((r) => (
          <p key={r} className="border-b border-border py-3 text-sm font-medium text-foreground last:border-b-0">
            {r}
          </p>
        ))}
        {eligibilities.map((e) => (
          <EligibilityRow
            key={e.id}
            eligibility={e}
            canChange={canChange}
            allowedLevels={allowedLevels}
            request={e.domain.id === requestedIn ? (levelUpRequest ?? undefined) : undefined}
            memberName={memberName}
          />
        ))}
        {canAdd && adding && <AddEligibility domains={available} allowedLevels={allowedLevels} onDone={() => setAdding(false)} />}
      </div>
    </article>
  );
}

export function EligibilityRow({
  eligibility,
  canChange,
  allowedLevels,
  request,
  memberName = "",
}: {
  eligibility: ProfileMember["domainEligibilities"][number];
  /** Core, on someone else's profile. */
  canChange: boolean;
  allowedLevels: readonly Level[];
  request?: LevelUpRequest;
  memberName?: string;
}) {
  const [viewing, setViewing] = useState(false);
  const setFetcher = useFetcher<{ error?: string } | null>();
  const removeFetcher = useFetcher<{ error?: string } | null>();
  const { confirm } = useDialog();
  const domain = eligibility.domain.displayName;
  const index = allowedLevels.indexOf(eligibility.level as Level);
  const up = index >= 0 ? allowedLevels[index + 1] : undefined;
  const down = index > 0 ? allowedLevels[index - 1] : undefined;
  const rank = rankOf(eligibility.level);
  const asked = requestedRung(request, eligibility.level);
  const named = (level: Level) => [level, LEVEL_LADDER[rankOf(level)]?.name].filter(Boolean).join(" ");
  const busy = setFetcher.state !== "idle" || removeFetcher.state !== "idle";
  const error = setFetcher.data?.error ?? removeFetcher.data?.error;

  const setLevel = (level: Level) =>
    void setFetcher.submit({ intent: "set-eligibility-level", domainId: eligibility.domain.id, level }, { method: "post" });

  async function remove() {
    const ok = await confirm({
      title: `Remove ${domain}?`,
      description: "They can't be staffed in this domain until it's added back.",
      confirmLabel: "Remove",
      tone: "destructive",
    });
    if (ok) void removeFetcher.submit({ intent: "remove-eligibility", eligibilityId: eligibility.id }, { method: "post" });
  }

  return (
    <div className="flex flex-col gap-2.5 border-b border-border py-3 last:border-b-0 last:pb-0">
      {asked && request && viewing && (
        <LevelUpModal
          memberName={memberName}
          domain={domain}
          request={request}
          from={named(eligibility.level as Level)}
          to={asked}
          canDecide={canChange}
          onClose={() => setViewing(false)}
          onPromote={() => {
            setLevel(asked.level);
            setViewing(false);
          }}
        />
      )}
      <div className="flex min-h-7 items-center gap-2">
        <span className="min-w-0 flex-1 text-sm font-semibold text-foreground">
          {domain}
          {rank < 0 && <span className="font-normal text-muted-foreground"> · {eligibility.level}</span>}
        </span>
        {canChange && (
          <Menu
            align="right"
            ariaLabel={`${domain} role`}
            trigger={<IconButton label={`Change ${domain} role`} tooltip="Change role" icon={MoreHorizontal} pending={busy} />}
          >
            {up && <Menu.Item onSelect={() => setLevel(up)}>{`Promote to ${named(up)}`}</Menu.Item>}
            {down && <Menu.Item onSelect={() => setLevel(down)}>{`Demote to ${named(down)}`}</Menu.Item>}
            <Menu.Item destructive onSelect={() => void remove()}>
              {`Remove from ${domain}`}
            </Menu.Item>
          </Menu>
        )}
      </div>
      <div className="flex items-center gap-1" aria-hidden>
        {LEVEL_LADDER.map((l, i) => (
          <span
            key={l.level}
            className={cn(
              "h-1.5 flex-1 rounded-full",
              i <= rank ? "bg-os-accent" : asked?.level === l.level ? "bg-os-amber" : "bg-os-container-hi",
            )}
          />
        ))}
      </div>
      <ul className="flex justify-between gap-2 text-xs" aria-label={`${domain} level`}>
        {LEVEL_LADDER.map((l) =>
          asked?.level === l.level ? (
            <li key={l.level} className="flex flex-col items-end gap-0.5">
              <span className="font-medium text-os-amber">{l.level} · requested</span>
              <button type="button" onClick={() => setViewing(true)} className={cn(TEXT_ACTION, TOUCH_TARGET)}>
                View response
              </button>
            </li>
          ) : (
            <li
              key={l.level}
              aria-current={l.level === eligibility.level || undefined}
              className={l.level === eligibility.level ? "font-semibold text-foreground" : "text-muted-foreground"}
            >
              {l.level} {l.name}
            </li>
          ),
        )}
      </ul>
      {error && (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}

/** Someone's answers to a form, question by question. */
export function AnswerList({ answers }: { answers: Array<{ label: string; value: string }> }) {
  if (answers.length === 0) return <p className="text-sm text-os-muted">No answers recorded.</p>;
  return (
    <dl className="flex flex-col">
      {answers.map((a, i) => (
        <div key={i} className="flex flex-col gap-1 border-b border-border py-3 last:border-b-0">
          <dt className="text-sm font-medium text-muted-foreground">{a.label}</dt>
          <dd className={cn("whitespace-pre-line wrap-anywhere text-sm", a.value ? "text-foreground" : "text-os-muted")}>
            {a.value || "No answer"}
          </dd>
        </div>
      ))}
    </dl>
  );
}

function LevelUpModal({
  memberName,
  domain,
  request,
  from,
  to,
  canDecide,
  onClose,
  onPromote,
}: {
  memberName: string;
  domain: string;
  canDecide: boolean;
  request: LevelUpRequest;
  from: string;
  to: Rung;
  onClose: () => void;
  onPromote: () => void;
}) {
  const timeZone = useUserTimeZone();
  return (
    <Modal open onClose={onClose} labelledBy="level-up-title" containerClassName={modalCardClass("small")}>
      <ModalHeader
        titleId="level-up-title"
        title="Level-up request"
        subtitle={`${memberName} · ${domain} · ${formatDateShort(request.submittedAt, timeZone)}`}
        onClose={onClose}
      />
      <div className="flex flex-col gap-4">
        <p className="flex items-center gap-3 rounded-os-item bg-os-well px-3.5 py-3 text-sm">
          <span className="text-muted-foreground">{from}</span>
          <ArrowRight className="size-icon text-foreground" aria-label="to" />
          <span className="font-semibold text-foreground">
            {to.level} {to.name}
          </span>
        </p>
        <AnswerList answers={request.answers} />
        {canDecide && (
          <div className="flex items-center justify-between gap-2">
            <Link to="/core/level-up" className={cn("text-sm", TEXT_ACTION)}>
              Open in Core
            </Link>
            <Button onClick={onPromote}>Promote to {to.level}</Button>
          </div>
        )}
      </div>
    </Modal>
  );
}

function AddEligibility({
  domains,
  allowedLevels,
  onDone,
}: {
  domains: Array<{ id: string; displayName: string }>;
  allowedLevels: readonly Level[];
  onDone: () => void;
}) {
  const { fieldLabel, formClass } = useOsChrome();
  const fetcher = useFetcher<{ error?: string } | null>();
  const [domainId, setDomainId] = useState("");
  const [level, setLevel] = useState<Level>("P1");
  const submitting = fetcher.state !== "idle";
  const wasSubmitting = useRef(false);
  const formRef = useRef<HTMLFormElement>(null);

  useEffect(() => {
    formRef.current?.querySelector<HTMLButtonElement>("button")?.focus();
  }, []);

  useEffect(() => {
    if (submitting) {
      wasSubmitting.current = true;
    } else if (wasSubmitting.current) {
      wasSubmitting.current = false;
      if (!fetcher.data?.error) onDone();
    }
  }, [submitting, fetcher.data, onDone]);

  return (
    <fetcher.Form
      ref={formRef}
      method="post"
      className={cn("flex flex-col gap-3 pt-3", formClass)}
      onKeyDown={(e) => {
        // An open Select's list sits outside the form, and its Escape is its own.
        if (e.key === "Escape" && formRef.current?.contains(e.target as Node)) onDone();
      }}
    >
      <input type="hidden" name="intent" value="add-eligibility" />
      <div className="flex items-end gap-2">
        <label className={cn(fieldLabel, "min-w-0 flex-1")}>
          <span>Domain</span>
          <Select
            name="domainId"
            value={domainId}
            onChange={setDomainId}
            placeholder="Select a domain…"
            required
            options={domains.map((d) => ({ value: d.id, label: d.displayName }))}
          />
        </label>
        <label className={fieldLabel}>
          <span>Level</span>
          <Select
            name="level"
            value={level}
            onChange={(v) => setLevel(v as Level)}
            options={allowedLevels.map((l) => ({ value: l, label: l }))}
          />
        </label>
      </div>
      {fetcher.data?.error && !submitting && (
        <p role="alert" className="text-xs text-destructive">
          {fetcher.data.error}
        </p>
      )}
      <div className="flex items-center justify-end gap-2">
        <Button variant="ghost" size="sm" onClick={onDone}>
          Cancel
        </Button>
        <Button type="submit" size="sm" pending={submitting} disabledReason={!domainId && "Select a domain first."}>
          Add
        </Button>
      </div>
    </fetcher.Form>
  );
}
