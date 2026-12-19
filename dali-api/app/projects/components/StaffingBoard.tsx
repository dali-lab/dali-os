import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useDialog } from "~/components/ui/dialog";
import { useToast } from "~/components/ui/toast";
import { Link, useSearchParams, useRevalidator } from "react-router";
import { useEventStream } from "~/hooks/useEventStream";
import type { TermOption } from "~/lib/terms.shared";
import type { DragEndEvent } from "@dnd-kit/core";
import { KanbanBoard, type KanbanColumn } from "~/components/board/KanbanBoard";
import {
  buildBoard,
  countStaffed,
  listNames,
  matchesBoardSearch,
  possibleHireNames,
  projectFinalizeState,
  projectsInView,
  resolveAssignmentDomains,
  UNASSIGNED,
  waitlistMembersInView,
  type BoardWaitlistEntry,
  type MemberCardModel,
  type MemberInput,
  type Assignment,
  type Preference,
} from "../lib/staffing-board";
import { AlertCircle, CheckCircle2, ChevronRight, X } from "lucide-react";
import { Button } from "~/components/ui/Button";
import { SearchInput } from "~/components/ui/SearchInput";
import { TextInput } from "~/components/ui/TextInput";
import { mentorPairLabel, type BoardMentorPair } from "../lib/mentor-pair-label";
import { filterPillClass } from "~/components/ui/floating/styles";
import { Tooltip } from "~/components/ui/floating";
import { cn } from "~/lib/cn";
import { MemberCard, MemberCardPreview } from "./MemberCard";
import { RoleBadge } from "./RoleBadge";
import { BidModal } from "./BidModal";
import { useRecordPanel } from "~/components/side-panel/use-side-panel";
import { FinalizeModal } from "./FinalizeModal";
import type { PiPerson } from "./PiPicker";
import { FinalizeAllModal } from "./FinalizeAllModal";
import { AddMemberFlow } from "./AddMemberFlow";
import { StaffingFilters } from "./StaffingFilters";
import { sanitizeChannelName } from "~/slack/lib/channel-name";
import { IssueTermAgreementsButton } from "~/signing/components/IssueTermAgreementsButton";
import type { Level } from "~/lib/level";
import type { DomainLevel } from "../lib/staffing-board";
import { promotionConfirm } from "../lib/level-rules";
import { countAssignedByDomain, type StaffingPlan } from "../lib/staffing-plan";
import { FinalizeAction, PausedLabel, StaffingPlanPill, StaffingPlanSubtitle } from "./StaffingPlanCard";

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
  mentorPairs?: BoardMentorPair[];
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
  mentorPairs = [],
  members,
  initialAssignments,
  cardOrder,
  projectNames,
  domainNames,
  waitlist,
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
  const [error, setError] = useState<string | null>(null);
  // Board text search. Filters visible cards by name/email, eligibility domain,
  // and full application text (bid answers + preference notes) — see
  // matchesBoardSearch. Client-side only; every field is already loaded.
  const [boardQuery, setBoardQuery] = useState("");
  const bidPanel = useRecordPanel("bid");
  // Project id whose finalize modal is open, or null.
  const [finalizeProjectId, setFinalizeProjectId] = useState<string | null>(null);
  // Whether the "Finalize all" (whole-cycle) modal is open.
  const [finalizeAllOpen, setFinalizeAllOpen] = useState(false);
  // The user's own open/closed choice for Unassigned; null follows the member count.
  const [unassignedOverride, setUnassignedOverride] = useState<boolean | null>(null);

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

  // Toggle a card's role. Optimistic, then refetch to reconcile.
  const toggleMentorRole = useCallback(
    async (userId: string, next: boolean) => {
      setMentorRoles((prev) => ({ ...prev, [userId]: next }));
      try {
        await fetch(`/api/staffing/mentor-role`, {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ cycleId, userId, isMentor: next }),
        });
      } finally {
        loadMentorRolesRef.current();
      }
    },
    [cycleId],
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
      const promotion = promotionConfirm({
        name: member ? cardName(member) : "this member",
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
      const prevAssignments = assignments;
      if (assignments.some((a) => a.userId === userId && a.domainId === domainId && a.level !== level)) {
        setAssignments((list) =>
          list.map((a): Assignment =>
            a.userId === userId && a.domainId === domainId
              ? { ...a, level, status: "Proposed" }
              : a,
          ),
        );
      }

      setError(null);
      try {
        const res = await fetch("/api/staffing/eligibility", {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ cycleId, userId, domainId, level }),
        });
        if (!res.ok) {
          const json = (await res.json().catch(() => ({}))) as { error?: string };
          throw new Error(json.error ?? `Failed: ${res.status}`);
        }
        revalidator.revalidate();
      } catch (err) {
        setDomainLevelsByUser((map) => ({ ...map, [userId]: prev }));
        setAssignments(prevAssignments);
        setError(err instanceof Error ? err.message : "Failed to update domain");
      }
    },
    [assignments, cycleId, dialog, domainLevelsByUser, members, revalidator],
  );

  const toggleAssignmentDomain = useCallback(
    async (userId: string, projectId: string, domainId: string) => {
      const current = assignments.filter(
        (a) => a.userId === userId && a.projectId === projectId,
      );
      if (current.length === 0) return;

      const has = current.some((a) => a.domainId === domainId);
      let next: Assignment[];
      if (has) {
        if (current.length === 1) {
          setError("Keep at least one domain, or drag the card to Unassigned.");
          return;
        }
        // The server rewrites every live row on this project as Proposed when
        // any domain changes, so all survivors flip too, not just the removed one.
        next = current
          .filter((a) => a.domainId !== domainId)
          .map((a): Assignment => ({ ...a, status: "Proposed" }));
      } else {
        const levels = domainLevelsByUser[userId] ?? members.find((m) => m.userId === userId)?.domainLevels ?? [];
        const dl = levels.find((d) => d.domainId === domainId);
        if (!dl) {
          setError("Add that domain to their eligibility first.");
          return;
        }
        next = [
          ...current.map((a): Assignment => ({ ...a, status: "Proposed" })),
          { userId, projectId, domainId, level: dl.level, status: "Proposed" },
        ];
      }

      const prevAssignments = assignments;
      setAssignments((list) => [
        ...list.filter((a) => !(a.userId === userId && a.projectId === projectId)),
        ...next,
      ]);
      setError(null);
      try {
        await persist({
          cycleId,
          userId,
          projectId,
          domains: next.map((a) => ({ domainId: a.domainId, level: a.level })),
        });
        revalidator.revalidate();
      } catch (err) {
        setAssignments(prevAssignments);
        setError(err instanceof Error ? err.message : "Failed to update domains");
      }
    },
    [assignments, cycleId, domainLevelsByUser, members, revalidator],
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
        "This drops the external mentor's placement. You can add them back from the project column.",
      confirmLabel: "Remove",
      tone: "destructive",
    });
    if (!ok) return;
    setExternalMentors((prev) => prev.filter((e) => e.id !== id));
    try {
      await fetch(`/api/staffing/external-mentor?id=${encodeURIComponent(id)}`, {
        method: "DELETE",
        credentials: "include",
      });
    } finally {
      loadExternalMentorsRef.current();
    }
  }, [dialog]);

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

  // Projects that were finalized and then edited since — surfaced as a banner
  // above the board so a lead notices without checking every column.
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
    moveMember(data.userId, data.fromColumn ?? UNASSIGNED, overId);
  }

  function moveMember(userId: string, fromColumn: string, overId: string) {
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
        setError(
          `Can't infer a domain + level for ${member.firstName} ${member.lastName}: they have no bid and no domain eligibility. Add a bid or set their eligibility.`,
        );
        return;
      }
    }

    const prevAssignments = assignments;
    const prevOrder = order;

    // Optimistic assignment update: drop the member's rows on the SOURCE project
    // only (their other projects stay put), then add the target rows.
    if (!movedWithinColumn) {
      const withoutSource = sourceProjectId
        ? assignments.filter(
            (a) => !(a.userId === userId && a.projectId === sourceProjectId),
          )
        : assignments;
      setAssignments(
        targetProjectId === null
          ? withoutSource
          : [
              ...withoutSource,
              ...assignmentDomains!.map((d): Assignment => ({
                userId,
                projectId: targetProjectId,
                domainId: d.domainId,
                level: d.level,
                status: "Proposed",
              })),
            ],
      );
    }

    // Optimistic order update for the destination column. Other users' rows are
    // preserved; the moved card and its new neighbours get fresh indices.
    setOrder((prev) => mergeColumnOrder(prev, toColumn, nextDestIds, userId, fromColumn));
    setError(null);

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
        setAssignments(prevAssignments);
        setOrder(prevOrder);
        setError(err instanceof Error ? err.message : "Failed to save");
      })
      .finally(() => {
        pendingSaves.current = Math.max(0, pendingSaves.current - 1);
      });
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
          <dl className="flex flex-col gap-1.5 rounded-os-item bg-os-well p-3 text-[13px]">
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
    const ok = await dialog.confirm({
      title: `Take ${name} off ${projectNames[projectId] ?? "this project"}?`,
      description:
        "Their staffing assignment on this project is removed. Other projects they're staffed on are untouched.",
      confirmLabel: "Remove",
      tone: "destructive",
    });
    if (!ok) return;
    const prevAssignments = assignments;
    setAssignments((list) =>
      list.filter((a) => !(a.userId === userId && a.projectId === projectId)),
    );
    setError(null);
    try {
      await persist({ cycleId, userId, projectId: null, fromProjectId: projectId });
      revalidator.revalidate();
    } catch (err) {
      setAssignments(prevAssignments);
      setError(err instanceof Error ? err.message : "Failed to remove from project");
    }
  }

  // Add a member to a project additively (per-column search). Domains are
  // resolved the same way a drag does; other projects are left intact.
  async function addMemberToProject(userId: string, projectId: string) {
    const member = memberById.get(userId);
    if (!member) return;
    const domains = resolveAssignmentDomains(member, projectId);
    if (!domains) {
      setError(
        `Can't infer a domain + level for ${member.firstName} ${member.lastName}: they have no bid and no domain eligibility. Add a bid or set their eligibility.`,
      );
      return;
    }
    const prevAssignments = assignments;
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
    setError(null);
    try {
      await persist({ cycleId, userId, projectId, domains });
      revalidator.revalidate();
    } catch (err) {
      setAssignments(prevAssignments);
      setError(err instanceof Error ? err.message : "Failed to add member");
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
    setError(null);
    try {
      const res = await fetch("/api/staffing/board-member", {
        method: "DELETE",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ cycleId, userId }),
      });
      if (!res.ok) {
        const json = (await res.json().catch(() => ({}))) as { error?: string };
        setError(json.error ?? `Failed to remove member: ${res.status}`);
        return;
      }
      revalidator.revalidate();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to remove member");
    }
  }

  const toggleUnassigned = () => setUnassignedOverride(!unassignedCollapsed);
  const termCode = terms.find((t) => t.id === termId)?.code ?? "";

  // Columns share one card fill; states separate by weight: the staging column
  // sits in the darker well, a paused or archived project fades back.
  const toneClasses: Record<"muted" | "active" | "dim", string> = {
    muted: "border-transparent bg-os-well",
    active: "border-transparent bg-os-card",
    dim: "border-transparent bg-os-card",
  };
  // pt-1/px on the row (the primitive's default row layout) keeps each column's
  // top + side borders off the scroll-clip edge so they stay visible.
  const shell = (tone: "muted" | "active" | "dim", rail = false) =>
    cn(
      "flex-shrink-0 w-full border flex flex-col",
      "max-h-[calc(100vh-12rem)] motion-safe:transition-[width] motion-safe:duration-200 motion-safe:ease-out",
      rail ? "md:w-12 md:min-h-48" : "md:w-64",
      // A column is a tall container, not a card: the design's 24px card
      // corner curves away from its own contents at this height, so it takes
      // the 12px item radius instead.
      "rounded-os-item",
      toneClasses[tone],
    );
  // Only the card list scrolls; the header stays pinned. flex-1 + min-h-0 lets
  // it shrink within the column's max-height so overflow-y kicks in.
  const listClass = "flex flex-col gap-2 p-2 flex-1 min-h-0 overflow-y-auto";
  // A paused or archived column fades its cards; the header keeps its label at full strength.
  const dimListClass = cn(listClass, "opacity-60");
  // An empty column keeps a tall drop target so a card can be dropped into it.
  const emptyDropTarget = () => (
    <div className="text-xs text-muted-foreground italic text-center py-4 min-h-[12rem]">
      Empty
    </div>
  );

  const emptyUnassigned = () => (
    <div className="flex min-h-[12rem] items-center justify-center text-center text-xs text-muted-foreground">
      No unassigned members
    </div>
  );

  const unassignedCards = board[UNASSIGNED] ?? [];
  const unassignedEmpty = unassignedCards.length === 0;
  const unassignedCollapsed = unassignedOverride ?? unassignedEmpty;
  useEffect(() => setUnassignedOverride(null), [unassignedEmpty]);
  const waitlistCardCount = unassignedCards.filter((c) => c.possibleHire).length;

  const columns: KanbanColumn<MemberCardModel>[] = [
    {
      id: UNASSIGNED,
      title: null,
      cards: unassignedCards,
      className: shell("active", unassignedCollapsed),
      headerClassName: UNASSIGNED_HEADER,
      listClassName: unassignedCollapsed ? "min-h-0 flex-1 [&>*]:hidden md:min-h-24" : listClass,
      headerExtra: (
        <UnassignedHeader
          collapsed={unassignedCollapsed}
          count={unassignedCards.length}
          bidding={unassignedCards.length - waitlistCardCount}
          onToggle={toggleUnassigned}
        />
      ),
      renderEmpty: unassignedCollapsed ? undefined : emptyUnassigned,
      listHeader:
        !unassignedCollapsed && waitlistCardCount > 0 ? (
          <div className="flex flex-col gap-0.5 px-0.5 pt-0.5">
            <div className="flex items-baseline justify-between">
              <span className="text-[11px] font-bold uppercase tracking-[0.08em] text-[var(--os-role-violet-ink)]">
                Waitlist
              </span>
              <span className="text-xs text-muted-foreground">
                {waitlistCardCount} start {termCode}
              </span>
            </div>
            <p className="text-xs text-muted-foreground">
              {canManage ? "Not hired yet. Drag onto a project to try them out." : "Not hired yet."}
            </p>
          </div>
        ) : undefined,
    },
    ...finalizedLast(shownProjects, assignments).map<KanbanColumn<MemberCardModel>>((p) => {
      const tone = p.status === "Active" ? "active" : "dim";
      // Roster cards first, then external-mentor cards pinned at the end.
      const cards = [
        ...(board[p.id] ?? []),
        ...(externalCardsByProject.get(p.id) ?? []).filter(externalCardVisible),
      ];
      const possibleHires = possibleHireNames(membersForBoard, assignments, p.id);
      const assignedCount = (board[p.id]?.length ?? 0) - possibleHires.length;
      const { state: finalizeState, pending } = projectFinalizeState(assignments, p.id);
      const finalizeTooltip =
        finalizeState === "finalized"
          ? "Finalized. Re-run to set up Slack, GitHub, or email again."
          : finalizeState === "drifted"
            ? `${pending} change${pending === 1 ? "" : "s"} since finalize. Finalize again to apply them.`
            : "Lock the roster and set up the project's Slack channel and GitHub team. Run this once all members are placed.";
      const finalizeAction = (
        <FinalizeAction
          projectName={p.name}
          state={finalizeState}
          pending={pending}
          canManage={canManage}
          blockedReason={
            possibleHires.length > 0
              ? `Accept or remove ${listNames(possibleHires)} first. Finalizing never accepts anyone off the waitlist.`
              : null
          }
          tooltip={finalizeTooltip}
          onFinalize={() => setFinalizeProjectId(p.id)}
          hold={finalizeProjectId === p.id}
        />
      );
      const subtitle = (
        <StaffingPlanSubtitle
          action={p.status === "Paused" ? <PausedLabel /> : finalizeAction}
          possibleHires={possibleHires.length} />
      );
      return {
        id: p.id,
        title: (
          <div className="flex min-h-12 items-start justify-between gap-3 whitespace-normal">
          <div className="flex min-w-0 flex-1 flex-col items-start gap-1">
          <Link
            to={`/projects/${p.id}`}
            prefetch="intent"
            onMouseDown={(e) => e.stopPropagation()}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
            aria-label={`Open ${p.name}`}
            title={p.name}
            className="max-w-full break-words rounded font-medium leading-6 text-os-on-band transition-colors line-clamp-2 hover:text-os-on-band-meta focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-os-on-band"
          >
            {p.name}
          </Link>
          {p.status !== "Active" && p.status !== "Paused" && (
            <span
              data-testid="project-status-tag"
              className={cn(
                "rounded-full px-2 py-0.5 text-[11px] font-medium leading-4 text-os-on-band",
                "bg-os-on-band/15",
              )}
            >
              {p.status}
            </span>
          )}
          </div>
          <div className="flex min-h-6 max-w-[55%] flex-shrink-0 items-center">
            <StaffingPlanPill
              assignedCount={assignedCount}
              assignedByDomain={countAssignedByDomain(assignments, p.id)}
              plan={plans?.[p.id]}
            />
          </div>
          </div>
        ),
        subtitle,
        cards,
        headerClassName: cn(
          "flex items-center justify-between gap-2 rounded-t-os-item px-3 py-3 text-os-on-band",
          tone === "dim" ? "bg-os-band/75" : "bg-os-band",
        ),
        className: shell(tone),
        listClassName: tone === "dim" ? dimListClass : listClass,
        renderEmpty: emptyDropTarget,
        headerExtra: false,
      };
    }),
  ];

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-2">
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
        <div className="flex items-center gap-3 flex-wrap">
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
            <Tooltip
              variant="rich"
              content="Finalize every project on the board at once. Defaults to propagating assignments only; opt into Slack/GitHub/email per run."
            >
              <button
                type="button"
                onClick={() => setFinalizeAllOpen(true)}
                className={cn(filterPillClass(), "focus:outline-none focus:ring-2 focus:ring-os-accent/40")}
              >
                <CheckCircle2 className="w-4 h-4" aria-hidden />
                Finalize all
              </button>
            </Tooltip>
          )}
        </div>
      </div>

      {canManage && (
        <div className="flex flex-col gap-2">
          <TermChannelBanner termId={termId} termCode={termCode} />
          <IssueTermAgreementsBanner termId={termId} termCode={termCode} />
        </div>
      )}

      {driftedProjects.length > 0 && (
        <div
          className={cn(
            "px-3 py-2 text-sm",
            "rounded-os-item border border-os-amber/30 bg-os-amber/10 text-os-amber",
          )}
        >
          {driftedProjects.length} project{driftedProjects.length === 1 ? "" : "s"}{" "}
          {driftedProjects.length === 1 ? "has" : "have"} changes you haven&apos;t finalized:{" "}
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
        error={error}
        renderCard={(card, { isDragging, dragHandleProps }) => (
          <MemberCard
            card={card}
            projectNames={projectNames}
            onOpenBid={() => bidPanel.open(card.userId)}
            // Remove (×): external-mentor cards remove their placement; a project
            // column card removes them from just that project (any member, bid or
            // not); on the Unassigned column the × removes a manual board add —
            // it's hidden for bidders there, since board-member DELETE never
            // touches a bid, so a bidder would just reappear.
            onRemove={
              card.isExternalMentor
                ? canManage && card.externalMentorId
                  ? () => void removeExternalMentor(card.externalMentorId!, cardName(card))
                  : undefined
                : !canManage
                  ? undefined
                  : card.columnKey === UNASSIGNED
                    ? card.manuallyAdded
                      ? () => void handleRemoveMember(card.userId, cardName(card))
                      : undefined
                    : () => void removeFromProject(card.userId, card.columnKey, cardName(card))
            }
            draggable={canManage}
            onAccept={
              canManage &&
              card.possibleHire &&
              card.columnKey !== UNASSIGNED &&
              card.possibleHire.staleDomainIds.length === 0
                ? () => void acceptPossibleHire(card)
                : undefined
            }
            moveTargets={
              canManage && !card.isExternalMentor
                ? [
                    { key: UNASSIGNED, label: "Unassigned" },
                    ...projects.map((p) => ({ key: p.id, label: p.name })),
                  ].filter((t) => t.key !== card.columnKey)
                : undefined
            }
            onMove={(to) => moveMember(card.userId, card.columnKey, to)}
            dragHandleProps={dragHandleProps}
            isDragging={isDragging}
            pairLine={(() => {
              if (card.isExternalMentor || card.columnKey === UNASSIGNED) return undefined;
              const label = mentorPairLabel(mentorPairs, card.userId, card.columnKey);
              if (!label) return undefined;
              return (
                <Link
                  to={`/projects/${card.columnKey}?tab=mentorship`}
                  onClick={(e) => e.stopPropagation()}
                  onPointerDown={(e) => e.stopPropagation()}
                  title={label}
                  className="truncate text-xs text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
                >
                  {label}
                </Link>
              );
            })()}
            mentorSlot={(() => {
              // Mentor/mentee role badge, on project-column cards for managers.
              // Default role follows the assignment level (P3 → mentor); the
              // override flips it. External mentors are inherently mentors.
              if (!canManage || card.isExternalMentor || card.possibleHire) return undefined;
              if (card.columnKey === UNASSIGNED) return undefined;
              const defaultMentor = card.level === "P3";
              const isMentor = mentorRoles[card.userId] ?? defaultMentor;
              return (
                <RoleBadge
                  isMentor={isMentor}
                  onToggle={() => void toggleMentorRole(card.userId, !isMentor)}
                />
              );
            })()}
            canEditDomains={canManage && !card.isExternalMentor && !card.possibleHire}
            allDomains={domains}
            assignmentDomainIds={card.assignmentDomainIds}
            onToggleAssignmentDomain={
              canManage && !card.isExternalMentor && !card.possibleHire && card.columnKey !== UNASSIGNED
                ? (domainId) => void toggleAssignmentDomain(card.userId, card.columnKey, domainId)
                : undefined
            }
            onChangeDomainLevel={(domainId, level) => {
              const name =
                domains.find((d) => d.id === domainId)?.name ??
                domainNames[domainId] ??
                "?";
              void upsertDomainLevel(card.userId, domainId, level, name);
            }}
            onAddDomain={(domainId, level) => {
              const name =
                domains.find((d) => d.id === domainId)?.name ??
                domainNames[domainId] ??
                "?";
              void upsertDomainLevel(card.userId, domainId, level, name);
            }}
          />
        )}
        renderOverlay={(activeId) => {
          const card = activeId ? cardByCardId.get(activeId) ?? null : null;
          return card ? (
            <MemberCardPreview card={card} projectNames={projectNames} />
          ) : null;
        }}
      />

      <BidModal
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
          projects={projects.map((p) => ({ id: p.id, name: p.name }))}
        />
      )}

    </div>
  );
}

