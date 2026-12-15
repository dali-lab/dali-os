import { useEffect, useState, type ReactNode } from "react";
import { useFetcher, useRevalidator, useSearchParams } from "react-router";
import {
  ResponseTable,
  type ColumnControls,
  type FixedColumn,
  type TableColumn,
} from "~/forms/components/ResponseTable";
import { ResponsePanel, RESPONSE_PANEL, type PanelResponse } from "~/forms/components/ResponsePanel";
import { useRecordPanel } from "~/components/side-panel/use-side-panel";
import { SIDE_PARAM, formatSidePanel } from "~/lib/side-panel";
import { CsvLink } from "~/forms/components/ResultsControls";
import { Modal, ModalHeader } from "~/components/Modal";
import { modalCardClass } from "~/components/os-chrome";
import { Button } from "~/components/ui/Button";
import { useToast } from "~/components/ui/toast";
import { useConfirmSubmit } from "~/components/ui/dialog";
import { StatusAnswerMap } from "./SlotColumnMapper";
import {
  parseRoleChoice,
  type BoardColumn,
  type RoleChoice,
} from "~/projects/lib/slot-roles";
import type { IntentStatusValue } from "~/projects/lib/intent-status";
import type { ColumnOp } from "~/forms/lib/column-ops";
import type { Slot } from "~/projects/lib/form-slots";
import { OPEN_PARAM } from "~/projects/lib/board-filters";

export type BoardRow = {
  submissionId: string;
  enteredBy: string | null;
  userId: string;
  name: string;
  email: string | null;
  cells: Record<string, string>;
  detailFields: {
    key: string;
    label: string;
    value: string;
    mapped: boolean;
    files?: { name: string; key: string }[];
    kind?: "url" | "skills";
  }[];
};


function useColumnEdits() {
  const fetcher = useFetcher<{ ok?: true; error?: string }>();
  const toast = useToast();
  const error = fetcher.state === "idle" ? fetcher.data?.error : undefined;
  useEffect(() => {
    if (error) toast.error(error);
  }, [error, toast]);
  return (op: ColumnOp) =>
    fetcher.submit(
      { intent: "set-slot-column", op: JSON.stringify(op) },
      { method: "post", preventScrollReset: true },
    );
}

function DeleteResponse({ row, onDeleted }: { row: BoardRow; onDeleted: () => void }) {
  const fetcher = useFetcher<{ ok?: true; error?: string }>();
  const confirmSubmit = useConfirmSubmit();
  const done = fetcher.data?.ok === true;
  useEffect(() => {
    if (done) onDeleted();
  }, [done, onDeleted]);
  const error = fetcher.state === "idle" ? fetcher.data?.error : undefined;
  return (
    <fetcher.Form
      method="post"
      className="flex items-center gap-3"
      onSubmit={confirmSubmit({
        title: `Delete ${row.name}'s response?`,
        description: "What it fed into staffing goes with it. This can't be undone.",
        tone: "destructive",
        confirmLabel: "Delete",
      })}
    >
      <input type="hidden" name="intent" value="delete-response" />
      <input type="hidden" name="submissionId" value={row.submissionId} />
      <Button type="submit" variant="destructive" size="sm" disabled={fetcher.state !== "idle"}>
        {fetcher.state !== "idle" ? "Deleting…" : "Delete response"}
      </Button>
      {error && <span className="text-xs text-destructive">{error}</span>}
    </fetcher.Form>
  );
}

function StatusAnswersDialog({
  column,
  onSave,
  onClose,
}: {
  column: BoardColumn;
  onSave: (statusMap: Record<string, IntentStatusValue>) => void;
  onClose: () => void;
}) {
  const [statusMap, setStatusMap] = useState(column.status?.statusMap ?? {});
  return (
    <Modal open onClose={onClose} labelledBy="status-answers-title" containerClassName={modalCardClass("max-w-lg")}>
      <ModalHeader
        titleId="status-answers-title"
        title="Status answers"
        subtitle={`What each answer to "${column.label}" means for staffing.`}
        onClose={onClose}
      />
      <StatusAnswerMap
        options={column.status?.options ?? []}
        statusMap={statusMap}
        canManage
        disabled={false}
        onChange={setStatusMap}
      />
      <div className="mt-4 flex justify-end gap-2">
        <Button variant="secondary" size="sm" onClick={onClose}>
          Cancel
        </Button>
        <Button
          variant="primary"
          size="sm"
          onClick={() => {
            onSave(statusMap);
            onClose();
          }}
        >
          Save
        </Button>
      </div>
    </Modal>
  );
}

