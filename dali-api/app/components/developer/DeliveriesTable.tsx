import { modalCardClass } from "~/components/os-chrome";
import { useEffect, useId, useState } from "react";
import { useFetcher } from "react-router";
import { Modal, ModalHeader } from "~/components/Modal";
import { Button } from "~/components/ui/Button";
import { useToast } from "~/components/ui/toast";
import { adminTable } from "~/admin/components/console-ui";
import { cn } from "~/lib/cn";
import { relativeTime } from "~/lib/relative-time";
import type { DeliveryRowDTO } from "~/lib/webhook-detail.server";

export type DeliveryTone = "success" | "warning" | "danger";

export function deliveryTone(d: Pick<DeliveryRowDTO, "status" | "attempts">): DeliveryTone {
  if (d.status === "gave_up") return "danger";
  if (d.status === "delivered") return d.attempts > 1 ? "warning" : "success";
  return "warning";
}

export function deliveryNote(d: DeliveryRowDTO): string {
  if (d.eventType === "webhook.test") return "Sent by you";
  const entity = `${d.entityType} ${d.entityId}`;
  if (d.status === "gave_up") return `${entity} · Gave up after ${d.attempts} tries`;
  if (d.status === "delivered" && d.attempts > 1) return `${entity} · Retried ${d.attempts - 1} times, then delivered`;
  if (d.status === "pending" || d.status === "failed") return `${entity} · Waiting to retry`;
  return entity;
}

const DOT = { success: "bg-[var(--os-status-done-edge)]", warning: "bg-[var(--os-status-review-edge)]", danger: "bg-os-red" } as const;

function DeliveryDetail({ delivery, onClose }: { delivery: DeliveryRowDTO; onClose: () => void }) {
  const titleId = useId();
  return (
    <Modal open onClose={onClose} labelledBy={titleId} containerClassName={modalCardClass("max-w-[480px]")}>
      <ModalHeader titleId={titleId} title={delivery.eventLabel} subtitle={`${delivery.entityType} ${delivery.entityId}`} onClose={onClose} />
      <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-sm">
        <dt className="text-os-muted">Reply</dt>
        <dd className="font-mono text-foreground">{delivery.lastStatusCode ?? "No reply"}</dd>
        <dt className="text-os-muted">Tries</dt>
        <dd className="text-foreground">{delivery.attempts}</dd>
        {delivery.durationMs !== null && (
          <>
            <dt className="text-os-muted">Took</dt>
            <dd className="text-foreground">{delivery.durationMs} ms</dd>
          </>
        )}
        {delivery.lastError && (
          <>
            <dt className="text-os-muted">Error</dt>
            <dd className="text-destructive">{delivery.lastError}</dd>
          </>
        )}
      </dl>
      <p className="mb-1.5 mt-5 text-sm font-semibold text-os-grey">Event data</p>
      <pre className="max-h-60 overflow-auto rounded-os-item bg-os-well px-3 py-2.5 font-mono text-xs leading-5 text-os-grey">
        {JSON.stringify(delivery.data, null, 2)}
      </pre>
      <div className="mt-6 flex justify-end">
        <Button onClick={onClose}>Done</Button>
      </div>
    </Modal>
  );
}

function RetryButton({ deliveryId }: { deliveryId: string }) {
  const fetcher = useFetcher<{ retried?: true; error?: string }>();
  const toast = useToast();
  const result = fetcher.data;
  useEffect(() => {
    if (result?.retried) toast.success("Delivery queued to retry");
    else if (result?.error) toast.error(result.error);
  }, [result, toast]);
  return (
    <fetcher.Form method="post">
      <input type="hidden" name="intent" value="retry" />
      <input type="hidden" name="deliveryId" value={deliveryId} />
      <button type="submit" disabled={fetcher.state !== "idle"} className="text-sm font-medium text-os-accent hover:text-os-accent-hover disabled:opacity-50">
        Retry
      </button>
    </fetcher.Form>
  );
}

export function DeliveriesTable({ deliveries }: { deliveries: DeliveryRowDTO[] }) {
  const [viewing, setViewing] = useState<DeliveryRowDTO | null>(null);
  return (
    <section aria-labelledby="deliveries-title" className="min-w-0">
      <div className="mb-2 flex items-baseline justify-between">
        <h2 id="deliveries-title" className="text-sm font-semibold text-os-grey">
          Recent deliveries
        </h2>
        <span className="text-xs text-os-muted">Kept for 30 days</span>
      </div>
      {deliveries.length === 0 ? (
        <div className="rounded-os-card bg-os-card px-6 py-9 text-center text-sm text-os-muted border border-os-container">
          Nothing has been sent yet. Send a test event to see one here.
        </div>
      ) : (
        <div className={cn(adminTable.wrap, "os-scroll")}>
          <table className="w-full">
            <thead>
              <tr>
                <th className={cn(adminTable.th, "uppercase tracking-wider")}>Event</th>
                <th className={cn(adminTable.th, "uppercase tracking-wider")}>Reply</th>
                <th className={cn(adminTable.th, "text-right uppercase tracking-wider")}>When</th>
                <th className={adminTable.th}>
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {deliveries.map((d) => {
                const tone = deliveryTone(d);
                const retryable = d.status !== "delivered";
                return (
                  <tr key={d.id} className={adminTable.row}>
                    <td className={adminTable.td}>
                      <div className="flex items-start gap-3">
                        <span className={cn("mt-1.5 h-2 w-2 shrink-0 rounded-full", DOT[tone])} aria-hidden />
                        <div className="min-w-0">
                          <p className="font-semibold text-foreground">{d.eventLabel}</p>
                          <p className="text-xs text-os-muted">{deliveryNote(d)}</p>
                        </div>
                      </div>
                    </td>
                    <td className={cn(adminTable.td, "font-mono", tone === "danger" ? "font-semibold text-destructive" : "text-os-grey")}>
                      {d.lastStatusCode ?? "None"}
                    </td>
                    <td className={cn(adminTable.td, "whitespace-nowrap text-right text-os-grey")}>{relativeTime(d.createdAt)}</td>
                    <td className={cn(adminTable.td, "text-right")}>
                      <div className="flex items-center justify-end gap-4">
                        {retryable && <RetryButton deliveryId={d.id} />}
                        <button type="button" onClick={() => setViewing(d)} className="text-sm font-medium text-os-accent hover:text-os-accent-hover">
                          View
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {viewing && <DeliveryDetail delivery={viewing} onClose={() => setViewing(null)} />}
    </section>
  );
}
