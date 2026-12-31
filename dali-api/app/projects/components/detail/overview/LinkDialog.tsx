import { Form } from "react-router";
import { Modal, ModalFooter, ModalHeader } from "~/components/Modal";
import { modalCardClass } from "~/components/os-chrome";
import { Button } from "~/components/ui/Button";
import { FormField } from "~/components/ui/FormField";
import { Notice } from "~/components/ui/Notice";
import type { LinkChip } from "~/projects/lib/overview";
import { LINK_NAME_MAX } from "~/projects/lib/project-links";
import { useCloseOnSave } from "./useCloseOnSave";

/** Adds a link, edits an added one, or names a link that Details already holds. */
export function LinkDialog({ link, onClose }: { link: LinkChip | null; onClose: () => void }) {
  const { saving, error, onSubmit } = useCloseOnSave(onClose);
  const added = link?.kind === "added";
  const rename = link !== null && !added;
  return (
    <Modal open onClose={onClose} labelledBy="project-link-title" containerClassName={modalCardClass("small")}>
      <Form method="post" className="os-form" onSubmit={onSubmit}>
        <ModalHeader titleId="project-link-title" title={link ? "Edit link" : "Add link"} onClose={onClose} />
        <input type="hidden" name="intent" value={rename ? "link-rename" : "link-save"} />
        {link?.linkId && <input type="hidden" name="linkId" value={link.linkId} />}
        <div className="flex flex-col gap-4">
          {rename ? (
            <input type="hidden" name="url" value={link.href ?? ""} />
          ) : (
            <FormField label="Link" name="url" inputMode="url" required defaultValue={link?.href ?? ""} placeholder="https://" />
          )}
          <FormField
            label="Name"
            name="label"
            optional
            maxLength={LINK_NAME_MAX}
            defaultValue={link?.label ?? ""}
            hint={rename ? "Leave it blank to use the usual name. The address is in Details." : "Leave it blank to use the site's address."}
          />
          {error && <Notice tone="danger">{error}</Notice>}
        </div>
        <ModalFooter onCancel={onClose}>
          {added && (
            <Button type="submit" variant="ghost" name="intent" value="link-remove" formNoValidate disabled={saving}>
              Remove link
            </Button>
          )}
          <Button type="submit" pending={saving}>
            {link ? "Save" : "Add link"}
          </Button>
        </ModalFooter>
      </Form>
    </Modal>
  );
}
