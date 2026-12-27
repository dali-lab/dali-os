import { Check, ChevronUp } from "lucide-react";
import { Button } from "~/components/ui/Button";

import type { Section } from "~/hiring/lib/apply-sections";

export function SectionNavMobile({
  sections,
  activeSection,
  onJump,
}: {
  sections: Section[];
  activeSection: string | null;
  onJump: (id: string) => void;
}) {
  if (sections.length === 0) return null;
  return (
    <div className="lg:hidden flex gap-2 overflow-x-auto pb-2">
      {sections.map(s => {
        const isActive = s.id === activeSection;
        const isComplete = s.requiredCount > 0 && s.answeredRequiredCount === s.requiredCount;
        const dotColor = s.color?.bg ?? "bg-os-accent";
        return (
          <Button
            key={s.id}
            variant={isActive ? "secondary" : "ghost"}
            size="sm"
            onClick={() => onJump(s.id)}
            aria-current={isActive ? "location" : undefined}
            className="shrink-0"
          >
            <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${dotColor}`} />
            <span>{s.label}</span>
            {s.requiredCount > 0 && (
              isComplete ? (
                <Check className="size-icon-sm text-os-green" aria-label="Finished" />
              ) : (
                <span className="font-normal tabular-nums text-muted-foreground">
                  {s.answeredRequiredCount}/{s.requiredCount}
                </span>
              )
            )}
          </Button>
        );
      })}
    </div>
  );
}

export function SectionNavDesktop({
  sections,
  activeSection,
  onJump,
}: {
  sections: Section[];
  activeSection: string | null;
  onJump: (id: string) => void;
}) {
  if (sections.length === 0) return null;
  return (
    <aside aria-label="Sections" className="hidden lg:block">
      <div className="sticky top-24">
        <p className="text-xs font-semibold text-muted-foreground mb-2 px-3">
          Sections
        </p>
        {sections.map(s => {
          const isActive = s.id === activeSection;
          const isComplete = s.requiredCount > 0 && s.answeredRequiredCount === s.requiredCount;
          const dotColor = s.color?.bg ?? "bg-os-accent";
          return (
            <button
              key={s.id}
              type="button"
              onClick={() => onJump(s.id)}
              aria-current={isActive ? "location" : undefined}
              className={`flex w-full items-center gap-2 border-l-2 px-3 py-1.5 text-left text-sm transition ${
                isActive
                  ? "border-os-accent-ink font-semibold text-foreground"
                  : "border-border text-muted-foreground hover:text-foreground"
              }`}
            >
              <span className={`w-2 h-2 rounded-full shrink-0 ${dotColor}`} />
              <span className="flex-1 truncate">{s.label}</span>
              {s.requiredCount > 0 && (
                isComplete ? (
                  <Check className="size-icon shrink-0 text-os-green" aria-label="Finished" />
                ) : (
                  <span className="text-xs text-muted-foreground shrink-0 tabular-nums">
                    {s.answeredRequiredCount}/{s.requiredCount}
                  </span>
                )
              )}
            </button>
          );
        })}
      </div>
    </aside>
  );
}

/** Ends the form, so the way back up never covers an answer. */
export function BackToTopButton() {
  return (
    <Button variant="ghost" onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}>
      <ChevronUp className="size-icon" aria-hidden />
      Back to top
    </Button>
  );
}
