import { Notice } from "~/components/ui/Notice";
import { useEffect, useState } from "react";
import { Checkbox } from "~/components/ui/Checkbox";

export type NonP3Mentor = { userId: string; name: string; projectId: string };

export function useNonP3Mentors(open: boolean, cycleId: string, projectId?: string): NonP3Mentor[] {
  const [mentors, setMentors] = useState<NonP3Mentor[]>([]);
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    const params = new URLSearchParams({ cycleId });
    if (projectId) params.set("projectId", projectId);
    (async () => {
      try {
        const res = await fetch(`/api/staffing/mentor-role?${params}`, { credentials: "include" });
        if (!res.ok) return;
        const d = (await res.json()) as {
          nonP3Mentors: { userId: string; firstName: string; lastName: string; projectId: string }[];
        };
        if (!cancelled) {
          setMentors(
            d.nonP3Mentors.map((m) => ({
              userId: m.userId,
              projectId: m.projectId,
              name: `${m.firstName} ${m.lastName}`.trim(),
            })),
          );
        }
      } catch {
        // The notice just won't show; finalize still works.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [open, cycleId, projectId]);
  return mentors;
}

export function PromoteMentorsNotice({
  mentors,
  projectNames,
  checked,
  disabled,
  onChange,
}: {
  mentors: NonP3Mentor[];
  projectNames?: Record<string, string>;
  checked: boolean;
  disabled: boolean;
  onChange: (checked: boolean) => void;
}) {
  if (mentors.length === 0) return null;
  const one = mentors.length === 1;
  const names = mentors
    .map((m) => (projectNames ? `${m.name} (${projectNames[m.projectId] ?? "project"})` : m.name))
    .join(", ");
  return (
    <Notice tone="warning" className="mb-3">
      <Checkbox
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
        label={`Promote ${mentors.length} mentor${one ? "" : "s"} to P3`}
        description={`${names} ${one ? "is" : "are"} set to mentor but not P3 yet. Finalizing promotes them on the project and in their domain so the pairing is valid. Uncheck to pair without promoting.`}
        className="text-sm"
      />
    </Notice>
  );
}
