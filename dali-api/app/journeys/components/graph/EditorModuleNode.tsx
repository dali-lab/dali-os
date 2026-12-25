import type { KeyboardEvent, PointerEvent } from "react";
import { AlertTriangle } from "lucide-react";
import { Pill } from "~/components/ui/Pill";
import { cn } from "~/lib/cn";
import { moduleTitle } from "~/journeys/lib/journey";
import type { JourneyModule, Point } from "~/journeys/lib/types";
import { NODE_WIDTH } from "./graph-geometry";
import { ModuleMeta, StartBadge } from "./ModuleNode";

export type ConnectState = "idle" | "valid" | "invalid";

export function EditorModuleNode({
  module: mod,
  position,
  selected,
  dragging,
  connectState,
  issueCount,
  change,
  measureRef,
  onBodyPointerDown,
  onHandlePointerDown,
  onKeyDown,
}: {
  module: JourneyModule;
  /** Where to draw it: the stored position, or the live one mid-drag. */
  position: Point;
  selected: boolean;
  dragging: boolean;
  /** While a connection is being drawn: whether this node would accept it. */
  connectState: ConnectState;
  issueCount: number;
  change?: "Added" | "Edited";
  measureRef?: (el: HTMLElement | null) => void;
  onBodyPointerDown: (e: PointerEvent<HTMLDivElement>) => void;
  onHandlePointerDown: (e: PointerEvent<HTMLSpanElement>) => void;
  onKeyDown: (e: KeyboardEvent<HTMLDivElement>) => void;
}) {
  const title = moduleTitle(mod);
  return (
    <div
      ref={measureRef}
      data-graph-node
      role="button"
      tabIndex={0}
      aria-pressed={selected}
      aria-label={[title, change?.toLowerCase(), issueCount > 0 && `${issueCount} ${issueCount === 1 ? "issue" : "issues"}`].filter(Boolean).join(", ")}
      onPointerDown={onBodyPointerDown}
      onKeyDown={onKeyDown}
      style={{ left: position.x, top: position.y, width: NODE_WIDTH }}
      className={cn(
        "absolute rounded-os-item border bg-card p-4 transition-[border-color,box-shadow] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-os-well",
        dragging ? "z-10 cursor-grabbing shadow-lg" : "cursor-grab",
        selected ? "border-os-accent-ink" : "border-border hover:border-os-container-hi",
        connectState === "valid" && "border-os-accent-ink ring-2 ring-os-accent-ink/40",
        connectState === "invalid" && "opacity-50",
      )}
    >
      <span
        aria-hidden
        className="absolute -left-1.5 top-1/2 h-3 w-3 -translate-y-1/2 rounded-full border-2 border-os-well bg-os-muted"
      />
      {mod.dependsOn.length === 0 && <StartBadge label="Start" />}
      <p className={cn("text-sm font-semibold leading-5", mod.title.trim() ? "text-foreground" : "text-os-muted")}>{title}</p>
      <ModuleMeta module={mod} showDuration={false} detailedLab />
      {change && <Pill className="mt-2">{change}</Pill>}
      {issueCount > 0 && (
        <p className="mt-2 flex items-center gap-1.5 text-xs text-os-amber">
          <AlertTriangle className="size-icon-sm" aria-hidden />
          {issueCount} {issueCount === 1 ? "issue" : "issues"}
        </p>
      )}
      <span
        data-graph-handle
        title="Drag to another module to make this a prerequisite"
        onPointerDown={onHandlePointerDown}
        className="absolute -right-2 top-1/2 grid h-5 w-5 -translate-y-1/2 cursor-crosshair place-items-center"
      >
        <span className="h-3 w-3 rounded-full border-2 border-os-well bg-os-accent transition-transform motion-safe:hover:scale-125" />
      </span>
    </div>
  );
}
