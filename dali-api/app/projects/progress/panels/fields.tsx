import { PANEL_FIELD, PanelFact, PanelFieldValue, PanelRow } from "~/components/PanelField";
import { SkeletonText } from "~/components/ui/Skeleton";
import { relativeTime } from "~/lib/relative-time";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Archive, ArchiveRestore, Plus, X } from "lucide-react";
import { Avatar } from "~/components/ui/Avatar";
import { Button, buttonClasses } from "~/components/ui/Button";
import { Checkbox } from "~/components/ui/Checkbox";
import { IconButton } from "~/components/ui/IconButton";
import { ProgressBar } from "~/components/ui/ProgressBar";
import { TextArea } from "~/components/ui/TextArea";
import { TextInput } from "~/components/ui/TextInput";
import { MentionTextInput } from "~/components/MentionTextInput";
import { PageBarMenuItems } from "~/components/shell/page-bar-slot";
import { Select } from "~/components/ui/floating";
import type { BoardStoryOwner } from "~/projects/lib/task-board";
import { useProgress } from "../context";
import { Markdown } from "~/components/Markdown";
import { useToast } from "~/components/ui/toast";
import { cn } from "~/lib/cn";
import { CHECKLIST_MAX_ITEMS, CHECKLIST_MAX_TEXT, type ChecklistItem } from "~/projects/lib/task-checklist";
import { DescriptionField } from "../DescriptionField";
import { sendJson, useDraft } from "./autosave";
import { archivedNote, type ArchivedBy } from "./model";

export { PanelRow };

/** Open text that lines up with the headings around it and gets its box on hover. */
const QUIET_TEXT = "-mx-[10px] w-[calc(100%+20px)] max-w-none disabled:opacity-100";

export function AddFieldRow<K extends string>({
  fields,
  onAdd,
}: {
  fields: { key: K; label: string }[];
  onAdd: (key: K) => void;
}) {
  if (fields.length === 0) return null;
  return (
    <div className="flex flex-wrap items-center gap-1.5" aria-label="Add a field" role="group">
      {fields.map((f) => (
        <button
          key={f.key}
          type="button"
          onClick={() => onAdd(f.key)}
          className={buttonClasses("secondary", "sm")}
        >
          <Plus className="size-icon-sm text-muted-foreground" aria-hidden />
          {f.label}
        </button>
      ))}
    </div>
  );
}

export function PanelSection({
  title,
  count,
  ruled = false,
  children,
}: {
  title: string;
  count?: ReactNode;
  /** A line above, between what the record is and what people said about it. */
  ruled?: boolean;
  children: ReactNode;
}) {
  return (
    <section className={cn("flex flex-col gap-1.5", ruled && "border-t border-border pt-4")}>
      <h3 className="text-base font-semibold text-foreground">
        {title}
        {count !== undefined && <span className="ml-2 text-sm font-normal text-muted-foreground">{count}</span>}
      </h3>
      {children}
    </section>
  );
}

export function PanelEyebrow({ children }: { children: ReactNode }) {
  return <span className="text-xs font-semibold text-muted-foreground">{children}</span>;
}

/** What a field's button shows: a viewer sees the value, or "None", with nothing to press. */
export function PanelTrigger({
  editable,
  add,
  empty,
  children,
}: {
  editable: boolean;
  add: string;
  empty?: string;
  children?: ReactNode;
}) {
  if (editable) return <PanelFieldValue add={add}>{children}</PanelFieldValue>;
  return <PanelFact empty={empty}>{children && <span className="flex min-w-0 items-center gap-1.5">{children}</span>}</PanelFact>;
}

/** A "+ Add task" under a list in a panel. */
export function PanelAdd({ children, onClick }: { children: ReactNode; onClick: () => void }) {
  return (
    <Button variant="ghost" className="-ml-2.5 self-start text-muted-foreground" onClick={onClick}>
      <Plus className="size-icon-sm" aria-hidden />
      {children}
    </Button>
  );
}

