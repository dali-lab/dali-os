import { useEffect, useState } from "react";
import { useFetcher, useRevalidator } from "react-router";
import { Modal, ModalHeader } from "~/components/Modal";
import { buttonClasses } from "~/components/ui/Button";
import { useDialog } from "~/components/ui/dialog";
import { useToast } from "~/components/ui/toast";
import type { Level } from "~/lib/level";
import type { TargetPromotion } from "~/projects/lib/level-up-targets.server";
import { postTermFormAction } from "~/projects/lib/term-forms-client";
import { toast as copy } from "~/projects/lib/term-forms-copy";

export type LevelUpTarget = {
  userId: string;
  name: string;
  domainId: string;
  domainName: string;
  targetLevel: Level;
};

export type LevelUpRow = {
  submissionId: string;
  userId: string;
  name: string;
  targetPromotion: TargetPromotion;
  dismissed?: boolean;
};

export function LevelUpAction({
  row,
  onLevelUp,
  canDismiss = false,
}: {
  row: LevelUpRow;
  onLevelUp: (row: LevelUpTarget) => void;
  canDismiss?: boolean;
}) {
  const { confirm } = useDialog();
  const toast = useToast();
  const revalidator = useRevalidator();
  const tp = row.targetPromotion;

  if (!tp) {
    return (
      <span
        className="text-xs text-muted-foreground"
        title="Map target-domain and target-level columns to enable this button"
      >
        {canDismiss ? "Map columns" : "—"}
      </span>
    );
  }
  if (tp.alreadyPromoted) {
    return (
      <span
        className="inline-flex items-center gap-1 px-2 py-1 rounded text-xs font-medium bg-os-green/10 text-os-green border border-os-green/30"
        title={`Already at ${tp.targetLevel} in ${tp.domainName}`}
      >
        Promoted ✓
      </span>
    );
  }
  if (row.dismissed) {
    return <span className="px-2 py-1 text-xs font-medium text-muted-foreground">Dismissed</span>;
  }

  async function dismiss() {
    const ok = await confirm({
      title: `Dismiss ${row.name}'s request?`,
      description: `${tp!.domainName}, to level ${tp!.targetLevel}. It leaves Needs Core and stays in the list as Dismissed. ${row.name} isn't notified.`,
      confirmLabel: "Dismiss",
      onConfirm: async () => {
        const res = await postTermFormAction({ intent: "dismiss", submissionId: row.submissionId });
        if (!res.ok) return res.error;
      },
    });
    if (!ok) return;
    toast.success(copy.dismissed(row.name));
    revalidator.revalidate();
  }

  return (
    <span className="inline-flex items-center gap-1.5">
      <button
        type="button"
        onClick={() =>
          onLevelUp({
            userId: row.userId,
            name: row.name,
            domainId: tp.domainId,
            domainName: tp.domainName,
            targetLevel: tp.targetLevel,
          })
        }
        className={buttonClasses("primary", "xs")}
      >
        Level Up → {tp.targetLevel}
      </button>
      {canDismiss && (
        <button type="button" onClick={() => void dismiss()} className={buttonClasses("secondary", "xs")}>
          Dismiss
        </button>
      )}
    </span>
  );
}

export function useLevelUpTable(canManage: boolean, canDismiss: boolean) {
  const [confirmRow, setConfirmRow] = useState<LevelUpTarget | null>(null);
  const tableProps = canManage
    ? {
        drawerFooter: (r: LevelUpRow) => <LevelUpAction row={r} onLevelUp={setConfirmRow} canDismiss={canDismiss} />,
        trailing: [
          {
            key: "actions",
            label: "Actions",
            cell: (r: LevelUpRow) => <LevelUpAction row={r} onLevelUp={setConfirmRow} canDismiss={canDismiss} />,
          },
        ],
      }
    : undefined;
  const dialog = confirmRow ? <LevelUpConfirmDialog row={confirmRow} onClose={() => setConfirmRow(null)} /> : null;
  return { tableProps, dialog };
}

function LevelUpConfirmDialog({ row, onClose }: { row: LevelUpTarget; onClose: () => void }) {
  const fetcher = useFetcher();
  const pending = fetcher.state !== "idle";

  useEffect(() => {
    if (fetcher.data && (fetcher.data as { ok?: boolean }).ok) onClose();
  }, [fetcher.data, onClose]);

  return (
    <Modal
      open
      onClose={onClose}
      labelledBy="level-up-confirm-title"
      disableEscape={pending}
      containerClassName="bg-card border border-border rounded-lg shadow-lg w-full max-w-sm p-6 flex flex-col gap-4 my-auto"
    >
      <>
        <ModalHeader titleId="level-up-confirm-title" title="Confirm Level Up" onClose={onClose} className="mb-0" />
        <p className="text-sm text-foreground">
          Promote <span className="font-semibold">{row.name}</span> to{" "}
          <span className="font-semibold">{row.targetLevel}</span> in{" "}
          <span className="font-semibold">{row.domainName}</span>?
        </p>
        {fetcher.data && !(fetcher.data as { ok?: boolean }).ok && (
          <p className="text-sm text-os-red">{(fetcher.data as { error?: string }).error ?? "Something went wrong."}</p>
        )}
        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            disabled={pending}
            className="px-3 py-1.5 text-sm font-medium rounded-md border border-border text-foreground hover:bg-muted disabled:opacity-50"
          >
            Cancel
          </button>
          <fetcher.Form method="post">
            <input type="hidden" name="intent" value="level-up-member" />
            <input type="hidden" name="userId" value={row.userId} />
            <input type="hidden" name="domainId" value={row.domainId} />
            <input type="hidden" name="targetLevel" value={row.targetLevel} />
            <button type="submit" disabled={pending} className={buttonClasses("primary", "sm")}>
              {pending ? "Promoting…" : "Confirm"}
            </button>
          </fetcher.Form>
        </div>
      </>
    </Modal>
  );
}
