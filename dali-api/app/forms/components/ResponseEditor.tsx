import { useEffect, useMemo, useState } from "react";
import { DndContext, closestCenter, type DragEndEvent } from "@dnd-kit/core";
import { SortableContext, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { ArrowDown, ArrowUp, ChevronDown, ChevronRight, GripVertical } from "lucide-react";
import { Modal, ModalHeader } from "~/components/Modal";
import { modalCardClass, useOsChrome } from "~/components/os-chrome";
import { Button } from "~/components/ui/Button";
import { IconButton } from "~/components/ui/IconButton";
import { Combobox } from "~/components/ui/floating";
import { useDialog } from "~/components/ui/dialog";
import { useSlideSortSensors } from "~/components/slides/collab/drag-sensors";
import { FormField } from "~/forms/components/FormField";
import { visibleKeys } from "~/forms/lib/form-logic";
import { blockKeys, moveRank, responseChanges, type RankedBlock } from "~/forms/lib/ranked-blocks";
import { cn } from "~/lib/cn";
import type { Question } from "~/types";

type EditorData = {
  submissionId: string;
  respondent: string;
  form: { name: string; questions: Question[] };
  versionNumber: number;
  answers: Record<string, string>;
  blocks: RankedBlock[] | null;
  baseUpdatedAt: string;
  edited: { at: string; by: string | null } | null;
};

const endpoint = (submissionId: string) => `/api/forms/responses/${submissionId}/edit`;

function choiceOptions(q: Question | undefined): { value: string; label: string }[] {
  if (!q) return [];
  if (q.type === "reference") return (q.data.referenceOptions ?? []).map((o) => ({ value: o.value, label: o.label }));
  return (q.data.options ?? []).map((o) => ({ value: o, label: o }));
}

function choiceLabel(q: Question | undefined, value: string): string {
  if (!value) return "No choice";
  return choiceOptions(q).find((o) => o.value === value)?.label ?? value;
}

function RankCard({
  id,
  rank,
  count,
  block,
  byKey,
  answers,
  open,
  onToggle,
  onMove,
  onChange,
}: {
  id: string;
  rank: number;
  count: number;
  block: RankedBlock;
  byKey: Map<string, Question>;
  answers: Record<string, string>;
  open: boolean;
  onToggle: () => void;
  onMove: (to: number) => void;
  onChange: (key: string, value: string) => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id });
  const choice = byKey.get(block.choiceKey);
  const label = choiceLabel(choice, answers[block.choiceKey] ?? "");
  return (
    <li
      ref={setNodeRef}
      data-rank-card={rank + 1}
      style={{ transform: transform ? `translate3d(${transform.x}px, ${transform.y}px, 0)` : undefined, transition }}
      className={cn("rounded-os-item border border-os-container bg-os-card", isDragging && "relative z-10 opacity-80 shadow-lg")}
    >
      <div className="flex items-center gap-2 px-2 py-2">
        <button
          type="button"
          aria-label={`Drag ${label} to reorder`}
          className="flex h-9 w-7 shrink-0 cursor-grab touch-none items-center justify-center rounded-md text-os-grey hover:bg-os-card-hover"
          {...attributes}
          {...listeners}
        >
          <GripVertical className="h-4 w-4" aria-hidden />
        </button>
        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-os-accent/15 text-sm font-semibold text-os-accent">
          {rank + 1}
        </span>
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={open}
          className="flex min-w-0 flex-1 items-center gap-1.5 text-left text-sm font-medium text-foreground"
        >
          {open ? <ChevronDown className="h-4 w-4 shrink-0 text-os-grey" aria-hidden /> : <ChevronRight className="h-4 w-4 shrink-0 text-os-grey" aria-hidden />}
          <span className="truncate">{label}</span>
        </button>
        <IconButton label={`Move ${label} up`} icon={ArrowUp} disabled={rank === 0} onClick={() => onMove(rank - 1)} className="h-9 w-9" />
        <IconButton label={`Move ${label} down`} icon={ArrowDown} disabled={rank === count - 1} onClick={() => onMove(rank + 1)} className="h-9 w-9" />
      </div>
      {open && (
        <div className="flex flex-col gap-4 border-t border-os-container px-4 pb-4 pt-3">
          <label className="flex flex-col gap-1 text-sm font-medium text-foreground">
            Choose a different {choice?.type === "reference" ? "project" : "option"}
            <Combobox
              value={answers[block.choiceKey] ?? ""}
              ariaLabel={`Choice ${rank + 1}`}
              placeholder="Search"
              options={choiceOptions(choice)}
              onChange={(v) => onChange(block.choiceKey, v)}
            />
            <span className="text-xs font-normal text-os-grey">The answers below stay with this rank.</span>
          </label>
          {block.followUpKeys.map((key) => {
            const q = byKey.get(key);
            return q ? <FormField key={key} question={q} value={answers[key] ?? ""} onChange={(v) => onChange(key, v)} /> : null;
          })}
        </div>
      )}
    </li>
  );
}

