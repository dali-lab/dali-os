import { useState } from "react";
import { Plus, Webhook } from "lucide-react";
import { Button } from "~/components/ui/Button";
import { StatusTag } from "~/components/ui/Pill";
import { LINKED_ROW_CLASS, RowLink } from "~/components/ui/RowLink";
import { ROWS_CLASS, Table } from "~/components/ui/Table";
import { useUserTimeZone } from "~/hooks/useUserTimeZone";
import { cn } from "~/lib/cn";
import { relativeTime } from "~/lib/relative-time";
import type { WebhookRowDTO } from "~/lib/developer-panel.server";
import type { EventGroup } from "~/lib/webhooks/event-catalog.server";
import { CreateWebhookDialog } from "./CreateWebhookDialog";
import { DeveloperSection } from "./DeveloperSection";
import { SecretDialog } from "./SecretDialog";
import { shortDate } from "./format";

const MAX_LABELS = 2;

export function eventSummary(labels: string[]): string {
  if (labels.length <= MAX_LABELS) return labels.join(", ");
  return `${labels.slice(0, MAX_LABELS).join(", ")} and ${labels.length - MAX_LABELS} more`;
}

export function disabledNote(
  hook: Pick<WebhookRowDTO, "disabledAt" | "disabledReason" | "consecutiveFailures">,
  timeZone: string,
): string {
  const when = hook.disabledAt ? shortDate(hook.disabledAt, timeZone) : "";
  if (hook.disabledReason === "failures") return `Stopped ${when} after ${hook.consecutiveFailures} failed deliveries`;
  if (hook.disabledReason === "owner_offboarded") return "Turned off because its owner left the lab";
  return `Turned off ${when}`.trim();
}

function WebhookRow({ hook, detailBase }: { hook: WebhookRowDTO; detailBase: string }) {
  const timeZone = useUserTimeZone();
  return (
    <tr className={LINKED_ROW_CLASS}>
      <td className="w-full max-w-0">
        <RowLink to={`${detailBase}/${hook.id}`} className="items-start">
          <Webhook className="mt-0.5 size-icon shrink-0 text-muted-foreground" aria-hidden />
          <span className="min-w-0">
            <span className="block truncate">{hook.url.replace(/^https?:\/\//, "")}</span>
            <span className="block text-xs text-muted-foreground">
              {hook.name}: {eventSummary(hook.eventLabels)}
            </span>
            {hook.disabled && <span className="block text-xs text-destructive">{disabledNote(hook, timeZone)}</span>}
          </span>
        </RowLink>
      </td>
      <td>
        <StatusTag word={hook.disabled ? "Turned off" : "Live"} />
      </td>
      <td className="whitespace-nowrap text-muted-foreground">
        {hook.lastDeliveryAt ? relativeTime(hook.lastDeliveryAt) : "Never sent"}
      </td>
    </tr>
  );
}

export function WebhooksSection({
  webhooks,
  action,
  groups,
  configured,
  limit,
  detailBase = "/settings/developer/webhooks",
}: {
  webhooks: WebhookRowDTO[];
  action: string;
  groups: EventGroup[];
  configured: boolean;
  limit: number;
  detailBase?: string;
}) {
  const [creating, setCreating] = useState(false);
  const [secret, setSecret] = useState<string | null>(null);
  const atLimit = webhooks.length >= limit;
  const limitNote = `At most ${limit} webhooks. Delete one to add another.`;

  return (
    <DeveloperSection
      id="webhooks"
      title="Webhooks"
      description="DALI OS calls your URL when something happens, like a task moving or a form getting a response. You only hear about things you can see."
      actions={
        <Button variant="secondary" size="sm" onClick={() => setCreating(true)} disabledReason={atLimit && limitNote}>
          <Plus className="size-icon-sm" aria-hidden /> New webhook
        </Button>
      }
    >
      {webhooks.length === 0 ? (
        <p className={cn(ROWS_CLASS, "px-5 py-4 text-sm text-muted-foreground")}>No webhooks yet. Add one to have DALI OS call your URL when something happens.</p>
      ) : (
        <Table>
          <thead>
            <tr>
              <th>Sends to</th>
              <th>Status</th>
              <th>Last sent</th>
            </tr>
          </thead>
          <tbody>
            {webhooks.map((hook) => (
              <WebhookRow key={hook.id} hook={hook} detailBase={detailBase} />
            ))}
          </tbody>
        </Table>
      )}
      {atLimit && <p className="text-xs text-os-muted">{limitNote}</p>}
      {creating && (
        <CreateWebhookDialog
          action={action}
          groups={groups}
          configured={configured}
          onClose={() => setCreating(false)}
          onCreated={(value) => {
            setCreating(false);
            setSecret(value);
          }}
        />
      )}
      {secret && (
        <SecretDialog
          secret={secret}
          title="Copy your signing secret"
          subtitle="Your server uses it to check that a delivery came from DALI OS. You can reveal it again from the webhook's page."
          onClose={() => setSecret(null)}
        />
      )}
    </DeveloperSection>
  );
}
