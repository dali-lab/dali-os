import { useNavigate } from "react-router";
import { useOsChrome } from "~/components/os-chrome";
import { Select } from "~/components/ui/floating";
import { cn } from "~/lib/cn";
import { domainPath } from "~/journeys/lib/paths";

type DomainLink = { slug: string; name: string };

export function DomainNav({ domains, active }: { domains: DomainLink[]; active: string }) {
  const navigate = useNavigate();
  const { pageTitle } = useOsChrome();
  return (
    <Select
      ariaLabel="Domain"
      value={active}
      options={domains.map((d) => ({ value: d.slug, label: d.name }))}
      onChange={(slug) => navigate(domainPath(slug))}
      bare
        buttonClassName={cn(
        pageTitle,
        "-ml-2 mt-0.5 rounded-os-item px-2 py-1 transition-colors hover:bg-os-hover [&>svg]:h-5 [&>svg]:w-5",
      )}
    />
  );
}
