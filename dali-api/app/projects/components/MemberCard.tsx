import { useState, type ReactNode } from "react";
import { ArrowRightLeft, ArrowUp, GraduationCap, Minus, Plus } from "lucide-react";
import { Link } from "react-router";
import { IconButton } from "~/components/ui/IconButton";
import { Button } from "~/components/ui/Button";
import { fullName as buildFullName } from "~/lib/display";
import { Avatar } from "~/components/ui/Avatar";
import { osRoleChipClass } from "~/components/DomainChips";
import { ALL_LEVELS, type Level } from "~/lib/level";
import { UNASSIGNED, type DomainLevel, type MemberCardModel } from "../lib/staffing-board";
import { Menu, Select, Tooltip, InfoTip } from "~/components/ui/floating";
import { cn } from "~/lib/cn";
import { isLevelAdvance } from "../lib/level-rules";

const LEVEL_BADGE: Record<Level, string> = {
  P1: "bg-background/70 text-foreground",
  P2: "bg-background/70 text-foreground",
  P3: "bg-background/70 text-foreground",
};

type DomainOption = { id: string; name: string };

export function hiredLevelOptions(hired: Level) {
  return ALL_LEVELS.map((l) =>
    l === hired
      ? { value: l, label: l, description: "Hired level" }
      : isLevelAdvance(hired, l)
        ? {
            value: l,
            label: l,
            description: "Promotion",
            icon: <ArrowUp aria-hidden className="h-3.5 w-3.5 text-os-amber" />,
          }
        : { value: l, label: l, description: "Lower level" },
  );
}

type Props = {
  card: MemberCardModel;
  projectNames: Record<string, string>;
  onOpenBid: () => void;
  /** Remove a manually-added member from the board. Only passed for managers. */
  onRemove?: () => void;
  /** When false the card is static (read-only viewers). */
  draggable: boolean;
  /**
   * Drag listeners + a11y attributes from the KanbanBoard sortable wrapper.
   * Spread onto the card root so the whole card initiates a drag. Empty for
   * read-only viewers.
   */
  dragHandleProps: Record<string, unknown>;
  /** The card is the one being dragged — dim it; the DragOverlay floats a copy. */
  isDragging: boolean;
  /**
   * Optional mentorship control (the Mentor/Mentee badge) rendered below the
   * card body. Interactive — lives outside the card's drag/click surface.
   */
  mentorSlot?: ReactNode;
  /**
   * Tint the card as an external mentor — this member mentors someone on
   * another team. A distinct teal edge marks the cross-team relationship.
   */
  accentExternal?: boolean;
  /** Managers: edit DomainEligibility chips + add a domain. */
  canEditDomains?: boolean;
  /** All domains available to add (not already on the card). */
  allDomains?: DomainOption[];
  onChangeDomainLevel?: (domainId: string, level: Level) => void;
  onAddDomain?: (domainId: string, level: Level) => void;
  /** Domain ids selected for the live staffing assignment (multi allowed). */
  assignmentDomainIds?: string[];
  /**
   * Toggle a domain into / out of the staffing assignment. Only wired on
   * project columns — Unassigned cards have no assignment to edit.
   */
  onToggleAssignmentDomain?: (domainId: string) => void;
  moveTargets?: { key: string; label: string }[];
  onMove?: (columnKey: string) => void;
  /** Accept a placed possible hire off the waitlist. */
  onAccept?: () => void;
  /** Who this member is paired with this term, shown under their roles. */
  pairLine?: ReactNode;
};

