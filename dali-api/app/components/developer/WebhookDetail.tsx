import { Notice } from "~/components/ui/Notice";
import { useEffect, useState } from "react";
import { useFetcher } from "react-router";
import { MoreHorizontal, Pencil, Trash2 } from "lucide-react";
import { Button } from "~/components/ui/Button";
import { FormField } from "~/components/ui/FormField";
import { Pill } from "~/components/ui/Pill";
import { Menu, MenuItem } from "~/components/ui/floating";
import { useDialog } from "~/components/ui/dialog";
import { useToast } from "~/components/ui/toast";
import { RecordHeader } from "~/components/os-section";
import { useOsChrome } from "~/components/os-chrome";
import { useUserTimeZone } from "~/hooks/useUserTimeZone";
import { cn } from "~/lib/cn";
import type { loadWebhookDetail } from "~/lib/webhook-detail.server";
import { DeliveriesTable } from "./DeliveriesTable";
import { EventPicker } from "./EventPicker";
import { SecretDialog } from "./SecretDialog";
import { disabledNote } from "./WebhooksSection";
import { shortDate } from "./format";

type Detail = Awaited<ReturnType<typeof loadWebhookDetail>>;
type Result = {
  updated?: true;
  secret?: string;
  rotated?: boolean;
  tested?: true;
  retried?: true;
  error?: string;
};

const MASKED_SECRET = "whsec_••••••••••••••••••••";

function sameSet(a: string[], b: string[]) {
  return a.length === b.length && a.every((t) => b.includes(t));
}

