import { Layers } from "lucide-react";
import { useMemo, useState, type ComponentProps, type ReactNode } from "react";
import { useFilteredList } from "~/hooks/useFilteredList";
import { useSearchParamState } from "~/hooks/useSearchParamState";
import { Button } from "~/components/ui/Button";
import { TermFilter } from "~/components/TermFilter";
import { useOsChrome } from "~/components/os-chrome";
import { ColumnFilters, useColumnFilters } from "~/projects/components/ColumnFilters";
import { BoardCsvLink, BoardTable, type BoardRow } from "~/projects/components/BoardTable";
import { BoardSettings } from "~/projects/components/BoardSettings";
import { AddResponseDialog } from "~/projects/components/AddResponseDialog";
import { choiceFilter } from "~/components/FilterBar";
import type { Slot } from "~/projects/lib/form-slots";
import type { SlotBoardLoad } from "~/projects/lib/slot-board-page.server";
import type { ResolvedRow } from "~/projects/lib/submission-view.server";

type Row = ResolvedRow & BoardRow;

/** The Term forms page owns the title, term picker and Add response button; the board keeps the rest. */
export type TermFormMode = { adding: boolean; onAddClose: () => void };

function Header({ label }: { label: string }) {
  const { pageTitle } = useOsChrome();
  return (
    <header className="flex items-start justify-between gap-3">
      <h1 className={pageTitle}>{label}</h1>
    </header>
  );
}

export function StaffingBoardPage<R extends Row>({
  data,
  slot,
  label,
  emptyLabel,
  tableProps,
  termForm,
  children,
}: {
  data: SlotBoardLoad<R>;
  slot: Slot;
  label: string;
  emptyLabel: string;
  tableProps?: Pick<ComponentProps<typeof BoardTable<R>>, "trailing" | "drawerFooter">;
  termForm?: TermFormMode;
  children?: ReactNode;
}) {
  if (data.gate === "no-cycle") {
    return (
      <div className="flex flex-col gap-4">
        <Header label={label} />
        <p className="text-sm text-muted-foreground">No active staffing term right now.</p>
      </div>
    );
  }
  return (
    <Loaded data={data} slot={slot} label={label} emptyLabel={emptyLabel} tableProps={tableProps} termForm={termForm}>
      {children}
    </Loaded>
  );
}

function Loaded<R extends Row>({
  data,
  slot,
  label,
  emptyLabel,
  tableProps,
  termForm,
  children,
}: {
  data: Extract<SlotBoardLoad<R>, { gate: "ok" }>;
  slot: Slot;
  label: string;
  emptyLabel: string;
  tableProps?: Pick<ComponentProps<typeof BoardTable<R>>, "trailing" | "drawerFooter">;
  termForm?: TermFormMode;
  children?: ReactNode;
}) {
  const [domainId, setDomainId] = useSearchParamState("domain");
  const [search, setSearch] = useSearchParamState("q", { debounceMs: 300 });
  const columnFilters = useColumnFilters(data.tableColumns, [], { inUrl: true });
  const [localAdding, setLocalAdding] = useState(false);
  const adding = termForm ? termForm.adding : localAdding;
  const setAdding = termForm ? (open: boolean) => !open && termForm.onAddClose() : setLocalAdding;

  const { filtered } = useFilteredList(data.submissions, {
    search,
    searchFields: (s) => [s.name, s.email],
    predicates: [(s) => !domainId || s.domainIds.includes(domainId), columnFilters.predicate],
    deps: [domainId, columnFilters.active],
  });

  const domains = useMemo(
    () => data.domainOptions.map((d) => ({ id: d.id, name: d.displayName })),
    [data.domainOptions],
  );

  return (
    <div className="flex flex-col gap-4">
      {!termForm && <Header label={label} />}

      {!data.isAll && !termForm && (
        <BoardSettings
          slotLabel={label}
          binding={data.binding}
          forms={data.selectableForms}
          canManage={data.canManage}
          pastTerm={data.pastTerm}
          inTermForm={!!termForm}
        />
      )}

      {adding && data.cycle.id && (
        <AddResponseDialog
          cycleId={data.cycle.id}
          slot={slot}
          slotLabel={label}
          onClose={() => setAdding(false)}
        />
      )}

      {data.mappingWarning && (
        <div className="rounded-md border border-os-amber/40 bg-os-amber/10 px-3 py-2 text-sm text-os-amber">
          {data.mappingWarning} Responses still come in, but those columns stay empty until you match them
          again.
        </div>
      )}

      <ColumnFilters
        lead={!termForm && <TermFilter terms={data.termOptions} selected={data.selectedTerm} />}
        search={{ value: search, onChange: setSearch, placeholder: "Search by name or email", label: "Search submissions" }}
        extraColumns={[
          choiceFilter({
            key: "domain",
            label: "Domain",
            icon: Layers,
            value: domainId || null,
            options: domains.map((d) => ({ value: d.id, label: d.name })),
            onChange: (id) => setDomainId(id ?? ""),
          }),
        ]}
        columns={data.tableColumns}
        rows={data.submissions}
        filters={columnFilters.filters}
        onChange={columnFilters.setFilters}
        shownCount={filtered.length}
        noun={["response", "responses"]}
        end={
          <>
            {!data.noFormConnected && (
              <BoardCsvLink slot={slot} matching={filtered.length} total={data.submissions.length} />
            )}
            {!termForm && data.canManage && data.cycle.id && data.binding && (
              <Button variant="secondary" onClick={() => setAdding(true)}>
                Add response
              </Button>
            )}
          </>
        }
      />

      <div className="overflow-hidden rounded-os-card bg-os-card border border-os-container">
        {data.noFormConnected ? (
          <div className="px-4 py-8 text-center text-sm text-muted-foreground">
            Connect a form from the ⋯ menu above so members can submit.
          </div>
        ) : (
          <BoardTable
            columns={data.tableColumns}
            addable={data.addableColumns}
            roleChoices={data.roleChoices}
            rows={filtered}
            editable={data.canManage && !data.isAll}
            canDelete={data.canManage && !data.isAll}
            listLabel={label}
            {...tableProps}
            emptyMessage={
              data.submissions.length === 0
                ? `No ${emptyLabel} submissions yet.`
                : "No members match the current filters."
            }
          />
        )}
      </div>

      {children}
    </div>
  );
}
