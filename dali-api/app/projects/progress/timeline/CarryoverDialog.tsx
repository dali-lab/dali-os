import { useEffect, useState } from "react";
import { useRevalidator } from "react-router";
import { Modal, ModalFooter, ModalHeader } from "~/components/Modal";
import { Button } from "~/components/ui/Button";
import { Checkbox } from "~/components/ui/Checkbox";
import { EmptyState } from "~/components/ui/empty-state/EmptyState";
import { Spinner } from "~/components/ui/Spinner";
import { useToast } from "~/components/ui/toast";
import { sendOrThrow } from "../task-client";

export type CarryoverRow = {
  id: string;
  title: string;
  startSprint: number | null;
  endSprint: number | null;
  openStories: number;
  openTasks: number;
};

type CarryoverData = { sourceTerm: string | null; targetTerm: string | null; epics: CarryoverRow[] };

const TITLE_ID = "carryover-dialog-title";

function openCount(n: number, one: string, many: string): string {
  return `${n} open ${n === 1 ? one : many}`;
}

export function sprintsLabel(row: Pick<CarryoverRow, "startSprint" | "endSprint">): string | null {
  const { startSprint: from, endSprint: to } = row;
  if (from === null && to === null) return null;
  if (from === null || to === null || from === to) return `Sprint ${from ?? to}`;
  return `Sprints ${from} – ${to}`;
}

export function rowDetail(row: CarryoverRow, sourceTerm: string | null): string {
  const where = [sourceTerm, sprintsLabel(row)].filter(Boolean).join(" ");
  return [where, openCount(row.openStories, "story", "stories"), openCount(row.openTasks, "task", "tasks")]
    .filter(Boolean)
    .join(" · ");
}

export function carryoverToast(moved: number, archived: number): string {
  const epics = (n: number) => `${n} ${n === 1 ? "epic" : "epics"}`;
  if (moved === 0) return `Archived ${epics(archived)}.`;
  return archived > 0 ? `Brought over ${epics(moved)} and archived ${archived}.` : `Brought over ${epics(moved)}.`;
}

export function CarryoverDialog(props: { projectId: string; open: boolean; onClose: () => void }) {
  if (!props.open) return null;
  return <CarryoverDialogBody {...props} />;
}

function CarryoverDialogBody({ projectId, open, onClose }: { projectId: string; open: boolean; onClose: () => void }) {
  const toast = useToast();
  const revalidator = useRevalidator();
  const url = `/api/projects/${encodeURIComponent(projectId)}/epics/carryover`;
  const [data, setData] = useState<CarryoverData | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const [archiveRest, setArchiveRest] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let live = true;
    fetch(url, { credentials: "include" })
      .then(async (res) => {
        const body = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error((body as { error?: string }).error ?? "Could not load last term's epics.");
        return body as CarryoverData;
      })
      .then((body) => {
        if (!live) return;
        setData(body);
        setChosen(new Set(body.epics.map((e) => e.id)));
      })
      .catch((err: unknown) => {
        if (live) setLoadError(err instanceof Error ? err.message : "Could not load last term's epics.");
      });
    return () => {
      live = false;
    };
  }, [url]);

  const toggle = (id: string, on: boolean) =>
    setChosen((prev) => {
      const next = new Set(prev);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });

  const epics = data?.epics ?? [];
  const nothingToDo = chosen.size === 0 && !(archiveRest && epics.length > 0);

  async function submit() {
    setSaving(true);
    try {
      const epicIds = epics.filter((e) => chosen.has(e.id)).map((e) => e.id);
      await sendOrThrow(url, "POST", { epicIds, archiveRest });
      const archived = archiveRest ? epics.length - epicIds.length : 0;
      toast.success(carryoverToast(epicIds.length, archived));
      void revalidator.revalidate();
      onClose();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not bring over epics.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal open={open} onClose={onClose} labelledBy={TITLE_ID} disableEscape={saving}>
      <ModalHeader
        titleId={TITLE_ID}
        title="Bring over unfinished epics"
        subtitle={
          data?.sourceTerm
            ? `Open epics from ${data.sourceTerm} start in the first sprint of ${data.targetTerm ?? "this term"}.`
            : undefined
        }
        onClose={onClose}
        hideClose={saving}
      />
      {loadError ? (
        <p className="text-sm text-destructive">{loadError}</p>
      ) : !data ? (
        <div className="flex justify-center py-6">
          <Spinner label="Loading epics" />
        </div>
      ) : epics.length === 0 ? (
        <EmptyState art="all-ticked" title="Nothing to bring over">
          Last term's epics are all done or archived.
        </EmptyState>
      ) : (
        <div className="flex flex-col gap-3">
          <ul className="flex flex-col gap-2" aria-label="Epics to bring over">
            {epics.map((e) => (
              <li key={e.id}>
                <Checkbox
                  tone="os"
                  label={e.title}
                  description={rowDetail(e, data.sourceTerm)}
                  checked={chosen.has(e.id)}
                  disabled={saving}
                  onChange={(ev) => toggle(e.id, ev.target.checked)}
                />
              </li>
            ))}
          </ul>
          <Checkbox
            tone="os"
            label="Archive the rest"
            description="Epics you leave unchecked are archived."
            checked={archiveRest}
            disabled={saving}
            onChange={(ev) => setArchiveRest(ev.target.checked)}
          />
        </div>
      )}
      <ModalFooter onCancel={onClose} cancelDisabled={saving}>
        {epics.length > 0 && (
          <Button onClick={() => void submit()} disabled={saving || nothingToDo}>
            Bring over
          </Button>
        )}
      </ModalFooter>
    </Modal>
  );
}
