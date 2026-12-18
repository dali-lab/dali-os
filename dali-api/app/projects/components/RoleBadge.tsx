import { GraduationCap, Sprout } from "lucide-react";
import { Tooltip } from "~/components/ui/floating";
import { cn } from "~/lib/cn";

// The per-card mentor/mentee role badge on the staffing board. Role defaults to
// the member's level (P3 → mentor); clicking toggles an override for the cycle.
// Mentees are auto-paired to same-domain mentors at finalize — there's no mentee
// assignment here, just the role.
export function RoleBadge({
  isMentor,
  onToggle,
}: {
  isMentor: boolean;
  onToggle: () => void;
}) {
  return (
    <Tooltip
      variant="rich"
      content={
        isMentor
          ? "Mentor — this member guides a same-domain mentee. Role defaults to mentor at P3; click to override."
          : "Mentee — this member is paired with a same-domain P3 mentor at finalize. Click to override to mentor."
      }
    >
    <button
      type="button"
      onClick={onToggle}
      aria-pressed={isMentor}
      aria-label={
        isMentor ? "Role: mentor, change to mentee" : "Role: mentee, change to mentor"
      }
      className={cn(
        "inline-flex items-center gap-1 rounded text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-os-focus",
        isMentor ? "text-os-accent hover:text-os-accent/80" : "text-muted-foreground hover:text-foreground",
      )}
    >
      {isMentor ? (
        <GraduationCap className="w-3 h-3" aria-hidden />
      ) : (
        <Sprout className="w-3 h-3" aria-hidden />
      )}
      {isMentor ? "Mentor" : "Mentee"}
    </button>
    </Tooltip>
  );
}
