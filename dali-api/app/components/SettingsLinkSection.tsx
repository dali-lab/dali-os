import { useOsChrome } from "~/components/os-chrome";
import { SectionHeading } from "~/components/SectionHeading";
import { cn } from "~/lib/cn";

/** A settings page's door to setup that has a page of its own. */
export function SettingsLinkSection({
  title,
  description,
  link,
}: {
  title: string;
  description: string;
  link: { label: string; to: string };
}) {
  const os = useOsChrome();
  return (
    <section className={cn(os.panel, os.panelPad)}>
      <SectionHeading title={title} link={link} />
      <p className="text-sm text-muted-foreground">{description}</p>
    </section>
  );
}
