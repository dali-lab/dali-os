import { Table } from "~/components/ui/Table";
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
      <Table>
          <thead>
            <tr>
              <th className="sticky left-0 z-10">Student</th>
              {activity.modules.map((m, i) => {
                const sessions = sessionsByModule.get(m.id);
                return (
                  <th key={m.id} className="text-center">
                    <Tooltip content={sessions ? `${m.title} · Session ${sessions.join(", ")}` : m.title}>
                      <span className="whitespace-nowrap">M{i + 1}</span>
                    </Tooltip>
                  </th>
                );
              })}
              <th className="text-right">Done</th>
              <th className="text-right">Last active</th>
            </tr>
          </thead>
          <tbody>
            {activity.students.map((st) => (
              <tr key={st.applicationId}>
                <td className="sticky left-0 z-10 whitespace-nowrap font-medium text-foreground">
                  {st.name}
                </td>
                {activity.modules.map((m) => {
                  const cell = moduleCell(st.modules[m.id], m);
                  return (
                    <td key={m.id} className="text-center">
                      <Tooltip content={`${m.title}: ${cell.detail}`}>
                        <span>
                          {cell.state === "done" ? (
                            <Check className="mx-auto size-icon text-os-green" />
                          ) : cell.state === "in-progress" ? (
                            <CircleDot className="mx-auto size-icon text-os-amber" />
                          ) : (
                            <span className="text-muted-foreground/50">·</span>
                          )}
                          <span className="sr-only">{cell.detail}</span>
                        </span>
                      </Tooltip>
                    </td>
                  );
                })}
                <td className="whitespace-nowrap text-right text-foreground">
                  {st.done}/{activity.modules.length}
                </td>
                <td className="whitespace-nowrap text-right text-muted-foreground">
                  {st.lastActiveAt ? formatDateShort(st.lastActiveAt, tz) : "Not started"}
                </td>
              </tr>
            ))}
          </tbody>
        </Table>
    </div>
  );
}
