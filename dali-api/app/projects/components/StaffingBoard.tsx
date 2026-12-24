import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useDialog } from "~/components/ui/dialog";
import { useToast } from "~/components/ui/toast";
import { Link, useSearchParams, useRevalidator } from "react-router";
import { useEventStream } from "~/hooks/useEventStream";
import type { TermOption } from "~/lib/terms.shared";
import type { DragEndEvent } from "@dnd-kit/core";
import { KanbanBoard, type KanbanCardRenderOpts, type KanbanColumn } from "~/components/board/KanbanBoard";
import {
  buildBoard,
  countStaffed,
  listNames,
  matchesBoardSearch,
  columnRoster,
  finalizeStatus,
  projectFinalizeState,
  projectsInView,
  resolveAssignmentDomains,
  restoreColumnOrder,
  restoreMemberRows,
  takeOffConfirm,
  UNASSIGNED,
  waitlistMembersInView,
  type BoardWaitlistEntry,
  type MemberCardModel,
  type MemberInput,
  type Assignment,
  type Preference,
} from "../lib/staffing-board";
import { AlertCircle, X } from "lucide-react";
import { Button } from "~/components/ui/Button";
import { SearchInput } from "~/components/ui/SearchInput";
import { ProjectIcon } from "~/components/ProjectIcon";
import { filterPillClass } from "~/components/ui/floating/styles";
import { cn } from "~/lib/cn";
import { MemberCard } from "./MemberCard";
import { ProjectFinalizeRow, StaffingColumnHeader } from "./StaffingColumnHeader";
import { TermSetup } from "./TermSetup";
import { BidSidePanel } from "./BidSidePanel";
import { useRecordPanel } from "~/components/side-panel/use-side-panel";
import { FinalizeModal } from "./FinalizeModal";
import type { PiPerson } from "./PiPicker";
import { FinalizeAllModal } from "./FinalizeAllModal";
import { AddMemberFlow } from "./AddMemberFlow";
import { StaffingFilters } from "./StaffingFilters";
import { sanitizeChannelName } from "~/slack/lib/channel-name";
import type { Level } from "~/lib/level";
import type { DomainLevel } from "../lib/staffing-board";
import { promotionConfirm } from "../lib/level-rules";
import { countAssignedByDomain, type StaffingPlan } from "../lib/staffing-plan";
import { StaffingPlanCount } from "./StaffingPlanCard";

type ProjectMeta = {
  id: string;
  name: string;
  status: "Active" | "Paused" | "Archived";
  iconEmoji?: string | null;
  // Pre-fill the Finalize modal's editable fields (shared with the project page).
  githubTeamSlug?: string | null;
  slackChannelName?: string | null;
};

type Props = {
  cycleId: string;
  termId: string;
  terms: TermOption[];
  // Domain filter: all domains for the dropdown, plus the currently-selected id
  // ("" = all). Selecting one narrows the board to members eligible in (or
  // already bid/staffed in) that domain. Driven server-side via ?domain=.
  domains: { id: string; name: string }[];
  selectedDomainId: string;
  projects: ProjectMeta[];
  /** Planning's tentative staffing per project id for the term. */
  plans?: Record<string, StaffingPlan>;
  members: MemberInput[];
  initialAssignments: Assignment[];
  // Manual within-column card order rows from the server (userId, columnKey,
  // sortKey). buildBoard applies one only when columnKey matches the card's
  // current column. Cards without a row sort by last name.
  cardOrder: { userId: string; columnKey: string; sortKey: number }[];
  // Project id → name for label resolution. Covers archived projects a member
  // ranked that aren't board columns, so cards/modal never show a raw id.
  projectNames: Record<string, string>;
  domainNames: Record<string, string>;
  waitlist: BoardWaitlistEntry[];
  /** Everyone placed who isn't a member yet, whatever the domain filter hides. */
  possibleHires: Pick<MemberInput, "userId" | "firstName" | "lastName" | "possibleHire">[];
  /** Staffing leads can drag. Members get a read-only board. */
  canManage: boolean;
  pisByProject: Record<string, PiPerson>;
  coreMembers: PiPerson[];
};

/** Name a card's member for confirm copy. */
function cardName(card: Pick<MemberCardModel, "firstName" | "lastName" | "email">): string {
  return [card.firstName, card.lastName].join(" ").trim() || card.email || "this member";
}

