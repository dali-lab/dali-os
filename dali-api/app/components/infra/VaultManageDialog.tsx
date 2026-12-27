import { ROW_CLASS, ROWS_CLASS, ROWS_HEAD_CLASS } from "~/components/ui/Table";
import type { StatusMeaning } from "~/lib/status-meaning";
import { modalCardClass } from "~/components/os-chrome";
import { useState } from "react";
import { ExternalLink } from "lucide-react";
import { Modal, ModalHeader } from "~/components/Modal";
import { Button } from "~/components/ui/Button";
import { useDialog } from "~/components/ui/dialog";
import { MultiSelect } from "~/components/ui/floating";
import { Pill } from "~/components/ui/Pill";
import type { VaultManageData, VaultManageMember } from "~/lib/infra/infra-page-types";
import { useInfraAction } from "./useInfraAction";

const TITLE_ID = "vault-manage-title";

export const MEMBER_STATUS: Record<VaultManageMember["status"], { label: string; tone: StatusMeaning }> = {
  2: { label: "Confirmed", tone: "done" },
  1: { label: "Not confirmed", tone: "waiting" },
  0: { label: "Invited", tone: "queued" },
  [-1]: { label: "Revoked", tone: "unset" },
};

const link = "inline-flex items-center gap-1 text-os-accent-ink hover:underline";