// Full-width banner: get-or-create a term-wide Slack channel (e.g. #26x) and
// One preview row from GET /api/agreements/issue (kept in step with
// IssuablePreview in signing/lib/issue.server.ts — that file is server-only).
// Core-only, term-level banner beside the term Slack channel setup: put this
// term's agreements in force and notify the staffed roster (finalize staffing
// first). The shared IssueTermAgreementsButton owns the preview/confirm/issue
// flow — the same control the Core ▸ Agreements hub uses.
function IssueTermAgreementsBanner({ termId, termCode }: { termId: string; termCode: string }) {
  return (
    <div className="w-full px-4 py-3 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between rounded-os-card bg-os-card">
      <div className="min-w-0">
        <p className="text-sm font-heading font-semibold text-foreground">
          Term agreements{termCode ? ` for ${termCode}` : ""}
        </p>
        <p className="mt-1 text-xs text-muted-foreground">
          Put this term's agreements in force and notify the staffed roster to sign. Finalize
          staffing first.
        </p>
      </div>
      <div className="flex items-center gap-2 flex-shrink-0">
        <IssueTermAgreementsButton
          termId={termId}
          variant="primary"
          label="Issue agreements"
          className="whitespace-nowrap"
        />
      </div>
    </div>
  );
}

// invite all current-term Core + Admin/staff + everyone assigned to a project
// this term. The channel name is editable, defaulting to the term code.
function TermChannelBanner({ termId, termCode }: { termId: string; termCode: string }) {
  const dialog = useDialog();
  const [channel, setChannel] = useState(sanitizeChannelName(termCode));
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);

  // Keep the field in sync when the selected term changes.
  useEffect(() => {
    setChannel(sanitizeChannelName(termCode));
    setResult(null);
  }, [termCode]);

  async function run() {
    if (!channel.trim()) return;
    const name = channel.trim();
    const confirmed = await dialog.confirm({
      title: `Create #${name}?`,
      description: `This creates #${name} on Slack and invites all Core members, Admins, and everyone staffed on a project this term. This cannot be undone from here.`,
      confirmLabel: "Create + invite",
    });
    if (!confirmed) return;
    setRunning(true);
    setResult(null);
    try {
      const res = await fetch("/api/staffing/term-channel", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ termId, channel: channel.trim() }),
      });
      const json = (await res.json().catch(() => ({}))) as { message?: string; error?: string };
      if (!res.ok) {
        setResult({ ok: false, message: json.error ?? `Failed: ${res.status}` });
        return;
      }
      setResult({ ok: true, message: json.message ?? "Done." });
    } catch (err) {
      setResult({ ok: false, message: err instanceof Error ? err.message : "Network error" });
    } finally {
      setRunning(false);
    }
  }

  return (
    <div className="w-full px-4 py-3 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between rounded-os-card bg-os-card">
      <div className="min-w-0">
        <p className="text-sm font-heading font-semibold text-foreground">
          Term Slack channel{termCode ? ` for ${termCode}` : ""}
        </p>
        {result && (
          <p
            className={cn(
              "text-xs mt-1",
              result.ok ? "text-os-green" : "text-destructive",
            )}
          >
            {result.ok ? "✓ " : "✗ "}
            {result.message}
          </p>
        )}
      </div>
      <div className="flex items-center gap-2 flex-shrink-0">
        <span className="text-sm text-muted-foreground">#</span>
        <TextInput
          size="sm"
          value={channel}
          disabled={running}
          onChange={(e) => setChannel(e.target.value)}
          placeholder="26x"
          aria-label="Term channel name"
          className="w-32"
        />
        <Tooltip content="Creates the Slack channel and invites all Core, Admins, and everyone staffed this term">
          <Button
            variant="primary"
            size="sm"
            disabled={running || !channel.trim()}
            onClick={run}
            className="whitespace-nowrap"
          >
            {running ? "Creating…" : "Create + invite"}
          </Button>
        </Tooltip>
      </div>
    </div>
  );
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
  const res = await fetch("/api/staffing/assign", {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(args),
  });
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(body.error ?? `Request failed: ${res.status}`);
  }
}

