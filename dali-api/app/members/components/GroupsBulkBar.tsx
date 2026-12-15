import { useState } from "react";
import { Z } from "~/components/ui/z";
import { CalendarPlus, Copy, Download, Mail, X } from "lucide-react";
import { Button } from "~/components/ui/Button";
import { IconButton } from "~/components/ui/IconButton";
import { useOsChrome } from "~/components/os-chrome";
import { cn } from "~/lib/cn";
import type { MemberCardData } from "~/members/components/GroupRoster";
import { BulkModal } from "~/members/components/MembersBulkModals";
import { useMemberListActions } from "~/members/components/useMemberListActions";

const RAISED =
  "bg-card shadow-[0_1px_0_rgba(255,255,255,0.7)_inset,0_1px_3px_var(--color-os-shadow)] hover:-translate-y-px hover:shadow-[0_1px_0_rgba(255,255,255,0.7)_inset,0_3px_8px_var(--color-os-shadow)] active:translate-y-0";

export function GroupsBulkBar({
  groupCount,
  memberIds,
  membersById,
  onClear,
}: {
  groupCount: number;
  memberIds: string[];
  membersById: Map<string, MemberCardData>;
  onClear: () => void;
}) {
  const { card } = useOsChrome();
  const [emailing, setEmailing] = useState(false);
  const people = memberIds.flatMap((id) => membersById.get(id) ?? []);
  const { copyEmails, exportCsv, schedule } = useMemberListActions(people, memberIds, "groups");
  if (groupCount === 0) return null;
  const empty = memberIds.length === 0;
  return (
    <>
      <div
        className={cn(
          card,
          Z.sticky,
          "sticky bottom-4 mx-auto flex max-w-full flex-wrap items-center gap-1.5 border border-os-container bg-background px-3 py-2.5 md:gap-2",
          "shadow-[0_1px_0_rgba(255,255,255,0.6)_inset,0_2px_4px_var(--color-os-shadow),0_20px_48px_-8px_var(--color-os-shadow)]",
        )}
        data-testid="groups-bulk-bar"
      >
        <span className="whitespace-nowrap rounded-full bg-os-container px-2.5 py-1 text-xs font-medium text-foreground shadow-[inset_0_1px_2px_var(--color-os-shadow)]">
          {groupCount} {groupCount === 1 ? "group" : "groups"} · {memberIds.length} {memberIds.length === 1 ? "person" : "people"}
        </span>
        <Button variant="secondary" size="sm" className={RAISED} disabled={empty} onClick={() => setEmailing(true)}>
          <Mail className="h-3.5 w-3.5" aria-hidden /> <span className="max-md:sr-only">Email</span>
        </Button>
        <Button variant="secondary" size="sm" className={RAISED} disabled={empty} onClick={schedule}>
          <CalendarPlus className="h-3.5 w-3.5" aria-hidden /> <span className="max-md:sr-only">Schedule</span>
        </Button>
        <Button variant="secondary" size="sm" className={RAISED} disabled={empty} onClick={() => void copyEmails()}>
          <Copy className="h-3.5 w-3.5" aria-hidden /> <span className="max-md:sr-only">Copy emails</span>
        </Button>
        <Button variant="secondary" size="sm" className={RAISED} disabled={empty} onClick={exportCsv}>
          <Download className="h-3.5 w-3.5" aria-hidden /> <span className="max-md:sr-only">Export CSV</span>
        </Button>
        <IconButton label="Clear selection" icon={X} tooltipSide="top" onClick={onClear} />
      </div>
      {emailing && (
        <BulkModal
          kind="message"
          memberIds={memberIds}
          groups={[]}
          domains={[]}
          onClose={() => setEmailing(false)}
          onDone={() => setEmailing(false)}
        />
      )}
    </>
  );
}
