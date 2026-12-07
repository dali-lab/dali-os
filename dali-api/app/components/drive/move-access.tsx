import type { AccessAudience, AccessChange } from "~/drive/lib/access-change";
import { accessChangeLine } from "~/drive/lib/access-change";
import type { useDialog } from "~/components/ui/dialog";

const GROUPS = [
  { bucket: "gains", heading: "Gains access" },
  { bucket: "loses", heading: "Loses access" },
  { bucket: "keeps", heading: "Keep access" },
] as const;

function audienceText({ label, count }: AccessAudience): string {
  return count === undefined ? label : `${label} (${count} ${count === 1 ? "person" : "people"})`;
}

export function AccessChangeList({ change }: { change: AccessChange }) {
  return (
    <div className="flex flex-col gap-3" data-testid="move-access-change">
      <p>{accessChangeLine(change)}</p>
      {GROUPS.filter((g) => change[g.bucket].length > 0).map((g) => (
        <section key={g.bucket} data-testid={`move-access-${g.bucket}`}>
          <h3 className="mb-1 text-xs font-medium uppercase tracking-wide text-muted-foreground">{g.heading}</h3>
          <ul className="flex flex-col gap-0.5 text-sm text-foreground">
            {change[g.bucket].map((a) => (
              <li key={a.label}>{audienceText(a)}</li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

/** The confirm shown only when a move changes who can see the items. */
export function confirmAccessChange(
  dialog: Pick<ReturnType<typeof useDialog>, "confirm">,
  { names, destination, change }: { names: string[]; destination: string; change: AccessChange | null },
): Promise<boolean> {
  const what = names.length === 1 ? `"${names[0] || "Untitled"}"` : `${names.length} items`;
  return dialog.confirm({
    title: `Move ${what} to ${destination}?`,
    description: change ? <AccessChangeList change={change} /> : "Who can see it may change.",
    confirmLabel: `Move to ${destination}`,
  });
}
