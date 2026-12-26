import { RecommendationPill } from "~/hiring/components/RecommendationPill";
import { Notice } from "~/components/ui/Notice";
import { LISTS } from "~/lib/page-trails";
import { PageTitle } from "~/components/PageTitle";
import { useState, useCallback, useRef, useEffect, useMemo } from "react";
import { Link, redirect, useLoaderData, useNavigate, useRevalidator } from "react-router";
import type { Route } from "./+types/domain-lead.delibs.$id";
import type { DragEndEvent } from "@dnd-kit/core";
import { prisma } from "~/lib/db.server";
import { recordRouteVisit } from "~/lib/user-pages.server";
import { requireAuth } from "~/lib/auth";
import { redirectToLogin } from "~/lib/login-next";
import { getCollabToken } from "~/lib/collab-token.server";
import { canManageCycle } from "~/hiring/lib/cycle-access.server";
import { requirePageSignedOrRedirect } from "~/hiring/lib/confidentiality";
import { GripVertical } from "lucide-react";
import { useEventStream } from "~/hooks/useEventStream";
import { KanbanBoard, type KanbanColumn } from "~/components/board/KanbanBoard";
import { sendJson } from "~/hiring/lib/lead-cycle-fetch";
import { buildColumnOrder, dropCard, missingReviewsLabel } from "~/hiring/lib/delibs";
import { closeSummary, findRound, parseTimeline } from "~/hiring/lib/cycle-timeline";
import { delibsQualifier } from "~/hiring/lib/cycle-stages.server";
import { inReviewWhere } from "~/hiring/lib/application-pipeline.server";
import { ApplicantPanel, delibsOrder } from "~/hiring/components/delibs/ApplicantPanel";
import { useRecordPanel } from "~/components/side-panel/use-side-panel";
import { Button, buttonClasses } from "~/components/ui/Button";
import { BOARD_CARD_CLASS } from "~/components/board/column";
import { Pill, StatusTag } from "~/components/ui/Pill";
import { DELIBS_COLUMN_MEANING } from "~/hiring/lib/labels";
import { delibColumnLabel } from "~/hiring/lib/cycle-timeline";
import { useOsChrome } from "~/components/os-chrome";
import { useDialog } from "~/components/ui/dialog";
import { useToast } from "~/components/ui/toast";
import { domainApplicationBlindLabels, blindUser } from "~/hiring/lib/anonymization.server";
import { getEngagementSummaries } from "~/hiring/lib/email-engagement.server";
import { ApplicantEngagementChip } from "~/hiring/components/ApplicantEmailPanel";

export const handle = {
  breadcrumbTrail: (data: unknown) => [
    LISTS.hiringDomain,
    { label: `${(data as { session?: { domain?: { name?: string } } }).session?.domain?.name ?? ""} delibs`.trim() },
  ],
};

export const meta: Route.MetaFunction = ({ data }) => {
  const domain = (data as any)?.session?.domain?.name;
  return [{ title: `${domain ? `${domain} ` : ""}delibs · DALI OS` }];
};

