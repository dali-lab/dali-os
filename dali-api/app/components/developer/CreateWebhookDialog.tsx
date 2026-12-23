import { useEffect, useId, useState } from "react";
import { useFetcher } from "react-router";
import { Modal, ModalFooter, ModalHeader } from "~/components/Modal";
import { Button } from "~/components/ui/Button";
import { FormField } from "~/components/ui/FormField";
import { useOsChrome, modalCardClass } from "~/components/os-chrome";
import { cn } from "~/lib/cn";
import type { DeveloperActionResult } from "~/lib/developer-intents.server";
import type { EventGroup } from "~/lib/webhooks/event-catalog.server";
import { EventPicker } from "./EventPicker";

type Result = Partial<DeveloperActionResult> & { error?: string };

export function CreateWebhookDialog({
  action,
  groups,
  configured,
  onClose,
  onCreated,
}: {
  action: string;
  groups: EventGroup[];
  configured: boolean;
  onClose: () => void;
  onCreated: (secret: string) => void;
}) {
  const titleId = useId();
  const fetcher = useFetcher<Result>();
  const chrome = useOsChrome();
  const [events, setEvents] = useState<string[]>([]);
  const busy = fetcher.state !== "idle";
  const created = fetcher.data && "createdWebhook" in fetcher.data ? fetcher.data.createdWebhook : null;
  const error = fetcher.data?.error;

  useEffect(() => {
    if (created) onCreated(created.secret);
  }, [created, onCreated]);

  return (
    <Modal open onClose={onClose} labelledBy={titleId} disableEscape={busy} placement="top" containerClassName={modalCardClass("max-w-[480px]")}>
      <ModalHeader titleId={titleId} title="Add a webhook" subtitle="DALI OS calls this address when one of the events you pick happens." onClose={onClose} />
      {!configured && (
        <p role="alert" className="mb-4 rounded-os-item bg-os-amber/15 px-3 py-2 text-sm text-os-amber">
          Webhooks aren't set up on this server yet, so none can be added. Ask an admin to finish setup.
        </p>
      )}
      <fetcher.Form method="post" action={action} className={cn(chrome.formClass, "flex flex-col gap-5")}>
        <input type="hidden" name="intent" value="create-webhook" />
        <FormField label="Name" name="name" required autoFocus maxLength={80} autoComplete="off" />
        <FormField
          label="URL"
          name="url"
          type="url"
          required
          mono
          autoComplete="off"
          placeholder="https://hooks.example.dev/dali"
          hint="Must start with https."
        />
        <EventPicker groups={groups} value={events} onChange={setEvents} />
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        <ModalFooter onCancel={onClose} cancelDisabled={busy} className="mt-1">
          <Button type="submit" disabled={busy || !configured || events.length === 0}>
            Add webhook
          </Button>
        </ModalFooter>
      </fetcher.Form>
    </Modal>
  );
}