export function StaffingBoard({
  cycleId,
  termId,
  terms,
  domains,
  selectedDomainId,
  projects,
  plans,
  members,
  initialAssignments,
  cardOrder,
  projectNames,
  domainNames,
  waitlist,
  possibleHires: placedPossibleHires,
  canManage,
  pisByProject,
  coreMembers,
}: Props) {
  const dialog = useDialog();
  const toast = useToast();
  const [searchParams, setSearchParams] = useSearchParams();
  const revalidator = useRevalidator();
  const [assignments, setAssignments] = useState<Assignment[]>(initialAssignments);
  // Optimistic copy of the server card order; drag updates it immediately and
  // the persist+revalidate reconciles. Same lifecycle as `assignments`.
  const [order, setOrder] = useState(cardOrder);
  // Read after an await (a confirm, a save), where the render's own copy may be stale.
  const assignmentsRef = useRef(assignments);
  assignmentsRef.current = assignments;
  const orderRef = useRef(order);
  orderRef.current = order;
  // Board text search. Filters visible cards by name/email, eligibility domain,
  // and full application text (bid answers + preference notes) — see
  // matchesBoardSearch. Client-side only; every field is already loaded.
  const [boardQuery, setBoardQuery] = useState("");
  const bidPanel = useRecordPanel("bid");
  // Project id whose finalize modal is open, or null.
  const [finalizeProjectId, setFinalizeProjectId] = useState<string | null>(null);
  // Whether the "Finalize all" (whole-cycle) modal is open.
  const [finalizeAllOpen, setFinalizeAllOpen] = useState(false);

  // Per-card mentor/mentee role overrides for this cycle (userId → isMentor).
  // A member's role defaults to their level (P3 → mentor); an override flips it.
  // Refetched whenever the board revalidates. Managers only.
  const [mentorRoles, setMentorRoles] = useState<Record<string, boolean>>({});
  const loadMentorRoles = useCallback(() => {
    if (!canManage) return;
    fetch(`/api/staffing/mentor-role?cycleId=${encodeURIComponent(cycleId)}`, { credentials: "include" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => d && setMentorRoles(d.overrides ?? {}))
      .catch(() => {});
  }, [cycleId, canManage]);
  useEffect(() => loadMentorRoles(), [loadMentorRoles]);
  // Held in a ref so the once-mounted SSE listener always calls the latest.
  const loadMentorRolesRef = useRef(loadMentorRoles);
  loadMentorRolesRef.current = loadMentorRoles;

  const changeMentorRole = useCallback(
    async (userId: string, name: string, next: boolean) => {
      setMentorRoles((prev) => ({ ...prev, [userId]: next }));
      try {
        await postStaffing("/api/staffing/mentor-role", { cycleId, userId, isMentor: next });
      } catch (err) {
        toast.error(saveFailed(`change ${name}'s role`, err));
      } finally {
        loadMentorRolesRef.current();
      }
    },
    [cycleId, toast],
  );

  // Per-member DomainEligibility chips shown on cards. Optimistic local copy
  // so level/domain edits feel instant; revalidation reconciles from the loader.
  const [domainLevelsByUser, setDomainLevelsByUser] = useState<
    Record<string, DomainLevel[]>
  >(() => Object.fromEntries(members.map((m) => [m.userId, m.domainLevels])));
  useEffect(() => {
    setDomainLevelsByUser(
      Object.fromEntries(members.map((m) => [m.userId, m.domainLevels])),
    );
  }, [members]);

  const membersForBoard = useMemo(() => {
    const roster = members.map((m) => ({
      ...m,
      domainLevels: domainLevelsByUser[m.userId] ?? m.domainLevels,
    }));
    const onBoardUserIds = new Set(roster.map((m) => m.userId));
    return [
      ...roster,
      ...waitlistMembersInView(waitlist, {
        domainId: selectedDomainId || null,
        query: boardQuery,
        onBoardUserIds,
      }),
    ];
  }, [members, domainLevelsByUser, waitlist, selectedDomainId, boardQuery]);

  const upsertDomainLevel = useCallback(
    async (userId: string, domainId: string, level: Level, domainName: string) => {
      const prev = domainLevelsByUser[userId] ?? [];
      const member = members.find((m) => m.userId === userId);
      const name = member ? cardName(member) : "this member";
      const promotion = promotionConfirm({
        name,
        domainName,
        from: prev.find((d) => d.domainId === domainId)?.level ?? null,
        to: level,
      });
      if (promotion && !(await dialog.confirm(promotion))) return;
      const next: DomainLevel[] = prev.some((d) => d.domainId === domainId)
        ? prev.map((d) => (d.domainId === domainId ? { ...d, level } : d))
        : [...prev, { domainId, domainName, level }];
      setDomainLevelsByUser((map) => ({ ...map, [userId]: next }));

      // Keep live assignment level in sync when editing an assigned domain.
      const before = assignmentsRef.current;
      const levelProjects = before
        .filter((a) => a.userId === userId && a.domainId === domainId && a.level !== level)
        .map((a) => a.projectId);
      if (levelProjects.length > 0) {
        setAssignments((list) =>
          list.map((a): Assignment =>
            a.userId === userId && a.domainId === domainId
              ? { ...a, level, status: "Proposed" }
              : a,
          ),
        );
      }

      try {
        await postStaffing("/api/staffing/eligibility", { cycleId, userId, domainId, level });
        revalidator.revalidate();
      } catch (err) {
        setDomainLevelsByUser((map) => ({ ...map, [userId]: prev }));
        setAssignments((list) => restoreMemberRows(list, before, userId, levelProjects));
        toast.error(saveFailed(`change ${name}'s ${domainName} level`, err));
      }
    },
    [cycleId, dialog, domainLevelsByUser, members, revalidator, toast],
  );

  const toggleAssignmentDomain = useCallback(
    async (userId: string, projectId: string, domainId: string) => {
      const current = assignments.filter(
        (a) => a.userId === userId && a.projectId === projectId,
      );
      if (current.length === 0) return;
      const member = members.find((m) => m.userId === userId);
      const name = member ? cardName(member) : "this member";

      const has = current.some((a) => a.domainId === domainId);
      let next: Assignment[];
      if (has) {
        if (current.length === 1) {
          toast.error(`${name} needs at least one domain here. To take them off the project, move them to Unassigned.`);
          return;
        }
        // The server rewrites every live row on this project as Proposed when
        // any domain changes, so all survivors flip too, not just the removed one.
        next = current
          .filter((a) => a.domainId !== domainId)
          .map((a): Assignment => ({ ...a, status: "Proposed" }));
      } else {
        const levels = domainLevelsByUser[userId] ?? member?.domainLevels ?? [];
        const dl = levels.find((d) => d.domainId === domainId);
        if (!dl) {
          toast.error(`Add that domain to ${name} first.`);
          return;
        }
        next = [
          ...current.map((a): Assignment => ({ ...a, status: "Proposed" })),
          { userId, projectId, domainId, level: dl.level, status: "Proposed" },
        ];
      }

      const before = assignmentsRef.current;
      setAssignments((list) => [
        ...list.filter((a) => !(a.userId === userId && a.projectId === projectId)),
        ...next,
      ]);
      try {
        await persist({
          cycleId,
          userId,
          projectId,
          domains: next.map((a) => ({ domainId: a.domainId, level: a.level })),
        });
        revalidator.revalidate();
      } catch (err) {
        setAssignments((list) => restoreMemberRows(list, before, userId, [projectId]));
        toast.error(saveFailed(`change ${name}'s domains`, err));
      }
    },
    [assignments, cycleId, domainLevelsByUser, members, revalidator, toast],
  );

  // Non-roster external mentors placed on project columns. Managers only.
  type ExternalMentorRow = {
    id: string;
    projectId: string;
    domainId: string;
    userId: string;
    firstName: string;
    lastName: string;
  };
  const [externalMentors, setExternalMentors] = useState<ExternalMentorRow[]>([]);
  const loadExternalMentors = useCallback(() => {
    if (!canManage) return;
    fetch(`/api/staffing/external-mentor?cycleId=${encodeURIComponent(cycleId)}`, { credentials: "include" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => d && setExternalMentors(d.externalMentors ?? []))
      .catch(() => {});
  }, [cycleId, canManage]);
  useEffect(() => loadExternalMentors(), [loadExternalMentors]);
  const loadExternalMentorsRef = useRef(loadExternalMentors);
  loadExternalMentorsRef.current = loadExternalMentors;

  const removeExternalMentor = useCallback(async (id: string, name: string) => {
    const ok = await dialog.confirm({
      title: `Remove ${name} from the board?`,
      description:
        "They come off this project as an external mentor. You can add them back from Add member.",
      confirmLabel: "Remove",
      tone: "destructive",
    });
    if (!ok) return;
    setExternalMentors((prev) => prev.filter((e) => e.id !== id));
    try {
      const res = await fetch(`/api/staffing/external-mentor?id=${encodeURIComponent(id)}`, {
        method: "DELETE",
        credentials: "include",
      });
      if (!res.ok) throw new Error();
    } catch (err) {
      toast.error(saveFailed(`remove ${name}`, err));
    } finally {
      loadExternalMentorsRef.current();
    }
  }, [dialog, toast]);

  // Number of drag saves currently in flight. While > 0 we hold off adopting
  // server data so a live push from someone else can't revert our own unsaved
  // optimistic move mid-drag. Once our save lands it revalidates and this clears.
  const pendingSaves = useRef(0);

  // Local `assignments` is the optimistic source of truth during a drag. When a
  // revalidation lands (our own save, or a live push from another lead), the
  // loader hands back fresh `initialAssignments` — adopt it so other people's
  // edits actually appear. Keyed off the prop's identity: React Router gives a
  // new array each loader run, so this only fires when server data changes.
  useEffect(() => {
    if (pendingSaves.current > 0) return;
    setAssignments(initialAssignments);
    setOrder(cardOrder);
  }, [initialAssignments, cardOrder]);

  // Live updates: revalidate on any assign / finalize / board-member by anyone
  // (on any machine) and on the periodic `sync`.
  useEventStream([`/api/staffing/events?cycleId=${encodeURIComponent(cycleId)}`], () => {
    revalidator.revalidate();
    loadMentorRolesRef.current();
    loadExternalMentorsRef.current();
  });

  const projectIds = useMemo(() => projects.map((p) => p.id), [projects]);
  const shownProjects = useMemo(
    () => projectsInView(projects, searchParams.get("project")),
    [projects, searchParams],
  );
  const filteredProject = shownProjects.length < projects.length ? shownProjects[0] : null;

  // Board search narrows which members render. memberById stays UNfiltered so
  // drag / placement / add-member still see the whole roster.
  const visibleMembers = useMemo(
    () => membersForBoard.filter((m) => matchesBoardSearch(m, boardQuery)),
    [membersForBoard, boardQuery],
  );

  // External-mentor cards aren't roster members (no MemberInput), so filter them
  // with the same tokens over their name + mentoring domain.
  const externalCardVisible = useCallback(
    (c: MemberCardModel) => {
      const tokens = boardQuery.trim().toLowerCase().split(/\s+/).filter(Boolean);
      if (tokens.length === 0) return true;
      const hay =
        `${c.firstName} ${c.lastName} ${c.domainLevels.map((d) => d.domainName).join(" ")}`.toLowerCase();
      return tokens.every((t) => hay.includes(t));
    },
    [boardQuery],
  );

  const board = useMemo(
    () => buildBoard({ projectIds, members: visibleMembers, assignments, cardOrder: order }),
    [projectIds, visibleMembers, assignments, order],
  );

  const memberById = useMemo(
    () => new Map(membersForBoard.map((m) => [m.userId, m])),
    [membersForBoard],
  );

  const staffedCounts = useMemo(() => countStaffed(assignments), [assignments]);

  const rosterByProject = useMemo(() => {
    const everyone = [...placedPossibleHires, ...membersForBoard];
    return new Map(
      projects.map((p) => {
        const roster = columnRoster(everyone, assignments, p.id);
        return [p.id, { ...roster, status: finalizeStatus(assignments, p.id, roster.possibleHires) }];
      }),
    );
  }, [projects, placedPossibleHires, membersForBoard, assignments]);

  const driftedProjects = useMemo(
    () => projects.filter((p) => projectFinalizeState(assignments, p.id).state === "drifted"),
    [projects, assignments],
  );

  // Synthetic cards for external mentors, grouped by project column. They render
  // like distinct cards but aren't in `board`/`members`, so the drag handler
  // (keyed off memberById) naturally ignores them.
  const externalCardsByProject = useMemo(() => {
    const map = new Map<string, MemberCardModel[]>();
    for (const e of externalMentors) {
      const list = map.get(e.projectId) ?? [];
      list.push({
        userId: e.userId,
        columnKey: e.projectId,
        firstName: e.firstName,
        lastName: e.lastName,
        email: null,
        photoUrl: null,
        isAdmin: false,
        coreTitles: [],
        domainLevels: [
          { domainId: e.domainId, domainName: domainNames[e.domainId] ?? "?", level: "P3" },
        ],
        level: "P3",
        assignmentDomainIds: [e.domainId],
        topPreferences: [],
        unresolvedBid: false,
        manuallyAdded: false,
        isExternalMentor: true,
        externalMentorId: e.id,
      });
      map.set(e.projectId, list);
    }
    return map;
  }, [externalMentors, domainNames]);

  // Flat cardId → card lookup so the DragOverlay can render the active card. The
  // external-mentor cards live outside `board`, so fold them in too.
  const cardByCardId = useMemo(() => {
    const map = new Map<string, MemberCardModel>();
    for (const cards of Object.values(board)) {
      for (const c of cards) map.set(cardId(c.userId, c.columnKey), c);
    }
    for (const cards of externalCardsByProject.values()) {
      for (const c of cards) map.set(cardId(c.userId, c.columnKey), c);
    }
    return map;
  }, [board, externalCardsByProject]);

  function handleDragEnd(event: DragEndEvent) {
    const overId = event.over?.id;
    if (!overId || typeof overId !== "string") return;
    const data = event.active.data.current as { userId?: string; fromColumn?: string } | undefined;
    if (!data?.userId) return;
    void moveMember(data.userId, data.fromColumn ?? UNASSIGNED, overId);
  }

  async function moveMember(userId: string, fromColumn: string, overId: string) {
    if (!canManage) return;
    const member = memberById.get(userId);
    if (!member) return;

    // Resolve the destination column. `over` is either a column droppable (its
    // id is UNASSIGNED or a projectId) or a card (a composite `userId::columnKey`
    // — resolve its column). An external-mentor card isn't in `board`, so its
    // userId won't be found in destUserIds and the drop falls to the end.
    const isColumnId = overId === UNASSIGNED || projectIds.includes(overId);
    const over = isColumnId ? null : parseCardId(overId);
    const toColumn = isColumnId ? overId : over!.columnKey;
    // Roster userIds in the destination column, in current display order (order
    // + assignment identity are tracked per userId within a column).
    const destUserIds = (board[toColumn] ?? []).map((c) => c.userId);
    const overIndex = (() => {
      if (isColumnId) return destUserIds.length;
      const idx = destUserIds.indexOf(over!.userId);
      return idx === -1 ? destUserIds.length : idx;
    })();
    const movedWithinColumn = fromColumn === toColumn;

    // No-op: dropped back where it already was.
    if (movedWithinColumn && destUserIds.indexOf(userId) === overIndex) return;

    // Build the new ordered userId list for the destination column.
    const withoutMoved = destUserIds.filter((id) => id !== userId);
    const insertAt = Math.min(overIndex, withoutMoved.length);
    const nextDestIds = [
      ...withoutMoved.slice(0, insertAt),
      userId,
      ...withoutMoved.slice(insertAt),
    ];

    // A cross-column move also updates the assignment, scoped to the two columns
    // involved. Resolve domain(s) + level for a project column; UNASSIGNED just
    // removes the member from the source project.
    const targetProjectId = toColumn === UNASSIGNED ? null : toColumn;
    const sourceProjectId = fromColumn === UNASSIGNED ? null : fromColumn;
    let assignmentDomains: { domainId: string; level: "P1" | "P2" | "P3" }[] | null = null;
    if (!movedWithinColumn && targetProjectId !== null) {
      assignmentDomains = resolveAssignmentDomains(member, targetProjectId);
      if (!assignmentDomains) {
        toast.error(noDomain(cardName(member)));
        return;
      }
    }

    if (!movedWithinColumn && sourceProjectId && isFinalizedOn(userId, sourceProjectId)) {
      const ok = await dialog.confirm(
        takeOffConfirm({
          name: cardName(member),
          projectName: projectNames[sourceProjectId] ?? "this project",
          toProjectName: targetProjectId ? projectNames[targetProjectId] ?? "another project" : null,
          finalized: true,
        }),
      );
      if (!ok) return;
    }

    const assignmentsBefore = assignmentsRef.current;
    const orderBefore = orderRef.current;

    // Optimistic assignment update: drop the member's rows on the SOURCE project
    // only (their other projects stay put), then add the target rows.
    if (!movedWithinColumn) {
      setAssignments((list) => [
        ...list.filter((a) => !(a.userId === userId && a.projectId === sourceProjectId)),
        ...(targetProjectId === null
          ? []
          : assignmentDomains!.map((d): Assignment => ({
              userId,
              projectId: targetProjectId,
              domainId: d.domainId,
              level: d.level,
              status: "Proposed",
            }))),
      ]);
    }

    // Optimistic order update for the destination column. Other users' rows are
    // preserved; the moved card and its new neighbours get fresh indices.
    setOrder((prev) => mergeColumnOrder(prev, toColumn, nextDestIds, userId, fromColumn));

    pendingSaves.current += 1;
    const save = async () => {
      if (!movedWithinColumn) {
        await persist({
          cycleId,
          userId,
          projectId: targetProjectId,
          fromProjectId: sourceProjectId ?? undefined,
          domains: assignmentDomains ?? undefined,
        });
      }
      await persistOrder({ cycleId, columnKey: toColumn, userIds: nextDestIds });
    };
    void save()
      .then(() => revalidator.revalidate())
      .catch((err) => {
        setAssignments((list) =>
          restoreMemberRows(list, assignmentsBefore, userId, [sourceProjectId, targetProjectId]),
        );
        setOrder((list) => restoreColumnOrder(list, orderBefore, userId, fromColumn, toColumn));
        toast.error(saveFailed(`move ${cardName(member)}`, err));
      })
      .finally(() => {
        pendingSaves.current = Math.max(0, pendingSaves.current - 1);
      });
  }

  function isFinalizedOn(userId: string, projectId: string): boolean {
    return assignments.some((a) => a.userId === userId && a.projectId === projectId && a.status === "Confirmed");
  }

  async function acceptPossibleHire(card: MemberCardModel) {
    const entry = card.possibleHire?.entries.find((e) => card.assignmentDomainIds.includes(e.domainId));
    if (!entry) return;
    const name = cardName(card);
    const ahead = waitlist
      .filter((w) => w.domainId === entry.domainId && w.rank < entry.rank && w.userId !== card.userId)
      .sort((a, b) => a.rank - b.rank)[0];
    const projectsOn = Array.from(
      new Set(assignments.filter((a) => a.userId === card.userId).map((a) => projectNames[a.projectId] ?? "")),
    ).filter(Boolean);
    const ok = await dialog.confirm({
      title: `Accept ${name} off the ${entry.domainName} waitlist?`,
      description: (
        <div className="flex flex-col gap-3">
          <p>
            This makes them a member, creates their DALI Google account and sends the acceptance email now. You
            can't undo it.
          </p>
          <dl className="flex flex-col gap-1.5 rounded-os-item bg-os-raised p-3 text-[13px] border border-os-container">
            <div className="flex justify-between gap-3">
              <dt className="text-muted-foreground">Domain</dt>
              <dd className="font-semibold text-foreground">{entry.domainName}, P1</dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-muted-foreground">Starts</dt>
              <dd className="font-semibold text-foreground">{termCode}</dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-muted-foreground">On the board</dt>
              <dd className="font-semibold text-foreground text-right">Stays on {listNames(projectsOn)}</dd>
            </div>
          </dl>
          {ahead && (
            <p className="flex items-start gap-2 text-[13px] text-os-amber">
              <AlertCircle className="mt-0.5 h-4 w-4 flex-shrink-0" aria-hidden />
              {`${ahead.firstName} ${ahead.lastName}`.trim()} is #{ahead.rank} on the {entry.domainName} waitlist and
              stays on it.
            </p>
          )}
        </div>
      ),
      confirmLabel: "Accept and send email",
      onConfirm: async () => {
        const res = await fetch("/api/staffing/possible-hire/accept", {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ cycleId, domainApplicationId: entry.domainApplicationId }),
        });
        if (!res.ok) {
          const body = (await res.json().catch(() => null)) as { error?: string } | null;
          return body?.error ?? "Couldn't accept them. Try again.";
        }
      },
    });
    if (!ok) return;
    toast.success(`${name} is accepted. Their acceptance email is on its way.`);
    revalidator.revalidate();
  }

  // Remove a member from ONE project (× on a project-column card). Their rows on
  // other projects are untouched.
  async function removeFromProject(userId: string, projectId: string, name: string) {
    const ok = await dialog.confirm(
      takeOffConfirm({
        name,
        projectName: projectNames[projectId] ?? "this project",
        toProjectName: null,
        finalized: isFinalizedOn(userId, projectId),
      }),
    );
    if (!ok) return;
    const before = assignmentsRef.current;
    setAssignments((list) =>
      list.filter((a) => !(a.userId === userId && a.projectId === projectId)),
    );
    try {
      await persist({ cycleId, userId, projectId: null, fromProjectId: projectId });
      revalidator.revalidate();
    } catch (err) {
      setAssignments((list) => restoreMemberRows(list, before, userId, [projectId]));
      toast.error(saveFailed(`remove ${name}`, err));
    }
  }

  // Add a member to a project additively (per-column search). Domains are
  // resolved the same way a drag does; other projects are left intact.
  async function addMemberToProject(userId: string, projectId: string) {
    const member = memberById.get(userId);
    if (!member) return;
    const domains = resolveAssignmentDomains(member, projectId);
    if (!domains) {
      toast.error(noDomain(cardName(member)));
      return;
    }
    const before = assignmentsRef.current;
    setAssignments((list) => [
      ...list.filter((a) => !(a.userId === userId && a.projectId === projectId)),
      ...domains.map((d): Assignment => ({
        userId,
        projectId,
        domainId: d.domainId,
        level: d.level,
        status: "Proposed",
      })),
    ]);
    try {
      await persist({ cycleId, userId, projectId, domains });
      revalidator.revalidate();
    } catch (err) {
      setAssignments((list) => restoreMemberRows(list, before, userId, [projectId]));
      toast.error(saveFailed(`place ${cardName(member)}`, err));
    }
  }

  async function handleRemoveMember(userId: string, name: string) {
    const ok = await dialog.confirm({
      title: `Remove ${name} from this board?`,
      description:
        "They were added to the board by hand, so removing them takes them off it entirely. Search for them again to add them back.",
      confirmLabel: "Remove",
      tone: "destructive",
    });
    if (!ok) return;
    try {
      await postStaffing("/api/staffing/board-member", { cycleId, userId }, "DELETE");
      revalidator.revalidate();
    } catch (err) {
      toast.error(saveFailed(`remove ${name}`, err));
    }
  }

  const termCode = terms.find((t) => t.id === termId)?.code ?? "";

  // Columns share one card fill; states separate by weight: the staging column
  // sits in the darker well, a paused or archived project fades back.
  const toneClasses: Record<"muted" | "active" | "dim", string> = {
    muted: "border-transparent bg-os-well",
    active: "border-transparent bg-os-card",
    dim: "border-transparent bg-os-card opacity-60",
  };
  // pt-1/px on the row (the primitive's default row layout) keeps each column's
  // top + side borders off the scroll-clip edge so they stay visible.
  const shell = (tone: "muted" | "active" | "dim") =>
    cn(
      "flex-shrink-0 w-full md:w-64 border flex flex-col max-h-[calc(100vh-12rem)]",
      // A column is a tall container, not a card: the design's 24px card
      // corner curves away from its own contents at this height, so it takes
      // the 12px item radius instead.
      "rounded-os-item",
      toneClasses[tone],
    );
  // Only the card list scrolls; the header stays pinned. flex-1 + min-h-0 lets
  // it shrink within the column's max-height so overflow-y kicks in.
  const listClass = "flex flex-col gap-2 p-2 flex-1 min-h-0 overflow-y-auto";
  // An empty column keeps a tall drop target so a card can be dropped into it.
  const emptyDropTarget = () => (
    <div className="min-h-[12rem] py-6 text-center text-xs text-muted-foreground">No one placed yet.</div>
  );

  const unassignedCards = board[UNASSIGNED] ?? [];
  const waitlistCardCount = unassignedCards.filter((c) => c.possibleHire).length;

  const columns: KanbanColumn<MemberCardModel>[] = [
    {
      id: UNASSIGNED,
      title: null,
      cards: unassignedCards,
      className: shell("muted"),
      listClassName: listClass,
      headerExtra: (
        <StaffingColumnHeader title="Unassigned">
          <p className="flex min-h-[26px] items-center text-xs text-muted-foreground">
            {unassignedCards.length - waitlistCardCount} to place
          </p>
        </StaffingColumnHeader>
      ),
      renderEmpty: () => (
        <div className="min-h-[12rem] py-6 text-center text-xs text-muted-foreground">
          {boardQuery.trim() || selectedDomainId ? "No one matches." : "Everyone is placed."}
        </div>
      ),
      listHeader:
        waitlistCardCount > 0 ? (
          <div className="flex flex-col gap-0.5 px-0.5 pt-0.5">
            <div className="flex items-baseline justify-between">
              <span className="text-xs font-semibold text-[var(--os-role-violet-ink)]">
                Waitlist
              </span>
              <span className="text-xs text-muted-foreground">
                {waitlistCardCount} start {termCode}
              </span>
            </div>
            <p className="text-xs text-muted-foreground">
              {canManage ? "Not hired yet. Place one on a project to try them out." : "Not hired yet."}
            </p>
          </div>
        ) : undefined,
    },
    ...shownProjects.map<KanbanColumn<MemberCardModel>>((p) => {
      const tone = p.status === "Active" ? "active" : "dim";
      // Roster cards first, then external-mentor cards pinned at the end.
      const cards = [
        ...(board[p.id] ?? []),
        ...(externalCardsByProject.get(p.id) ?? []).filter(externalCardVisible),
      ];
      const roster = rosterByProject.get(p.id)!;
      return {
        id: p.id,
        title: null,
        headerExtra: (
          <StaffingColumnHeader
            title={
              <span className="flex min-w-0 items-center gap-1.5">
            {p.iconEmoji && <ProjectIcon iconEmoji={p.iconEmoji} />}
            <Link
              to={`/projects/${p.id}`}
              prefetch="intent"
              onMouseDown={(e) => e.stopPropagation()}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => e.stopPropagation()}
              aria-label={`Open ${p.name}`}
              title={p.name}
              className="min-w-0 truncate rounded transition-colors hover:text-os-accent hover:underline hover:underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-os-focus"
            >
              {p.name}
            </Link>
          </span>
            }
            count={
              <StaffingPlanCount
                projectName={p.name}
                assignedCount={roster.assigned}
                assignedByDomain={countAssignedByDomain(assignments, p.id)}
                plan={plans?.[p.id]}
              />
            }
          >
            <ProjectFinalizeRow
              projectName={p.name}
              status={roster.status}
              onFinalize={canManage ? () => setFinalizeProjectId(p.id) : undefined}
            />
          </StaffingColumnHeader>
        ),
        cards,
        className: shell(tone),
        listClassName: listClass,
        renderEmpty: emptyDropTarget,
      };
    }),
  ];

  function removeAction(card: MemberCardModel): (() => void) | undefined {
    if (!canManage) return undefined;
    const name = cardName(card);
    if (card.isExternalMentor) {
      const id = card.externalMentorId;
      return id ? () => void removeExternalMentor(id, name) : undefined;
    }
    if (card.columnKey !== UNASSIGNED) return () => void removeFromProject(card.userId, card.columnKey, name);
    // Removing a bidder does nothing: their bid puts them straight back on the board.
    return card.manuallyAdded ? () => void handleRemoveMember(card.userId, name) : undefined;
  }

  function renderMemberCard(card: MemberCardModel, { isDragging, dragHandleProps }: KanbanCardRenderOpts) {
    const placed = card.columnKey !== UNASSIGNED;
    const movable = canManage && !card.isExternalMentor;
    const staffed = movable && !card.possibleHire;
    const staffedOn = new Set(assignments.filter((a) => a.userId === card.userId).map((a) => a.projectId));
    const saveLevel = (domainId: string, level: Level) => {
      const domainName = domains.find((d) => d.id === domainId)?.name ?? domainNames[domainId] ?? "?";
      void upsertDomainLevel(card.userId, domainId, level, domainName);
    };
    return (
      <MemberCard
        card={card}
        projectNames={projectNames}
        onOpenBid={() => bidPanel.open(card.userId)}
        canManage={canManage}
        dragHandleProps={dragHandleProps}
        isDragging={isDragging}
        onRemove={removeAction(card)}
        moveTargets={
          movable
            ? [{ key: UNASSIGNED, label: "Unassigned" }, ...projects.map((p) => ({ key: p.id, label: p.name }))].filter(
                (t) => t.key !== card.columnKey && !staffedOn.has(t.key),
              )
            : undefined
        }
        onMove={(to) => void moveMember(card.userId, card.columnKey, to)}
        alsoPlaceTargets={
          movable && placed
            ? projects.filter((p) => !staffedOn.has(p.id)).map((p) => ({ key: p.id, label: p.name }))
            : undefined
        }
        onAlsoPlace={(projectId) => void addMemberToProject(card.userId, projectId)}
        allDomains={domains}
        onChangeDomainLevel={staffed ? saveLevel : undefined}
        onAddDomain={staffed ? saveLevel : undefined}
        onToggleAssignmentDomain={
          staffed && placed
            ? (domainId) => void toggleAssignmentDomain(card.userId, card.columnKey, domainId)
            : undefined
        }
        isMentor={staffed && placed ? mentorRoles[card.userId] ?? card.level === "P3" : undefined}
        onChangeRole={(next) => void changeMentorRole(card.userId, cardName(card), next)}
        onAccept={
          canManage && card.possibleHire && placed && card.possibleHire.staleDomainIds.length === 0
            ? () => void acceptPossibleHire(card)
            : undefined
        }
      />
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="flex min-w-0 max-w-full flex-wrap items-center gap-2">
          <div className="relative">
            <SearchInput
              size="sm"
              containerClassName="w-56 sm:w-72"
              value={boardQuery}
              onChange={(e) => setBoardQuery(e.target.value)}
              placeholder="Search people, domains, application…"
              aria-label="Search the board"
            />
            {boardQuery && (
              <button
                type="button"
                onClick={() => setBoardQuery("")}
                aria-label="Clear search"
                className="absolute right-1.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground rounded p-0.5"
              >
                <X className="w-3.5 h-3.5" aria-hidden />
              </button>
            )}
          </div>
          <StaffingFilters
            domains={domains}
            domainId={selectedDomainId}
            onDomainChange={(id) =>
              setSearchParams(
                (prev) => {
                  if (id) prev.set("domain", id);
                  else prev.delete("domain");
                  return prev;
                },
                { replace: true },
              )
            }
            terms={terms}
            termId={termId}
            onTermChange={(id) =>
              setSearchParams(
                (prev) => {
                  prev.set("term", id);
                  return prev;
                },
                { replace: true },
              )
            }
          />
          {boardQuery.trim() && (
            <span className="text-xs text-muted-foreground whitespace-nowrap">
              {visibleMembers.length} of {membersForBoard.length} shown
            </span>
          )}
          {filteredProject && (
            <button
              type="button"
              className={filterPillClass()}
              aria-label={`Show every project, not only ${filteredProject.name}`}
              onClick={() =>
                setSearchParams(
                  (prev) => {
                    prev.delete("project");
                    return prev;
                  },
                  { replace: true },
                )
              }
            >
              Only {filteredProject.name}
              <X className="w-3.5 h-3.5 text-muted-foreground" aria-hidden />
            </button>
          )}
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          {canManage && <TermSetup termId={termId} termCode={termCode} />}
          {canManage && (
            <AddMemberFlow
              cycleId={cycleId}
              projects={projects.map((p) => ({ id: p.id, name: p.name, iconEmoji: p.iconEmoji }))}
              members={membersForBoard}
              assignments={assignments}
              domains={domains}
              onStaffToProject={(userId, projectId) => void addMemberToProject(userId, projectId)}
              onExternalMentorAdded={() => loadExternalMentorsRef.current()}
            />
          )}
          {canManage && projects.length > 0 && (
            <Button size="sm" onClick={() => setFinalizeAllOpen(true)}>
              Finalize projects
            </Button>
          )}
        </div>
      </div>

      {driftedProjects.length > 0 && (
        <div
          className={cn(
            "px-3 py-2 text-sm",
            "rounded-os-item border border-os-amber/30 bg-os-amber/10 text-os-amber",
          )}
        >
          {driftedProjects.length} project{driftedProjects.length === 1 ? "" : "s"}{" "}
          {driftedProjects.length === 1 ? "has" : "have"} changes to finalize:{" "}
          {driftedProjects.map((p, i) => (
            <span key={p.id}>
              {i > 0 && ", "}
              {canManage ? (
                <button
                  type="button"
                  onClick={() => setFinalizeProjectId(p.id)}
                  className="underline underline-offset-2 hover:opacity-80"
                >
                  {p.name}
                </button>
              ) : (
                p.name
              )}
            </span>
          ))}
        </div>
      )}

      {/* Stable id: with multiple DndContexts mounting (tabbed workspace
          iframe + other boards) the default useId differs between SSR and
          client, hydration-mismatches dnd-kit's internal ids, and drag never
          activates. A fixed id keeps server/client deterministic. The primitive
          owns the DndContext, the SortableContext per column, the coral isOver
          ring, and the DragOverlay; the staffing-specific optimistic state +
          index math + SSE guard stay in this component. */}
      <KanbanBoard<MemberCardModel>
        id="staffing-board"
        columns={columns}
        getCardId={(c) => cardId(c.userId, c.columnKey)}
        getCardData={(c) => ({ userId: c.userId, fromColumn: c.columnKey })}
        draggable={canManage}
        sortable
        onDragEnd={handleDragEnd}
        renderCard={renderMemberCard}
        renderOverlay={(activeId) => {
          const card = activeId ? cardByCardId.get(activeId) : undefined;
          return (
            card && (
              <div className="cursor-grabbing rounded-os-item shadow-lg">
                {renderMemberCard(card, { isDragging: false, dragHandleProps: {} })}
              </div>
            )
          );
        }}
      />

      <BidSidePanel
        cards={columns.flatMap((c) => c.cards)}
        getMember={(userId) => memberById.get(userId)}
        projectNames={projectNames}
        boardProjects={projects.map((p) => ({ id: p.id, name: p.name, iconEmoji: p.iconEmoji }))}
        assignedProjectIds={(userId) => Array.from(new Set(assignments.filter((a) => a.userId === userId).map((a) => a.projectId)))}
        staffedCounts={staffedCounts}
        canManage={canManage}
        onPlace={(userId, projectId) => void addMemberToProject(userId, projectId)}
      />

      {finalizeProjectId && (
        <FinalizeModal
          open={true}
          onClose={() => setFinalizeProjectId(null)}
          cycleId={cycleId}
          termId={termId}
          projectId={finalizeProjectId}
          projectName={projectNames[finalizeProjectId] ?? "project"}
          defaultSlackChannel={
            projects.find((p) => p.id === finalizeProjectId)?.slackChannelName ??
            sanitizeChannelName(projectNames[finalizeProjectId] ?? "")
          }
          defaultGithubSlug={
            projects.find((p) => p.id === finalizeProjectId)?.githubTeamSlug ?? ""
          }
          pi={pisByProject[finalizeProjectId] ?? null}
          coreMembers={coreMembers}
        />
      )}

      {finalizeAllOpen && (
        <FinalizeAllModal
          open={true}
          onClose={() => setFinalizeAllOpen(false)}
          cycleId={cycleId}
          termId={termId}
          termCode={termCode}
          projects={projects.map((p) => ({ id: p.id, name: p.name, status: rosterByProject.get(p.id)!.status }))}
        />
      )}
    </div>
  );
}

