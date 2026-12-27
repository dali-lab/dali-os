import type { ReactNode, SyntheticEvent } from "react";
import { MoreHorizontal } from "lucide-react";
import { Avatar } from "~/components/ui/Avatar";
import { Button } from "~/components/ui/Button";
import { Menu } from "~/components/ui/floating";
import { IconButton } from "~/components/ui/IconButton";
import { Pill } from "~/components/ui/Pill";
import { cn } from "~/lib/cn";
import { fullName as buildFullName } from "~/lib/display";
import type { Level } from "~/lib/level";
import { UNASSIGNED, type MemberCardModel } from "../lib/staffing-board";
import { DomainLevelControl } from "./DomainLevelControl";
import { RoleSelect } from "./RoleSelect";
import { STAFFING_MENU_BUTTON } from "./staffing-controls";

type Target = { key: string; label: string };

type Props = {
  card: MemberCardModel;
  projectNames: Record<string, string>;
  onOpenBid: () => void;
  mentorLine?: string | null;
  /** False for read-only viewers: no drag, no menu, and domains as plain text. */
  canManage: boolean;
  dragHandleProps: Record<string, unknown>;
  isDragging: boolean;
  onRemove?: () => void;
  moveTargets?: Target[];
  onMove?: (columnKey: string) => void;
  alsoPlaceTargets?: Target[];
  onAlsoPlace?: (projectId: string) => void;
  allDomains?: { id: string; name: string }[];
  onChangeDomainLevel?: (domainId: string, level: Level) => void;
  onAddDomain?: (domainId: string, level: Level) => void;
  onToggleAssignmentDomain?: (domainId: string) => void;
  /** Leave out where a card has no mentorship role to set. */
  isMentor?: boolean;
  onChangeRole?: (isMentor: boolean) => void;
  /** Accept a placed possible hire off the waitlist. */
  onAccept?: () => void;
};

const stop = (e: SyntheticEvent) => e.stopPropagation();

/** Keeps a press on a control, or in the panel it opens, from dragging the card or opening the bid. */
function CardControls({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <div
      className={cn("cursor-default", className)}
      onClick={stop}
      onKeyDown={stop}
      onPointerDown={stop}
      onMouseDown={stop}
      onTouchStart={stop}
    >
      {children}
    </div>
  );
}

export function MemberCard(props: Props) {
  const { card, onOpenBid, canManage, dragHandleProps, isDragging } = props;
  const fullName = buildFullName(card);

  if (card.isExternalMentor) {
    return (
      <div className="flex select-none flex-col gap-2 rounded-os-item border border-border bg-popover p-2.5">
        <CardHeader {...props} fullName={fullName} />
        <Pill className="self-start">
          External mentor
        </Pill>
        <DomainText card={card} />
        <MentorLine text={props.mentorLine} />
      </div>
    );
  }

  const stale = (card.possibleHire?.staleDomainIds.length ?? 0) > 0;
  return (
    <div
      {...(canManage ? dragHandleProps : {})}
      onClick={onOpenBid}
      role="group"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onOpenBid();
        }
      }}
      aria-label={`View ${fullName}'s bid`}
      className={cn(
        "flex select-none flex-col gap-2 rounded-os-item border bg-popover p-2.5",
        card.possibleHire
          ? stale
            ? "border-dashed border-os-amber"
            : "border-dashed border-os-container-hi"
          : "border-border",
        canManage ? "cursor-grab active:cursor-grabbing" : "cursor-pointer",
        isDragging
          ? "opacity-40"
          : "transition-shadow hover:shadow-[0_6px_16px_-10px_var(--color-os-shadow)]",
      )}
    >
      <CardHeader {...props} fullName={fullName} />
      {card.possibleHire ? (
        <PossibleHireBody card={card} onAccept={props.onAccept} />
      ) : (
        <MemberBody {...props} fullName={fullName} />
      )}
    </div>
  );
}

function CardHeader({
  card,
  fullName,
  projectNames,
  canManage,
  onOpenBid,
  onRemove,
  moveTargets = [],
  onMove,
  alsoPlaceTargets = [],
  onAlsoPlace,
}: Props & { fullName: string }) {
  const applicationId = card.possibleHire?.entries[0]?.domainApplicationId;
  const removeFrom = card.columnKey === UNASSIGNED ? "the board" : projectNames[card.columnKey] ?? "this project";
  return (
    <div className="flex items-center gap-2">
      <Avatar photoUrl={card.photoUrl} name={fullName} size="sm" userId={card.userId} />
      <span className="min-w-0 flex-1 truncate text-sm font-semibold text-foreground">{fullName}</span>
      {canManage && (
        <CardControls className="flex">
          <Menu
            align="right"
            ariaLabel={`Actions for ${fullName}`}
            trigger={
              <IconButton label={`Actions for ${fullName}`} icon={MoreHorizontal} className={STAFFING_MENU_BUTTON} />
            }
          >
            {!card.isExternalMentor && <Menu.Item onSelect={onOpenBid}>Open bid</Menu.Item>}
            {applicationId && (
              <Menu.LinkItem to={`/hiring/applications/${applicationId}`}>Open application</Menu.LinkItem>
            )}
            {onMove && moveTargets.length > 0 && (
              <TargetMenu label="Move to" targets={moveTargets} onPick={onMove} />
            )}
            {onAlsoPlace && alsoPlaceTargets.length > 0 && (
              <TargetMenu label="Also place on" targets={alsoPlaceTargets} onPick={onAlsoPlace} />
            )}
            {onRemove && (
              <Menu.Item destructive onSelect={onRemove}>
                {`Remove from ${removeFrom}`}
              </Menu.Item>
            )}
          </Menu>
        </CardControls>
      )}
    </div>
  );
}

