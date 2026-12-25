import { useState, useEffect } from "react";
import { Check, ChevronUp } from "lucide-react";
import { cn } from "~/lib/cn";
import { Z } from "~/components/ui/z";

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
          <button
            key={s.id}
            type="button"
            onClick={() => onJump(s.id)}
            aria-current={isActive ? "location" : undefined}
            className={`shrink-0 flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium border transition-colors ${
              isActive
                ? "bg-os-accent text-os-on-accent border-os-accent-ink"
                : "bg-card text-foreground border-border hover:border-os-accent-ink"
            }`}
          >
            <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${dotColor}`} />
            <span>{s.label}</span>
            {s.requiredCount > 0 && (
              isComplete ? (
                <Check className={cn("size-icon-sm", !isActive && "text-os-green")} aria-label="Finished" />
              ) : (
                <span className={isActive ? "opacity-80" : "text-muted-foreground"}>
                  {s.answeredRequiredCount}/{s.requiredCount}
                </span>
              )
            )}
          </button>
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

export function BackToTopButton() {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    function onScroll() {
      setVisible(window.scrollY > 600);
    }
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  if (!visible) return null;

  return (
    <button
      type="button"
      onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
      aria-label="Back to top"
      className={cn("fixed bottom-6 right-6 flex h-11 w-11 items-center justify-center rounded-full bg-os-accent text-os-on-accent shadow-lg transition hover:bg-os-accent-hover", Z.chrome)}
    >
      <ChevronUp className="size-icon-lg" aria-hidden />
    </button>
  );
}
