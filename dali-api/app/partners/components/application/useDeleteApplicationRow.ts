import { Trash2 } from "lucide-react";
import type { PageMenuItem } from "~/components/shell/page-menu";
import { useDialog } from "~/components/ui/dialog";
import { postPartnerApplicationIntent } from "../../lib/partner-detail-fetch";

/** The Delete row for an application's ⋯ menu. An application that became a project can't be deleted, so it has none. */
export function useDeleteApplicationRow({
  application,
  canEdit,
  onDeleted,
}: {
  application: { id: string; title: string; resultingProjectId: string | null } | null | undefined;
  canEdit: boolean;
  onDeleted: () => void;
}): PageMenuItem | false {
  const dialog = useDialog();
  if (!application || !canEdit || application.resultingProjectId) return false;
  const { id, title } = application;

  async function confirmDelete() {
    const deleted = await dialog.confirm({
      title: `Delete “${title}”?`,
      description:
        "This removes the application from the pipeline for good, along with its meetings, notes and activity. Use Reject instead if the partner applied and was turned down.",
      confirmLabel: "Delete application",
      tone: "destructive",
      onConfirm: async () => {
        const result = await postPartnerApplicationIntent(id, "delete");
        if (!result.ok) return result.error ?? "Couldn't delete this application.";
      },
    });
    if (deleted) onDeleted();
  }

  return {
    group: "end",
    key: "delete",
    label: "Delete application",
    icon: Trash2,
    destructive: true,
    safety: "asks",
    onSelect: () => void confirmDelete(),
  };
}
