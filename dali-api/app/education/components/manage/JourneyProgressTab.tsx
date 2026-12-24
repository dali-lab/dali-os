import { Check, CircleDot } from "lucide-react";
import { Tooltip } from "~/components/ui/floating";
import { moduleCell } from "~/education/lib/journey-activity";
import { useUserTimeZone } from "~/hooks/useUserTimeZone";
import { formatDateShort } from "~/lib/display";
import type { ManageOfferingLoaderData } from "~/education/routes/education.manage.$offeringId";

const EMPTY_CLASS = "rounded-os-card bg-card px-6 py-5 text-sm italic text-muted-foreground border border-border";

export function JourneyProgressTab({ data }: { data: ManageOfferingLoaderData }) {
  const { journeyActivity: activity, offering } = data;
  const tz = useUserTimeZone();

  if (!activity) return <p className={EMPTY_CLASS}>Pair a journey in Curriculum to follow students' progress here.</p>;
  if (activity.modules.length === 0) return <p className={EMPTY_CLASS}>This journey has no modules yet.</p>;
  if (activity.students.length === 0) return <p className={EMPTY_CLASS}>No approved students yet.</p>;

  const sessionsByModule = new Map<string, number[]>();
  for (const s of offering.sessions) {
    for (const id of s.journeyModuleIds ?? []) sessionsByModule.set(id, [...(sessionsByModule.get(id) ?? []), s.sequence]);
  }
  const started = activity.students.filter((s) => s.startedAt).length;

  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-muted-foreground">
        {started} of {activity.students.length} students have started the journey.
      </p>
      <div className="relative overflow-x-auto rounded-os-card bg-card border border-border">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-border">
              <th className="sticky left-0 z-10 bg-card px-5 py-3 text-left font-medium text-muted-foreground">Student</th>
              {activity.modules.map((m, i) => {
                const sessions = sessionsByModule.get(m.id);
                return (
                  <th key={m.id} className="px-2 py-2.5 text-center font-medium text-muted-foreground">
                    <Tooltip content={sessions ? `${m.title} · Session ${sessions.join(", ")}` : m.title}>
                      <span className="whitespace-nowrap">M{i + 1}</span>
                    </Tooltip>
                  </th>
                );
              })}
              <th className="whitespace-nowrap px-4 py-3 text-right font-medium text-muted-foreground">Done</th>
              <th className="whitespace-nowrap px-5 py-3 text-right font-medium text-muted-foreground">Last active</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {activity.students.map((st) => (
              <tr key={st.applicationId} className="hover:bg-os-well/60">
                <td className="sticky left-0 z-10 whitespace-nowrap bg-card px-5 py-2.5 font-medium text-foreground">
                  {st.name}
                </td>
                {activity.modules.map((m) => {
                  const cell = moduleCell(st.modules[m.id], m);
                  return (
                    <td key={m.id} className="px-2 py-2 text-center">
                      <Tooltip content={`${m.title}: ${cell.detail}`}>
                        <span>
                          {cell.state === "done" ? (
                            <Check className="mx-auto h-4 w-4 text-os-green" />
                          ) : cell.state === "in-progress" ? (
                            <CircleDot className="mx-auto h-4 w-4 text-os-amber" />
                          ) : (
                            <span className="text-muted-foreground/50">·</span>
                          )}
                          <span className="sr-only">{cell.detail}</span>
                        </span>
                      </Tooltip>
                    </td>
                  );
                })}
                <td className="whitespace-nowrap px-4 py-2 text-right tabular-nums text-foreground">
                  {st.done}/{activity.modules.length}
                </td>
                <td className="whitespace-nowrap px-5 py-2 text-right text-muted-foreground">
                  {st.lastActiveAt ? formatDateShort(st.lastActiveAt, tz) : "Not started"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
