import { Avatar } from "~/components/ui/Avatar";
import { cn } from "~/lib/cn";
import { useOsChrome } from "~/components/os-chrome";
import type { PartnerPerson } from "~/partners/lib/partner-project-view.server";

export function PartnerPeopleCard({ title, people }: { title: string; people: PartnerPerson[] }) {
  const chrome = useOsChrome();
  if (people.length === 0) return null;
  return (
    <section className="rounded-os-card bg-os-card p-5 border border-os-container">
      <h2 className={cn(chrome.sectionTitle, "mb-3")}>{title}</h2>
      <ul className="flex flex-col gap-3">
        {people.map((p) => (
          <li key={`${p.name}:${p.email ?? ""}`} className="flex min-w-0 items-center gap-3">
            <Avatar photoUrl={p.photoUrl} name={p.name} size="md" />
            <div className="min-w-0">
              <div className="truncate font-medium text-foreground">{p.name}</div>
              {p.email && (
                <a href={`mailto:${p.email}`} className="block truncate text-xs text-os-accent-ink hover:underline">
                  {p.email}
                </a>
              )}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
