import { useEffect, useMemo, useState, type ReactNode } from "react";
import { ExternalLink } from "lucide-react";
import { Modal, ModalFooter, ModalHeader } from "~/components/Modal";
import { Button } from "~/components/ui/Button";
import { Checkbox } from "~/components/ui/Checkbox";
import { FormField } from "~/components/ui/FormField";
import { useDialog } from "~/components/ui/dialog";
import { bulkDeleteOutcome } from "~/lib/infra/console-messages";
import type { AppCandidate, DbMatch, NeedsAction, OrgLink, StalePerson } from "~/lib/infra/console-model";
import { appRemovable } from "~/lib/infra/console-model";
import { useInfraAction } from "./useInfraAction";

const WIDE = "os-modal-card w-full my-auto max-h-[85vh] overflow-y-auto max-w-2xl";
const ROW = "flex items-center justify-between gap-3 border-t border-os-container py-3 first:border-t-0";
const CHUNK = 5;

function Shell({
  open,
  onClose,
  id,
  title,
  subtitle,
  disableEscape,
  children,
}: {
  open: boolean;
  onClose: () => void;
  id: string;
  title: string;
  subtitle?: string;
  disableEscape?: boolean;
  children: ReactNode;
}) {
  return (
    <Modal open={open} onClose={onClose} labelledBy={id} containerClassName={WIDE} disableEscape={disableEscape}>
      <ModalHeader titleId={id} title={title} subtitle={subtitle} onClose={onClose} />
      {children}
    </Modal>
  );
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export function RemovalsDialog({ open, onClose, people }: { open: boolean; onClose: () => void; people: StalePerson[] }) {
  const dialog = useDialog();
  const { run, busy } = useInfraAction();

  async function remove(p: StalePerson) {
    const ok = await dialog.confirm({
      title: `Remove ${p.name} from the ${p.projectName} group?`,
      description: "They lose access to the passwords this group shares. Their other groups stay as they are, and they can be added back.",
      confirmLabel: "Remove",
      tone: "destructive",
    });
    if (!ok) return;
    await run({ intent: "vault.remove", projectId: p.projectId, emails: [p.email] }, `Removed ${p.name} from the ${p.projectName} group`);
  }

  return (
    <Shell open={open} onClose={onClose} id="infra-removals-title" title="No longer staffed" subtitle="Nobody is removed automatically. Each person leaves the group only when removed here.">
      {people.length === 0 ? (
        <p className="text-sm text-os-grey">Nobody is left to review.</p>
      ) : (
        <ul>
          {people.map((p) => (
            <li key={`${p.projectId}:${p.email}`} className={ROW}>
              <span className="min-w-0">
                <span className="block font-medium text-foreground">{p.name}</span>
                <span className="block truncate text-sm text-os-grey">
                  {p.email} · {p.projectName}
                  {p.lastTerm ? ` · last staffed in ${p.lastTerm}` : ""}
                </span>
              </span>
              <Button variant="secondary" size="sm" disabled={busy} onClick={() => remove(p)}>
                Remove
              </Button>
            </li>
          ))}
        </ul>
      )}
    </Shell>
  );
}

type Entry = { key: string; group: string; name: string; detail: string; locked?: ReactNode; item: Record<string, unknown> };

function BulkDeleteDialog({
  open,
  onClose,
  id,
  title,
  subtitle,
  entries,
  noun,
  scope,
  isAdmin,
  requests,
}: {
  open: boolean;
  onClose: () => void;
  id: string;
  title: string;
  subtitle: string;
  entries: Entry[];
  noun: { one: string; many: string };
  scope: string | null;
  isAdmin: boolean;
  requests: (chosen: Entry[]) => { names: string[]; body: Record<string, unknown> }[];
}) {
  const { batch, busy } = useInfraAction();
  const removable = useMemo(() => entries.filter((e) => !e.locked), [entries]);
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const [typed, setTyped] = useState("");
  const [progress, setProgress] = useState<{ done: number; of: number } | null>(null);

  useEffect(() => {
    if (!open) return;
    setChosen(new Set(removable.map((e) => e.key)));
    setTyped("");
    setProgress(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const picked = removable.filter((e) => chosen.has(e.key));
  const confirmed = typed.trim() === String(picked.length) && picked.length > 0;
  const groups = [...new Set(entries.map((e) => e.group))];

  async function remove() {
    const sent = requests(picked);
    setProgress({ done: 0, of: picked.length });
    const results = await batch(
      sent.map((s) => s.body),
      (all) => bulkDeleteOutcome(noun, scope, sent.map((s, i) => ({ names: s.names, result: all[i] }))),
      { endpoint: "/api/infra/console", onProgress: (n) => setProgress({ done: Math.min(picked.length, n * CHUNK), of: picked.length }) },
    );
    setProgress(null);
    if (results.every((r) => r.ok)) onClose();
  }

  return (
    <Shell open={open} onClose={onClose} id={id} title={title} subtitle={subtitle} disableEscape={busy}>
      {groups.map((g) => (
        <section key={g} className="mb-4">
          {groups.length > 1 && <h3 className="mb-1 text-xs font-semibold text-os-muted">{g}</h3>}
          <ul>
            {entries
              .filter((e) => e.group === g)
              .map((e) => (
                <li key={e.key} className={ROW}>
                  {e.locked ? (
                    <span className="min-w-0">
                      <span className="block font-mono text-[13px] text-foreground">{e.name}</span>
                      <span className="block text-sm text-os-grey">{e.detail}</span>
                    </span>
                  ) : (
                    <Checkbox
                      checked={chosen.has(e.key)}
                      disabled={busy || !isAdmin}
                      onChange={(ev) =>
                        setChosen((prev) => {
                          const next = new Set(prev);
                          if (ev.target.checked) next.add(e.key);
                          else next.delete(e.key);
                          return next;
                        })
                      }
                      label={<span className="font-mono text-[13px] text-foreground">{e.name}</span>}
                      description={e.detail}
                    />
                  )}
                  {e.locked}
                </li>
              ))}
          </ul>
        </section>
      ))}
      {isAdmin ? (
        <FormField
          label={`Type ${picked.length} to confirm`}
          value={typed}
          onChange={setTyped}
          inputMode="numeric"
          disabled={busy}
          hint={`This deletes ${plural(picked.length, noun.one, noun.many)} and can't be undone.`}
        />
      ) : (
        <p className="text-sm text-os-grey">Only an admin can delete these.</p>
      )}
      <ModalFooter onCancel={onClose} cancelDisabled={busy}>
        {isAdmin && (
          <Button variant="destructive" disabled={busy || !confirmed} onClick={remove}>
            {progress ? `Deleting ${progress.done} of ${progress.of}` : `Delete ${picked.length}`}
          </Button>
        )}
      </ModalFooter>
    </Shell>
  );
}

function chunked<T>(list: T[]): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += CHUNK) out.push(list.slice(i, i + CHUNK));
  return out;
}

export function CleanupBranchesDialog({
  open,
  onClose,
  action,
  isAdmin,
}: {
  open: boolean;
  onClose: () => void;
  action: Extract<NeedsAction, { kind: "cleanup-branches" }>;
  isAdmin: boolean;
}) {
  const entries: Entry[] = action.databases.flatMap((d) =>
    d.branches.map((b) => ({
      key: `${d.neonProjectId}:${b.id}`,
      group: d.name,
      name: b.name,
      detail: `Unused for ${b.idleDays} days`,
      item: { neonProjectId: d.neonProjectId, branchId: b.id },
    })),
  );
  return (
    <BulkDeleteDialog
      open={open}
      onClose={onClose}
      id="infra-cleanup-branches-title"
      title={`Unused branches in ${action.projectName}`}
      subtitle="Default, production and staging branches never appear here. Each branch is deleted on its own."
      entries={entries}
      noun={{ one: "branch", many: "branches" }}
      scope={action.projectName}
      isAdmin={isAdmin}
      requests={(chosen) =>
        chunked(chosen).map((c) => ({
          names: c.map((e) => e.name),
          body: { intent: "cleanup.branches", projectId: action.projectId, items: c.map((e) => e.item) },
        }))
      }
    />
  );
}

export function CleanupAppsDialog({
  open,
  onClose,
  apps,
  isAdmin,
  prUrls,
}: {
  open: boolean;
  onClose: () => void;
  apps: AppCandidate[];
  isAdmin: boolean;
  prUrls: Record<number, string>;
}) {
  const entries: Entry[] = apps.map((a) => ({
    key: a.app,
    group: a.projectName,
    name: a.app,
    detail: `Asleep for ${a.asleepDays} days`,
    locked: appRemovable(a) ? undefined : a.preview?.open && prUrls[a.preview.pr] ? (
      <a href={prUrls[a.preview.pr]} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-sm text-os-accent hover:underline">
        PR still open <ExternalLink className="h-3 w-3" aria-hidden />
      </a>
    ) : (
      <span className="text-sm text-os-grey">{a.preview?.open ? "PR still open" : "PR status unknown"}</span>
    ),
    item: { projectId: a.projectId, app: a.app },
  }));
  return (
    <BulkDeleteDialog
      open={open}
      onClose={onClose}
      id="infra-cleanup-apps-title"
      title="Fly apps asleep for 90+ days"
      subtitle="Preview apps are removed on their own once the pull request closes. Protected apps never appear here."
      entries={entries}
      noun={{ one: "Fly app", many: "Fly apps" }}
      scope={null}
      isAdmin={isAdmin}
      requests={(chosen) =>
        chunked(chosen).map((c) => ({
          names: c.map((e) => e.name),
          body: { intent: "cleanup.apps", items: c.map((e) => e.item) },
        }))
      }
    />
  );
}

export function AssignDialog({
  open,
  onClose,
  matches,
  unlinked,
}: {
  open: boolean;
  onClose: () => void;
  matches: DbMatch[];
  unlinked: number;
}) {
  const { run, busy } = useInfraAction();
  const left = unlinked - matches.length;
  return (
    <Shell open={open} onClose={onClose} id="infra-assign-title" title="Databases without a project" subtitle="Each match comes from the database's name. Assigning adds it to the project's databases.">
      <ul>
        {matches.map((m) => (
          <li key={m.neonProjectId} className={ROW}>
            <span className="min-w-0">
              <span className="block font-medium text-foreground">{m.databaseName}</span>
              <span className="block text-sm text-os-grey">Matches {m.projectName}</span>
            </span>
            <Button
              variant="secondary"
              size="sm"
              disabled={busy}
              onClick={() =>
                run(
                  { intent: "neon.assign", projectId: m.projectId, neonProjectId: m.neonProjectId },
                  (r) => `Assigned ${String(r.databaseName ?? m.databaseName)} to ${String(r.projectName ?? m.projectName)}`,
                  { endpoint: "/api/infra/console" },
                )
              }
            >
              Assign
            </Button>
          </li>
        ))}
      </ul>
      {left > 0 && (
        <p className="mt-3 text-sm text-os-grey">
          {plural(left, "other database")} {left === 1 ? "has" : "have"} no match. A database can be added to a project from the project's infrastructure settings.
        </p>
      )}
    </Shell>
  );
}

export function OrgsDialog({
  open,
  onClose,
  orgs,
  onLink,
}: {
  open: boolean;
  onClose: () => void;
  orgs: OrgLink[];
  onLink: (org: OrgLink) => void;
}) {
  return (
    <Shell open={open} onClose={onClose} id="infra-orgs-title" title="Fly orgs to link" subtitle="Linking checks the org token with Fly before it is saved.">
      <ul>
        {orgs.map((o) => (
          <li key={`${o.orgSlug}:${o.reason}`} className={ROW}>
            <span className="min-w-0">
              <span className="block font-mono text-[13px] text-foreground">{o.orgSlug}</span>
              <span className="block text-sm text-os-grey">
                {o.reason === "no-token"
                  ? `${o.projectName} uses this org, and DALI OS has no token for it`
                  : o.projectName
                    ? `A token is saved and no project uses it · matches ${o.projectName}`
                    : "A token is saved and no project uses it"}
              </span>
            </span>
            <Button variant="secondary" size="sm" onClick={() => onLink(o)}>
              {o.reason === "no-token" ? "Paste token" : "Link"}
            </Button>
          </li>
        ))}
      </ul>
    </Shell>
  );
}

export function VaultGroupsDialog({
  open,
  onClose,
  groups,
}: {
  open: boolean;
  onClose: () => void;
  groups: { id: string; name: string; memberCount: number }[];
}) {
  return (
    <Shell open={open} onClose={onClose} id="infra-vault-groups-title" title="Vaultwarden groups without a project" subtitle="A group is linked from the infrastructure settings of the project it belongs to.">
      <ul>
        {groups.map((g) => (
          <li key={g.id} className={ROW}>
            <span className="font-medium text-foreground">{g.name}</span>
            <span className="text-sm text-os-grey">{plural(g.memberCount, "member")}</span>
          </li>
        ))}
      </ul>
    </Shell>
  );
}
