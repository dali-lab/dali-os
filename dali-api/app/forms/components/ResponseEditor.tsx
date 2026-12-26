import { SkeletonText } from "~/components/ui/Skeleton";
import { useCallback, useEffect, useMemo, useRef, useId, useState } from "react";
import { DndContext, closestCenter, type DragEndEvent } from "@dnd-kit/core";
import { SortableContext, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { ArrowDown, ArrowUp, ChevronDown, ChevronRight, GripVertical } from "lucide-react";
import { useOsChrome } from "~/components/os-chrome";
import { Button } from "~/components/ui/Button";
import { IconButton } from "~/components/ui/IconButton";
import { Combobox } from "~/components/ui/floating";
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
      className={cn("rounded-os-item border border-border bg-card", isDragging && "relative z-10 opacity-80 shadow-lg")}
    >
      <div className="flex items-center gap-2 px-2 py-2">
        <button
          type="button"
          aria-label={`Drag ${label} to reorder`}
          className="flex h-9 w-7 shrink-0 cursor-grab touch-none items-center justify-center rounded-lg text-muted-foreground hover:bg-os-card-hover"
          {...attributes}
          {...listeners}
        >
          <GripVertical className="size-icon" aria-hidden />
        </button>
        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-os-accent-ink/15 text-sm font-semibold text-os-accent-ink">
          {rank + 1}
        </span>
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={open}
          className="flex min-w-0 flex-1 items-center gap-1.5 text-left text-sm font-medium text-foreground"
        >
          {open ? <ChevronDown className="size-icon shrink-0 text-muted-foreground" aria-hidden /> : <ChevronRight className="size-icon shrink-0 text-muted-foreground" aria-hidden />}
          <span className="truncate">{label}</span>
        </button>
        <IconButton label={`Move ${label} up`} icon={ArrowUp} disabled={rank === 0} onClick={() => onMove(rank - 1)} size="md" />
        <IconButton label={`Move ${label} down`} icon={ArrowDown} disabled={rank === count - 1} onClick={() => onMove(rank + 1)} size="md" />
      </div>
      {open && (
        <div className="flex flex-col gap-4 border-t border-border px-4 pb-4 pt-3">
          <label className="flex flex-col gap-1 text-sm font-medium text-foreground">
            Choose a different {choice?.type === "reference" ? "project" : "option"}
            <Combobox
              value={answers[block.choiceKey] ?? ""}
              ariaLabel={`Choice ${rank + 1}`}
              placeholder="Search options"
              options={choiceOptions(choice)}
              onChange={(v) => onChange(block.choiceKey, v)}
            />
            <span className="text-xs font-normal text-muted-foreground">The answers below stay with this rank.</span>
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

export function useResponseEditor({
  submissionId,
  active,
  onSaved,
}: {
  submissionId: string;
  active: boolean;
  onSaved: () => void;
}) {
  const sensors = useSlideSortSensors(4);
  const [data, setData] = useState<EditorData | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [order, setOrder] = useState<number[]>([]);
  const [open, setOpen] = useState<Set<number>>(new Set());
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [stale, setStale] = useState(false);

  const load = useCallback(async () => {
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
  }, [submissionId]);

  const loadedFor = useRef<string | null>(null);
  useEffect(() => {
    if (!active) {
      loadedFor.current = null;
      setData(null);
      setLoadError(null);
      setError(null);
      setStale(false);
      return;
    }
    if (loadedFor.current === submissionId) return;
    loadedFor.current = submissionId;
    void load();
  }, [active, load, submissionId]);

  const blocks = data?.blocks ?? null;
  const changes = data ? responseChanges(data.answers, answers, blocks, blocks ? order : null) : {};
  const dirty = active && Object.keys(changes).length > 0;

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

  return {
    data,
    loadError,
    answers,
    order,
    open,
    sensors,
    saving,
    error,
    stale,
    dirty,
    save,
    reload: load,
    setAnswer: (key: string, value: string) => setAnswers((a) => ({ ...a, [key]: value })),
    move: (from: number, to: number) => setOrder((o) => moveRank(o, from, to)),
    toggle: (source: number) =>
      setOpen((s) => (s.has(source) ? new Set([...s].filter((i) => i !== source)) : new Set([...s, source]))),
  };
}

export type ResponseEditorState = ReturnType<typeof useResponseEditor>;

export function ResponseEditFields({ editor }: { editor: ResponseEditorState }) {
  const dndId = useId();
  const { heading } = useOsChrome();
  const { data, answers, order, open, sensors, setAnswer, move, toggle } = editor;
  const byKey = useMemo(() => new Map((data?.form.questions ?? []).map((q) => [q.key, q])), [data]);
  if (editor.loadError) return <p className="text-sm text-destructive">{editor.loadError}</p>;
  if (!data) return <SkeletonText lines={6} label="Loading response" />;

  const blocks = data.blocks;
  const inBlocks = blocks ? blockKeys(blocks) : new Set<string>();
  const shown = visibleKeys(data.form.questions, answers);
  const rest = data.form.questions.filter(
    (q) => !inBlocks.has(q.key) && q.type !== "info" && (q.type === "pageBreak" || shown.has(q.key)),
  );
  const sections = rest.filter((q, i) => q.type !== "pageBreak" || (rest[i + 1] && rest[i + 1].type !== "pageBreak"));
  const onDragEnd = ({ active, over }: DragEndEvent) => {
    if (!over || active.id === over.id) return;
    move(order.indexOf(Number(active.id)), order.indexOf(Number(over.id)));
  };

  return (
    <div className="os-form flex flex-col gap-6">
      {blocks && (
        <section className="flex flex-col gap-2" aria-label="Ranking">
          <span className={heading}>Ranking</span>
          <span className="text-xs text-muted-foreground">Drag or use the arrows to reorder. Each choice keeps its answers.</span>
          <DndContext id={dndId} sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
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
  );
}

export function ResponseEditFooter({ editor, onCancel }: { editor: ResponseEditorState; onCancel: () => void }) {
  const { error, stale, dirty, saving } = editor;
  return (
    <div className="flex flex-wrap items-center justify-end gap-3 border-t border-border py-3">
      {error ? (
        <span role="alert" className="mr-auto text-sm text-destructive">
          {error}
          {stale && (
            <button type="button" onClick={() => void editor.reload()} className="ml-2 font-medium underline">
              Reload
            </button>
          )}
        </span>
      ) : (
        dirty && <span className="mr-auto text-xs text-muted-foreground">Unsaved changes</span>
      )}
      <Button variant="ghost" onClick={onCancel}>
        Cancel
      </Button>
      <Button variant="primary" pending={saving} disabled={!dirty} onClick={() => void editor.save()}>
        Save
      </Button>
    </div>
  );
}