export function VaultManageDialog({
  open,
  onClose,
  projectId,
  projectName,
  data,
}: {
  open: boolean;
  onClose: () => void;
  projectId: string;
  projectName: string;
  data: VaultManageData;
}) {
  const dialog = useDialog();
  const { run, busy } = useInfraAction();
  const [editing, setEditing] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);

  const member = (m: VaultManageMember, action: "revoke" | "restore" | "reinvite", success: string) =>
    run({ intent: "vault.member", projectId, memberId: m.id, action }, success);

  async function revoke(m: VaultManageMember) {
    const ok = await dialog.confirm({
      title: `Revoke ${m.name}?`,
      description: "Revoking covers every group in the Vaultwarden org until they are restored.",
      confirmLabel: "Revoke",
      tone: "destructive",
    });
    if (ok) await member(m, "revoke", `Revoked ${m.name}`);
  }

  async function remove(m: VaultManageMember) {
    const ok = await dialog.confirm({
      title: `Remove ${m.name}?`,
      description: "They leave this project's group. Their other groups stay as they are.",
      confirmLabel: "Remove",
      tone: "destructive",
    });
    if (ok) await run({ intent: "vault.remove", projectId, emails: [m.email] }, `Removed ${m.name} from the group`);
  }

  const addMissing = () =>
    run({ intent: "vault.sync", projectId }, (r) => {
      const added = Number(r.added ?? 0);
      return added === 1 ? "Added 1 person to the group" : `Added ${added} people to the group`;
    });

  async function saveCollections() {
    if (await run({ intent: "vault.collections", projectId, collectionIds: picked }, "Updated the group's collections")) setEditing(false);
  }

  const inVault = (path: string) => (data.orgUrl ? `${data.orgUrl}${path}` : null);

  return (
    <Modal open={open} onClose={onClose} labelledBy={TITLE_ID} containerClassName={modalCardClass("wide")}>
      <ModalHeader
        titleId={TITLE_ID}
        title={projectName}
        subtitle={
          <span>
            Vaultwarden group · {data.members.length} {data.members.length === 1 ? "member" : "members"}
            {inVault("/groups") && (
              <>
                {" · "}
                <a href={inVault("/groups")!} target="_blank" rel="noreferrer" className={link}>
                  Open in Vaultwarden <ExternalLink className="size-icon-sm" aria-hidden />
                </a>
              </>
            )}
          </span>
        }
        onClose={onClose}
      />

      <div className={ROWS_CLASS}>
        <div className={`${ROWS_HEAD_CLASS} grid grid-cols-[1fr_8rem_4rem_11rem] items-center gap-3`}>
          <span>Member</span>
          <span>Status</span>
          <span>2FA</span>
          <span />
        </div>
        {data.members.length === 0 && <p className={`${ROW_CLASS} text-muted-foreground`}>No one is in this group yet.</p>}
        {data.members.map((m) => {
          const status = MEMBER_STATUS[m.status];
          return (
            <div key={m.id} className={`${ROW_CLASS} grid grid-cols-[1fr_8rem_4rem_11rem] items-center gap-3`}>
              <div className="min-w-0">
                <p className={m.status === -1 ? "truncate text-muted-foreground" : "truncate font-medium text-foreground"}>{m.name}</p>
                <p className={m.staffed ? "truncate text-xs text-muted-foreground" : "truncate text-xs text-os-amber"}>
                  {m.staffed
                    ? [m.email, m.role].filter(Boolean).join(" · ")
                    : `Not staffed this term${m.lastTerm ? ` · last staffed in ${m.lastTerm}` : ""}`}
                </p>
              </div>
              <span>
                <Pill dot={status.tone}>
                  {status.label}
                </Pill>
              </span>
              <span className={m.twoFactorEnabled ? "text-muted-foreground" : "text-os-amber"}>{m.twoFactorEnabled ? "On" : "Off"}</span>
              <div className="flex justify-end gap-3">
                {m.manager ? (
                  <span className="text-xs text-muted-foreground">Managed in Vaultwarden</span>
                ) : (
                  <>
                    {m.status === 0 && (
                      <button type="button" disabled={busy} className={link} onClick={() => member(m, "reinvite", `Invited ${m.name} again`)}>
                        Re-invite
                      </button>
                    )}
                    {m.status === -1 ? (
                      <button type="button" disabled={busy} className={link} onClick={() => member(m, "restore", `Restored ${m.name}`)}>
                        Restore
                      </button>
                    ) : (
                      <button type="button" disabled={busy} className={link} onClick={() => revoke(m)}>
                        Revoke
                      </button>
                    )}
                    <button type="button" disabled={busy} className="text-destructive hover:underline" onClick={() => remove(m)}>
                      Remove
                    </button>
                  </>
                )}
              </div>
            </div>
          );
        })}
        {data.missing.map((p) => (
          <div key={p.email} className="grid grid-cols-[1fr_auto] items-center gap-3 py-2.5">
            <div className="min-w-0">
              <p className="truncate font-medium text-foreground">{p.name}</p>
              <p className="truncate text-xs text-os-amber">Staffed, not in the group yet</p>
            </div>
            <button type="button" disabled={busy} className={link} onClick={addMissing}>
              Add to group
            </button>
          </div>
        ))}
      </div>

      <section className="mt-5 flex flex-col gap-2" aria-label="Collections">
        <div className="flex items-center justify-between">
          <h3 className="text-xs text-muted-foreground">Collections the group can open</h3>
          {!editing && (
            <button
              type="button"
              className={link}
              onClick={() => {
                setPicked(data.collections.map((c) => c.id));
                setEditing(true);
              }}
            >
              Edit
            </button>
          )}
        </div>
        {editing ? (
          <div className="flex flex-col gap-3">
            <MultiSelect
              ariaLabel="Collections"
              values={picked}
              onChange={setPicked}
              options={data.allCollections.map((c) => ({ value: c.id, label: c.label }))}
              emptyLabel="No collections in the Vaultwarden org"
              searchable
            />
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setEditing(false)} disabled={busy}>
                Cancel
              </Button>
              <Button onClick={saveCollections} disabled={busy}>
                Save
              </Button>
            </div>
          </div>
        ) : data.collections.length === 0 ? (
          <p className="text-sm text-muted-foreground">No collections yet.</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {data.collections.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center gap-x-2 rounded-os-item bg-popover px-3 py-2 text-sm border border-border">
                <span className="font-medium text-foreground">{c.label}</span>
                <span className="text-xs text-muted-foreground">
                  {c.items} {c.items === 1 ? "item" : "items"}
                  {c.opens != null && ` · ${c.opens} ${c.opens === 1 ? "open" : "opens"} in 30 days`}
                  {inVault(`/vault?collectionId=${encodeURIComponent(c.id)}`) && " · "}
                </span>
                {inVault(`/vault?collectionId=${encodeURIComponent(c.id)}`) && (
                  <a href={inVault(`/vault?collectionId=${encodeURIComponent(c.id)}`)!} target="_blank" rel="noreferrer" className={`${link} text-xs`}>
                    Open in Vaultwarden <ExternalLink className="size-icon-sm" aria-hidden />
                  </a>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      <div className="mt-6 flex justify-end">
        <Button onClick={onClose}>Done</Button>
      </div>
    </Modal>
  );
}
