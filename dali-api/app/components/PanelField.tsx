import type { ReactNode } from "react";
import { ChevronDown, Plus } from "lucide-react";
import { cn } from "~/lib/cn";

/** A label and its value in a side panel or a rail. */
export function PanelRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="relative grid min-h-8 grid-cols-[6.5rem_minmax(0,1fr)] items-center gap-2 touch:min-h-[44px]">
      <span className="text-sm text-muted-foreground">{label}</span>
      <div className="flex min-w-0 items-center gap-2.5">{children}</div>
    </div>
  );
}

/**
 * The trigger of a value someone can change: `buttonClassName` of a `bare`
 * Select, MultiSelect or DateField, or a button's class. Plain at rest, a grey
 * well with an arrow when pointed at. On a phone the whole row opens it.
 */
export const PANEL_FIELD =
  "group/field -mx-2 inline-flex min-h-7 max-w-full items-center gap-1.5 rounded-md px-2 text-left text-sm font-semibold text-foreground transition-colors hover:bg-os-hover-strong focus-visible:bg-os-hover-strong aria-expanded:bg-os-hover-strong disabled:opacity-100 disabled:hover:bg-transparent touch:w-[calc(100%+1rem)] touch:max-w-none touch:min-h-[44px] touch:after:absolute touch:after:inset-0";

/** What goes in a `PANEL_FIELD`: the value, or what to do while there is none, like "Set sprint". */
export function PanelFieldValue({
  children,
  add,
  arrow = "hover",
}: {
  children?: ReactNode;
  add: string;
  /** "always" for a status, which always has a value to change. */
  arrow?: "hover" | "always";
}) {
  const empty = children === undefined || children === null || children === false || children === "";
  return (
    <>
      <span className={cn("flex min-w-0 items-center gap-1.5 truncate", empty && "font-medium text-muted-foreground")}>
        {empty ? (
          <>
            <Plus className="size-icon-sm shrink-0" aria-hidden />
            {add}
          </>
        ) : (
          children
        )}
      </span>
      <ChevronDown
        aria-hidden
        className={cn(
          "size-icon-sm shrink-0 text-muted-foreground touch:ml-auto",
          arrow === "hover" &&
            "opacity-0 group-hover/field:opacity-100 group-focus-visible/field:opacity-100 group-aria-expanded/field:opacity-100 group-disabled/field:opacity-0 touch:opacity-100",
        )}
      />
    </>
  );
}

/** A value that comes from somewhere else, so it never looks like a button. `empty` is what it says with nothing in it. */
export function PanelFact({ children, empty = "None" }: { children?: ReactNode; empty?: string }) {
  return children ? (
    <span className="min-w-0 text-sm text-foreground">{children}</span>
  ) : (
    <span className="text-sm text-muted-foreground">{empty}</span>
  );
}
