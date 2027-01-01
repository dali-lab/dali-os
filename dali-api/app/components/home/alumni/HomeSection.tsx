import type { ReactNode } from "react";
import { Link } from "react-router";
import { DisplayTitle } from "~/components/ui/DisplayTitle";

export function HomeSection({
  title,
  link,
  children,
}: {
  title: string;
  link: { label: string; to: string };
  children: ReactNode;
}) {
  return (
    <section aria-label={title} className="flex min-w-0 flex-col gap-3">
      <div className="flex items-baseline justify-between gap-4">
        <DisplayTitle size="card">{title}</DisplayTitle>
        <Link
          to={link.to}
          className="shrink-0 touch:inline-flex touch:min-h-[40px] touch:items-center text-sm font-semibold text-[var(--area-ink)] hover:underline dark:text-[var(--area-tint)]"
        >
          {link.label}
        </Link>
      </div>
      {children}
    </section>
  );
}
