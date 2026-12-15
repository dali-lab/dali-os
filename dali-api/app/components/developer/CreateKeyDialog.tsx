import { useEffect, useId, useState } from "react";
import { useFetcher } from "react-router";
import { Modal, ModalFooter, ModalHeader } from "~/components/Modal";
import { Button } from "~/components/ui/Button";
import { FormField } from "~/components/ui/FormField";
import { Radio } from "~/components/ui/Radio";
import { Select } from "~/components/ui/floating";
import { cn } from "~/lib/cn";
import { useOsChrome, modalCardClass } from "~/components/os-chrome";
import { useUserTimeZone } from "~/hooks/useUserTimeZone";
import { shortDate } from "./format";
import { defaultExpiryChoice } from "~/lib/api-key-expiry-choices";
import type { DeveloperActionResult } from "~/lib/developer-intents.server";

type Result = Partial<DeveloperActionResult> & { error?: string };

export function CreateKeyDialog({
  action,
  termEndsAt,
  canWrite,
  writeHint,
  serviceAccountPolicy,
  onClose,
  onCreated,
}: {
  action: string;
  termEndsAt: string | null;
  canWrite: boolean;
  writeHint?: string;
  serviceAccountPolicy?: string;
  onClose: () => void;
  onCreated: (raw: string) => void;
}) {
  const titleId = useId();
  const fetcher = useFetcher<Result>();
  const chrome = useOsChrome();
  const timeZone = useUserTimeZone();
  const [access, setAccess] = useState<"read" | "write">("read");
  const busy = fetcher.state !== "idle";
  const created = fetcher.data && "createdKey" in fetcher.data ? fetcher.data.createdKey : null;
  const error = fetcher.data?.error;

  useEffect(() => {
    if (created) onCreated(created.raw);
  }, [created, onCreated]);

  const isService = serviceAccountPolicy !== undefined;
  const expiryOptions = [
    { value: "30d", label: "30 days" },
    { value: "90d", label: "90 days" },
    ...(termEndsAt ? [{ value: "term", label: `End of term (${shortDate(termEndsAt, timeZone)})` }] : []),
    ...(isService ? [{ value: "1y", label: "1 year" }, { value: "never", label: "Never expires" }] : []),
  ];
  const preferred = defaultExpiryChoice(serviceAccountPolicy);
  const defaultExpiry = expiryOptions.some((o) => o.value === preferred) ? preferred : "90d";

  const choice = (value: "read" | "write", label: string, description: string, disabled = false) => (
    <div
      className={cn(
        "rounded-os-item border px-3 py-2.5",
        access === value ? "border-os-accent bg-os-accent/5" : "border-transparent bg-os-well",
        disabled && "opacity-60",
      )}
    >
      <Radio
        name="access"
        value={value}
        checked={access === value}
        disabled={disabled}
        onChange={() => setAccess(value)}
        label={label}
        description={description}
      />
    </div>
  );

  return (
    <Modal open onClose={onClose} labelledBy={titleId} disableEscape={busy} containerClassName={modalCardClass("max-w-[420px]")}>
      <ModalHeader titleId={titleId} title="Create an API key" subtitle="It acts as you, so it can only reach what you can." onClose={onClose} />
      <fetcher.Form method="post" action={action} className={cn(chrome.formClass, "flex flex-col gap-5")}>
        <input type="hidden" name="intent" value="create-key" />
        <FormField
          label="Name"
          name="name"
          required
          autoFocus
          maxLength={80}
          autoComplete="off"
          hint="Shown in this list and in the activity log, so you can tell keys apart."
        />
        <fieldset className="flex flex-col gap-2" role="radiogroup" aria-label="Access">
          <legend className={cn(chrome.fieldLabel, "mb-2")}>Access</legend>
          {choice("read", "Read", "Look up tasks, meetings, projects and pages. Can't change anything.")}
          {choice(
            "write",
            "Read and write",
            canWrite ? "Also create and change things, like moving a task or booking a room." : (writeHint ?? "Not available for this account."),
            !canWrite,
          )}
        </fieldset>
        <div className={chrome.fieldLabel}>
          <span id={`${titleId}-expires`}>Expires</span>
          <Select name="expiry" defaultValue={defaultExpiry} options={expiryOptions} ariaLabel="Expires" buttonClassName={chrome.formTrigger} />
          <span className="text-xs font-normal text-os-muted">
            {isService
              ? "The responsible member gets a reminder a week before a key expires."
              : "You get a reminder a week before. Keys never reach mail, signatures or expenses."}
          </span>
        </div>
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        <ModalFooter onCancel={onClose} cancelDisabled={busy} className="mt-1">
          <Button type="submit" disabled={busy}>
            Create key
          </Button>
        </ModalFooter>
      </fetcher.Form>
    </Modal>
  );
}
