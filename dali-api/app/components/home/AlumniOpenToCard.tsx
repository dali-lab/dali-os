import { Link } from "react-router";
import { buttonClasses } from "~/components/ui/Button";
import { OPEN_TO_CHOICES, openToLine, type OpenToChoices } from "~/members/lib/open-to";

export const NOTHING_ON_HEADING = "Nothing is turned on yet";
export const NOTHING_ON_LINE =
  "Students can ask for a coffee chat, a resume review, mentoring or a talk only after one of them is on.";

export function AlumniOpenToCard({ openTo }: { openTo: OpenToChoices }) {
  const on = openToLine(openTo);
  return (
    <section aria-label="Open to" className="mt-4 flex items-center gap-4 rounded-xl bg-card py-3.5 pl-5 pr-5">
      <div className="flex shrink-0 gap-1" aria-hidden>
        {OPEN_TO_CHOICES.map((c) =>
          openTo[c.key] ? (
            <span key={c.key} data-on className="size-7 rounded" style={{ backgroundColor: c.bg }} />
          ) : (
            <span key={c.key} className="size-7 rounded border-[1.5px] border-dashed border-os-container-hi" />
          ),
        )}
      </div>
      <div className="flex min-w-0 grow flex-col gap-0.5">
        <div className="text-sm font-bold text-os-muted">Open to</div>
        <div className="text-base font-bold text-foreground">{on ?? NOTHING_ON_HEADING}</div>
        {!on && <div className="text-sm text-muted-foreground">{NOTHING_ON_LINE}</div>}
      </div>
      <Link to="/profile" className={buttonClasses("primary", "md", "shrink-0")}>
        Change
      </Link>
    </section>
  );
}
