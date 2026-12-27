import { formatDateShort } from "~/lib/display";
import { Modal, ModalFooter, ModalHeader } from "~/components/Modal";
import { Pill } from "~/components/ui/Pill";
import type { WaitlistedApplicationOption } from "~/hiring/lib/continued-interest.server";

export type WaitlistedModalProps = {
  open: boolean;
  onClose: () => void;
  reusing: boolean;
  options: WaitlistedApplicationOption[];
  continuedFrom: Record<string, string>;
  onReuse: (option: WaitlistedApplicationOption) => void;
};

export function WaitlistedModal({ open, onClose, reusing, options, continuedFrom, onReuse }: WaitlistedModalProps) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      labelledBy="waitlisted-modal-title"
      disableEscape={reusing}
    >
      <ModalHeader
        titleId="waitlisted-modal-title"
        title="Use a waitlisted application"
        subtitle="Pick one to apply with again. It brings that domain's answers here, fills in general answers you haven't written yet, and asks a few continued interest questions."
        onClose={onClose}
      />
      <ul className="flex flex-col gap-2">
        {options.map(option => {
          const inUse = !!continuedFrom[option.domainId];
          return (
            <li key={option.domainApplicationId}>
              <button
                type="button"
                disabled={reusing || inUse}
                onClick={() => onReuse(option)}
                className="flex w-full items-center justify-between gap-4 rounded-os-item bg-popover px-4 py-3 text-left transition-colors hover:bg-os-card-hover disabled:opacity-60 disabled:hover:bg-os-well border border-border"
              >
                <span className="min-w-0">
                  <span className="block truncate text-sm font-medium text-foreground">
                    {option.domainName}
                  </span>
                  <span className="block truncate text-xs text-muted-foreground">
                    {option.cycleName} · Waitlisted{" "}
                    {formatDateShort(option.waitlistedAt)}
                  </span>
                </span>
                {inUse && <Pill>In use</Pill>}
              </button>
            </li>
          );
        })}
      </ul>
      <ModalFooter onCancel={onClose} cancelDisabled={reusing}>
        {null}
      </ModalFooter>
    </Modal>
  );
}
