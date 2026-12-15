import { useEffect, useState } from "react";
import { modalCardClass } from "~/components/os-chrome";
import { Modal, ModalHeader } from "~/components/Modal";
import { TemplateLibrary } from "./TemplateLibrary";
import { fetchScopeTemplates, type TemplateRow } from "./templates-client";

/** Lists the saved decks a new deck can start from. */
export function NewDeckFromTemplate({ open, projectId, core = false, onPick, onClose }: { open: boolean; projectId: string | null; core?: boolean; onPick: (row: TemplateRow) => void; onClose: () => void }) {
  const [templates, setTemplates] = useState<TemplateRow[]>([]);
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setLoaded(false);
    void fetchScopeTemplates(projectId, core).then((rows) => {
      if (cancelled) return;
      setTemplates(rows);
      setLoaded(true);
    });
    return () => {
      cancelled = true;
    };
  }, [open, projectId, core]);
  return (
    <Modal open={open} onClose={onClose} labelledBy="deck-template-title" containerClassName={modalCardClass("max-w-md")}>
      <ModalHeader titleId="deck-template-title" title="New deck from template" onClose={onClose} className="mb-3" />
      <TemplateLibrary templates={templates} loaded={loaded} kind="Deck" onPick={onPick} />
    </Modal>
  );
}
