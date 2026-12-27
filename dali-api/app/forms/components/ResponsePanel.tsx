import { useEffect, useRef, useState, type ReactNode } from "react";
import { SidePanelContent } from "~/components/side-panel/SidePanelContent";
import type { PanelNav } from "~/components/side-panel/PanelFrame";
import { Avatar } from "~/components/ui/Avatar";
import { Button } from "~/components/ui/Button";
import { useDialog } from "~/components/ui/dialog";
import { ResponseAnswers, type DrawerField } from "~/forms/components/ResponseAnswers";
import { ResponseEditFields, ResponseEditFooter, useResponseEditor } from "~/forms/components/ResponseEditor";

export const RESPONSE_PANEL = "response";
export const NOT_IN_LIST = "Not in this list";

export type PanelResponse = {
  id: string;
  submissionId: string;
  name: string;
  subtitle?: string;
  fields: DrawerField[];
  lead?: ReactNode;
  canEdit: boolean;
  actions?: ReactNode;
};

export function responseNav({
  ids,
  id,
  offset,
  total,
  open,
  onPrevPage,
  onNextPage,
}: {
  ids: readonly string[];
  id: string;
  offset: number;
  total: number;
  open: (id: string) => void;
  onPrevPage?: () => void;
  onNextPage?: () => void;
}): PanelNav {
  const at = ids.indexOf(id);
  if (at < 0) return { position: NOT_IN_LIST, next: ids.length ? () => open(ids[0]!) : undefined };
  return {
    position: `${offset + at + 1} of ${total}`,
    prev: at > 0 ? () => open(ids[at - 1]!) : onPrevPage,
    next: at < ids.length - 1 ? () => open(ids[at + 1]!) : onNextPage,
  };
}

export function ResponsePanel({
  id,
  rows,
  listLabel,
  offset = 0,
  total = rows.length,
  onPrevPage,
  onNextPage,
  onOpen,
  onClose,
  onSaved,
}: {
  id: string;
  rows: PanelResponse[];
  listLabel: string;
  offset?: number;
  total?: number;
  onPrevPage?: () => void;
  onNextPage?: () => void;
  onOpen: (id: string) => void;
  onClose: () => void;
  onSaved: () => void;
}) {
  const dialog = useDialog();
  const shown = useRef<PanelResponse | null>(null);
  const found = rows.find((r) => r.id === id);
  if (found) shown.current = found;
  const record = found ?? (shown.current?.id === id ? shown.current : null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const editing = record !== null && editingId === record.id;
  const editor = useResponseEditor({
    submissionId: record?.submissionId ?? "",
    active: editing,
    onSaved: () => {
      setEditingId(null);
      onSaved();
    },
  });

  const lastId = useRef(id);
  useEffect(() => {
    if (lastId.current === id) return;
    lastId.current = id;
    setEditingId(null);
  }, [id]);

  if (!record) return null;

  const nav = responseNav({ ids: rows.map((r) => r.id), id, offset, total, open: onOpen, onPrevPage, onNextPage });
  const leaving = (go?: () => void) => (go ? () => (setEditingId(null), go()) : undefined);

  async function cancel() {
    if (
      editor.dirty &&
      !(await dialog.confirm({
        title: "Discard changes?",
        description: "Your changes haven't been saved.",
        confirmLabel: "Discard",
        cancelLabel: "Keep editing",
        tone: "destructive",
      }))
    )
      return;
    setEditingId(null);
  }

  return (
    <SidePanelContent
      type={RESPONSE_PANEL}
      id={record.id}
      title={record.name}
      crumbs={[
        { id: "list", label: listLabel },
        { id: record.id, label: record.name },
      ]}
      fullPageHref={null}
      nav={{ position: nav.position, prev: leaving(nav.prev), next: leaving(nav.next) }}
      isDirty={() => editing && editor.dirty}
      onClose={onClose}
      footer={
        editing ? (
          <ResponseEditFooter editor={editor} onCancel={() => void cancel()} />
        ) : (
          record.actions && <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border py-3">{record.actions}</div>
        )
      }
    >
      <div className="flex items-start gap-3 pb-4">
        <Avatar name={record.name} size="md" />
        <div className="min-w-0 flex-1">
          <h3 className="truncate text-base font-semibold text-foreground">{record.name}</h3>
          {record.subtitle && <p className="text-xs text-muted-foreground">{record.subtitle}</p>}
        </div>
        {!editing && record.canEdit && (
          <Button variant="secondary" onClick={() => setEditingId(record.id)}>
            Edit
          </Button>
        )}
      </div>
      {editing ? (
        <ResponseEditFields editor={editor} />
      ) : (
        <>
          {record.lead}
          <ResponseAnswers fields={record.fields} />
        </>
      )}
    </SidePanelContent>
  );
}
