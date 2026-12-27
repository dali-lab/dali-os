import { useNavigate } from "react-router";
import { useToast } from "~/components/ui/toast";
import { emailList, membersCsv } from "~/members/lib/bulk-export";
import { BULK_SCHEDULE_MAX_INVITEES } from "~/members/lib/bulk-limits";
import type { MemberCardData } from "~/members/components/GroupRoster";

export function useMemberListActions(people: MemberCardData[], memberIds: string[], fileName: string) {
  const toast = useToast();
  const navigate = useNavigate();
  const withEmail = people.map((p) => ({ ...p, email: p.daliEmail }));
  return {
    async copyEmails() {
      const emails = emailList(withEmail);
      if (emails.length === 0) return toast.error("None of them have an email.");
      try {
        await navigator.clipboard.writeText(emails.join(", "));
        toast.success(`Copied ${emails.length} ${emails.length === 1 ? "email" : "emails"}.`);
      } catch {
        toast.error("Couldn't copy. Check your browser's clipboard permission.");
      }
    },
    exportCsv() {
      const url = URL.createObjectURL(new Blob([membersCsv(withEmail)], { type: "text/csv;charset=utf-8" }));
      const a = document.createElement("a");
      a.href = url;
      a.download = `${fileName.replace(/[^\w-]+/g, "-").toLowerCase() || "people"}.csv`;
      a.click();
      URL.revokeObjectURL(url);
    },
    schedule() {
      if (memberIds.length > BULK_SCHEDULE_MAX_INVITEES) {
        return toast.error(`You can invite up to ${BULK_SCHEDULE_MAX_INVITEES} people at a time.`);
      }
      navigate(`/calendar?compose=meeting&invite=${encodeURIComponent(memberIds.join(","))}`);
    },
  };
}