export function MemberCard({
  card,
  projectNames,
  onOpenBid,
  onRemove,
  draggable,
  dragHandleProps,
  isDragging,
  mentorSlot,
  accentExternal,
  canEditDomains,
  allDomains,
  onChangeDomainLevel,
  onAddDomain,
  assignmentDomainIds,
  onToggleAssignmentDomain,
  moveTargets,
  onMove,
  onAccept,
  pairLine,
}: Props) {
  const fullName = buildFullName(card);

  // External-mentor cards are a distinct, non-roster placement: their own
  // rendering (teal edge, no bid, a Remove ×), never draggable, no bid modal.
  if (card.isExternalMentor) {
    return (
      <ExternalMentorCard card={card} fullName={fullName} onRemove={onRemove} />
    );
  }

  // Only wire dnd listeners + grab cursor when draggable. Read-only viewers
  // still see the card and can click it to open the bid modal.
  const dragProps = draggable ? dragHandleProps : {};

  // The wrapper (KanbanBoard's SortableCardWrapper) owns setNodeRef + the
  // sortable transform that animates SIBLINGS shifting to make room. The dragged
  // card itself is dimmed; its floating copy is rendered by DragOverlay (portaled
  // above all columns), so it can never clip under an adjacent column.
  //
  // Clicking anywhere on the card opens the member's bid. The DndContext uses a
  // small activation-distance constraint, so a pointer press that doesn't move
  // past the threshold lands here as a click rather than starting a drag.
  return (
    <div
      {...dragProps}
      onClick={onOpenBid}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onOpenBid();
        }
      }}
      aria-label={`View ${fullName}'s bid`}
      className={cn(
        "group relative p-3 flex flex-col gap-2.5 select-none rounded-os-item",
        card.possibleHire
          ? card.possibleHire.staleDomainIds.length > 0
            ? "border border-dashed border-os-amber bg-os-amber/5"
            : "border border-dashed border-os-container-hi bg-background/60"
          : accentExternal
            ? "bg-background ring-1 ring-os-accent/40"
            : "bg-background",
        draggable ? "cursor-grab active:cursor-grabbing" : "cursor-pointer",
        isDragging ? "opacity-40" : "transition-shadow hover:shadow-[0_6px_16px_-10px_var(--color-os-shadow)]",
      )}
    >
      <MemberCardBody
        card={card}
        fullName={fullName}
        projectNames={projectNames}
        onRemove={onRemove}
        canEditDomains={canEditDomains}
        allDomains={allDomains}
        onChangeDomainLevel={onChangeDomainLevel}
        onAddDomain={onAddDomain}
        assignmentDomainIds={assignmentDomainIds}
        onToggleAssignmentDomain={onToggleAssignmentDomain}
        moveTargets={moveTargets}
        onMove={onMove}
        mentorSlot={mentorSlot}
        pairLine={pairLine}
      />
      {card.possibleHire && card.columnKey !== UNASSIGNED && (
        <PossibleHireFooter card={card} onAccept={onAccept} />
      )}
    </div>
  );
}

// The Remove circle overhangs the card by 6px and reaches 14px in, 2px past the card's 12px
// padding. The top row keeps this much extra on the right so a name or the mentor marker
// never runs under it.
const REMOVE_CLEARANCE = "pr-1.5";

function RemoveButton({ label, onRemove }: { label: string; onRemove: () => void }) {
  return (
    <Tooltip content="Remove">
      <button
        type="button"
        data-testid="member-remove"
        aria-label={label}
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => {
          e.stopPropagation();
          onRemove();
        }}
        className="absolute -right-1.5 -top-1.5 z-10 inline-flex h-5 w-5 items-center justify-center rounded-full bg-os-red text-os-on-band opacity-0 shadow-sm transition-opacity hover:brightness-110 focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-os-focus group-hover:opacity-100 group-focus-within:opacity-100 touch:opacity-100"
      >
        <Minus className="h-3 w-3" strokeWidth={3} aria-hidden />
      </button>
    </Tooltip>
  );
}

// A non-roster external mentor placed on a project column. Distinct teal
// styling marks it apart from staffed members; it isn't draggable and has no
// bid to open — just a name, its mentoring domain, and a Remove control.
function ExternalMentorCard({
  card,
  fullName,
  onRemove,
}: {
  card: MemberCardModel;
  fullName: string;
  onRemove?: () => void;
}) {
  return (
    <div className="group relative p-3 flex flex-col gap-2.5 select-none rounded-os-item bg-background ring-1 ring-os-accent/40">
      <div className={cn("flex items-center gap-2", onRemove && REMOVE_CLEARANCE)}>
        <Avatar photoUrl={card.photoUrl} name={fullName} size="sm" userId={card.userId} />
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline gap-1.5 flex-wrap">
            <span className="min-w-0 text-sm font-semibold text-foreground truncate text-left" title={fullName}>
              {fullName}
            </span>
            <span
              className={cn(
                "inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] font-medium rounded",
                "bg-os-accent/15 text-os-accent",
              )}
            >
              <GraduationCap className="w-2.5 h-2.5" aria-hidden />
              External mentor
            </span>
          </div>
        </div>
      </div>
      <DomainLevelStrip card={card} />
      {onRemove && <RemoveButton label={`Remove external mentor ${fullName}`} onRemove={onRemove} />}
    </div>
  );
}

