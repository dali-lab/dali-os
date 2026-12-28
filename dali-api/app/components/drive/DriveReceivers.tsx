import { Skeleton, SkeletonRows } from "~/components/ui/Skeleton";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Folder, HardDrive } from "lucide-react";
import { FolderPicker, type Destination } from "~/components/drive/FolderPicker";
import { useDriveDestinations } from "~/components/drive/use-drive-destinations";
import { receiverPickerRows, spaceNoun, topLevelOf } from "~/components/drive/receiver-options";
import {
  fetchReceiverSlots,
  pathText,
  sendReceiverRequest,
  type ReceiverSlotRow,
} from "~/components/drive/receivers-api";
import { useOsChrome } from "~/components/os-chrome";
import { SectionHeading } from "~/components/SectionHeading";
import { Button } from "~/components/ui/Button";
import { useDialog } from "~/components/ui/dialog";
import { useToast } from "~/components/ui/toast";
import { cn } from "~/lib/cn";
import type { ReceiverFolderType, ReceiverProcessType } from "~/drive/lib/drive-receivers";

export function DriveReceivers({
  processType,
  processId = "",
  title = "Folders",
  description,
  only,
  within,
  className,
  rowTitle,
}: {
  processType: ReceiverProcessType;
  processId?: string;
  title?: string;
  description?: string;
  /** Show just these slots (e.g. the certificate page only owns one of Core's). */
  only?: readonly ReceiverFolderType[];
  /** Hiring: the Hiring folder in Core that its receivers must live inside. */
  within?: string | null;
  className?: string;
  /** Shows a page's one folder as a single card with this title. */
  rowTitle?: string;
}) {
  const os = useOsChrome();
  const toast = useToast();
  const dialog = useDialog();
  const [slots, setSlots] = useState<ReceiverSlotRow[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [picking, setPicking] = useState<ReceiverSlotRow | null>(null);

  const reload = useCallback(async () => {
    const next = await fetchReceiverSlots(processType, processId || null);
    setSlots(next);
    setFailed(next === null);
  }, [processType, processId]);

  useEffect(() => {
    void reload();
  }, [reload]);

  const destinations = useDriveDestinations({
    enabled: picking !== null,
    onError: () => {
      toast.error("Couldn't load folders.");
      setPicking(null);
    },
  });
  const pickerRows = useMemo(
    () => receiverPickerRows(destinations.rows, processType, processId || null, within ?? null),
    [destinations.rows, processType, processId, within],
  );
  const topLevel = useMemo(() => topLevelOf(pickerRows), [pickerRows]);

  const visible = (slots ?? []).filter((s) => !only || only.includes(s.folderType));
  const space = spaceNoun(processType);

  async function choose(slot: ReceiverSlotRow, dest: Destination) {
    if (!dest.folderId) return;
    const res = await sendReceiverRequest({
      intent: "set",
      processType,
      ...(processId ? { processId } : {}),
      folderType: slot.folderType,
      folderId: dest.folderId,
    });
    if (!res.ok) {
      toast.error(res.error);
      return;
    }
    setPicking(null);
    await reload();
  }

  async function clear(slot: ReceiverSlotRow) {
    const ok = await dialog.confirm({
      title: `Clear the ${slot.label.toLowerCase()} folder?`,
      description: `New items will file at the top level of ${space} instead. Items already filed stay where they are.`,
      confirmLabel: "Clear",
    });
    if (!ok) return;
    setBusy(true);
    const res = await sendReceiverRequest({
      intent: "clear",
      processType,
      ...(processId ? { processId } : {}),
      folderType: slot.folderType,
    });
    setBusy(false);
    if (!res.ok) toast.error(res.error);
    await reload();
  }

  const picker = picking && destinations.status === "ready" && (
    <FolderPicker
      open
      heading={`Folder for ${picking.label.toLowerCase()}`}
      drives={pickerRows.drives}
      folders={pickerRows.folders}
      disabledDest={topLevel}
      preferFolderType={picking.folderType}
      confirmLabel="Use this folder"
      pendingLabel="Folder:"
      emptyText="No folders in this space yet. Make one in the Drive first."
      onClose={() => setPicking(null)}
      onConfirm={(dest) => choose(picking, dest)}
    />
  );
  const actions = (slot: ReceiverSlotRow, change: string) => (
    <div className="ml-auto flex items-center gap-1.5">
      <Button variant="secondary" size="sm" disabled={busy} onClick={() => setPicking(slot)}>
        {change}
      </Button>
      {slot.folder && (
        <Button variant="ghost" size="sm" disabled={busy} onClick={() => void clear(slot)}>
          Clear
        </Button>
      )}
    </div>
  );
  const place = (slot: ReceiverSlotRow) => (slot.folder ? pathText(slot.folder.path) : `Not set, files go to the ${space} top level`);

  if (rowTitle) {
    const slot = visible[0];
    return (
      <div className={cn("flex flex-wrap items-center gap-3 rounded-os-card border border-border bg-card px-5 py-4", className)}>
        <HardDrive className="size-icon shrink-0 text-muted-foreground" aria-hidden />
        <div className="min-w-0 flex-1 basis-40">
          <p className="text-sm font-medium text-foreground">{rowTitle}</p>
          {slot || failed ? (
            <p className="truncate text-xs text-muted-foreground">{slot ? place(slot) : "Couldn't load the folder."}</p>
          ) : (
            <Skeleton className="mt-1 h-3 w-40" />
          )}
        </div>
        {slot && actions(slot, "Change folder")}
        {picker}
      </div>
    );
  }

  return (
    <section className={cn(os.panel, os.panelPad, className)}>
      <SectionHeading title={title} />
      {description && <p className="text-sm text-muted-foreground">{description}</p>}

      {failed ? (
        <p className="mt-3 text-xs text-destructive">Couldn&rsquo;t load the folder settings.</p>
      ) : slots === null ? (
        <SkeletonRows rows={3} lines={1} className="mt-3" />
      ) : (
        <ul className="mt-3 space-y-3">
          {visible.map((slot) => (
            <li key={slot.folderType} className="flex flex-col gap-1.5" data-testid={`receiver-row-${slot.folderType}`}>
              <span className="text-xs font-medium text-foreground">{slot.label}</span>
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
                  <Folder className="size-icon-sm shrink-0" aria-hidden />
                  <span className="truncate">{place(slot)}</span>
                </span>
                {actions(slot, "Change")}
              </div>
            </li>
          ))}
        </ul>
      )}

      {picker}
    </section>
  );
}
