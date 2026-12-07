import { Select, type SelectOption } from "~/components/ui/floating";
import { useSelectTriggerClass } from "~/components/ui/floating/os-styles";
import { MAIL_FOLDERS, type MailFolderKey } from "~/email/lib/folders";

export type MobileFolderKey = MailFolderKey | "drafts";

const ALL_INBOXES = "__all__";

export function folderOptions(draftCount: number): SelectOption<MobileFolderKey>[] {
  return MAIL_FOLDERS.flatMap((f) => {
    const option: SelectOption<MobileFolderKey> = { value: f.key, label: f.label };
    if (f.key !== "sent") return [option];
    return [option, { value: "drafts" as const, label: draftCount > 0 ? `Drafts (${draftCount})` : "Drafts" }];
  });
}

export function MobileMailboxPicker({
  inboxes,
  inbox,
  folder,
  draftCount,
  onInbox,
  onFolder,
}: {
  inboxes: { id: string; label: string }[];
  inbox: string | null;
  folder: MobileFolderKey;
  draftCount: number;
  onInbox: (inboxId: string | null) => void;
  onFolder: (folder: MobileFolderKey) => void;
}) {
  const triggerClass = `${useSelectTriggerClass()} w-full`;
  const inboxOptions: SelectOption[] = [
    { value: ALL_INBOXES, label: "All inboxes" },
    ...inboxes.map((a) => ({ value: a.id, label: a.label })),
  ];
  return (
    <div className="grid grid-cols-2 gap-2 md:hidden" data-testid="mobile-mailbox-picker">
      <Select
        ariaLabel="Mailbox"
        value={inbox ?? ALL_INBOXES}
        options={inboxOptions}
        onChange={(v) => onInbox(v === ALL_INBOXES ? null : v)}
        buttonClassName={triggerClass}
      />
      <Select<MobileFolderKey>
        ariaLabel="Folder"
        value={folder}
        options={folderOptions(draftCount)}
        onChange={onFolder}
        buttonClassName={triggerClass}
      />
    </div>
  );
}
