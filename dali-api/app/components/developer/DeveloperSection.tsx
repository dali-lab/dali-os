import type { ReactNode } from "react";
import { SectionHeading } from "~/components/SectionHeading";

/** One kind of access: its heading, a small button to add one, what it's for, and the table. */
export function DeveloperSection({
  id,
  title,
  description,
  actions,
  children,
}: {
  id: string;
  title: string;
  description: ReactNode;
  actions: ReactNode;
  children: ReactNode;
}) {
  return (
    <section id={id} aria-labelledby={`${id}-title`} className="flex scroll-mt-6 flex-col gap-3">
      <div>
        <SectionHeading id={`${id}-title`} title={title} actions={actions} />
        <p className="text-sm text-muted-foreground">{description}</p>
      </div>
      {children}
    </section>
  );
}
