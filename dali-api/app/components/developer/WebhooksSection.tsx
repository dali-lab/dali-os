import { useState } from "react";
import { Link } from "react-router";
import { Plus, Webhook } from "lucide-react";
import { Button, buttonClasses } from "~/components/ui/Button";
import { Pill } from "~/components/ui/Pill";
import { SettingsIconTile, SettingsSection, settingsList } from "~/components/settings/SettingsSection";
import { useUserTimeZone } from "~/hooks/useUserTimeZone";
import { relativeTime } from "~/lib/relative-time";
import type { WebhookRowDTO } from "~/lib/developer-panel.server";
import type { EventGroup } from "~/lib/webhooks/event-catalog.server";
import { EmptyCard } from "./ApiKeysSection";
import { CreateWebhookDialog } from "./CreateWebhookDialog";
import { SecretDialog } from "./SecretDialog";
import { DEVELOPER_DOCS, shortDate } from "./format";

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
    <li className="flex items-start gap-4 px-6 py-4">
      <SettingsIconTile accent>
        <Webhook className="size-icon" />
      </SettingsIconTile>
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-center gap-2.5">
          <span className="font-semibold text-foreground">{hook.name}</span>
          <Pill dot={hook.disabled ? "unset" : "active"}>
            {hook.disabled ? "Turned off" : "Active"}
          </Pill>
        </p>
        <p className="mt-1 truncate font-mono text-sm text-foreground">{hook.url}</p>
        <p className="mt-1.5 text-xs text-os-muted">
          {eventSummary(hook.eventLabels)}
          {hook.disabled ? (
            <>
              {" · "}
              <span className="text-destructive">{disabledNote(hook, timeZone)}</span>
            </>
          ) : (
            hook.lastDeliveryAt && <> · Last delivery {relativeTime(hook.lastDeliveryAt)}</>
          )}
        </p>
      </div>
      <Link to={`${detailBase}/${hook.id}`} className={buttonClasses("secondary")}>
        Open
      </Link>
    </li>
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

  return (
    <SettingsSection
      id="webhooks"
      title="Webhooks"
      description="DALI OS calls your URL when something happens, like a task moving or a form getting a response. You only hear about things you can see."
      action={
        <div className="flex flex-wrap items-center gap-4">
          <Button variant="secondary" onClick={() => setCreating(true)} disabled={atLimit}>
            <Plus className="size-icon" aria-hidden />
            Add webhook
          </Button>
          <Link to={DEVELOPER_DOCS.webhooks} className="text-sm text-os-accent-ink hover:text-os-accent-hover">
            Developer docs
          </Link>
        </div>
      }
    >
      {webhooks.length === 0 ? (
        <EmptyCard title="No webhooks">Add one to have DALI OS call your URL when something happens.</EmptyCard>
      ) : (
        <ul className={settingsList}>
          {webhooks.map((hook) => (
            <WebhookRow key={hook.id} hook={hook} detailBase={detailBase} />
          ))}
        </ul>
      )}
      {atLimit && <p className="mt-2 text-xs text-os-muted">At most {limit} webhooks. Delete one to add another.</p>}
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
    </SettingsSection>
  );
}
