import { useMemo, useState } from "react";
import { Check } from "lucide-react";
import { Popover } from "~/components/ui/floating";
import { SearchInput } from "~/components/ui/SearchInput";
import { cn } from "~/lib/cn";
import { areaInk, areaTint } from "~/lib/nav-areas";
import { PROPERTY_CHIP } from "~/projects/progress/PropertyChip";
import type { TaskProject } from "./task-api";
import { boardSections } from "./task-composer-state";

function areaKeyOf(board: TaskProject): string {
  if (board.kind === "CoreBoard") return "core";
  return board.kind === "EducationBoard" ? "education" : "projects";
}

function Swatch({ board }: { board: TaskProject }) {
  const key = areaKeyOf(board);
  return (
    <span
      aria-hidden
      data-area-tile={key}
      data-board-swatch=""
      style={{ "--tile-tint": areaTint(key), "--tile-ink": areaInk(key) } as React.CSSProperties}
      className="h-2 w-2 shrink-0 rounded-[3px] bg-[var(--tile)]"
    />
  );
}

/** Which board a new task goes to: lab boards, the viewer's projects, then the
 *  rest. The search narrows every section at once. */
export function BoardPicker({
  projects,
  value,
  onChange,
}: {
  projects: TaskProject[];
  value: string | null;
  onChange: (projectId: string) => void;
}) {
  const [query, setQuery] = useState("");
  const sections = useMemo(() => boardSections(projects, query), [projects, query]);
  const selected = projects.find((p) => p.id === value) ?? null;

  return (
    <Popover
      ariaLabel="Board"
      trigger={
        <button type="button" aria-label="Board" className={cn(PROPERTY_CHIP, "max-w-[14rem]")}>
          {selected && <Swatch board={selected} />}
          <span className="truncate">{selected?.name ?? "Pick a board"}</span>
        </button>
      }
    >
      {(close) => (
        <div className="flex w-64 flex-col gap-1">
          <SearchInput
            size="xs"
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search boards"
            aria-label="Search boards"
          />
          <div role="listbox" aria-label="Boards" className="flex max-h-72 flex-col gap-1 overflow-y-auto">
            {sections.length === 0 && <p className="px-2 py-1.5 text-[13px] text-muted-foreground">No boards match.</p>}
            {sections.map((section) => (
              <div key={section.key} role="group" aria-label={section.label} className="flex flex-col">
                <p className="px-2 pb-0.5 pt-1.5 text-xs font-semibold text-muted-foreground">{section.label}</p>
                {section.boards.map((board) => (
                  <button
                    key={board.id}
                    type="button"
                    role="option"
                    aria-selected={board.id === value}
                    onClick={() => {
                      onChange(board.id);
                      setQuery("");
                      close();
                    }}
                    className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[13px] font-medium text-foreground hover:bg-os-container"
                  >
                    <Swatch board={board} />
                    <span className="min-w-0 flex-1 truncate">{board.name}</span>
                    {board.id === value && <Check className="h-3.5 w-3.5 shrink-0 text-os-accent" aria-hidden />}
                  </button>
                ))}
              </div>
            ))}
          </div>
        </div>
      )}
    </Popover>
  );
}