const PANEL_LIST_ROW =
  "-mx-2 flex w-[calc(100%+1rem)] items-center gap-2.5 rounded-md px-2 py-1.5 text-left text-sm transition-colors hover:bg-os-hover-strong touch:min-h-[44px]";

/** A record in a panel's list: its name, and what `children` say about it at the right. */
export function PanelListRow({
  title,
  onOpen,
  children,
  ...rest
}: {
  title: string;
  onOpen: () => void;
  children?: ReactNode;
  "data-story-row"?: string;
}) {
  return (
    <li>
      <button type="button" onClick={onOpen} className={PANEL_LIST_ROW} {...rest}>
        <span className="min-w-0 flex-1 truncate text-foreground">{title}</span>
        {children}
      </button>
    </li>
  );
}

export function TitleField({
  value,
  disabled,
  ariaLabel = "Title",
  onCommit,
}: {
  value: string;
  disabled: boolean;
  ariaLabel?: string;
  onCommit: (next: string) => void;
}) {
  const [draft, setDraft] = useDraft(value);
  const reverting = useRef(false);
  return (
    <TextArea
      variant="quiet"
      autosize
      rows={1}
      aria-label={ariaLabel}
      value={draft}
      disabled={disabled}
      onChange={(e) => setDraft(e.target.value.replace(/\s*\n\s*/g, " "))}
      onBlur={() => {
        const next = draft.trim();
        if (!reverting.current && next && next !== value) onCommit(next);
        else setDraft(value);
        reverting.current = false;
      }}
      onKeyDown={(e) => {
        if (e.key !== "Enter" && e.key !== "Escape") return;
        e.preventDefault();
        reverting.current = e.key === "Escape";
        e.currentTarget.blur();
      }}
      className={cn(QUIET_TEXT, "text-2xl font-bold leading-tight tracking-[-0.01em]")}
    />
  );
}

export function TextAreaField({
  value,
  disabled,
  ariaLabel,
  placeholder,
  rows = 1,
  onCommit,
  markdown = false,
  images = false,
}: {
  value: string;
  disabled: boolean;
  ariaLabel: string;
  placeholder?: string;
  rows?: number;
  onCommit: (next: string) => void;
  markdown?: boolean;
  images?: boolean;
}) {
  const [draft, setDraft] = useDraft(value);
  if (markdown && disabled) {
    return draft.trim() ? (
      <div className="text-sm text-foreground">
        <Markdown>{draft}</Markdown>
      </div>
    ) : (
      <p className="text-sm text-muted-foreground">{placeholder ?? "Nothing here yet."}</p>
    );
  }
  return (
    <div
      onBlur={() => {
        if (draft !== value) onCommit(draft);
      }}
    >
      {images ? (
        <DescriptionField
          rows={rows}
          ariaLabel={ariaLabel}
          value={draft}
          onChange={setDraft}
          onImagesChange={onCommit}
          disabled={disabled}
          placeholder={placeholder}
          variant="quiet"
          className={QUIET_TEXT}
        />
      ) : (
        <MentionTextInput
          multiline
          autoGrow
          rows={rows}
          ariaLabel={ariaLabel}
          value={draft}
          onChange={setDraft}
          disabled={disabled}
          placeholder={placeholder}
          variant="quiet"
          className={QUIET_TEXT}
        />
      )}
    </div>
  );
}

