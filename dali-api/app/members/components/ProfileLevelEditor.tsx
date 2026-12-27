import { useFetcher } from "react-router";
import type { Level } from "~/admin/lib/eligibility";
import { Select } from "~/components/ui/floating";
import { cn } from "~/lib/cn";
import type { ProfileProjectAssignment } from "~/members/lib/profile-page.server";
import { levelChangeBlock } from "~/projects/lib/level-rules";
import { TOUCH_TARGET } from "./profile-styles";

const LEVEL_OPTIONS: ("P1" | "P2" | "P3")[] = ["P1", "P2", "P3"];

export function ProfileLevelEditor({
  assignment,
}: {
  assignment: ProfileProjectAssignment;
}) {
  const fetcher = useFetcher<{ ok?: boolean; error?: string }>();
  const value =
    (fetcher.formData?.get("level") as string | null) ?? assignment.level;
  const busy = fetcher.state !== "idle";
  const error = fetcher.data?.error;

  function disabledReason(opt: "P1" | "P2" | "P3"): string | null {
    const block = levelChangeBlock({
      from: assignment.level as Level,
      to: opt,
      ceiling: assignment.eligibilityLevel as Level | null,
      activeMenteeCount: assignment.activeMenteeCount,
    });
    if (block === "ceiling") {
      return assignment.eligibilityLevel
        ? `Eligible only up to ${assignment.eligibilityLevel} in ${assignment.domain.name}. Promote first.`
        : `No ${assignment.domain.name} eligibility. Promote first.`;
    }
    if (block === "mentees") {
      return `Mentoring ${assignment.activeMenteeCount} mentee${assignment.activeMenteeCount === 1 ? "" : "s"}. Reassign first.`;
    }
    return null;
  }

  return (
    <span className="inline-flex items-center gap-1">
      <Select
        ariaLabel={`Assignment level in ${assignment.domain.name}`}
        value={value}
        disabled={busy}
        onChange={(next) => {
          if (next === assignment.level) return;
          fetcher.submit(
            { level: next },
            {
              method: "post",
              action: `/api/projects/assignments/${assignment.id}/level`,
              encType: "application/json",
            },
          );
        }}
        options={LEVEL_OPTIONS.map((opt) => {
          const reason = disabledReason(opt);
          return {
            value: opt,
            label: `${opt}${reason ? " (locked)" : ""}`,
            description: reason ?? undefined,
            disabled: reason !== null,
          };
        })}
        buttonClassName={cn(
          "inline-flex items-center gap-1 rounded-md bg-os-well px-2 py-1 text-xs font-medium text-foreground transition-colors hover:bg-os-hover focus:outline-none focus-visible:ring-2 focus-visible:ring-ring",
          TOUCH_TARGET,
        )}
        bare
      />
      {error && (
        <span className="text-xs leading-tight text-destructive" role="alert">
          {error}
        </span>
      )}
    </span>
  );
}
