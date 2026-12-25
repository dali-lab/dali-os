import { useState } from "react";
import { ChevronDown } from "lucide-react";
import { Button } from "~/components/ui/Button";
import { Drawer } from "~/components/ui/Drawer";
import type { SpacesColumnData } from "~/drive/lib/space-ui";
import { SpacesColumn, type ActiveSpace, type SpacesColumnProps } from "./SpacesColumn";

const NAMES: Partial<Record<ActiveSpace["kind"], string>> = {
  home: "Home",
  mine: "My Drive",
  lab: "Lab",
  core: "Core",
  past: "Past",
  "all-projects": "All projects",
  "all-courses": "All courses",
};

export function activeSpaceName(active: ActiveSpace, data: SpacesColumnData): string {
  if (active.kind === "project") return data.projects.find((p) => p.id === active.id)?.name ?? "Spaces";
  if (active.kind === "course") return data.courses.find((c) => c.id === active.id)?.name ?? "Spaces";
  return NAMES[active.kind] ?? "Spaces";
}

/** The spaces list behind a button, for screens too narrow to keep the column beside the listing. */
export function SpacesMenu({ onHome, onSpace, onPast, onTrash, ...column }: Omit<SpacesColumnProps, "className">) {
  const [open, setOpen] = useState(false);
  const thenClose =
    <A extends unknown[]>(run: (...args: A) => void) =>
    (...args: A) => {
      setOpen(false);
      run(...args);
    };
  return (
    <div className="lg:hidden">
      <Button
        variant="secondary"
        size="md"
        data-testid="drive-spaces-menu"
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
        className="w-full"
      >
        <span className="min-w-0 flex-1 truncate text-left">{activeSpaceName(column.active, column.data)}</span>
        <ChevronDown className="h-4 w-4 shrink-0" aria-hidden />
      </Button>
      <Drawer open={open} onClose={() => setOpen(false)} title="Spaces" width={360} side="left">
        <SpacesColumn
          {...column}
          className="min-h-0 flex-1 px-4 pb-6"
          onHome={thenClose(onHome)}
          onSpace={thenClose(onSpace)}
          onPast={thenClose(onPast)}
          onTrash={thenClose(onTrash)}
        />
      </Drawer>
    </div>
  );
}
