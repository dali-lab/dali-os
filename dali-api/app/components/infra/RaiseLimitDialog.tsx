import { useState } from "react";
import { Modal, ModalFooter, ModalHeader } from "~/components/Modal";
import { Button } from "~/components/ui/Button";
import { FormField } from "~/components/ui/FormField";
import { databaseLabel } from "~/lib/infra/infra-view";
import { useInfraAction } from "./useInfraAction";

const TITLE_ID = "raise-limit-title";

export function RaiseLimitDialog({
  open,
  onClose,
  projectId,
  database,
}: {
  open: boolean;
  onClose: () => void;
  projectId: string;
  database: { id: string; name: string; limitHours: number } | null;
}) {
  const { run, busy } = useInfraAction();
  const [hours, setHours] = useState("");
  if (!database) return null;
  const current = database.limitHours;
  const value = hours || String(current * 2);
  const next = Number(value);
  const valid = Number.isInteger(next) && next > current;

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!valid) return;
    const ok = await run(
      { intent: "neon.quota.raise", projectId, neonProjectId: database!.id, computeHours: next },
      `Raised the limit for ${database!.name} to ${next.toLocaleString()} CU-hours`,
    );
    if (ok) onClose();
  }

  return (
    <Modal open={open} onClose={onClose} labelledBy={TITLE_ID} disableEscape={busy}>
      <ModalHeader
        titleId={TITLE_ID}
        title="Raise limit"
        subtitle={`${databaseLabel(database.name)} stops at ${current.toLocaleString()} CU-hours a month. A higher limit restarts it right away.`}
        onClose={onClose}
      />
      <form onSubmit={save} className="os-form flex flex-col gap-4">
        <FormField
          label="Compute limit (CU-hours a month)"
          type="number"
          value={value}
          onChange={setHours}
          hint={`A whole number above ${current.toLocaleString()}.`}
          invalid={hours !== "" && !valid}
        />
        <ModalFooter onCancel={onClose} cancelDisabled={busy}>
          <Button type="submit" disabled={busy || !valid}>
            Raise limit
          </Button>
        </ModalFooter>
      </form>
    </Modal>
  );
}
