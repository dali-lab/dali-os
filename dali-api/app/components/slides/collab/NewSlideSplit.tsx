import { useState } from "react";
import { ChevronDown, Plus } from "lucide-react";
import { Button } from "~/components/ui/Button";
import { IconButton } from "~/components/ui/IconButton";
import { Popover } from "~/components/ui/floating";
import { Tabs } from "~/components/ui/Tabs";
import { TemplateLibrary } from "~/components/slides/templates/TemplateLibrary";
import type { TemplateRow } from "~/components/slides/templates/templates-client";
import { cn } from "~/lib/cn";
import { LayoutGrid } from "./LayoutPicker";

export interface SlideLibrary {
  templates: TemplateRow[];
  loaded: boolean;
  onPick: (row: TemplateRow) => void;
  onDelete: (row: TemplateRow) => void;
}

function Gallery({ themeId, onPick, library }: { themeId: string; onPick: (layoutId: string) => void; library?: SlideLibrary }) {
  const [tab, setTab] = useState<"layouts" | "library">("layouts");
  return (
    <div className="flex w-72 flex-col gap-2 p-2">
      {library && (
        <Tabs
          size="sm"
          label="New slide from"
          stretch
          items={[
            { label: "Layouts", active: tab === "layouts", onClick: () => setTab("layouts") },
            { label: "Library", active: tab === "library", onClick: () => setTab("library") },
          ]}
        />
      )}
      {tab === "library" && library ? (
        <TemplateLibrary templates={library.templates} loaded={library.loaded} onPick={library.onPick} onDelete={library.onDelete} />
      ) : (
        <LayoutGrid themeId={themeId} columns={2} onPick={onPick} />
      )}
    </div>
  );
}

/** Click to add a slide with the current layout. The arrow opens the layout gallery. */
export function NewSlideSplit({
  themeId,
  layoutId,
  onAdd,
  variant = "ghost",
  className,
  library,
}: {
  themeId: string;
  layoutId: string | null;
  onAdd: (layoutId: string) => void;
  variant?: "ghost" | "secondary";
  className?: string;
  library?: SlideLibrary;
}) {
  return (
    <div className={cn("flex items-center", className)}>
      <Button variant={variant} className="min-w-0 flex-1" onClick={() => onAdd(layoutId ?? "content")}>
        <Plus className="size-icon-sm" aria-hidden />
        New slide
      </Button>
      <Popover trigger={<IconButton label="Choose a layout" icon={ChevronDown} />} ariaLabel="Choose a layout">
        {(close) => (
          <Gallery
            themeId={themeId}
            onPick={(id) => {
              onAdd(id);
              close();
            }}
            library={library && { ...library, onPick: (row) => (library.onPick(row), close()) }}
          />
        )}
      </Popover>
    </div>
  );
}
