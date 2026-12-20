import { useState, type ReactNode } from "react";
import { ArrowRightLeft, ArrowUp, GraduationCap, Plus } from "lucide-react";
import { Link } from "react-router";
import { IconButton } from "~/components/ui/IconButton";
import { Button } from "~/components/ui/Button";
import { fullName as buildFullName } from "~/lib/display";
import { Avatar } from "~/components/ui/Avatar";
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
        "p-2.5 flex flex-col gap-1.5 select-none rounded-os-item border",
        card.possibleHire
          ? card.possibleHire.staleDomainIds.length > 0
            ? "border-dashed border-os-amber bg-os-amber/5"
            : "border-dashed border-os-container-hi bg-background/60"
          : accentExternal
            ? "border-os-accent/40 bg-background"
            : "border-os-container bg-background",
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
      />
      {card.possibleHire && card.columnKey !== UNASSIGNED && (
        <PossibleHireFooter card={card} onAccept={onAccept} />
      )}
      {mentorSlot && (
        // Keep drag/click off the mentorship control: a press here must not
        // start a card drag or open the bid modal.
        <div
          onClick={(e) => e.stopPropagation()}
          onKeyDown={(e) => e.stopPropagation()}
          onPointerDown={(e) => e.stopPropagation()}
          onMouseDown={(e) => e.stopPropagation()}
          className="cursor-default"
        >
          {mentorSlot}
        </div>
      )}
    </div>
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
    <div className="p-2.5 flex flex-col gap-1.5 select-none border rounded-os-item bg-background border-os-accent/40">
      <div className="flex items-center gap-2">
        <Avatar photoUrl={card.photoUrl} name={fullName} size="sm" userId={card.userId} />
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline gap-1.5 flex-wrap">
            <span className="text-sm font-semibold text-foreground truncate text-left">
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
        {onRemove && (
          <Tooltip content="Remove external mentor">
            <button
              type="button"
              onClick={onRemove}
              aria-label={`Remove external mentor ${fullName}`}
              className="flex-shrink-0 text-muted-foreground hover:text-destructive text-sm leading-none px-1 rounded hover:bg-muted"
            >
              ×
            </button>
          </Tooltip>
        )}
      </div>
      <DomainLevelStrip card={card} />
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
}: {
  card: MemberCardModel;
  fullName: string;
  projectNames: Record<string, string>;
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
      <div className="flex items-center gap-2">
        <Avatar photoUrl={card.photoUrl} name={fullName} size="sm" userId={card.userId} />
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline gap-1.5 flex-wrap">
            <span className="text-sm font-semibold text-foreground truncate text-left">
              {fullName}
            </span>
            {card.unresolvedBid && (
              <Tooltip
                variant="rich"
                content="This member submitted a bid but none of their picks matched an open role for this term — a staffing lead needs to place them manually."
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
                content="Added directly to the board by a staffing lead — no bid was submitted."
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
        {onMove && moveTargets && moveTargets.length > 0 && (
          <span
            className="hidden touch:inline-flex"
            onClick={(e) => e.stopPropagation()}
            onPointerDown={(e) => e.stopPropagation()}
            onKeyDown={(e) => e.stopPropagation()}
          >
            <Menu align="right" ariaLabel={`Move ${fullName} to`} trigger={<IconButton label="Move to" icon={ArrowRightLeft} className="-my-1.5" />}>
              {moveTargets.map((t) => (
                <Menu.Item key={t.key} onSelect={() => onMove(t.key)}>
                  {t.label}
                </Menu.Item>
              ))}
            </Menu>
          </span>
        )}
        {onRemove && (
          <Tooltip
            content={
              card.columnKey === UNASSIGNED
                ? "Remove from board"
                : "Remove from project"
            }
          >
            <button
              type="button"
              // Stop the press from starting a drag or opening the bid modal.
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                onRemove();
              }}
              aria-label={
                card.columnKey === UNASSIGNED
                  ? `Remove ${fullName} from board`
                  : `Remove ${fullName} from project`
              }
              className="flex-shrink-0 text-muted-foreground hover:text-destructive text-sm leading-none px-1 rounded hover:bg-muted"
            >
              ×
            </button>
          </Tooltip>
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
      {!card.possibleHire && <BidStrip card={card} projectNames={projectNames} />}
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
    <div className="p-2.5 flex flex-col gap-1.5 select-none shadow-lg cursor-grabbing border rounded-os-item bg-os-card border-os-container">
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
      className="flex flex-wrap gap-1 items-center self-start"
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
          canToggleAssignment={!!onToggleAssignmentDomain}
          onToggleAssignment={() => onToggleAssignmentDomain?.(d.domainId)}
          onChangeLevel={(level) => onChangeLevel?.(d.domainId, level)}
        />
      ))}
      {canEdit && onAddDomain && !adding && available.length > 0 && (
        <Tooltip content="Add a domain eligibility to this member">
          <button
            type="button"
            onClick={() => setAdding(true)}
            aria-label="Add domain"
            className="inline-flex items-center gap-0.5 px-1.5 py-0.5 text-[10px] font-medium rounded border border-dashed border-border text-muted-foreground hover:text-foreground hover:bg-muted"
          >
            <Plus className="w-2.5 h-2.5" aria-hidden />
            Domain
          </button>
        </Tooltip>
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
            className="rounded px-1.5 py-0.5 text-[10px] font-medium disabled:opacity-50 bg-os-accent text-os-on-accent"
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
  canToggleAssignment,
  onToggleAssignment,
  onChangeLevel,
}: {
  domain: DomainLevel;
  canEdit: boolean;
  isAssignment: boolean;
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
      className="hover:underline focus:outline-none focus:underline"
    >
      {domain.domainName}
    </button>
  ) : (
    <span>{domain.domainName}</span>
  );

  const chipTitle = isAssignment
    ? `${domain.domainName} · ${domain.level} — currently staffed in this domain`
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
      className={`inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] font-medium rounded ${
        isAssignment
          ? "bg-os-accent/15 text-foreground ring-1 ring-os-accent-ink/40"
          : "bg-muted text-foreground"
      }`}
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
            "rounded border-0 px-1 py-0 text-[10px] font-bold focus:outline-none focus:ring-1 inline-flex items-center justify-between gap-0.5 transition-colors",
            "focus:ring-os-focus",
            LEVEL_BADGE[domain.level],
          )}
        />
      ) : (
        <span className={cn("px-1 rounded font-bold", LEVEL_BADGE[domain.level])}>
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
          ? "Bid submitted — no picks matched an open role"
          : "No project bids"}
      </p>
    );
  }
  return (
    <ol className="text-[11px] text-muted-foreground flex flex-col gap-0.5">
      {/* Project only: the bid's domain can be stale (submitted wrong, fixed
          later), so the card's domain chips carry the real domain. */}
      {card.topPreferences.map((p) => (
        <li key={`${p.projectId}-${p.rank}`} className="truncate">
          <span className="font-semibold">#{p.rank}</span>{" "}
          {projectNames[p.projectId] ?? p.projectId}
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
