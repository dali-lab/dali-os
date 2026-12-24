import { Avatar } from "~/components/ui/Avatar";
import { Toggle } from "~/components/ui/Toggle";

export type OptionalGuest = { id: string; name: string; photoUrl?: string | null };

export const OPTIONAL_GUESTS_HINT =
  "Optional guests get the invite but aren’t counted in attendance and don’t get reminders. Google Calendar shows them as optional.";

export function OptionalGuestsField({
  guests,
  optionalIds,
  onChange,
}: {
  guests: OptionalGuest[];
  optionalIds: string[];
  onChange: (ids: string[]) => void;
}) {
  if (guests.length === 0) return null;
  const optional = new Set(optionalIds);
  const set = (id: string, on: boolean) =>
    onChange(on ? [...optionalIds.filter((x) => x !== id), id] : optionalIds.filter((x) => x !== id));

  return (
    <section aria-label="Optional guests" className="rounded-os-card bg-os-card p-3 border border-os-container">
      <div className="mb-1 flex items-center justify-between">
        <h3 className="text-sm font-semibold text-foreground">Optional guests</h3>
        <span className="text-xs text-muted-foreground">{optional.size > 0 ? `${optional.size} optional` : "Optional"}</span>
      </div>
      <ul className="max-h-60 overflow-y-auto">
        {guests.map((g) => (
          <li key={g.id} className="flex items-center gap-2 py-1.5">
            <Avatar name={g.name} photoUrl={g.photoUrl} size="compact" />
            <span className="min-w-0 flex-1 truncate text-sm text-foreground">
              {g.name}
              {optional.has(g.id) && <span className="ml-1.5 text-xs text-muted-foreground">Optional</span>}
            </span>
            <Toggle
              tone="os"
              aria-label={`${g.name} is optional`}
              checked={optional.has(g.id)}
              onChange={(e) => set(g.id, e.target.checked)}
            />
          </li>
        ))}
      </ul>
      <p className="mt-2 border-t border-os-container pt-2 text-xs text-muted-foreground">{OPTIONAL_GUESTS_HINT}</p>
    </section>
  );
}