// The card's visual content, shared by the in-column MemberCard and the
// DragOverlay's floating copy so the dragged card looks identical to its
// resting state.
function MemberCardBody({
  card,
  fullName,
  projectNames,
  onRemove,
  canEditDomains,
  allDomains,
  onChangeDomainLevel,
  onAddDomain,
  assignmentDomainIds,
  onToggleAssignmentDomain,
  moveTargets,
  onMove,
  mentorSlot,
  pairLine,
}: {
  card: MemberCardModel;
  fullName: string;
  projectNames: Record<string, string>;
  mentorSlot?: ReactNode;
  pairLine?: ReactNode;
  onRemove?: () => void;
  canEditDomains?: boolean;
  allDomains?: DomainOption[];
  onChangeDomainLevel?: (domainId: string, level: Level) => void;
  onAddDomain?: (domainId: string, level: Level) => void;
  assignmentDomainIds?: string[];
  onToggleAssignmentDomain?: (domainId: string) => void;
  moveTargets?: { key: string; label: string }[];
  onMove?: (columnKey: string) => void;
}) {
  return (
    <>
      <div className={cn("flex items-center gap-2", onRemove && REMOVE_CLEARANCE)}>
        <Avatar photoUrl={card.photoUrl} name={fullName} size="sm" userId={card.userId} />
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline gap-x-1.5 gap-y-1 flex-wrap">
            <span
              title={fullName}
              className="min-w-0 break-words text-sm font-medium text-foreground text-left cursor-pointer transition-colors group-hover:text-os-accent"
            >
              {fullName}
            </span>
            {card.unresolvedBid && (
              <Tooltip
                variant="rich"
                content="This member submitted a bid but none of their picks matched an open role for this term. A staffing lead needs to place them manually."
              >
                <span
                  className="inline-flex items-center px-1.5 py-0.5 text-[10px] font-medium rounded bg-os-amber/20 text-os-amber"
                >
                  Bid unresolved
                </span>
              </Tooltip>
            )}
            {card.possibleHire && card.possibleHire.entries.length > 0 && (
              <span className="text-[11px] font-semibold text-[var(--os-role-violet-ink)]">
                #{Math.min(...card.possibleHire.entries.map((e) => e.rank))}
                {card.columnKey === UNASSIGNED ? "" : " on waitlist"}
              </span>
            )}
            {card.manuallyAdded && (
              <Tooltip
                variant="rich"
                content="Added directly to the board by a staffing lead. No bid was submitted."
              >
                <span
                  className="inline-flex items-center px-1.5 py-0.5 text-[10px] font-medium rounded bg-muted text-muted-foreground"
                >
                  Added
                </span>
              </Tooltip>
            )}
          </div>
        </div>
        {((onMove && moveTargets && moveTargets.length > 0) || mentorSlot) && (
          // Marker above, touch-only Move below: stacked so the name keeps the row's width.
          <div className="flex flex-shrink-0 flex-col items-end gap-0.5 self-start">
            {mentorSlot && <div className="relative -my-1 mr-1 flex min-w-0 items-start">{mentorSlot}</div>}
            {onMove && moveTargets && moveTargets.length > 0 && (
              <span // style-fit-ignore: only stops the click reaching the card, it is not a control
                className="hidden touch:inline-flex"
                onClick={(e) => e.stopPropagation()}
                onPointerDown={(e) => e.stopPropagation()}
                onKeyDown={(e) => e.stopPropagation()}
              >
                <Menu align="right" ariaLabel={`Move ${fullName} to`} trigger={<IconButton label="Move to" icon={ArrowRightLeft} className={mentorSlot ? "-my-1" : "-my-1.5"} />}>
                  {moveTargets.map((t) => (
                    <Menu.Item key={t.key} onSelect={() => onMove(t.key)}>
                      {t.label}
                    </Menu.Item>
                  ))}
                </Menu>
              </span>
            )}
          </div>
        )}
      </div>

      {card.possibleHire ? (
        <PossibleHireStrip card={card} />
      ) : (
      <DomainLevelStrip
        card={card}
        canEdit={canEditDomains}
        allDomains={allDomains}
        onChangeLevel={onChangeDomainLevel}
        onAddDomain={onAddDomain}
        assignmentDomainIds={assignmentDomainIds}
        onToggleAssignmentDomain={onToggleAssignmentDomain}
      />
      )}
      {pairLine}
      {!card.possibleHire && <BidStrip card={card} projectNames={projectNames} />}
      {onRemove && (
        <RemoveButton
          label={
            card.columnKey === UNASSIGNED ? `Remove ${fullName} from board` : `Remove ${fullName} from project`
          }
          onRemove={onRemove}
        />
      )}
    </>
  );
}