async function persistOrder(args: {
  cycleId: string;
  columnKey: string;
  userIds: string[];
}): Promise<void> {
  const res = await fetch("/api/staffing/reorder", {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(args),
  });
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(body.error ?? `Reorder failed: ${res.status}`);
  }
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


export function finalizedLast<T extends { id: string }>(projects: T[], assignments: Assignment[]): T[] {
  const done = (p: T) => projectFinalizeState(assignments, p.id).state === "finalized";
  return [...projects.filter((p) => !done(p)), ...projects.filter(done)];
}

export const UNASSIGNED_HEADER = "flex items-start px-3 py-3 text-foreground";

// Matches the count pill in StaffingPlanPill.
const COUNT_PILL =
  "inline-flex items-center rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium leading-4 tabular-nums text-muted-foreground";

export function UnassignedHeader({
  collapsed,
  count,
  bidding,
  onToggle,
}: {
  collapsed: boolean;
  count: number;
  bidding: number;
  onToggle: () => void;
}) {
  return (
    <div
      className={cn(
        "flex w-full items-start gap-2",
        collapsed ? "md:flex-col md:items-center" : "min-h-12",
      )}
    >
      <button
        type="button"
        data-testid="unassigned-toggle"
        onClick={onToggle}
        aria-expanded={!collapsed}
        aria-label={collapsed ? "Expand unassigned" : "Collapse unassigned"}
        className="flex h-6 w-6 flex-shrink-0 items-center justify-center rounded text-muted-foreground transition-colors md:self-start hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-os-focus"
      >
        <ChevronRight
          className={cn("h-4 w-4 motion-safe:transition-transform motion-safe:duration-200", !collapsed && "rotate-90")}
          aria-hidden
        />
      </button>
      {collapsed ? (
        <>
          <span className={cn(COUNT_PILL,)}>{count}</span>
          <span className="text-base font-medium leading-6 text-foreground md:[writing-mode:vertical-rl]">
            Unassigned
          </span>
        </>
      ) : (
        <>
          <div className="flex min-w-0 flex-1 flex-col items-start">
            <span className="max-w-full truncate text-base font-medium leading-6 text-foreground">Unassigned</span>
            <span className="text-xs text-muted-foreground">{bidding} bidding</span>
          </div>
          <span className={cn(COUNT_PILL, "mt-0.5")}>{count}</span>
        </>
      )}
    </div>
  );
}
