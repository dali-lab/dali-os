import { useEffect, useId, useRef, type FormEventHandler, type ReactNode } from "react";
import { useFetcher } from "react-router";
import { Modal, ModalFooter, ModalHeader } from "~/components/Modal";
import { modalCardClass } from "~/components/os-chrome";
import { Button } from "./Button";
import { Notice } from "./Notice";

/** Creates one thing from a few fields: posts to the page's action, shows its error here, and closes once it is saved. */
export function FormDialog({
  title,
  subtitle,
  intent,
  submitLabel,
  submitDisabled,
  size = "medium",
  onSubmit,
  onClose,
  children,
}: {
  title: string;
  subtitle?: string;
  /** Posted as `intent`, for a page whose action does more than one thing. */
  intent?: string;
  submitLabel: string;
  submitDisabled?: boolean;
  size?: Parameters<typeof modalCardClass>[0];
  /** Runs first, such as `useConfirmSubmit`'s question. */
  onSubmit?: FormEventHandler<HTMLFormElement>;
  onClose: () => void;
  children: ReactNode;
}) {
  const titleId = useId();
  const fetcher = useFetcher<{ error?: string } | null>();
  const close = useRef(onClose);
  close.current = onClose;
  const idle = fetcher.state === "idle";
  const error = idle ? fetcher.data?.error : undefined;
  useEffect(() => {
    if (idle && fetcher.data && !fetcher.data.error) close.current();
  }, [idle, fetcher.data]);
  return (
    <Modal open onClose={onClose} labelledBy={titleId} containerClassName={modalCardClass(size)}>
      <ModalHeader titleId={titleId} title={title} subtitle={subtitle} onClose={onClose} />
      <fetcher.Form method="post" className="os-form flex flex-col gap-4" onSubmit={onSubmit}>
        {intent && <input type="hidden" name="intent" value={intent} />}
        {children}
        {error && <Notice tone="danger">{error}</Notice>}
        <ModalFooter onCancel={onClose}>
          <Button type="submit" pending={!idle} disabled={submitDisabled}>
            {submitLabel}
          </Button>
        </ModalFooter>
      </fetcher.Form>
    </Modal>
  );
}
