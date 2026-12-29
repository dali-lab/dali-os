import { useState } from "react";
import { Link } from "react-router";
import { ChevronDown, Code2, Figma, FileText, Github, Globe, Link2, Pencil, Plus, Slack, type LucideIcon } from "lucide-react";
import { SectionHeading } from "~/components/SectionHeading";
import { Button } from "~/components/ui/Button";
import { Card } from "~/components/ui/Card";
import { IconButton } from "~/components/ui/IconButton";
import { cn } from "~/lib/cn";
import type { LoaderData } from "~/projects/components/detail/types";
import { REPOS_SHOWN, buildLinkChips, type LinkChip, type LinkChipKind } from "~/projects/lib/overview";
import { LinkDialog } from "./LinkDialog";
import { ROW, ROW_HOVER, SECTION } from "./section";

const ICONS: Record<LinkChipKind, LucideIcon> = { deployment: Globe, slack: Slack, repo: Github, figma: Figma, added: Link2 };
const ICON = "size-icon shrink-0 text-muted-foreground";

function Meta({ children, className }: { children: string; className?: string }) {
  return <span className={cn("ml-auto max-w-[50%] shrink-0 truncate pl-2 text-xs text-muted-foreground", className)}>{children}</span>;
}

type OnEdit = ((link: LinkChip) => void) | null;

function LinkRow({ link, note, onEdit }: { link: LinkChip; note?: string; onEdit: OnEdit }) {
  const Icon = ICONS[link.kind];
  const canName = onEdit !== null && link.kind !== "slack";
  const inside = (
    <>
      <Icon className={ICON} aria-hidden />
      <span className="min-w-0 truncate font-medium">{link.label}</span>
      <Meta
        className={cn(
          canName && "group-focus-within/link:opacity-0 group-hover/link:opacity-0 touch:opacity-100",
          onEdit && "touch:mr-7",
        )}
      >
        {link.meta}
      </Meta>
    </>
  );
  return (
    <li>
      <div className="group/link relative">
        {link.href ? (
          <a href={link.href} target="_blank" rel="noreferrer" className={cn(ROW, ROW_HOVER)}>
            {inside}
          </a>
        ) : (
          <span className={ROW}>{inside}</span>
        )}
        {canName && (
          <IconButton
            label={`Edit ${link.label}`}
            icon={Pencil}
            onClick={() => onEdit(link)}
            className="absolute right-2 top-1/2 -translate-y-1/2 opacity-0 group-focus-within/link:opacity-100 group-hover/link:opacity-100 touch:opacity-100"
          />
        )}
      </div>
      {note && <p className="pb-1.5 pl-[42px] pr-4 text-xs text-muted-foreground">{note}</p>}
    </li>
  );
}

function Repos({ repos, onEdit }: { repos: LinkChip[]; onEdit: OnEdit }) {
  const [open, setOpen] = useState(false);
  if (repos.length <= REPOS_SHOWN) return repos.map((r) => <LinkRow key={r.key} link={r} onEdit={onEdit} />);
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
      {open && repos.map((r) => <LinkRow key={r.key} link={r} onEdit={onEdit} />)}
    </>
  );
}

export function Links({
  project,
  documents,
  canEdit,
  className,
}: {
  project: LoaderData["project"];
  documents: LoaderData["keyDocuments"];
  canEdit: boolean;
  className?: string;
}) {
  const links = buildLinkChips(project);
  const [open, setOpen] = useState<LinkChip | "new" | null>(null);
  const onEdit = canEdit ? setOpen : null;
  return (
    <section className={cn(SECTION, className)}>
      <SectionHeading
        title="Links"
        actions={
          canEdit && (
            <Button variant="secondary" size="sm" onClick={() => setOpen("new")}>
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
                  onEdit={onEdit}
                  note={l.kind === "deployment" && project.deploymentUrlPartnerVisible ? "Partners can open this link" : undefined}
                />
              ))}
            <Repos repos={links.filter((l) => l.kind === "repo")} onEdit={onEdit} />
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
      {open && <LinkDialog link={open === "new" ? null : open} onClose={() => setOpen(null)} />}
    </section>
  );
}
