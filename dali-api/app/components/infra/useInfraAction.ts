import { useState } from "react";
import { useRevalidator } from "react-router";
import { useToast, type ToastAction } from "~/components/ui/toast";
import { INFRA_ERROR } from "~/lib/infra/infra-errors";

export type Reply = { ok?: boolean; error?: string } & Record<string, unknown>;

export type Outcome =
  | string
  | { message: string; variant?: "success" | "error" | "info"; actions?: ToastAction[] };

type Options = { endpoint?: string; failureActions?: ToastAction[] };

/** Posts to an infra route, toasts the plain result and refreshes the page. */
export function useInfraAction() {
  const toast = useToast();
  const revalidator = useRevalidator();
  const [busy, setBusy] = useState(false);

  function show(outcome: Outcome) {
    if (typeof outcome === "string") return toast.success(outcome);
    toast[outcome.variant ?? "success"](outcome.message, { actions: outcome.actions });
  }

  async function run(
    body: Record<string, unknown>,
    success: Outcome | ((reply: Reply) => Outcome),
    options: Options = {},
  ): Promise<boolean> {
    setBusy(true);
    try {
      const res = await fetch(options.endpoint ?? "/api/infra/action", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const reply = (await res.json().catch(() => ({}))) as Reply;
      if (!res.ok || reply.error) {
        toast.error(reply.error ?? INFRA_ERROR.generic, { actions: options.failureActions });
        return false;
      }
      show(typeof success === "function" ? success(reply) : success);
      revalidator.revalidate();
      return true;
    } catch {
      toast.error(INFRA_ERROR.generic, { actions: options.failureActions });
      return false;
    } finally {
      setBusy(false);
    }
  }

  /** Posts each body in turn, then toasts one summary of how they went. */
  async function batch(
    bodies: Record<string, unknown>[],
    summarize: (results: { ok: boolean; reply: Reply }[]) => Outcome,
    options: Options & { onProgress?: (done: number) => void } = {},
  ): Promise<{ ok: boolean; reply: Reply }[]> {
    setBusy(true);
    const results: { ok: boolean; reply: Reply }[] = [];
    try {
      for (const body of bodies) {
        try {
          const res = await fetch(options.endpoint ?? "/api/infra/action", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(body),
          });
          const reply = (await res.json().catch(() => ({}))) as Reply;
          results.push({ ok: res.ok && !reply.error, reply });
        } catch {
          results.push({ ok: false, reply: { error: INFRA_ERROR.generic } });
        }
        options.onProgress?.(results.length);
      }
      show(summarize(results));
      revalidator.revalidate();
      return results;
    } finally {
      setBusy(false);
    }
  }

  return { run, batch, busy };
}
