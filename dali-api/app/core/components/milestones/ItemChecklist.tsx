import { useEffect, useState, type ReactNode } from "react";
import { Circle, X } from "lucide-react";
import { isComposing } from "~/components/ui/composing";
import { IconButton } from "~/components/ui/IconButton";
import { InlineEdit } from "~/components/ui/InlineEdit";
import { TextInput } from "~/components/ui/TextInput";
import { MAX_CHECKLIST_ITEMS, MAX_CHECKLIST_TITLE, type CoreChecklistItem } from "~/core/lib/milestones";
import { cn } from "~/lib/cn";
import { CheckToggle } from "~/projects/progress/timeline/MilestoneChip";

const ROW_FIELD = "min-w-0 flex-1";

export function ItemChecklist({
  items,
  onToggle,
  onAdd,
  onRename,
  onRemove,
  onClear,
  footer,
}: {
  items: CoreChecklistItem[];
  /** Shown inside the box under the items, such as how far each project has got. */
  footer?: ReactNode;
  /** Given when Core ticks the list here; left out when project teams tick it on their timelines. */
  onToggle?: (itemId: string, done: boolean) => void;
  onAdd: (title: string) => void;
  onRename: (itemId: string, title: string) => void;
  onRemove: (itemId: string) => void;
  onClear: () => void;
}) {
  const [draft, setDraft] = useState("");
  const full = items.length >= MAX_CHECKLIST_ITEMS;
  const [ticks, setTicks] = useState<Record<string, boolean>>({});
  useEffect(() => setTicks({}), [items]);
  const isDone = (item: CoreChecklistItem) => ticks[item.id] ?? item.done;

  function add() {
    const title = draft.trim();
    if (!title || full) return;
    onAdd(title);
    setDraft("");
  }

  return (
    <div data-checklist className="flex items-start gap-1">
      <div className="min-w-0 flex-1 rounded-os-item border border-border bg-os-field px-2 py-1">
        <ul className="flex flex-col">
          {items.map((item) => (
            <li key={item.id} className="group/item flex items-center gap-1">
              {onToggle ? (
                <CheckToggle
                  label={`Done: ${item.title}`}
                  checked={isDone(item)}
                  onChange={(done) => {
                    setTicks((prev) => ({ ...prev, [item.id]: done }));
                    onToggle(item.id, done);
                  }}
                  className="shrink-0"
                >
                  <span className="sr-only">{item.title}</span>
                </CheckToggle>
              ) : (
                <Circle aria-hidden className="size-icon-sm shrink-0 text-muted-foreground" />
              )}
              <InlineEdit
                variant="quiet"
                size="sm"
                value={item.title}
                maxLength={MAX_CHECKLIST_TITLE}
                ariaLabel="Checklist item"
                onSave={(next) => {
                  const title = next.trim();
                  if (title && title !== item.title) onRename(item.id, title);
                }}
                className={cn(ROW_FIELD, onToggle && isDone(item) && "text-muted-foreground line-through")}
              />
              <IconButton
                label={`Remove ${item.title}`}
                icon={X}
                onClick={() => onRemove(item.id)}
                className="opacity-0 transition-opacity group-hover/item:opacity-100 focus-visible:opacity-100 touch:opacity-100"
              />
            </li>
          ))}
        </ul>
        <div className="flex items-center gap-1">
          <Circle aria-hidden className={cn("shrink-0 text-os-muted", onToggle ? "size-icon" : "size-icon-sm")} />
          <TextInput
            variant="quiet"
            size="sm"
            value={draft}
            maxLength={MAX_CHECKLIST_TITLE}
            disabled={full}
            placeholder={full ? "This checklist is full" : "Add an item and press Enter"}
            aria-label="New checklist item"
            onChange={(e) => setDraft(e.currentTarget.value)}
            onKeyDown={(e) => {
              if (isComposing(e)) return;
              if (e.key === "Enter") {
                e.preventDefault();
                add();
              }
            }}
            onBlur={add}
            className={ROW_FIELD}
          />
        </div>
        {footer && <div className="mt-1 border-t border-border pt-1">{footer}</div>}
      </div>
      <IconButton label="Remove checklist" icon={X} onClick={onClear} />
    </div>
  );
}
