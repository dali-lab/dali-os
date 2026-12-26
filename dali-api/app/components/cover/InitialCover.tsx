import { firstLetter } from "~/lib/first-letter";

/** The cover of a project or hub that has none: a soft gradient with the first letter of its name. */
export function InitialCover({ name, className = "h-full w-full" }: { name: string; className?: string }) {
  return (
    <div
      aria-hidden
      data-testid="initial-cover"
      className={`${className} flex items-center justify-center bg-gradient-to-br from-os-accent/30 via-os-accent/15 to-os-green/20`}
    >
      <span className="text-3xl font-bold text-os-accent-ink/70">{firstLetter(name) || "?"}</span>
    </div>
  );
}