export function ResponseEditor({
  submissionId,
  onClose,
  onSaved,
}: {
  submissionId: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const dialog = useDialog();
  const { heading } = useOsChrome();
  const sensors = useSlideSortSensors(4);
  const [data, setData] = useState<EditorData | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [order, setOrder] = useState<number[]>([]);
  const [open, setOpen] = useState<Set<number>>(new Set());
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [stale, setStale] = useState(false);

  async function load() {
    setLoadError(null);
    const res = await fetch(endpoint(submissionId));
    const body = (await res.json().catch(() => ({}))) as EditorData & { error?: string };
    if (!res.ok) return setLoadError(body.error ?? "Couldn't load this response.");
    setData(body);
    setAnswers(body.answers);
    setOrder(body.blocks ? body.blocks.map((_, i) => i) : []);
    setOpen(new Set());
    setError(null);
    setStale(false);
  }

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [submissionId]);

  const byKey = useMemo(() => new Map((data?.form.questions ?? []).map((q) => [q.key, q])), [data]);
  const blocks = data?.blocks ?? null;
  const changes = data ? responseChanges(data.answers, answers, blocks, blocks ? order : null) : {};
  const dirty = Object.keys(changes).length > 0;
  const inBlocks = blocks ? blockKeys(blocks) : new Set<string>();
  const shown = visibleKeys(data?.form.questions ?? [], answers);
  const rest = (data?.form.questions ?? []).filter(
    (q) => !inBlocks.has(q.key) && q.type !== "info" && (q.type === "pageBreak" || shown.has(q.key)),
  );
  const sections = rest.filter((q, i) => q.type !== "pageBreak" || (rest[i + 1] && rest[i + 1].type !== "pageBreak"));

  const setAnswer = (key: string, value: string) => setAnswers((a) => ({ ...a, [key]: value }));
  const move = (from: number, to: number) => setOrder((o) => moveRank(o, from, to));
  const toggle = (source: number) =>
    setOpen((s) => (s.has(source) ? new Set([...s].filter((i) => i !== source)) : new Set([...s, source])));
  const onDragEnd = ({ active, over }: DragEndEvent) => {
    if (!over || active.id === over.id) return;
    move(order.indexOf(Number(active.id)), order.indexOf(Number(over.id)));
  };

  async function close() {
    if (dirty && !(await dialog.confirm({ title: "Discard your changes?", description: "Nothing you changed in this response will be saved.", confirmLabel: "Discard", tone: "destructive" }))) return;
    onClose();
  }

  async function save() {
    if (!data) return;
    setSaving(true);
    setError(null);
    const res = await fetch(endpoint(submissionId), {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ baseUpdatedAt: data.baseUpdatedAt, changes }),
    });
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    setSaving(false);
    if (!res.ok) {
      setStale(res.status === 409);
      return setError(body.error ?? "Couldn't save this response.");
    }
    onSaved();
  }

  const subtitle = data
    ? [data.form.name, `Version ${data.versionNumber}`, data.edited && `Last edited${data.edited.by ? ` by ${data.edited.by}` : ""}`]
        .filter(Boolean)
        .join(" · ")
    : undefined;

  return (
    <Modal open onClose={() => void close()} labelledBy="response-editor-title" containerClassName={modalCardClass("max-w-2xl os-form")}>
      <ModalHeader titleId="response-editor-title" title={data ? `Edit ${data.respondent}'s response` : "Edit response"} subtitle={subtitle} onClose={() => void close()} />
      {loadError ? (
        <p className="text-sm text-destructive">{loadError}</p>
      ) : !data ? (
        <p className="text-sm text-os-grey">Loading…</p>
      ) : (
        <div className="flex flex-col gap-6">
          {blocks && (
            <section className="flex flex-col gap-2" aria-label="Ranking">
              <span className={heading}>Ranking</span>
              <span className="text-xs text-os-grey">Drag or use the arrows to reorder. Each choice keeps its answers.</span>
              <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
                <SortableContext items={order.map(String)} strategy={verticalListSortingStrategy}>
                  <ol className="flex flex-col gap-2">
                    {order.map((source, rank) => (
                      <RankCard
                        key={source}
                        id={String(source)}
                        rank={rank}
                        count={order.length}
                        block={blocks[source]}
                        byKey={byKey}
                        answers={answers}
                        open={open.has(source)}
                        onToggle={() => toggle(source)}
                        onMove={(to) => move(rank, to)}
                        onChange={setAnswer}
                      />
                    ))}
                  </ol>
                </SortableContext>
              </DndContext>
            </section>
          )}
          <section className="flex flex-col gap-4" aria-label="Other answers">
            {sections.map((q) =>
              q.type === "pageBreak" ? (
                <span key={q.key} className={cn(heading, "pt-2")}>{q.data.label}</span>
              ) : (
                <FormField key={q.key} question={q} value={answers[q.key] ?? ""} onChange={(v) => setAnswer(q.key, v)} />
              ),
            )}
          </section>
        </div>
      )}
      <div className="mt-6 flex flex-wrap items-center justify-end gap-3">
        {error && (
          <span role="alert" className="mr-auto text-sm text-destructive">
            {error}
            {stale && (
              <button type="button" onClick={() => void load()} className="ml-2 font-medium underline">
                Reload
              </button>
            )}
          </span>
        )}
        <Button variant="secondary" onClick={() => void close()}>
          Cancel
        </Button>
        <Button variant="primary" disabled={!dirty || saving} onClick={() => void save()}>
          {saving ? "Saving…" : "Save changes"}
        </Button>
      </div>
    </Modal>
  );
}
