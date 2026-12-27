import { useToast } from "~/components/ui/toast";

export function useCopyEmails() {
  const toast = useToast();
  return async (emails: string[]) => {
    try {
      await navigator.clipboard.writeText(emails.join(", "));
      toast.success(emails.length === 1 ? "Copied 1 email" : `Copied ${emails.length} emails`);
    } catch {
      toast.error("The emails couldn't be copied.");
    }
  };
}
