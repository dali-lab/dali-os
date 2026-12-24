import { PageTitle } from "~/components/PageTitle";
import { Link } from "react-router";
import { useOsChrome } from "~/components/os-chrome";
import { buttonClasses } from "~/components/ui/Button";
import { EmptyState } from "~/components/ui/empty-state/EmptyState";

export type CycleChoice = { id: string; name: string; closesOn: string | null; href: string };

export function CycleChooser({
  cycles,
  requested,
}: {
  cycles: CycleChoice[];
  requested: { name: string | null } | null;
}) {
  const chrome = useOsChrome();
  const title = requested ? "That application round is closed" : "Pick a cycle";
  return (
    <div className="py-10 px-6">
      <PageTitle className="mb-2">{title}</PageTitle>
      {requested && (
        <p className="text-sm text-muted-foreground mb-6">
          {requested.name ? `${requested.name} isn't taking applications anymore.` : "That link isn't taking applications."}
          {cycles.length > 0 && " These are open now."}
        </p>
      )}
      {cycles.length === 0 ? (
        <EmptyState
          art="job"
          title="No applications are open right now"
          actions={
            <Link to="/portal" className={buttonClasses("secondary")}>
              Back to portal
            </Link>
          }
        >
          Open application rounds show up here.
        </EmptyState>
      ) : (
        <ul className={`flex flex-col gap-3 ${requested ? "" : "mt-4"}`}>
          {cycles.map((c) => (
            <li key={c.id}>
              <Link
                to={c.href}
                className="flex items-center justify-between gap-4 rounded-os-card bg-os-card px-5 py-4 hover:bg-os-card-hover transition-colors border border-os-container"
              >
                <span className="font-medium text-foreground">{c.name}</span>
                {c.closesOn && <span className="text-sm text-muted-foreground">Closes {c.closesOn}</span>}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
