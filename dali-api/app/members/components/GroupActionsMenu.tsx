import { useState } from "react";
import { CalendarPlus, Copy, Download, Mail, MoreHorizontal } from "lucide-react";
import { Menu, MenuItem, Tooltip } from "~/components/ui/floating";
import type { MemberCardData } from "~/members/components/GroupRoster";
import { BulkModal } from "~/members/components/MembersBulkModals";
import { useMemberListActions } from "~/members/components/useMemberListActions";

export function GroupActionsMenu({
  groupName,
  memberIds,
  people,
}: {
  groupName: string;
  memberIds: string[];
  people: MemberCardData[];
}) {
  const [emailing, setEmailing] = useState(false);
  const disabled = memberIds.length === 0;
  const { copyEmails, exportCsv, schedule } = useMemberListActions(people, memberIds, groupName);

  return (
    <>
      <Menu
        align="right"
        ariaLabel={`Actions for ${groupName}`}
        trigger={
          <Tooltip content="Group actions">
            <button
              type="button"
              aria-label={`Actions for ${groupName}`}
              className="p-1 text-muted-foreground hover:text-foreground"
            >
              <MoreHorizontal className="size-icon" aria-hidden />
            </button>
          </Tooltip>
        }
      >
        <MenuItem disabled={disabled} onSelect={() => setEmailing(true)}>
          <Mail className="size-icon" aria-hidden /> Email group
        </MenuItem>
        <MenuItem disabled={disabled} onSelect={schedule}>
          <CalendarPlus className="size-icon" aria-hidden /> Schedule meeting
        </MenuItem>
        <MenuItem disabled={disabled} onSelect={() => void copyEmails()}>
          <Copy className="size-icon" aria-hidden /> Copy emails
        </MenuItem>
        <MenuItem disabled={disabled} onSelect={exportCsv}>
          <Download className="size-icon" aria-hidden /> Export CSV
        </MenuItem>
      </Menu>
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
