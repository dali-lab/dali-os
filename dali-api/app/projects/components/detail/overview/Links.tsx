import { useState } from "react";
import { Link } from "react-router";
import { ChevronDown, Code2, Figma, FileText, Github, Globe, Plus, Slack, type LucideIcon } from "lucide-react";
import { SectionHeading } from "~/components/SectionHeading";
import { Button } from "~/components/ui/Button";
import { Card } from "~/components/ui/Card";
import { cn } from "~/lib/cn";
import type { LoaderData } from "~/projects/components/detail/types";
import { REPOS_SHOWN, buildLinkChips, type LinkChip, type LinkChipKind } from "~/projects/lib/overview";
import { ROW, ROW_HOVER, SECTION } from "./section";

const ICONS: Record<LinkChipKind, LucideIcon> = { deployment: Globe, slack: Slack, repo: Github, figma: Figma };
const ICON = "size-icon shrink-0 text-muted-foreground";

function Meta({ children }: { children: string }) {
  return <span className="ml-auto max-w-[50%] shrink-0 truncate pl-2 text-xs text-muted-foreground">{children}</span>;
}

function LinkRow({ link, note }: { link: LinkChip; note?: string }) {
  const Icon = ICONS[link.kind];
  const inside = (
    <>
      <Icon className={ICON} aria-hidden />
      <span className="min-w-0 truncate font-medium">{link.label}</span>
      <Meta>{link.meta}</Meta>
    </>
  );
  return (
    <li>
      {link.href ? (
        <a href={link.href} target="_blank" rel="noreferrer" className={cn(ROW, ROW_HOVER)}>
          {inside}
        </a>
      ) : (
        <span className={ROW}>{inside}</span>
      )}
      {note && <p className="pb-1.5 pl-[42px] pr-4 text-xs text-muted-foreground">{note}</p>}
    </li>
  );
}

function Repos({ repos }: { repos: LinkChip[] }) {
  const [open, setOpen] = useState(false);
  if (repos.length <= REPOS_SHOWN) return repos.map((r) => <LinkRow key={r.key} link={r} />);
  return (
    <>
      <li>
        <button type="button" aria-expanded={open} onClick={() => setOpen((v) => !v)} className={cn(ROW, ROW_HOVER, "w-full text-left")}>
          <Code2 className={ICON} aria-hidden />
          <span className="font-medium">Code</span>
          <Meta>{`${repos.length} repos`}</Meta>
          <ChevronDown className={cn("size-icon-sm shrink-0 text-muted-foreground transition-transform", open && "rotate-180")} aria-hidden />
        </button>
      </li>
      {open && repos.map((r) => <LinkRow key={r.key} link={r} />)}
    </>
  );
}

export function Links({
  project,
  documents,
  canEdit,
  onAdd,
  className,
}: {
  project: LoaderData["project"];
  documents: LoaderData["keyDocuments"];
  canEdit: boolean;
  onAdd: () => void;
  className?: string;
}) {
  const links = buildLinkChips(project);
  return (
    <section className={cn(SECTION, className)}>
      <SectionHeading
        title="Links"
        actions={
          canEdit && (
            <Button variant="secondary" size="sm" onClick={onAdd}>
              <Plus className="size-icon-sm" aria-hidden />
              Add link
            </Button>
          )
        }
      />
      <Card className="divide-y divide-border overflow-hidden">
        {links.length === 0 && documents.length === 0 && <p className="p-4 text-sm text-muted-foreground">No links yet.</p>}
        {links.length > 0 && (
          <ul className="py-1.5" aria-label="Links">
            {links
              .filter((l) => l.kind !== "repo")
              .map((l) => (
                <LinkRow
                  key={l.key}
                  link={l}
                  note={l.kind === "deployment" && project.deploymentUrlPartnerVisible ? "Partners can open this link" : undefined}
                />
              ))}
            <Repos repos={links.filter((l) => l.kind === "repo")} />
          </ul>
        )}
        {documents.length > 0 && (
          <ul className="py-1.5" aria-label="Documents">
            {documents.map((d) => (
              <li key={d.id}>
                <Link to={d.href} className={cn(ROW, ROW_HOVER)}>
                  <FileText className={ICON} aria-hidden />
                  <span className="min-w-0 truncate font-medium">{d.label}</span>
                  {d.meta && <Meta>{d.meta}</Meta>}
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </section>
  );
}
