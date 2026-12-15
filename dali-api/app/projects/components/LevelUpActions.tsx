import { useRevalidator } from "react-router";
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
  onLevelUp: (row: LevelUpTarget) => void | Promise<void>;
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
  const { confirm } = useDialog();
  const revalidator = useRevalidator();

  async function levelUp(target: LevelUpTarget) {
    const ok = await confirm({
      title: `Level up ${target.name} to ${target.targetLevel}?`,
      description: `${target.name} moves to ${target.targetLevel} in ${target.domainName}.`,
      confirmLabel: "Level up",
      onConfirm: async () => {
        const body = new FormData();
        body.set("intent", "level-up-member");
        body.set("userId", target.userId);
        body.set("domainId", target.domainId);
        body.set("targetLevel", target.targetLevel);
        try {
          const res = await fetch(`${window.location.pathname}${window.location.search}`, { method: "POST", body, credentials: "include" });
          const json = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
          if (!res.ok || !json.ok) return json.error ?? "Something went wrong.";
        } catch {
          return "Something went wrong. Try again.";
        }
      },
    });
    if (ok) revalidator.revalidate();
  }

  const tableProps = canManage
    ? {
        drawerFooter: (r: LevelUpRow) => <LevelUpAction row={r} onLevelUp={levelUp} canDismiss={canDismiss} />,
        trailing: [
          {
            key: "actions",
            label: "Actions",
            cell: (r: LevelUpRow) => <LevelUpAction row={r} onLevelUp={levelUp} canDismiss={canDismiss} />,
          },
        ],
      }
    : undefined;
  return { tableProps };
}
