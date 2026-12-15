import { modalCardClass } from "~/components/os-chrome";
import { useId } from "react";
import { Modal, ModalHeader } from "~/components/Modal";
import { Button } from "~/components/ui/Button";
import { CopyField } from "./CopyField";

export function SecretDialog({
  secret,
  title,
  subtitle,
  onClose,
}: {
  secret: string;
  title: string;
  subtitle: string;
  onClose: () => void;
}) {
  const titleId = useId();
  return (
    <Modal open onClose={onClose} labelledBy={titleId} containerClassName={modalCardClass("max-w-[420px]")}>
      <ModalHeader titleId={titleId} title={title} subtitle={subtitle} onClose={onClose} hideClose />
      <CopyField value={secret} label="Signing secret" />
      <div className="mt-6 flex justify-end">
        <Button onClick={onClose}>Done</Button>
      </div>
    </Modal>
  );
}