export async function loader({ request, params }: Route.LoaderArgs) {
  const auth = await requireAuth(request);
  if (!auth.ok) return redirectToLogin(request);

  const me = await prisma.user.findUnique({
    where: { id: auth.user.sub },
    select: { firstName: true, lastName: true },
  });
  const userName =
    [me?.firstName, me?.lastName].filter(Boolean).join(" ") || auth.user.email;

  const session = await prisma.delibsSession.findUnique({
    where: { id: params.id },
    include: {
      domain: true,
      applicationCycle: {
        include: {
          statusUpdates: { orderBy: { createdAt: "desc" }, take: 1 },
        },
      },
    },
  });
  if (!session) throw new Response("Not found", { status: 404 });

  if (!(await canManageCycle(auth.user.sub, session.applicationCycleId, session.domainId))) return redirect("/");

  const confRedirect = await requirePageSignedOrRedirect(
    auth.user.sub,
    session.applicationCycleId,
    request,
  );
  if (confRedirect) return confRedirect;

  // After the domain-lead + confidentiality gates — this delibs session lands
  // in the lead's recents, keyed to the domain.
  recordRouteVisit(
    auth.user.sub,
    `/hiring/domain-lead/delibs/${params.id}`,
    `${session.domain?.name ?? "Domain"} delibs`,
    request,
  );

  const cycle = await prisma.applicationCycle.findUniqueOrThrow({
    where: { id: session.applicationCycleId },
    select: { id: true, timeline: true },
  });
  // The board's round sets its columns and who qualifies. A round removed from
  // the timeline leaves its board behind with nothing to show.
  const round = findRound(parseTimeline(cycle.timeline), session.roundId);
  const columns = round ? round.columns : [];

  // A board whose round is gone has nothing to qualify for, so skip the query.
  const domainApplications = round
    ? await prisma.domainApplication.findMany({
        where: {
          selected: true,
          // DomainApplication.domainId is the authoritative domain link.
          domainId: session.domainId,
          application: await inReviewWhere({ applicationCycleId: session.applicationCycleId }),
          ...(await delibsQualifier(cycle, session.roundId, session.domainId)),
        },
    include: {
      application: {
        include: {
          user: { select: { firstName: true, lastName: true } },
        },
      },
      reviews: {
        include: {
          cycleReviewer: {
            include: {
              user: {
                select: { firstName: true, lastName: true, daliEmail: true },
              },
            },
          },
        },
      },
      decisions: {
        orderBy: { createdAt: "desc" },
        take: 1,
      },
      interviews: {
        where: { status: { in: ["Scheduled", "Completed"] } },
        include: {
          assignments: {
            where: { status: "Active" },
            include: {
              cycleInterviewer: {
                include: { user: { select: { firstName: true, lastName: true } } },
              },
            },
          },
        },
      },
    },
      })
    : [];

  const blindLabels = await domainApplicationBlindLabels({
    cycleId: session.applicationCycleId,
    domainApplicationIds: domainApplications.map((da) => da.id),
  });
  for (const da of domainApplications) {
    const label = blindLabels.get(da.id);
    if (label) da.application.user = blindUser(da.application.user, label);
  }

  const [collabToken, engagement] = await Promise.all([
    getCollabToken(request),
    getEngagementSummaries(domainApplications.map((da) => da.application.userId)),
  ]);
  const withEngagement = domainApplications.map((da) => ({
    ...da,
    emailEngagement: engagement.get(da.application.userId) ?? null,
  }));

  return { session, domainApplications: withEngagement, collabToken, userName, round, columns };
}

type DomainApp = any;

export default function DelibsRoute() {
  const { session } = useLoaderData<typeof loader>();
  return <DelibsKanban key={session.id} />;
}

