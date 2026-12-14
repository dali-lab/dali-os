import { useState } from "react";
import { ExternalLink } from "lucide-react";
import { Link } from "react-router";
import { Button, buttonClasses } from "~/components/ui/Button";
import { EmptyState } from "~/components/ui/empty-state/EmptyState";
import { Pill, type PillTone } from "~/components/ui/Pill";
import { vaultAddOutcome } from "~/lib/infra/console-messages";
import type { NeedsAction, NeedsItem, NeedsTag, OrgLink } from "~/lib/infra/console-model";
import {
  AssignDialog,
  CleanupAppsDialog,
  CleanupBranchesDialog,
  OrgsDialog,
  RemovalsDialog,
  VaultGroupsDialog,
} from "./ConsoleDialogs";
import { LinkFlyOrgDialog } from "./LinkFlyOrgDialog";
import { RaiseLimitDialog } from "./RaiseLimitDialog";
import { useCopyEmails } from "./useCopyEmails";
import { useInfraAction } from "./useInfraAction";

const TAG_TONE: Record<NeedsTag, PillTone> = { Access: "accent", Limit: "warning", Cleanup: "neutral", "No owner": "neutral" };

const external = (href: string, label: string) => (
  <a href={href} target="_blank" rel="noreferrer" className={buttonClasses("secondary", "sm")}>
    {label} <ExternalLink className="h-3 w-3" aria-hidden />
  </a>
);

const ADMIN_ONLY_KINDS: NeedsAction["kind"][] = ["assign-databases", "link-fly-orgs"];

function Primary({ item, isAdmin, onOpen }: { item: NeedsItem; isAdmin: boolean; onOpen: () => void }) {
  const a = item.action;
  const copyEmails = useCopyEmails();
  const { batch, busy } = useInfraAction();
  if (!a) return null;
  if (!isAdmin && ADMIN_ONLY_KINDS.includes(a.kind)) return <span className="text-sm text-os-grey">Admin only</span>;
  switch (a.kind) {
    case "fly-invite":
      return (
        <>
          {external(a.href, "Invite in Fly")}
          {a.emails.length > 0 && (
            <Button variant="ghost" size="sm" onClick={() => copyEmails(a.emails)}>
              Copy email
            </Button>
          )}
        </>
      );
    case "vault-open":
      return external(a.href, "Open in Vaultwarden");
    case "vault-add": {
      const total = a.projects.reduce((n, p) => n + p.count, 0);
      return (
        <Button
          variant="secondary"
          size="sm"
          disabled={busy}
          onClick={() =>
            batch(
              a.projects.map((p) => ({ intent: "vault.sync", projectId: p.projectId })),
              (results) =>
                vaultAddOutcome(
                  results,
                  a.projects.map((p) => p.name),
                ),
            )
          }
        >
          Add {total}
        </Button>
      );
    }
    case "raise-limit":
      return (
        <Button variant="secondary" size="sm" onClick={onOpen}>
          Raise limit
        </Button>
      );
    case "assign-databases":
      return (
        <Button variant="secondary" size="sm" onClick={onOpen}>
          Review matches
        </Button>
      );
    case "vault-remove":
      return (
        <Button variant="secondary" size="sm" onClick={onOpen}>
          Review {a.people.length}
        </Button>
      );
    case "cleanup-branches":
      return (
        <Button variant="secondary" size="sm" onClick={onOpen}>
          Review {a.databases.reduce((n, d) => n + d.branches.length, 0)}
        </Button>
      );
    case "cleanup-apps":
      return (
        <Button variant="secondary" size="sm" onClick={onOpen}>
          Review {a.apps.length}
        </Button>
      );
    case "link-fly-orgs":
      return (
        <Button variant="secondary" size="sm" onClick={onOpen}>
          Review {a.orgs.length}
        </Button>
      );
    case "vault-groups":
      return (
        <Button variant="secondary" size="sm" onClick={onOpen}>
          Review {a.groups.length}
        </Button>
      );
  }
}

export function NeedsYou({
  items,
  isAdmin,
  linkProjects,
}: {
  items: NeedsItem[];
  isAdmin: boolean;
  linkProjects: { projectId: string; name: string; flyOrgSlug: string | null }[];
}) {
  const [openId, setOpenId] = useState<string | null>(null);
  const [link, setLink] = useState<OrgLink | null>(null);
  const active = items.find((i) => i.id === openId) ?? null;
  const action = active?.action ?? null;
  const close = () => setOpenId(null);
  const of = <K extends NeedsAction["kind"]>(kind: K) => (action?.kind === kind ? (action as Extract<NeedsAction, { kind: K }>) : null);

  const removals = of("vault-remove");
  const branches = of("cleanup-branches");
  const apps = of("cleanup-apps");
  const assign = of("assign-databases");
  const orgs = of("link-fly-orgs");
  const groups = of("vault-groups");
  const raise = of("raise-limit");

  return (
    <section aria-label="Needs you" className="flex flex-col gap-3">
      <h2 className="px-1 text-xs font-semibold uppercase tracking-widest text-os-grey">Needs you</h2>
      <div className="rounded-os-card bg-os-card">
        {items.length === 0 ? (
          <EmptyState>Nothing needs attention right now.</EmptyState>
        ) : (
          <ul>
            {items.map((item) => (
              <li
                key={item.id}
                className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1.5 border-t border-os-container/70 px-4 py-3 first:border-t-0 sm:grid-cols-[6.5rem_1fr_auto] sm:gap-4 sm:px-5"
              >
                <span className="col-span-2 sm:col-span-1">
                  <Pill tone={TAG_TONE[item.tag]} size="sm">
                    {item.tag}
                  </Pill>
                </span>
                <span className="min-w-0">
                  <span className="block text-[15px] font-medium text-foreground">{item.title}</span>
                  <span className="block text-sm text-os-grey">{item.subtitle}</span>
                </span>
                <span className="flex items-center gap-2">
                  <Primary item={item} isAdmin={isAdmin} onOpen={() => setOpenId(item.id)} />
                  {item.projectId && (
                    <Link
                      to={`/projects/${item.projectId}/infrastructure`}
                      className="px-2 text-sm text-os-grey hover:text-foreground"
                      aria-label={`Open ${item.title}`}
                    >
                      Open
                    </Link>
                  )}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>

      {removals && <RemovalsDialog open onClose={close} people={removals.people} />}
      {branches && <CleanupBranchesDialog open onClose={close} action={branches} isAdmin={isAdmin} />}
      {apps && <CleanupAppsDialog open onClose={close} apps={apps.apps} isAdmin={isAdmin} />}
      {assign && <AssignDialog open onClose={close} matches={assign.matches} unlinked={assign.unlinked} />}
      {groups && <VaultGroupsDialog open onClose={close} groups={groups.groups} />}
      {orgs && (
        <OrgsDialog
          open
          onClose={close}
          orgs={orgs.orgs}
          onLink={(o) => {
            close();
            setLink(o);
          }}
        />
      )}
      {raise && <RaiseLimitDialog open onClose={close} projectId={raise.projectId} database={raise.database} />}
      <LinkFlyOrgDialog
        open={link !== null}
        onClose={() => setLink(null)}
        projects={linkProjects}
        initialOrg={link?.orgSlug ?? ""}
        initialProjectId={link?.projectId ?? ""}
      />
    </section>
  );
}