// A slot board's submissions in the shared responses table, with the same
// detail drawer as form results. Managers get the + button and column menus
// on a single-term board.
export function BoardTable<R extends BoardRow>({
  columns,
  addable,
  roleChoices,
  rows,
  editable,
  canDelete = false,
  trailing,
  drawerFooter,
  listLabel = "Responses",
  emptyMessage,
}: {
  columns: BoardColumn[];
  addable: TableColumn[];
  roleChoices: RoleChoice[];
  rows: R[];
  editable: boolean;
  canDelete?: boolean;
  trailing?: FixedColumn<R>[];
  drawerFooter?: (row: R) => ReactNode;
  listLabel?: string;
  emptyMessage: string;
}) {
  const [searchParams, setSearchParams] = useSearchParams();
  const edit = useColumnEdits();
  const [statusColumn, setStatusColumn] = useState<BoardColumn | null>(null);
  const revalidator = useRevalidator();
  const { id: openId, open: setOpen, close: closeRow } = useRecordPanel(RESPONSE_PANEL);
  const legacyOpen = searchParams.get(OPEN_PARAM);
  useEffect(() => {
    if (!legacyOpen) return;
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.delete(OPEN_PARAM);
        next.set(SIDE_PARAM, formatSidePanel({ type: RESPONSE_PANEL, id: legacyOpen }));
        return next;
      },
      { replace: true, preventScrollReset: true },
    );
  }, [legacyOpen, setSearchParams]);

  const panelRows: PanelResponse[] = rows.map((r) => ({
    id: r.userId,
    submissionId: r.submissionId,
    name: r.name,
    subtitle: [r.email, r.enteredBy && `Added by ${r.enteredBy}`].filter(Boolean).join(" · ") || undefined,
    fields: r.detailFields.map((f) => ({
      key: f.key,
      label: f.label,
      value: f.value,
      ...(f.files ? { files: f.files } : {}),
      ...(f.kind ? { kind: f.kind } : {}),
      ...(f.mapped ? {} : { note: "Not in the table" }),
    })),
    canEdit: canDelete,
    actions:
      drawerFooter || canDelete ? (
        <>
          {drawerFooter?.(r)}
          {canDelete && <DeleteResponse row={r} onDeleted={closeRow} />}
        </>
      ) : undefined,
  }));

  const controls: ColumnControls = {
    available: addable,
    edit,
    roleMenu: (key) => {
      const role = columns.find((c) => c.key === key)?.role;
      return role ? { choices: roleChoices, value: role } : null;
    },
    onRole: (key, value) => edit({ op: "role", id: key, ...parseRoleChoice(value) }),
    extraItems: (key) => {
      const column = columns.find((c) => c.key === key);
      return column?.status ? [{ label: "Status answers", onSelect: () => setStatusColumn(column) }] : [];
    },
  };

  return (
    <>
      <ResponseTable
          lead={[
            {
              key: "member",
              label: "Member",
              cell: (r) => (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setOpen(r.userId);
                  }}
                  className="text-left hover:underline"
                >
                  {r.name}
                </button>
              ),
            },
          ]}
          columns={columns}
          trailing={trailing}
          rows={rows}
          rowKey={(r) => r.userId}
          value={(r, key) => r.cells[key] ?? ""}
          onOpen={(r) => setOpen(r.userId)}
          controls={editable ? controls : null}
          empty={emptyMessage}
        />
      {openId && (
        <ResponsePanel
          id={openId}
          rows={panelRows}
          listLabel={listLabel}
          onOpen={setOpen}
          onClose={closeRow}
          onSaved={() => revalidator.revalidate()}
        />
      )}
      {statusColumn && (
        <StatusAnswersDialog
          column={statusColumn}
          onClose={() => setStatusColumn(null)}
          onSave={(statusMap) => edit({ op: "statusMap", id: statusColumn.key, statusMap })}
        />
      )}
    </>
  );
}

// The board's CSV: what the table shows for the URL's term, search and filters.
export function BoardCsvLink({
  slot,
  matching,
  total,
}: {
  slot: Slot;
  matching: number;
  total: number;
}) {
  const [searchParams] = useSearchParams();
  const params = new URLSearchParams(searchParams);
  params.delete("settings");
  params.delete(OPEN_PARAM);
  params.delete(SIDE_PARAM);
  params.set("slot", slot);
  return (
    <CsvLink
      href={`/core/board-export.csv?${params}`}
      matching={matching === total ? undefined : matching}
      allTip="Export every submission for this term as CSV"
    />
  );
}