// A static, non-draggable copy of the card for DragOverlay to float above the
// columns. Same body as MemberCard, with the resting card styling.
export function MemberCardPreview({
  card,
  projectNames,
}: {
  card: MemberCardModel;
  projectNames: Record<string, string>;
}) {
  const fullName = buildFullName(card);
  return (
    <div className="group p-3 flex flex-col gap-2.5 select-none shadow-lg cursor-grabbing rounded-os-item bg-os-card">
      <MemberCardBody
        card={card}
        fullName={fullName}
        projectNames={projectNames}
      />
    </div>
  );
}

function DomainLevelStrip({
  card,
  canEdit,
  allDomains,
  onChangeLevel,
  onAddDomain,
  assignmentDomainIds,
  onToggleAssignmentDomain,
}: {
  card: MemberCardModel;
  canEdit?: boolean;
  allDomains?: DomainOption[];
  onChangeLevel?: (domainId: string, level: Level) => void;
  onAddDomain?: (domainId: string, level: Level) => void;
  assignmentDomainIds?: string[];
  onToggleAssignmentDomain?: (domainId: string) => void;
}) {
  const [adding, setAdding] = useState(false);
  const [newDomainId, setNewDomainId] = useState("");
  const [newLevel, setNewLevel] = useState<Level>("P1");

  const haveIds = new Set(card.domainLevels.map((d) => d.domainId));
  const available = (allDomains ?? []).filter((d) => !haveIds.has(d.id));
  const selected = new Set(assignmentDomainIds ?? card.assignmentDomainIds ?? []);

  if (card.domainLevels.length === 0 && !canEdit) {
    return (
      <p className="text-[11px] text-muted-foreground italic inline-flex items-center gap-1">
        No domain eligibility
        <InfoTip
          content="This member has no domain skills configured. A staffing lead can add domains via the Edit Domains control."
          placement="right"
        />
      </p>
    );
  }

  return (
    <div
      data-testid="member-domain-strip"
      className="flex flex-wrap gap-1.5 items-center self-start"
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
    >
      {card.domainLevels.map((d) => (
        <DomainLevelChip
          key={d.domainId}
          domain={d}
          canEdit={!!canEdit && !!onChangeLevel}
          isAssignment={selected.has(d.domainId)}
          dimmed={selected.size > 0 && !selected.has(d.domainId)}
          canToggleAssignment={!!onToggleAssignmentDomain}
          onToggleAssignment={() => onToggleAssignmentDomain?.(d.domainId)}
          onChangeLevel={(level) => onChangeLevel?.(d.domainId, level)}
        />
      ))}
      {canEdit && onAddDomain && !adding && available.length > 0 && (
        <button
          type="button"
          onClick={() => setAdding(true)}
          aria-label="Add domain"
          className={cn(
            "inline-flex items-center gap-1 whitespace-nowrap rounded px-1 py-0.5 text-[11px] text-muted-foreground transition-opacity hover:text-foreground focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-os-focus group-hover:opacity-100 group-focus-within:opacity-100 touch:opacity-100",
            // Beside chips it stays zero-width until the card is hovered or focused, so the
            // hidden button can never wrap onto a row of its own and pad the card's bottom.
            card.domainLevels.length > 0 &&
              "w-0 overflow-hidden px-0! opacity-0 group-hover:w-auto group-hover:px-1! group-focus-within:w-auto group-focus-within:px-1! touch:w-auto touch:px-1!",
          )}
        >
          <Plus className="h-3 w-3" aria-hidden />
          Add domain
        </button>
      )}
      {canEdit && adding && (
        <div className="flex flex-wrap items-center gap-1 w-full mt-0.5">
          <Select
            value={newDomainId}
            onChange={(value) => setNewDomainId(value)}
            ariaLabel="Domain to add"
            placeholder="Domain…"
            options={[
              { value: "", label: "Domain…" },
              ...available.map((d) => ({ value: d.id, label: d.name })),
            ]}
            buttonClassName="max-w-[9rem] rounded border border-border bg-background px-1 py-0.5 text-[10px] text-foreground inline-flex items-center justify-between gap-1 transition-colors hover:bg-muted/40"
          />
          <Select
            value={newLevel}
            onChange={(value) => setNewLevel(value as Level)}
            ariaLabel="Level for new domain"
            options={ALL_LEVELS.map((l) => ({ value: l, label: l }))}
            buttonClassName="rounded border border-border bg-background px-1 py-0.5 text-[10px] font-bold text-foreground inline-flex items-center justify-between gap-1 transition-colors hover:bg-muted/40"
          />
          <button
            type="button"
            disabled={!newDomainId}
            onClick={() => {
              if (!newDomainId) return;
              onAddDomain?.(newDomainId, newLevel);
              setAdding(false);
              setNewDomainId("");
              setNewLevel("P1");
            }}
            className="rounded px-1.5 py-0.5 text-[10px] font-medium disabled:opacity-50 bg-os-accent text-os-bg"
          >
            Add
          </button>
          <button
            type="button"
            onClick={() => {
              setAdding(false);
              setNewDomainId("");
              setNewLevel("P1");
            }}
            className="rounded px-1.5 py-0.5 text-[10px] text-muted-foreground hover:text-foreground"
          >
            Cancel
          </button>
        </div>
      )}
      {card.domainLevels.length === 0 && canEdit && !adding && available.length === 0 && (
        <p className="text-[11px] text-muted-foreground italic">No domains left to add</p>
      )}
    </div>
  );
}

