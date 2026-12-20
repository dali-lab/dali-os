import { useState } from "react";
import { Z } from "~/components/ui/z";
import { useNavigate } from "react-router";
import { CalendarPlus, Copy, Download, Mail, MoreHorizontal, UsersRound, X } from "lucide-react";
import { Button } from "~/components/ui/Button";
import { IconButton } from "~/components/ui/IconButton";
import { Menu, MenuItem } from "~/components/ui/floating";
import { useToast } from "~/components/ui/toast";
import { useOsChrome } from "~/components/os-chrome";
import { cn } from "~/lib/cn";
import type { MemberRow } from "~/members/components/MembersTable";
import {
  BulkModal,
  type BulkDomainOption,
  type BulkGroupOption,
  type BulkModalKind,
} from "~/members/components/MembersBulkModals";
import { emailList, membersCsv } from "~/members/lib/bulk-export";
import { BULK_SCHEDULE_MAX_INVITEES } from "~/members/lib/bulk-limits";

const RAISED =
  "bg-card shadow-[0_1px_0_rgba(255,255,255,0.7)_inset,0_1px_3px_var(--color-os-shadow)] hover:-translate-y-px hover:shadow-[0_1px_0_rgba(255,255,255,0.7)_inset,0_3px_8px_var(--color-os-shadow)] active:translate-y-0";

export function MembersBulkBar({
  selected,
  canEdit,
  canGrantRoles,
  groups,
  domains,
  onClear,
}: {
  selected: MemberRow[];
  canEdit: boolean;
  canGrantRoles: boolean;
  groups: BulkGroupOption[];
  domains: BulkDomainOption[];
  onClear: () => void;
}) {
  const { card } = useOsChrome();
  const toast = useToast();
  const navigate = useNavigate();
  const [modal, setModal] = useState<BulkModalKind | null>(null);
  if (selected.length === 0) return null;
  const ids = selected.map((r) => r.id);

  async function copyEmails() {
    const emails = emailList(selected);
    if (emails.length === 0) return toast.error("None of them have an email.");
    try {
      await navigator.clipboard.writeText(emails.join(", "));
      toast.success(`Copied ${emails.length} ${emails.length === 1 ? "email" : "emails"}.`);
    } catch {
      toast.error("Couldn't copy. Check your browser's clipboard permission.");
    }
  }

  function exportCsv() {
    const url = URL.createObjectURL(new Blob([membersCsv(selected)], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "dali-people.csv";
    a.click();
    URL.revokeObjectURL(url);
  }

  function schedule() {
    if (ids.length > BULK_SCHEDULE_MAX_INVITEES) {
      return toast.error(`You can invite up to ${BULK_SCHEDULE_MAX_INVITEES} people at a time.`);
    }
    navigate(`/calendar?compose=meeting&invite=${encodeURIComponent(ids.join(","))}`);
  }

  return (
    <>
      <div
        className={cn(
          card,
          Z.sticky,
          "sticky bottom-4 mx-auto flex max-w-full flex-wrap items-center gap-1.5 border border-os-container bg-background px-3 py-2.5 md:gap-2",
          "shadow-[0_1px_0_rgba(255,255,255,0.6)_inset,0_2px_4px_var(--color-os-shadow),0_20px_48px_-8px_var(--color-os-shadow)]",
        )}
        data-testid="members-bulk-bar"
      >
        <span className="whitespace-nowrap rounded-full bg-os-container px-2.5 py-1 text-xs font-medium text-foreground shadow-[inset_0_1px_2px_var(--color-os-shadow)]">
          {selected.length} selected
        </span>
        <Button variant="secondary" size="sm" className={RAISED} onClick={() => setModal("group")}>
          <UsersRound className="h-3.5 w-3.5" aria-hidden /> <span className="max-md:sr-only">Add to group</span>
        </Button>
        <Button variant="secondary" size="sm" className={RAISED} onClick={() => setModal("message")}>
          <Mail className="h-3.5 w-3.5" aria-hidden /> <span className="max-md:sr-only">Email</span>
        </Button>
        <Button variant="secondary" size="sm" className={RAISED} onClick={schedule}>
          <CalendarPlus className="h-3.5 w-3.5" aria-hidden /> <span className="max-md:sr-only">Schedule</span>
        </Button>
        <Button variant="secondary" size="sm" className={RAISED} onClick={() => void copyEmails()}>
          <Copy className="h-3.5 w-3.5" aria-hidden /> <span className="max-md:sr-only">Copy emails</span>
        </Button>
        <Button variant="secondary" size="sm" className={RAISED} onClick={exportCsv}>
          <Download className="h-3.5 w-3.5" aria-hidden /> <span className="max-md:sr-only">Export CSV</span>
        </Button>
        {canEdit && (
          <Menu
            align="right"
            ariaLabel="Roles and status"
            trigger={
              <Button variant="secondary" size="sm" className={RAISED} type="button">
                <MoreHorizontal className="h-3.5 w-3.5" aria-hidden /> <span>Roles</span>
              </Button>
            }
          >
            {canGrantRoles && <MenuItem onSelect={() => setModal("core-title")}>Add Core title</MenuItem>}
            {canGrantRoles && <MenuItem onSelect={() => setModal("domain-lead")}>Make domain lead</MenuItem>}
            <MenuItem onSelect={() => setModal("status")}>Change status</MenuItem>
          </Menu>
        )}
        <IconButton label="Clear selection" icon={X} tooltipSide="top" onClick={onClear} />
      </div>
      {modal && (
        <BulkModal
          kind={modal}
          memberIds={ids}
          groups={groups}
          domains={domains}
          onClose={() => setModal(null)}
          onDone={() => {
            setModal(null);
            onClear();
          }}
        />
      )}
    </>
  );
}
