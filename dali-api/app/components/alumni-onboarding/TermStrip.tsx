import type { CSSProperties } from "react";
import { Tooltip } from "~/components/ui/floating";
import { BlockTile } from "~/components/alumni-onboarding/Wall";
import {
  FAMILY_MOTIF,
  WALL_FILL_ORDER,
  termStripLayout,
  type InviteTerm,
} from "~/alumni/lib/alumni-onboarding";

export function termTile(index: number, term: InviteTerm) {
  const base = WALL_FILL_ORDER[index % WALL_FILL_ORDER.length];
  const fg = base.fg === base.bg ? WALL_FILL_ORDER[(index + 1) % WALL_FILL_ORDER.length].fg : base.fg;
  return { bg: base.bg, fg, motif: FAMILY_MOTIF[term.family] };
}

export function stripTerms(terms: readonly InviteTerm[]): InviteTerm[] {
  return terms.slice(-termStripLayout(terms.length).shown);
}

function tip(term: InviteTerm): string {
  const projects = term.projects.length > 0 ? term.projects.join(", ") : "No project on record";
  return [term.code, projects, term.role].filter(Boolean).join(" · ");
}

export function TermStrip({ terms }: { terms: readonly InviteTerm[] }) {
  const layout = termStripLayout(terms.length);
  const shown = stripTerms(terms);
  return (
    <ol className="flex items-start gap-1" aria-label="Terms at DALI">
      {shown.map((term, i) => {
        const labeled = layout.labelAll || i === 0 || i === shown.length - 1;
        return (
          <li key={term.code} className="flex flex-col items-center gap-1.5" style={{ width: layout.size } as CSSProperties}>
            <Tooltip content={tip(term)} variant="label">
              <span
                tabIndex={0}
                data-strip-tile={i}
                aria-label={tip(term)}
                className="block outline-none focus-visible:ring-2 focus-visible:ring-os-accent/60"
                style={{ width: layout.size, height: layout.size }}
              >
                <BlockTile tile={termTile(i, term)} motif={termTile(i, term).motif} />
              </span>
            </Tooltip>
            <span className="h-4 text-xs text-os-muted" aria-hidden={!labeled}>
              {labeled ? term.code : ""}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
