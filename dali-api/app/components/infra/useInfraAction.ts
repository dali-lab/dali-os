import { useState } from "react";
import { useRevalidator } from "react-router";
import { useToast } from "~/components/ui/toast";
import { INFRA_ERROR } from "~/lib/infra/infra-errors";

type Reply = { ok?: boolean; error?: string } & Record<string, unknown>;

/** Posts to the infra action route, toasts the plain result and refreshes the page. */
export function useInfraAction() {
  const toast = useToast();
  const revalidator = useRevalidator();
  const [busy, setBusy] = useState(false);

  async function run(body: Record<string, unknown>, success: string | ((reply: Reply) => string)): Promise<boolean> {
    setBusy(true);
    try {
      const res = await fetch("/api/infra/action", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const reply = (await res.json().catch(() => ({}))) as Reply;
      if (!res.ok || reply.error) {
        toast.error(reply.error ?? INFRA_ERROR.generic);
        return false;
      }
      toast.success(typeof success === "function" ? success(reply) : success);
      revalidator.revalidate();
      return true;
    } catch {
      toast.error(INFRA_ERROR.generic);
      return false;
    } finally {
      setBusy(false);
    }
  }

  return { run, busy };
}