export function WebhookDetail({ detail }: { detail: Detail }) {
  const { webhook, deliveries, counts, eventGroups, configured, ownedByServiceAccount } = detail;
  const fetcher = useFetcher<Result>();
  const { confirm, prompt } = useDialog();
  const toast = useToast();
  const chrome = useOsChrome();
  const timeZone = useUserTimeZone();
  const [url, setUrl] = useState(webhook.url);
  const [events, setEvents] = useState(webhook.eventTypes);
  const [secret, setSecret] = useState<{ value: string; rotated: boolean } | null>(null);
  const busy = fetcher.state !== "idle";
  const result = fetcher.data;

  useEffect(() => setUrl(webhook.url), [webhook.url]);
  useEffect(() => setEvents(webhook.eventTypes), [webhook.eventTypes]);

  useEffect(() => {
    if (!result) return;
    if (result.error) toast.error(result.error);
    else if (result.tested) toast.success("Test event sent");
    else if (result.updated) toast.success("Saved");
    else if (result.secret) setSecret({ value: result.secret, rotated: result.rotated === true });
  }, [result, toast]);

  const submit = (fields: Record<string, string | string[]>) => {
    const form = new FormData();
    for (const [key, value] of Object.entries(fields)) {
      for (const v of Array.isArray(value) ? value : [value]) form.append(key, v);
    }
    fetcher.submit(form, { method: "post" });
  };
  const next = ownedByServiceAccount ? "admin" : "settings";

  async function rename() {
    const name = await prompt({ title: "Rename webhook", label: "Name", defaultValue: webhook.name, confirmLabel: "Save" });
    if (name && name.trim() !== webhook.name) submit({ intent: "rename", name });
  }
  async function remove() {
    const ok = await confirm({
      title: `Delete ${webhook.name}?`,
      description: "DALI OS stops calling this URL and its delivery history is removed.",
      confirmLabel: "Delete webhook",
      tone: "destructive",
    });
    if (ok) submit({ intent: "delete", next });
  }
  async function turnOff() {
    const ok = await confirm({
      title: `Turn off ${webhook.name}?`,
      description: "DALI OS stops calling this URL. Events that happen while it's off aren't sent, even after you turn it back on.",
      confirmLabel: "Turn off",
    });
    if (ok) submit({ intent: "disable" });
  }
  async function rotate() {
    const ok = await confirm({
      title: "Rotate the signing secret?",
      description: "Deliveries are signed with the new secret right away. Update your server first or checks will fail until you do.",
      confirmLabel: "Rotate secret",
      tone: "destructive",
    });
    if (ok) submit({ intent: "rotate" });
  }

  const eventsChanged = !sameSet(events, webhook.eventTypes);
  const urlChanged = url.trim() !== webhook.url;

  return (
    <main className="flex flex-col gap-8">
      <RecordHeader
        title={
          <span className="flex flex-wrap items-center gap-3">
            {webhook.name}
            <Pill dot={webhook.disabled ? "stopped" : "done"}>
              {webhook.disabled ? "Turned off" : "Active"}
            </Pill>
          </span>
        }
        description={
          <>
            Created {shortDate(webhook.createdAt, timeZone)} · {counts.total.toLocaleString()} deliveries in the last 30 days,{" "}
            {counts.failed} failed
            {webhook.disabled && <span className="block text-destructive">{disabledNote(webhook, timeZone)}</span>}
          </>
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="secondary" disabled={busy || webhook.disabled} onClick={() => submit({ intent: "test" })}>
              Send test event
            </Button>
            <Button variant="secondary" disabled={busy} onClick={() => (webhook.disabled ? submit({ intent: "enable" }) : void turnOff())}>
              {webhook.disabled ? "Turn on" : "Turn off"}
            </Button>
            <Menu
              align="right"
              ariaLabel={`Actions for ${webhook.name}`}
              trigger={
                <Button variant="secondary" aria-label={`Actions for ${webhook.name}`}>
                  <MoreHorizontal className="size-icon" aria-hidden />
                </Button>
              }
            >
              <MenuItem icon={<Pencil className="size-icon" />} onSelect={rename}>
                Rename
              </MenuItem>
              <MenuItem icon={<Trash2 className="size-icon" />} destructive onSelect={remove}>
                Delete webhook
              </MenuItem>
            </Menu>
          </div>
        }
      />
      {!configured && (
        <Notice tone="warning" role="alert">
          Webhooks aren't set up on this server yet, so the signing secret can't be shown or changed.
        </Notice>
      )}
      <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)]">
        <div className="flex flex-col gap-6">
          <form
            className={cn(chrome.formClass, "flex flex-col gap-3")}
            onSubmit={(e) => {
              e.preventDefault();
              submit({ intent: "update-url", url });
            }}
          >
            <FormField label="URL" name="url" type="url" mono value={url} onChange={setUrl} autoComplete="off" />
            {urlChanged && (
              <div className="flex justify-end">
                <Button type="submit" disabled={busy}>
                  Save URL
                </Button>
              </div>
            )}
          </form>
          <div className="flex flex-col gap-2">
            <span className="text-sm font-semibold text-muted-foreground">Signing secret</span>
            <div className="flex items-center gap-3 rounded-os-item bg-card py-2 pl-3 pr-4">
              <code className="min-w-0 flex-1 truncate font-mono text-sm text-muted-foreground">{MASKED_SECRET}</code>
              <button type="button" disabled={busy || !configured} onClick={() => submit({ intent: "reveal" })} className="text-sm font-medium text-os-accent-ink hover:text-os-accent-hover disabled:opacity-50">
                Reveal
              </button>
              <button type="button" disabled={busy || !configured} onClick={rotate} className="text-sm font-medium text-os-accent-ink hover:text-os-accent-hover disabled:opacity-50">
                Rotate
              </button>
            </div>
            <p className="text-xs text-os-muted">Each delivery is signed with this, so your server can check it came from DALI OS.</p>
          </div>
          <div className="flex flex-col gap-3">
            <EventPicker groups={eventGroups} value={events} onChange={setEvents} />
            {eventsChanged && (
              <div className="flex justify-end">
                <Button disabled={busy || events.length === 0} onClick={() => submit({ intent: "update-events", eventTypes: events })}>
                  Save events
                </Button>
              </div>
            )}
          </div>
        </div>
        <DeliveriesTable deliveries={deliveries} />
      </div>
      {secret && (
        <SecretDialog
          secret={secret.value}
          title={secret.rotated ? "Copy your new signing secret" : "Your signing secret"}
          subtitle={secret.rotated ? "The old secret no longer signs deliveries." : "Keep it somewhere safe. Revealing it is recorded in the activity log."}
          onClose={() => setSecret(null)}
        />
      )}
    </main>
  );
}
