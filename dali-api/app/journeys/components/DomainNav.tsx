import { useNavigate } from "react-router";
import { Select } from "~/components/ui/floating";
import { domainPath } from "~/journeys/lib/paths";

type DomainLink = { slug: string; name: string };

export function DomainNav({ domains, active }: { domains: DomainLink[]; active: string }) {
  const navigate = useNavigate();
  return (
    <Select
      ariaLabel="Domain"
      value={active}
      options={domains.map((d) => ({ value: d.slug, label: d.name }))}
      onChange={(slug) => navigate(domainPath(slug))}
    />
  );
}
