import { Check } from "lucide-react";
import { cn } from "~/lib/cn";
import type { ApplicationStep } from "~/hiring/lib/applicant-status";

const STATE_WORDS = { done: "done", current: "now", upcoming: "not started" } as const;

/** Where one application stands: across on a wide screen, down the card on a phone. */
export function ApplicationSteps({ steps, label }: { steps: ApplicationStep[]; label: string }) {
  return (
    <ol aria-label={label} className="flex flex-col sm:flex-row">
      {steps.map((step, i) => {
        const last = i === steps.length - 1;
        return (
          <li
            key={step.label}
            aria-current={step.state === "current" ? "step" : undefined}
            className={cn(
              "relative flex items-start gap-3 sm:flex-col sm:gap-2",
              last ? "sm:flex-none" : "min-h-[36px] sm:min-h-0 sm:flex-1",
            )}
          >
            {!last && (
              <span
                aria-hidden
                className={cn(
                  "absolute bottom-0 left-[9px] top-[20px] w-[2px] sm:bottom-auto sm:left-[16px] sm:right-0 sm:top-[7px] sm:h-[2px] sm:w-auto",
                  step.state === "done" ? "bg-os-green" : "bg-border",
                )}
              />
            )}
            <span
              aria-hidden
              className={cn(
                "flex h-[20px] w-[20px] shrink-0 items-center justify-center rounded-full sm:h-[16px] sm:w-[16px]",
                step.state === "done" && "bg-os-green text-card",
                step.state === "current" && "border-2 border-os-accent-ink bg-card",
                step.state === "upcoming" && "border-2 border-border bg-card",
              )}
            >
              {step.state === "done" && <Check className="size-icon-sm" />}
            </span>
            <span className="flex min-w-0 flex-1 justify-between gap-3 text-sm sm:flex-col sm:gap-0.5 sm:pr-3">
              <span
                className={cn(
                  "shrink-0",
                  step.state === "current" ? "font-bold text-foreground" : "text-foreground",
                  step.state === "upcoming" && "text-muted-foreground",
                )}
              >
                {step.label}
                <span className="sr-only">, {STATE_WORDS[step.state]}</span>
              </span>
              {step.note && <span className="text-right text-xs leading-5 text-muted-foreground sm:text-left">{step.note}</span>}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
