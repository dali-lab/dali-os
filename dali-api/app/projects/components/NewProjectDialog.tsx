import { useId, useState } from "react";
import { useFetcher } from "react-router";
import { Modal, ModalFooter, ModalHeader } from "~/components/Modal";
import { modalCardClass } from "~/components/os-chrome";
import { Button } from "~/components/ui/Button";
import { FormField } from "~/components/ui/FormField";
import { Field, FieldPair } from "~/components/ui/modal-fields";
import { Notice } from "~/components/ui/Notice";
import { Select } from "~/components/ui/floating";
import { TextInput } from "~/components/ui/TextInput";
import type { ProvisionTargets } from "~/lib/infra/provision.server";
import { termChoices, type TermOption } from "~/lib/terms.shared";
import { NewProjectInfraFields } from "./NewProjectInfraFields";
import { ProjectIconPicker } from "./ProjectIconPicker";

/** Saving opens the new project, so the dialog only closes itself when someone leaves it. */
export function NewProjectDialog({
  terms,
  partnerOrgs,
  templates,
  presetTemplateId,
  provisionTargets,
  onClose,
}: {
  terms: TermOption[];
  partnerOrgs: { id: string; name: string }[];
  templates: { id: string; name: string; iconEmoji: string | null }[];
  presetTemplateId: string;
  provisionTargets: ProvisionTargets | null;
  onClose: () => void;
}) {
  const fetcher = useFetcher<{ error?: string }>();
  const [iconEmoji, setIconEmoji] = useState<string | null>(null);
  const nameId = useId();
  const saving = fetcher.state !== "idle";
  return (
    <Modal
      open
      onClose={onClose}
      labelledBy="new-project-title"
      containerClassName={modalCardClass("large")}
      disableEscape={saving}
    >
      <ModalHeader titleId="new-project-title" title="New project" onClose={onClose} hideClose={saving} />
      <fetcher.Form method="post" action="/projects" className="flex flex-col gap-4">
        <input type="hidden" name="iconEmoji" value={iconEmoji ?? ""} />
        <div className="os-field-group">
          <label htmlFor={nameId} className="os-field-label">
            Name
          </label>
          <span className="flex items-center gap-2">
            <ProjectIconPicker iconEmoji={iconEmoji} editing onChange={setIconEmoji} />
            <TextInput id={nameId} name="name" autoFocus required className="flex-1" />
          </span>
        </div>
        <FormField label="Description" optional name="description" multiline rows={2} hint="Shown at the top of the project's page." />
        {templates.length > 0 && (
          <Field label="Template" hint="Copies the template's epics, sprints and tasks into the new project.">
            <Select
              ariaLabel="Template"
              name="fromTemplateId"
              defaultValue={presetTemplateId}
              options={[
                { value: "", label: "Blank project" },
                ...templates.map((t) => ({ value: t.id, label: `${t.iconEmoji ? `${t.iconEmoji} ` : ""}${t.name}` })),
              ]}
            />
          </Field>
        )}
        <FieldPair>
          <Field label="Status">
            <Select
              ariaLabel="Status"
              name="status"
              defaultValue="Active"
              options={["Active", "Paused", "Archived"].map((s) => ({ value: s, label: s }))}
            />
          </Field>
          <Field label="Start term">
            <Select
              ariaLabel="Start term"
              name="firstTermId"
              defaultValue=""
              options={[{ value: "", label: "No start term" }, ...termChoices(terms, { includeAll: false })]}
            />
          </Field>
        </FieldPair>
        <Field label="Partner">
          <Select
            ariaLabel="Partner"
            name="partnerOrgId"
            defaultValue=""
            options={[{ value: "", label: "No partner" }, ...partnerOrgs.map((p) => ({ value: p.id, label: p.name }))]}
          />
        </Field>
        {provisionTargets && <NewProjectInfraFields targets={provisionTargets} />}
        {!saving && fetcher.data?.error && <Notice tone="danger">{fetcher.data.error}</Notice>}
        <ModalFooter onCancel={onClose} cancelDisabled={saving}>
          <Button variant="primary" type="submit" pending={saving}>
            Create
          </Button>
        </ModalFooter>
      </fetcher.Form>
    </Modal>
  );
}