export function ChecklistField({
  items,
  disabled,
  onChange,
}: {
  items: ChecklistItem[];
  disabled: boolean;
  onChange: (next: ChecklistItem[]) => void;
}) {
  const [draft, setDraft] = useState("");
  function add() {
    const text = draft.trim().slice(0, CHECKLIST_MAX_TEXT);
    if (!text || items.length >= CHECKLIST_MAX_ITEMS) return;
    onChange([...items, { text, done: false }]);
    setDraft("");
  }
  return (
    <div className="flex flex-col gap-1.5">
      <ul className="flex flex-col gap-1">
        {items.map((item, i) => (
          <li key={`${i}:${item.text}`} className="flex items-center gap-2">
            <Checkbox
              checked={item.done}
              disabled={disabled}
              onChange={(e) => onChange(items.map((x, j) => (j === i ? { ...x, done: e.target.checked } : x)))}
              label={<span className={cn("text-sm", item.done && "text-muted-foreground line-through")}>{item.text}</span>}
              className="min-w-0 flex-1"
            />
            {!disabled && (
              <IconButton label="Remove item" icon={X} onClick={() => onChange(items.filter((_, j) => j !== i))} />
            )}
          </li>
        ))}
      </ul>
      {!disabled && (
        <div className="flex items-center gap-2">
          <Plus className="size-icon shrink-0 text-muted-foreground" aria-hidden />
          <TextInput
            variant="bare"
            aria-label="Add checklist item"
            value={draft}
            maxLength={CHECKLIST_MAX_TEXT}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                add();
              }
            }}
            placeholder="Add item"
            className="flex-1 text-sm"
          />
        </div>
      )}
    </div>
  );
}

export function checklistCount(items: readonly ChecklistItem[]): string | undefined {
  return items.length > 0 ? `${items.filter((i) => i.done).length} of ${items.length}` : undefined;
}

export type ThreadComment = {
  id: string;
  body: string;
  createdAt: string;
  author: { id: string; name: string; photoUrl: string | null };
};