/** The server's reason is shown when it gives one. */
function saveFailed(action: string, err: unknown): string {
  const reason = err instanceof Error ? err.message : "";
  return `Couldn't ${action}. ${reason || "Try again."}`;
}

function noDomain(name: string): string {
  return `${name} has no bid and no domain yet, so there's nothing to place them as. Add a domain on their card first.`;
}

async function postStaffing(url: string, body: unknown, method: "POST" | "DELETE" = "POST"): Promise<void> {
  const res = await fetch(url, {
    method,
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const json = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(json.error ?? "");
  }
}

async function persist(args: {
  cycleId: string;
  userId: string;
  projectId: string | null;
  fromProjectId?: string;
  domainId?: string;
  level?: Preference["level"];
  domains?: { domainId: string; level: Preference["level"] }[];
}): Promise<void> {
  await postStaffing("/api/staffing/assign", args);
}

function persistOrder(args: { cycleId: string; columnKey: string; userIds: string[] }): Promise<void> {
  return postStaffing("/api/staffing/reorder", args);
}

// Board card identity is (userId, columnKey): a member staffed on multiple
// projects has one card per column, so userId alone isn't unique. dnd-kit uses
// this string as both the draggable id and the React key.
function cardId(userId: string, columnKey: string): string {
  return `${userId}::${columnKey}`;
}
function parseCardId(id: string): { userId: string; columnKey: string } {
  const i = id.indexOf("::");
  return i === -1
    ? { userId: id, columnKey: UNASSIGNED }
    : { userId: id.slice(0, i), columnKey: id.slice(i + 2) };
}

// Replace the order rows for the destination column with `userIds` (in their new
// order), preserving every other column's rows. The moved user's stale row in the
// SOURCE column is dropped (a member can legitimately hold order rows in several
// columns now, so we can't clear all of their rows).
function mergeColumnOrder(
  prev: { userId: string; columnKey: string; sortKey: number }[],
  columnKey: string,
  userIds: string[],
  movedUserId: string,
  fromColumn: string,
): { userId: string; columnKey: string; sortKey: number }[] {
  const kept = prev.filter(
    (o) =>
      o.columnKey !== columnKey &&
      !(o.userId === movedUserId && o.columnKey === fromColumn),
  );
  const fresh = userIds.map((userId, sortKey) => ({ userId, columnKey, sortKey }));
  return [...kept, ...fresh];
}