function DomainLevelChip({
  domain,
  canEdit,
  isAssignment,
  dimmed,
  canToggleAssignment,
  onToggleAssignment,
  onChangeLevel,
}: {
  domain: DomainLevel;
  canEdit: boolean;
  isAssignment: boolean;
  dimmed: boolean;
  canToggleAssignment: boolean;
  onToggleAssignment: () => void;
  onChangeLevel: (level: Level) => void;
}) {
  const nameButton = canToggleAssignment ? (
    <button
      type="button"
      onClick={onToggleAssignment}
      aria-label={
        isAssignment
          ? `Remove ${domain.domainName} from staffing assignment`
          : `Staff in ${domain.domainName}`
      }
      aria-pressed={isAssignment}
      className="leading-4 hover:underline focus:outline-none focus:underline"
    >
      {domain.domainName}
    </button>
  ) : (
    <span className="leading-4">{domain.domainName}</span>
  );

  const chipTitle = isAssignment
    ? `${domain.domainName} · ${domain.level}. Currently staffed in this domain`
    : canToggleAssignment
      ? `Click to staff in ${domain.domainName} · ${domain.level}`
      : `${domain.domainName} · ${domain.level}`;
  const chipTipContent = isAssignment
    ? `Staffed in ${domain.domainName} at ${domain.level}. Click the domain name to remove it from this assignment.`
    : canToggleAssignment
      ? `Eligible in ${domain.domainName} at ${domain.level}. Click the domain name to add it to this staffing assignment.`
      : `Eligible in ${domain.domainName} at level ${domain.level}.`;
  return (
    <Tooltip variant="rich" content={chipTipContent}>
    <span
      className={cn(
        "inline-flex items-center justify-center gap-1.5 rounded-os-item py-1.5 pl-2.5 pr-1.5 text-[11px] font-medium leading-4",
        dimmed ? "bg-muted text-muted-foreground" : osRoleChipClass(domain.domainName),
      )}
      aria-label={chipTitle}
    >
      {nameButton}
      {canEdit ? (
        <Select
          value={domain.level}
          ariaLabel={`Level for ${domain.domainName}`}
          onChange={(value) => onChangeLevel(value as Level)}
          options={hiredLevelOptions(domain.level)}
          buttonClassName={cn(
            "rounded-md border-0 px-1 py-0 text-[10px] leading-4 font-bold focus:outline-none focus:ring-1 inline-flex items-center justify-between gap-0.5 transition-colors",
            "focus:ring-os-accent/40",
            LEVEL_BADGE[domain.level],
          )}
        />
      ) : (
        <span className={cn("inline-flex items-center px-1 rounded-md text-[10px] leading-4 font-bold", LEVEL_BADGE[domain.level])}>
          {domain.level}
        </span>
      )}
    </span>
    </Tooltip>
  );
}

