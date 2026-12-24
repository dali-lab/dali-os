import { useId, useState } from "react";
import { Modal, ModalFooter, ModalHeader } from "~/components/Modal";
import { modalCardClass } from "~/components/os-chrome";
import { buttonClasses } from "~/components/ui/Button";
import { cn } from "~/lib/cn";
import type { MergeConflict } from "~/journeys/lib/journey-merge";

type Side = "mine" | "theirs";

export function describeSide(value: unknown): string {
  if (value === undefined || value === null) return "Removed";
  if (typeof value === "string") return value.trim() ? `“${value.length > 90 ? `${value.slice(0, 90)}…` : value}”` : "Empty";
  if (typeof value === "boolean") return value ? "On" : "Off";
  if (typeof value === "object" && "title" in (value as object) && typeof (value as { title: unknown }).title === "string") {
    return `“${(value as { title: string }).title.trim() || "Untitled"}”`;
  }
  return "Changed";
}

function ChoiceCard({ label, text, selected, onSelect }: { label: string; text: string; selected: boolean; onSelect: () => void }) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      onClick={onSelect}
      className={cn(
        "flex min-w-0 flex-1 flex-col gap-1 rounded-os-card border p-3 text-left",
        selected ? "border-os-accent-ink bg-os-accent-ink/10" : "border-os-container hover:bg-muted",
      )}
    >
      <span className="text-xs font-semibold uppercase tracking-widest text-os-muted">{label}</span>
      <span className="break-words text-sm text-foreground">{text}</span>
    </button>
  );
}

export function MergeConflictDialog({
  conflicts,
  onResolve,
  onClose,
}: {
  conflicts: MergeConflict[];
  onResolve: (keepMine: ReadonlySet<string>) => void;
  onClose: () => void;
}) {
  const titleId = useId();
  const [choice, setChoice] = useState<Record<string, Side>>({});
  const sideOf = (id: string): Side => choice[id] ?? "theirs";
  const mine = conflicts.filter((c) => sideOf(c.id) === "mine");
  const count = conflicts.length;

  return (
    <Modal open onClose={onClose} labelledBy={titleId} containerClassName={modalCardClass("max-w-2xl")}>
      <ModalHeader
        titleId={titleId}
        title="Resolve overlapping changes"
        subtitle={`Someone saved changes to ${count} ${count === 1 ? "thing" : "things"} you were editing. Everything else was merged.`}
        onClose={onClose}
      />
      <ul className="space-y-5">
        {conflicts.map((c) => (
          <li key={c.id} className="space-y-2">
            <p className="text-sm font-medium text-foreground">{c.label}</p>
            <div role="radiogroup" aria-label={`Which version of ${c.label}`} className="flex gap-3">
              <ChoiceCard label="Theirs" text={describeSide(c.theirs)} selected={sideOf(c.id) === "theirs"} onSelect={() => setChoice((p) => ({ ...p, [c.id]: "theirs" }))} />
              <ChoiceCard label="Yours" text={describeSide(c.mine)} selected={sideOf(c.id) === "mine"} onSelect={() => setChoice((p) => ({ ...p, [c.id]: "mine" }))} />
            </div>
          </li>
        ))}
      </ul>
      <p className="mt-5 text-xs text-os-muted">
        {mine.length === 0 ? "Keeping everyone else's version." : `Keeping your version of ${mine.length} of ${count}.`} Closing leaves your edits unsaved.
      </p>
      <ModalFooter onCancel={onClose} cancelLabel="Not now">
        <button type="button" className={buttonClasses("primary")} onClick={() => onResolve(new Set(mine.map((c) => c.id)))}>
          Apply and save
        </button>
      </ModalFooter>
    </Modal>
  );
}