function TargetMenu({ label, targets, onPick }: { label: string; targets: Target[]; onPick: (key: string) => void }) {
  return (
    <Menu.Sub label={label}>
      {targets.map((t) => (
        <Menu.Item key={t.key} onSelect={() => onPick(t.key)}>
          {t.label}
        </Menu.Item>
      ))}
    </Menu.Sub>
  );
}

function MemberBody({
  card,
  fullName,
  projectNames,
  canManage,
  allDomains = [],
  onChangeDomainLevel,
  onAddDomain,
  onToggleAssignmentDomain,
  isMentor,
  onChangeRole,
  mentorLine,
}: Props & { fullName: string }) {
  const editable = canManage && onChangeDomainLevel && onAddDomain;
  return (
    <>
      {(card.unresolvedBid || card.manuallyAdded) && (
        <div className="flex flex-wrap gap-1">
          {card.unresolvedBid && (
            <Pill dot="waiting">
              Bid unresolved
            </Pill>
          )}
          {card.manuallyAdded && (
            <Pill dot="unset">
              Added by hand
            </Pill>
          )}
        </div>
      )}
      {editable ? (
        <CardControls className="flex max-w-full flex-wrap gap-1 self-start">
          <DomainLevelControl
            memberName={fullName}
            domains={card.domainLevels}
            allDomains={allDomains}
            placement={
              onToggleAssignmentDomain && {
                projectName: projectNames[card.columnKey] ?? "this project",
                domainIds: card.assignmentDomainIds,
                onToggle: onToggleAssignmentDomain,
              }
            }
            onChangeLevel={onChangeDomainLevel}
            onAddDomain={onAddDomain}
          />
          {isMentor !== undefined && onChangeRole && (
            <RoleSelect memberName={fullName} isMentor={isMentor} onChange={onChangeRole} />
          )}
        </CardControls>
      ) : (
        <DomainText card={card} />
      )}
      <MentorLine text={mentorLine} />
      <Bids card={card} projectNames={projectNames} />
    </>
  );
}

function MentorLine({ text }: { text?: string | null }) {
  return text ? <p className="text-xs text-muted-foreground">{text}</p> : null;
}

function DomainText({ card }: { card: MemberCardModel }) {
  const placed = card.domainLevels.filter((d) => card.assignmentDomainIds.includes(d.domainId));
  const shown = placed.length > 0 ? placed : card.domainLevels;
  return (
    <p className="text-xs text-muted-foreground">
      {shown.length > 0 ? shown.map((d) => `${d.domainName} ${d.level}`).join(", ") : "No domains yet"}
    </p>
  );
}

function Bids({ card, projectNames }: { card: MemberCardModel; projectNames: Record<string, string> }) {
  if (card.topPreferences.length === 0) {
    return (
      <p className="text-xs text-muted-foreground">
        {card.unresolvedBid ? "No pick matched an open role" : "No project bids"}
      </p>
    );
  }
  return (
    <ol className="flex flex-col gap-0.5 text-xs text-muted-foreground">
      {card.topPreferences.map((p) => (
        <li key={`${p.projectId}-${p.rank}`} className="flex gap-1.5">
          <span className="font-bold tabular-nums">{p.rank}</span>
          <span className="min-w-0 truncate">{projectNames[p.projectId] ?? p.projectId}</span>
        </li>
      ))}
    </ol>
  );
}

function PossibleHireBody({ card, onAccept }: { card: MemberCardModel; onAccept?: () => void }) {
  const hire = card.possibleHire!;
  const placed = card.columnKey !== UNASSIGNED;
  if (hire.staleDomainIds.length > 0) {
    const names = card.domainLevels
      .filter((d) => hire.staleDomainIds.includes(d.domainId))
      .map((d) => d.domainName)
      .join(", ");
    return <p className="text-xs text-os-amber">{`No longer on the ${names} waitlist. Remove to finalize.`}</p>;
  }
  const shown = placed ? hire.entries.filter((e) => card.assignmentDomainIds.includes(e.domainId)) : hire.entries;
  const others = hire.entries.filter((e) => !shown.includes(e));
  const rank = shown.length > 0 ? Math.min(...shown.map((e) => e.rank)) : null;
  const waitlist = rank === null ? "" : `#${rank} on the waitlist`;
  return (
    <div className="flex flex-col items-start gap-1.5" data-testid="possible-hire">
      <p className="text-xs font-semibold text-[var(--os-role-violet-ink)]">
        {placed ? ["Possible hire", waitlist].filter(Boolean).join(", ") : waitlist}
      </p>
      <p className="text-xs text-muted-foreground">
        {shown.map((e) => `${e.domainName} P1${shown.length > 1 ? ` (#${e.rank})` : ""}`).join(", ")}
        {others.length > 0 && `. Also waitlisted in ${others.map((e) => e.domainName).join(", ")}`}
      </p>
      {placed && onAccept && (
        <CardControls>
          <Button size="sm" onClick={onAccept}>
            Accept
          </Button>
        </CardControls>
      )}
    </div>
  );
}