function DelibsKanban() {
  const { session, domainApplications, collabToken, userName, round, columns } =
    useLoaderData<typeof loader>();
  const navigate = useNavigate();
  const os = useOsChrome();
  const dialog = useDialog();
  const toast = useToast();

  const defaultColumn = columns[0];

  const appMap = new Map<string, DomainApp>();
  for (const da of domainApplications) {
    appMap.set(da.id, da);
  }

  // Initialize column order from session, sweeping never-moved apps into the
  // default column (the server only persists cards that have been moved).
  const savedOrder = (session.columnOrder ?? {}) as Record<string, string[]>;
  const initialOrder = buildColumnOrder(
    savedOrder,
    appMap.keys(),
    columns,
    defaultColumn,
  );

  const [columnOrder, setColumnOrder] =
    useState<Record<string, string[]>>(initialOrder);
  // The card currently being dragged, or null. Drives the
  // revalidate/poll-adoption guard below. Set on @dnd-kit drag start, cleared on
  // end/cancel.
  const [dragItem, setDragItem] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [closing, setClosing] = useState(false);
  const applicantPanel = useRecordPanel("applicant");
  const order = useMemo(() => delibsOrder(columns, columnOrder), [columns, columnOrder]);

  // Resync local columnOrder from the loader after a revalidation, so concurrent
  // moves by other leads (or newly qualifying apps) show up without a reload.
  // Skip while the user is mid-drag or while a move POST is in flight — the
  // optimistic local state is authoritative until the server response lands.
  const dragItemRef = useRef(dragItem);
  const savingRef = useRef(saving);
  const appMapRef = useRef(appMap);
  dragItemRef.current = dragItem;
  savingRef.current = saving;
  appMapRef.current = appMap;
  const initialOrderRef = useRef(initialOrder);
  initialOrderRef.current = initialOrder;
  useEffect(() => {
    if (dragItemRef.current || savingRef.current) return;
    setColumnOrder(initialOrder);
    // initialOrder is recomputed every render from loader data + columns;
    // depending on its JSON form keeps the effect tied to actual data changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [JSON.stringify(initialOrder)]);

  // A push that lands mid-drag or mid-save is held until both settle, so the
  // optimistic order isn't overwritten under the user's hand.
  const revalidator = useRevalidator();
  const pendingPush = useRef(false);
  useEventStream(
    session.status === "Active"
      ? [`/api/hiring/cycles/${session.applicationCycleId}/delibs/events`]
      : [],
    () => {
      if (dragItemRef.current || savingRef.current) pendingPush.current = true;
      else revalidator.revalidate();
    },
  );
  useEffect(() => {
    if (dragItem || saving || !pendingPush.current) return;
    pendingPush.current = false;
    revalidator.revalidate();
  }, [dragItem, saving, revalidator]);

  const sendMove = useCallback(
    async (cardId: string, toColumn: string, order: string[]) => {
      setSaving(true);
      const sent = await sendJson<{ columnOrder?: Record<string, string[]> | null }>(
        `/api/hiring/delibs/${session.id}/moves`,
        "Couldn't save that move. Try again.",
        { json: { cardId, toColumn, order } },
      );
      if (sent.ok) {
        // Reconcile from the server's authoritative order, but re-add never-moved
        // cards (which the server omits from columnOrder) to the default column so
        // they don't disappear after a drag.
        setColumnOrder(
          buildColumnOrder(sent.body.columnOrder ?? {}, appMapRef.current.keys(), columns, defaultColumn),
        );
      } else {
        toast.error(sent.error);
        setColumnOrder(initialOrderRef.current);
        pendingPush.current = true;
      }
      setSaving(false);
    },
    [session.id, columns, defaultColumn, toast]
  );

  const isClosed = session.status === "Closed";

  function handleDragEnd(event: DragEndEvent) {
    setDragItem(null);
    if (isClosed || !event.over) return;
    const cardId = String(event.active.id);
    const drop = dropCard(columnOrder, cardId, String(event.over.id), columns);
    if (!drop) return;
    setColumnOrder(drop.order);
    sendMove(cardId, drop.toColumn, drop.order[drop.toColumn]);
  }

  async function handleClose() {
    setClosing(true);
    const sent = await sendJson(
      `/api/hiring/delibs/${session.id}`,
      "Couldn't close delibs. Try again.",
      { json: { intent: "close" } },
    );
    if (sent.ok) {
      navigate("/hiring/domain-lead");
    } else {
      toast.error(sent.error);
      revalidator.revalidate();
    }
    setClosing(false);
  }

  const kanbanColumns: KanbanColumn<DomainApp>[] = useMemo(
    () =>
      (columns as string[]).map((col) => {
        const items = (columnOrder[col] ?? [])
          .map((id) => appMap.get(id))
          .filter((da): da is DomainApp => !!da);
        return {
          id: col,
          title: delibColumnLabel(col),
          meaning: DELIBS_COLUMN_MEANING[col] ?? "unset",
          cards: items,
          className: "w-full md:min-h-[400px]",
          listClassName: "flex flex-1 flex-col gap-2 p-2",
          renderEmpty: () => <p className="py-8 text-center text-sm text-muted-foreground">Empty</p>,
        };
      }),
    // appMap is rebuilt every render; columnOrder/columns drive the content.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [columns, columnOrder, domainApplications],
  );

  if (!round) {
    return (
      <div className="flex flex-col gap-3">
        <PageTitle>Delibs · {session.domain.name}</PageTitle>
        <Notice
          action={
            <Link to="/hiring/domain-lead" className={buttonClasses("secondary", "sm")}>
              Open the domain page
            </Link>
          }
        >
          This board's round was removed from the cycle's timeline.
        </Notice>
      </div>
    );
  }

  async function confirmClose() {
    if (!round) return;
    if (
      await dialog.confirm({
        title: "Close delibs and create draft decisions?",
        description: closeSummary(round, columnOrder),
        confirmLabel: "Close",
        tone: "destructive",
      })
    )
      await handleClose();
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-3">
            <PageTitle>
              {round.label} · {session.domain.name}
            </PageTitle>
            {isClosed && <StatusTag word="Closed" />}
          </div>
          <p className={os.bodyText}>
            {isClosed
              ? "This round is closed. Reopen it from the domain page to change it."
              : "Drag applications between columns or reorder them. Changes save as you go."}
          </p>
        </div>
        <div className="flex items-center gap-3">
          {saving && <span className="text-sm text-muted-foreground">Saving…</span>}
          {!isClosed && (
            <Button onClick={confirmClose} pending={closing}>
              Close delibs
            </Button>
          )}
        </div>
      </div>

      <ApplicantPanel
        order={order}
        collabToken={collabToken}
        userName={userName}
        editable={round?.index === 0}
      />

      <KanbanBoard<DomainApp>
        id={`delibs-board-${session.id}`}
        layout="grid"
        columns={kanbanColumns}
        getCardId={(da) => da.id}
        getCardData={(da) => ({ cardId: da.id })}
        draggable={!isClosed}
        sortable
        emptyLabel="Empty"
        onDragStart={(event) => setDragItem(String(event.active.id))}
        onDragEnd={handleDragEnd}
        onDragCancel={() => setDragItem(null)}
        renderCard={(da, { isDragging, dragHandleProps }) => (
          <DelibsCard
            da={da}
            isClosed={isClosed}
            isDragging={isDragging}
            dragHandleProps={dragHandleProps}
            onOpen={() => applicantPanel.open(da.id)}
          />
        )}
        // A floating copy of the dragged card, portaled above the grid. Without
        // this, the in-flow card can clip under an adjacent grid column (the OS
        // drag image the old native-HTML5 drag used floated above everything).
        renderOverlay={(activeId) => {
          const da = activeId ? appMap.get(activeId) ?? null : null;
          return da ? (
            <DelibsCard
              da={da}
              isClosed={false}
              isDragging={false}
              dragHandleProps={{}}
              onOpen={() => {}}
              overlay
            />
          ) : null;
        }}
      />
    </div>
  );
}

// One applicant card on the delibs board. The whole card is the drag handle
// (the @dnd-kit activation-distance sensor lets a press that doesn't move land
// as a click that opens the applicant modal).
function DelibsCard({
  da,
  isClosed,
  isDragging,
  dragHandleProps,
  onOpen,
  overlay = false,
}: {
  da: DomainApp;
  isClosed: boolean;
  isDragging: boolean;
  dragHandleProps: Record<string, unknown>;
  onOpen: () => void;
  /** Rendered inside the DragOverlay — a static floating copy with a shadow. */
  overlay?: boolean;
}) {
  const reviewCount = da.reviews.length;
  const submitted = da.reviews.filter((r: any) => r.submittedAt);
  const submittedCount = submitted.length;
  const missingReviews = missingReviewsLabel(submittedCount, reviewCount);
  const avgScore =
    submitted.length > 0
      ? submitted.reduce((sum: number, r: any) => {
          const scores = r.scores as Record<string, number>;
          const vals = Object.values(scores);
          return (
            sum +
            (vals.length > 0
              ? vals.reduce((a: number, b: number) => a + b, 0) / vals.length
              : 0)
          );
        }, 0) / submitted.length
      : null;

  const fmt = (u: any) =>
    u ? `${u.firstName ?? ""} ${u.lastName ?? ""}`.trim() : "";
  const recPill = (rec: string, key: string) => (
    <RecommendationPill key={key} value={rec} />
  );
  // Reviewer recommendations: one per submitted review.
  const reviewerNames = Array.from(
    new Set(
      (da.reviews ?? [])
        .map((r: any) => fmt(r.cycleReviewer?.user))
        .filter(Boolean),
    ),
  );
  const reviewerRecs = submitted
    .filter((r: any) => r.overallRecommendation)
    .map((r: any) => ({ id: r.id, rec: r.overallRecommendation as string }));
  // Interviewer recommendation: the joint interview rec.
  const interviewerNames = Array.from(
    new Set(
      (da.interviews ?? [])
        .flatMap((iv: any) => iv.assignments ?? [])
        .map((a: any) => fmt(a.cycleInterviewer?.user))
        .filter(Boolean),
    ),
  );
  const interviewRecs = (da.interviews ?? [])
    .filter((iv: any) => iv.recommendation)
    .map((iv: any) => ({ id: iv.id, rec: iv.recommendation as string }));

  const hasReviewers = reviewerNames.length > 0 || reviewerRecs.length > 0;
  const hasInterviewers = interviewerNames.length > 0 || interviewRecs.length > 0;

  return (
    <div
      {...(overlay || isClosed ? {} : dragHandleProps)}
      onClick={overlay ? undefined : onOpen}
      role={overlay ? undefined : "button"}
      tabIndex={overlay ? undefined : 0}
      onKeyDown={
        overlay
          ? undefined
          : (e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                onOpen();
              }
            }
      }
      className={`${BOARD_CARD_CLASS} p-3 transition-all ${
        overlay
          ? "shadow-lg cursor-grabbing"
          : isClosed
            ? "cursor-pointer"
            : "cursor-grab active:cursor-grabbing"
      } ${isDragging ? "opacity-50" : ""}`}
    >
      <div className="flex items-start gap-2">
        {!isClosed && (
          <GripVertical className="size-icon text-os-muted mt-0.5 flex-shrink-0" />
        )}
        <div className="flex-1 min-w-0">
          <h3 className="font-bold text-foreground text-sm truncate">
            {da.application.user.firstName} {da.application.user.lastName}
          </h3>
          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1">
            {missingReviews ? (
              <Pill dot="waiting" className="h-auto! min-h-[22px] max-w-full whitespace-normal!">{missingReviews}</Pill>
            ) : (
              <span className="text-xs text-muted-foreground">
                {submittedCount}/{reviewCount} reviews
              </span>
            )}
            {avgScore !== null && (
              <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-medium text-foreground">
                avg {avgScore.toFixed(1)}
              </span>
            )}
            <ApplicantEngagementChip summary={da.emailEngagement ?? undefined} />
          </div>
          {(hasReviewers || hasInterviewers) && (
            <div className="mt-2 space-y-2 border-t border-border pt-2">
              {hasReviewers && (
                <div>
                  <p className="text-xs font-semibold text-muted-foreground">
                    Reviewers
                  </p>
                  {reviewerNames.length > 0 && (
                    <p className="text-xs text-muted-foreground">
                      {reviewerNames.join(", ")}
                    </p>
                  )}
                  {reviewerRecs.length > 0 && (
                    <div className="flex flex-wrap gap-1 mt-1">
                      {reviewerRecs.map((r: { id: string; rec: string }) =>
                        recPill(r.rec, r.id),
                      )}
                    </div>
                  )}
                </div>
              )}
              {hasInterviewers && (
                <div>
                  <p className="text-xs font-semibold text-muted-foreground">
                    Interviewers
                  </p>
                  {interviewerNames.length > 0 && (
                    <p className="text-xs text-muted-foreground">
                      {interviewerNames.join(", ")}
                    </p>
                  )}
                  {interviewRecs.length > 0 ? (
                    <div className="flex flex-wrap gap-1 mt-1">
                      {interviewRecs.map((r: { id: string; rec: string }) =>
                        recPill(r.rec, r.id),
                      )}
                    </div>
                  ) : (
                    <p className="mt-0.5 text-sm text-muted-foreground">
                      No interview recommendation yet.
                    </p>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