export function CommentThread({
  url,
  canPost,
  lead,
}: {
  url: string;
  canPost: boolean;
  /** What happened before anyone commented, such as who made it. */
  lead?: string;
}) {
  const [comments, setComments] = useState<ThreadComment[] | null>(null);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [posting, setPosting] = useState(false);
  const alive = useRef(true);

  useEffect(() => {
    alive.current = true;
    setComments(null);
    (async () => {
      try {
        const res = await fetch(url, { credentials: "include" });
        const j = (await res.json().catch(() => ({}))) as { comments?: ThreadComment[] };
        if (alive.current) setComments(res.ok ? (j.comments ?? []) : []);
      } catch {
        if (alive.current) setComments([]);
      }
    })();
    return () => {
      alive.current = false;
    };
  }, [url]);

  async function post() {
    const body = draft.trim();
    if (!body || posting) return;
    setPosting(true);
    setError(null);
    const result = await sendJson(url, "POST", { body });
    setPosting(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setComments((cur) => [...(cur ?? []), result.data as ThreadComment]);
    setDraft("");
  }

  return (
    <div className="flex flex-col gap-3">
      {(lead || comments?.length === 0) && (
        <p className="text-xs text-muted-foreground">
          {[lead, comments?.length === 0 && "No comments yet."].filter(Boolean).join(" ")}
        </p>
      )}
      {comments === null && <SkeletonText lines={2} label="Loading comments" />}
      <ul className="flex flex-col gap-3">
        {comments?.map((c) => (
          <li key={c.id} className="flex gap-2">
            <Avatar photoUrl={c.author.photoUrl} name={c.author.name} size="compact" />
            <div className="min-w-0 flex-1">
              <p className="text-xs text-muted-foreground">
                <span className="font-medium text-foreground">{c.author.name}</span> · {relativeTime(c.createdAt)}
              </p>
              <div className="text-sm text-foreground">
                <Markdown>{c.body}</Markdown>
              </div>
            </div>
          </li>
        ))}
      </ul>
      {canPost && (
        <div className="flex flex-col gap-2">
          <MentionTextInput
            multiline
            rows={2}
            ariaLabel="Write a comment"
            value={draft}
            onChange={setDraft}
            maxLength={10_000}
            placeholder="Write a comment. Type @ to mention someone."
          />
          {error && <p className="text-xs text-destructive">{error}</p>}
          <div className="flex justify-end">
            <Button variant="secondary" onClick={() => void post()} disabled={!draft.trim() || posting}>
              Comment
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

export function EmptyAvatar() {
  return <span aria-hidden className="inline-block h-5 w-5 shrink-0 rounded-full border border-dashed border-os-container-hi" />;
}

export function OwnerAvatar({ owner }: { owner: BoardStoryOwner | null | undefined }) {
  return owner ? <Avatar name={owner.name} photoUrl={owner.image} size="xs" /> : <EmptyAvatar />;
}

const NO_OWNER = "";

export function OwnerField({
  owner,
  disabled,
  onChange,
}: {
  owner: BoardStoryOwner | null;
  disabled: boolean;
  onChange: (next: BoardStoryOwner | null) => void;
}) {
  const team = useProgress().options.owners;
  const people = owner && !team.some((m) => m.id === owner.id) ? [...team, owner] : team;
  const name = owner && (
    <>
      <OwnerAvatar owner={owner} />
      <span className="truncate">{owner.name}</span>
    </>
  );
  if (disabled) {
    return <PanelFact empty="No owner">{name && <span className="flex min-w-0 items-center gap-1.5">{name}</span>}</PanelFact>;
  }
  return (
    <Select
      ariaLabel="Owner"
      value={owner?.id ?? NO_OWNER}
      searchable
      searchPlaceholder="Search the team"
      bare
      buttonClassName={PANEL_FIELD}
      trigger={<PanelFieldValue add="Add owner">{name}</PanelFieldValue>}
      options={[
        { value: NO_OWNER, label: "No owner" },
        ...people.map((m) => ({ value: m.id, label: m.name, icon: <Avatar name={m.name} photoUrl={m.image} size="xs" /> })),
      ]}
      onChange={(id) => onChange(people.find((m) => m.id === id) ?? null)}
    />
  );
}

export function MetricField({
  value,
  disabled,
  onCommit,
}: {
  value: string | null;
  disabled: boolean;
  onCommit: (next: string | null) => void;
}) {
  return (
    <TextAreaField
      ariaLabel="Success metric"
      value={value ?? ""}
      disabled={disabled}
      placeholder="How will you know it worked? Add a number to check."
      onCommit={(draft) => {
        const next = draft.trim() || null;
        if (next !== (value ?? null)) onCommit(next);
      }}
    />
  );
}

export function ProgressFact({ done, total, label }: { done: number; total: number; label: string }) {
  if (total === 0) return <PanelFact empty="No tasks yet" />;
  return (
    <>
      <ProgressBar label="Tasks done" pct={(done / total) * 100} className="w-24 shrink-0" />
      <PanelFact>{label}</PanelFact>
    </>
  );
}

export function ArchivedBanner({
  kind,
  archivedAt,
  archivedBy,
  canRestore,
  onRestore,
}: {
  kind: "epic" | "story";
  archivedAt: string;
  archivedBy?: ArchivedBy;
  canRestore: boolean;
  onRestore: () => void;
}) {
  return (
    <div role="status" className="flex items-start gap-3 rounded-lg border border-border bg-popover px-3 py-2.5">
      <Archive className="mt-0.5 size-icon shrink-0 text-muted-foreground" aria-hidden />
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold text-foreground">This {kind} is archived</p>
        <p className="text-xs text-muted-foreground">{archivedNote(archivedAt, archivedBy)}</p>
      </div>
      {canRestore && (
        <Button variant="secondary" onClick={onRestore}>
          Restore
        </Button>
      )}
    </div>
  );
}

export function ArchiveMenuItem({
  kind,
  archived,
  onSet,
}: {
  kind: "epic" | "story";
  archived: boolean;
  onSet: (archived: boolean) => Promise<boolean>;
}) {
  const toast = useToast();
  const toggle = async () => {
    if (!(await onSet(!archived)) || archived) return;
    toast.success(`Archived this ${kind}`, { actions: [{ label: "Undo", onClick: () => void onSet(false) }] });
  };
  return (
    <PageBarMenuItems
      items={[
        {
          group: "end",
          key: "archive",
          label: archived ? "Restore" : "Archive",
          icon: archived ? ArchiveRestore : Archive,
          safety: "undo",
          onSelect: () => void toggle(),
        },
      ]}
    />
  );
}
