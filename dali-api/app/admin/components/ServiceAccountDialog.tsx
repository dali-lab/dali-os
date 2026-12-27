import { useEffect, useId, useState } from "react";
import { useFetcher } from "react-router";
import { Modal, ModalFooter, ModalHeader } from "~/components/Modal";
import { Button } from "~/components/ui/Button";
import { FormField } from "~/components/ui/FormField";
import { Radio } from "~/components/ui/Radio";
import { PersonPicker } from "~/components/ui/PersonPicker";
import { Select } from "~/components/ui/floating";
import { modalCardClass, useOsChrome } from "~/components/os-chrome";
import { cn } from "~/lib/cn";
import type { ServiceAccountFormOptions, ServiceAccountRowDTO } from "~/lib/service-account-panel.server";

type Policy = ServiceAccountRowDTO["policy"];

export const POLICY_CHOICES: { value: Policy; label: string; description: string }[] = [
  { value: "member_read", label: "Member, read only", description: "Reads what a member can see. Can't change anything." },
  { value: "project", label: "One project", description: "Reads what a member can see and, with a write key, changes one project's tasks, comments and files." },
  { value: "public_site", label: "Public site", description: "Reads the public projects, team and blog posts for the website. Nothing else." },
];

export function ServiceAccountDialog({
  action,
  options,
  account,
  onClose,
}: {
  action: string;
  options: ServiceAccountFormOptions;
  account?: ServiceAccountRowDTO;
  onClose: () => void;
}) {
  const titleId = useId();
  const fetcher = useFetcher<{ error?: string; saved?: true }>();
  const chrome = useOsChrome();
  const [policy, setPolicy] = useState<Policy>(account?.policy ?? "member_read");
  const [responsible, setResponsible] = useState<string | null>(account?.responsibleUserId ?? null);
  const busy = fetcher.state !== "idle";
  const saved = fetcher.data?.saved === true;

  useEffect(() => {
    if (saved) onClose();
  }, [saved, onClose]);

  return (
    <Modal open onClose={onClose} labelledBy={titleId} disableEscape={busy} containerClassName={modalCardClass("medium")}>
      <ModalHeader
        titleId={titleId}
        title={account ? "Edit service account" : "New service account"}
        subtitle="It acts on its own, so it keeps working when people graduate."
        onClose={onClose}
      />
      <fetcher.Form method="post" action={action} className={cn(chrome.formClass, "flex flex-col gap-5")}>
        <input type="hidden" name="intent" value={account ? "update" : "create"} />
        <FormField label="Name" name="name" required autoFocus maxLength={80} autoComplete="off" defaultValue={account?.name} />
        <FormField
          label="What it does"
          name="description"
          multiline
          rows={2}
          maxLength={200}
          defaultValue={account?.description}
          hint="Shown in the list so the next admin knows why it exists."
        />
        <fieldset className="flex flex-col gap-2" role="radiogroup" aria-label="Can act as">
          <legend className={cn(chrome.fieldLabel, "mb-2")}>Can act as</legend>
          {POLICY_CHOICES.map((choice) => (
            <div
              key={choice.value}
              className={cn(
                "rounded-os-item border px-3 py-2.5",
                policy === choice.value ? "border-os-accent-ink bg-os-accent-ink/5" : "border-transparent bg-os-well",
              )}
            >
              <Radio
                name="policy"
                value={choice.value}
                checked={policy === choice.value}
                onChange={() => setPolicy(choice.value)}
                label={choice.label}
                description={choice.description}
              />
            </div>
          ))}
        </fieldset>
        {policy === "project" && (
          <div className={chrome.fieldLabel}>
            <span>Project</span>
            <Select
              name="projectId"
              defaultValue={account?.projectId ?? undefined}
              options={options.projects.map((p) => ({ value: p.id, label: p.name }))}
              placeholder="Choose a project"
              emptyLabel="No projects yet"
              ariaLabel="Project"
              required
              buttonClassName="w-full"
            />
          </div>
        )}
        <div className={chrome.fieldLabel}>
          <span>Responsible member</span>
          <PersonPicker
            value={responsible}
            onChange={setResponsible}
            people={options.members}
            ariaLabel="Responsible member"
            placeholder="Choose a member"
          />
          <input type="hidden" name="responsibleUserId" value={responsible ?? ""} />
          <span className="text-xs font-normal text-os-muted">Gets the expiry reminders and failed-delivery emails.</span>
        </div>
        {fetcher.data?.error && (
          <p role="alert" className="text-sm text-destructive">
            {fetcher.data.error}
          </p>
        )}
        <ModalFooter onCancel={onClose} cancelDisabled={busy}>
          <Button type="submit" disabled={busy}>
            {account ? "Save" : "Create service account"}
          </Button>
        </ModalFooter>
      </fetcher.Form>
    </Modal>
  );
}
