import { useState } from "react";
import { useRevalidator } from "react-router";
import { useDialog } from "~/components/ui/dialog";
import { useToast } from "~/components/ui/toast";

export function useFinalizeDecisions() {
  const dialog = useDialog();
  const toast = useToast();
  const revalidator = useRevalidator();
  const [finalizing, setFinalizing] = useState<string[]>([]);

  async function finalize(draftIds: string[]) {
    if (finalizing.length > 0 || draftIds.length === 0) return;
    const one = draftIds.length === 1;
    const ok = await dialog.confirm({
      title: one ? "Finalize this decision?" : `Finalize ${draftIds.length} decisions?`,
      description: `This locks ${one ? "the decision" : "them"} in and hands ${one ? "it" : "them"} to the hiring lead to release. Nothing is emailed to ${one ? "the applicant" : "applicants"} yet.`,
      confirmLabel: one ? "Finalize" : "Finalize all",
    });
    if (!ok) return;
    setFinalizing(draftIds);
    let failed = 0;
    let reason: string | undefined;
    for (const id of draftIds) {
      const res = await fetch(`/api/hiring/decisions/${id}/finalize`, { method: "POST", credentials: "include" }).catch(() => null);
      // 409: someone else already finalized it.
      if (res?.ok || res?.status === 409) continue;
      failed += 1;
      reason ??= (await res?.json().catch(() => null))?.error;
    }
    if (failed > 0) {
      toast.error(one ? (reason ?? "Couldn't finalize this decision. Try again.") : `${failed} of ${draftIds.length} decisions couldn't be finalized. Try again.`);
    }
    setFinalizing([]);
    revalidator.revalidate();
  }

  return { finalize, finalizing };
}
