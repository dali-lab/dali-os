import { NoResults } from "~/components/ui/empty-state/NoResults";
import { useMemo, useState } from "react";
import { useFetcher } from "react-router";
import type { DragEndEvent } from "@dnd-kit/core";
import { KanbanBoard, type KanbanColumn } from "~/components/board/KanbanBoard";
import type { StatusMeaning } from "~/lib/status-meaning";
import {
  RENEWAL_COLUMNS,
  RENEWAL_COLUMN_LABELS,
  groupRenewals,
  withPendingDecision,
  matchesRenewal,
  spotsHeader,
  totalSlots,
  type MaintenancePrices,
  type RenewalCardModel,
  type RenewalColumn,
} from "../lib/partner-renewals";
import { RenewalCard } from "./renewals/RenewalCard";
import {
  RenewalEditorFields,
  toFormFields,
  type DomainOption,
  type RenewalSubmission,
  type TermOption,
} from "./renewals/RenewalEditor";

const MEANING: Record<RenewalColumn, StatusMeaning> = {
  undecided: "waiting",
  continuing: "done",
  maintaining: "active",
  not_continuing: "stopped",
};

type Editing = { projectId: string; decision: RenewalColumn };

export function RenewalsBoard({
  cards,
  query,
  pis = [],
  onClearSearch,
  lastTermCode,
  decisionTerm,
  termOptions,
  domains,
  coreMembers,
  pickedTermId,
  maintenancePrices,
}: {
  cards: RenewalCardModel[];
  query: string;
  pis?: readonly string[];
  onClearSearch: () => void;
  lastTermCode: string;
  decisionTerm: { id: string; code: string };
  termOptions: TermOption[];
  domains: DomainOption[];
  coreMembers: { userId: string; name: string; photoUrl?: string | null }[];
  pickedTermId: string;
  maintenancePrices: MaintenancePrices;
}) {
  const fetcher = useFetcher<{ error?: string }>();
  const piFetcher = useFetcher<{ error?: string }>();
  const [editing, setEditing] = useState<Editing | null>(null);
  const now = useMemo(() => new Date(), []);
  const saving =
    fetcher.state !== "idle" && fetcher.formData
      ? { intent: String(fetcher.formData.get("intent") ?? ""), projectId: String(fetcher.formData.get("projectId") ?? "") }
      : null;
  const grouped = useMemo(
    () => groupRenewals(withPendingDecision(cards, saving).filter((c) => matchesRenewal(c, query, pis))),
    [cards, query, pis, saving?.intent, saving?.projectId],
  );

  const save = (v: RenewalSubmission) => {
    fetcher.submit({ ...toFormFields(v), decisionTermId: decisionTerm.id }, { method: "post" });
    setEditing(null);
  };

  function handleDragEnd(event: DragEndEvent) {
    const data = event.active.data.current as { projectId?: string; column?: RenewalColumn } | undefined;
    const to = event.over?.id as RenewalColumn | undefined;
    if (!data?.projectId || !data.column || !to || to === data.column) return;
    if (!RENEWAL_COLUMNS.includes(to)) return;
    setEditing({ projectId: data.projectId, decision: to });
  }

  const columns: KanbanColumn<RenewalCardModel>[] = RENEWAL_COLUMNS.map((col) => {
    const list = grouped[col];
    const spots =
      col === "undecided"
        ? spotsHeader(totalSlots(list.flatMap((c) => c.lastRoles)), lastTermCode)
        : col === "continuing"
          ? spotsHeader(totalSlots(list.flatMap((c) => c.decidedRoles)), decisionTerm.code)
          : null;
    return {
      id: col,
      title: RENEWAL_COLUMN_LABELS[col],
      meaning: MEANING[col],
      tint: "status",
      className: "w-full md:flex-1 md:min-w-[16rem]",
      headerExtra: spots ? <span className="shrink-0 text-xs text-os-muted">{spots}</span> : undefined,
      cards: list,
      listClassName: "flex flex-col gap-2 p-2 min-h-[360px] max-h-[calc(100vh-14rem)] overflow-y-auto",
    };
  });

  return (
    <div className="flex flex-col gap-3">
      {fetcher.data?.error && <p className="text-sm text-destructive">{fetcher.data.error}</p>}
      {piFetcher.data?.error && <p className="text-sm text-destructive">{piFetcher.data.error}</p>}
      <KanbanBoard<RenewalCardModel>
        id="renewals-board"
        columns={columns}
        getCardId={(c) => c.projectId}
        getCardData={(c) => ({ projectId: c.projectId, column: c.column })}
        draggable
        onDragEnd={handleDragEnd}
        emptyLabel="No projects here"
        noResults={
          cards.length > 0 && RENEWAL_COLUMNS.every((c) => grouped[c].length === 0) ? (
            <NoResults title="No projects match" onClear={onClearSearch} />
          ) : null
        }
        renderOverlay={(activeId) => {
          const c = activeId ? cards.find((x) => x.projectId === activeId) : null;
          return c ? (
            <div className="w-64 rotate-1 shadow-xl">
              <RenewalCard
                card={c}
                now={now}
                isDragging={false}
                onOpen={() => {}}
              />
            </div>
          ) : null;
        }}
        renderCard={(c, { isDragging, dragHandleProps }) => {
          const editingThis = editing?.projectId === c.projectId;
          return (
            <RenewalCard
              card={c}
              now={now}
              dragHandleProps={editingThis ? {} : dragHandleProps}
              isDragging={isDragging}
              onOpen={() => {
                if (!editingThis) setEditing({ projectId: c.projectId, decision: c.column });
              }}
              onDecide={(decision) => setEditing({ projectId: c.projectId, decision })}
              coreMembers={coreMembers}
              onPiChange={(piUserId) =>
                piFetcher.submit(
                  { intent: "pi", projectId: c.projectId, termId: pickedTermId, piUserId: piUserId ?? "" },
                  { method: "post" },
                )
              }
              pendingDecision={editingThis ? editing.decision : undefined}
              expansion={
                editingThis ? (
                  <RenewalEditorFields
                    card={c}
                    decision={editing.decision}
                    decisionTerm={decisionTerm}
                    termOptions={termOptions}
                    domains={domains}
                    maintenancePrices={maintenancePrices}
                    busy={fetcher.state !== "idle"}
                    onCancel={() => setEditing(null)}
                    onSave={save}
                  />
                ) : null
              }
            />
          );
        }}
      />
    </div>
  );
}
