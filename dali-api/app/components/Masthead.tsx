import type { ReactNode } from "react";
import { DisplayTitle } from "~/components/ui/DisplayTitle";

/** The top of a front page: a line above, a large title in the middle, and the page's buttons, which move below the title when it is narrow. */
export function Masthead({ eyebrow, title, actions }: { eyebrow?: ReactNode; title: string; actions?: ReactNode }) {
  return (
    <header className="grid items-end gap-3 border-b border-border pb-4 text-center lg:grid-cols-[1fr_auto_1fr]">
      <div className="lg:col-start-2">
        {eyebrow && <p className="text-xs font-semibold text-muted-foreground">{eyebrow}</p>}
        <DisplayTitle as="h1" size="page" className="mt-1">
          {title}
        </DisplayTitle>
      </div>
      {actions && <div className="flex flex-wrap items-center justify-center gap-2 lg:justify-end">{actions}</div>}
    </header>
  );
}
