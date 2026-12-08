import { Avatar } from "~/components/ui/Avatar";

export type NoteFace = { id: string; name: string; photoUrl?: string | null };

const MAX_FACES = 5;

/** The people who can open a meeting's notes, with a count for the rest. */
export function NoteFaces({ people, total }: { people: NoteFace[]; total?: number }) {
  const shown = people.slice(0, MAX_FACES);
  const more = Math.max((total ?? people.length) - shown.length, 0);
  if (shown.length === 0) return null;
  return (
    <ul aria-label="People who can open the notes" className="flex shrink-0 items-center gap-1">
      {shown.map((p) => (
        <li key={p.id} title={p.name}>
          <Avatar name={p.name} photoUrl={p.photoUrl} size="compact" />
        </li>
      ))}
      {more > 0 && (
        <li className="flex h-6 min-w-6 items-center justify-center rounded-full bg-os-well px-1.5 text-[10px] text-foreground">
          +{more}
        </li>
      )}
    </ul>
  );
}