function BidStrip({
  card,
  projectNames,
}: {
  card: MemberCardModel;
  projectNames: Record<string, string>;
}) {
  // Always show the member's top 3 project preferences in rank order,
  // regardless of which column the card is in.
  if (card.topPreferences.length === 0) {
    // Distinguish "submitted a bid that resolved to nothing" from "never bid" —
    // the former needs a lead to fix open roles, the latter is just empty.
    return (
      <p className="text-[11px] text-muted-foreground italic">
        {card.unresolvedBid
          ? "Bid submitted, but no picks matched an open role"
          : "No project bids"}
      </p>
    );
  }
  return (
    <ol className="text-xs text-muted-foreground flex flex-col gap-0.5">
      {/* Project only: the bid's domain can be stale (submitted wrong, fixed
          later), so the card's domain chips carry the real domain. */}
      {card.topPreferences.map((p) => (
        <li
          key={`${p.projectId}-${p.rank}`}
          title={projectNames[p.projectId] ?? p.projectId}
          className={cn("flex gap-2", p.projectId === card.columnKey && "text-foreground")}
        >
          <span className="w-3 shrink-0 text-right tabular-nums">{p.rank}</span>
          <span className="truncate">{projectNames[p.projectId] ?? p.projectId}</span>
        </li>
      ))}
    </ol>
  );
}

function PossibleHireStrip({ card }: { card: MemberCardModel }) {
  const hire = card.possibleHire!;
  const placed = card.columnKey !== UNASSIGNED;
  const shown = placed ? hire.entries.filter((e) => card.assignmentDomainIds.includes(e.domainId)) : hire.entries;
  const others = hire.entries.filter((e) => !shown.includes(e));
  const first = hire.entries[0];
  return (
    <div className="flex flex-col gap-1" data-testid="possible-hire-strip">
      <div className="flex flex-wrap gap-1">
        {shown.map((e) => (
          <span
            key={e.domainId}
            className="inline-flex items-center px-1.5 py-0.5 text-[10px] font-medium rounded bg-[var(--os-role-violet-fill)] text-[var(--os-role-violet-ink)]"
          >
            {placed ? `Possible hire · ${e.domainName} P1` : `Waitlisted · ${e.domainName}`}
          </span>
        ))}
      </div>
      {first && (
        <p className="text-[11px] text-muted-foreground">
          {first.cycleName}
          {others.length > 0 && ` · also waitlisted in ${others.map((e) => e.domainName).join(", ")}`}
          {" · "}
          <Link
            to={`/hiring/applications/${first.domainApplicationId}`}
            onClick={(e) => e.stopPropagation()}
            onPointerDown={(e) => e.stopPropagation()}
            className="underline underline-offset-2 hover:text-foreground"
          >
            Application
          </Link>
        </p>
      )}
    </div>
  );
}

function PossibleHireFooter({ card, onAccept }: { card: MemberCardModel; onAccept?: () => void }) {
  const hire = card.possibleHire!;
  const stale = hire.staleDomainIds.length > 0;
  const staleNames = card.domainLevels
    .filter((d) => hire.staleDomainIds.includes(d.domainId))
    .map((d) => d.domainName)
    .join(", ");
  return (
    <div
      className="flex items-center justify-between gap-2 border-t border-os-container pt-1.5"
      onClick={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
      onKeyDown={(e) => e.stopPropagation()}
    >
      {stale ? (
        <p className="text-[11px] text-os-amber">
          No longer on the {staleNames} waitlist. Remove them to finalize.
        </p>
      ) : (
        <>
          <span className="text-[11px] text-muted-foreground">Not hired yet</span>
          {onAccept && (
            <Button size="xs" onClick={onAccept}>
              Accept
            </Button>
          )}
        </>
      )}
    </div>
  );
}
