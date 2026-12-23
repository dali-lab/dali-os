import { useEffect, useId, useMemo, useRef, useState } from "react";
import { personOption } from "~/components/ui/PersonPicker";
import { useRevalidator } from "react-router";
import { Modal, ModalHeader } from "~/components/Modal";
import { modalCardClass } from "~/components/os-chrome";
import { Button } from "~/components/ui/Button";
import { MultiSelect, Select } from "~/components/ui/floating";
import { useToast } from "~/components/ui/toast";
import { useProgress } from "~/projects/progress/context";
import { useNewTask } from "~/projects/progress/new-task";
import { NEW_TASK_EVENT } from "~/projects/progress/new-task/events";
import { addAlumsSummary, postOutreachAction, type AddAlumsResponse } from "~/alumni/lib/outreach-client";
import { declineWarning, liveInitiatives, pickerOptions, sortInitiatives } from "~/alumni/lib/outreach-model";
import { useOutreach } from "./outreach-context";

const NONE = "";

export function AddAlumDialog({
  seed,
  fixedAlumIds,
  ownerOptions,
  currentUserId,
  onClose,
  onDone,
}: {
  seed: { storyId?: string | null; epicId?: string | null; ownerId?: string | null };
  fixedAlumIds?: string[];
  ownerOptions: { id: string; name: string; photoUrl?: string | null }[];
  currentUserId: string;
  onClose: () => void;
  onDone?: (result: AddAlumsResponse) => void;
}) {
  const titleId = useId();
  const toast = useToast();
  const { revalidate } = useRevalidator();
  const { initiatives, rows, declines } = useOutreach();
  const sorted = useMemo(() => sortInitiatives(liveInitiatives(initiatives)), [initiatives]);
  const seedEpic = seed.epicId ?? sorted.find((i) => i.roles.some((r) => r.id === seed.storyId))?.id ?? NONE;
  const [epicId, setEpicId] = useState<string>(seedEpic);
  const [storyId, setStoryId] = useState<string>(seed.storyId ?? NONE);
  const [alumIds, setAlumIds] = useState<string[]>(fixedAlumIds ?? []);
  const [ownerId, setOwnerId] = useState<string>(seed.ownerId ?? currentUserId);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const epic = sorted.find((i) => i.id === epicId) ?? null;
  const target = { storyId: storyId || null, epicId: epicId || null };
  const options = useMemo(
    () =>
      pickerOptions(rows, declines, target).map((o) => ({
        value: o.value,
        label: o.label,
        description: [o.detail, o.warning].filter(Boolean).join(" · ") || undefined,
      })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [rows, declines, target.storyId, target.epicId],
  );
  const warnings = alumIds.flatMap((id) => {
    const warning = declineWarning(declines, id, target);
    const name = rows.find((r) => r.id === id)?.name;
    return warning && name ? [`${name}: ${warning}`] : [];
  });
  const canSubmit = !!storyId && alumIds.length > 0 && !busy;

  async function submit() {
    if (!canSubmit) return;
    setBusy(true);
    setError(null);
    try {
      const result = await postOutreachAction<AddAlumsResponse>({ intent: "addAlums", alumIds, storyId, ownerId: ownerId || null });
      toast.success(addAlumsSummary(result));
      revalidate();
      onDone?.(result);
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not add the alumni.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal open onClose={onClose} labelledBy={titleId} disableEscape={busy} containerClassName={modalCardClass("max-w-[520px]")}>
      <ModalHeader titleId={titleId} title="Add alum" onClose={onClose} />
      <div className="os-form flex flex-col gap-4">
        <label className="flex flex-col gap-1.5 text-xs font-medium text-muted-foreground">
          Initiative
          <Select
            ariaLabel="Initiative"
            value={epicId}
            options={[{ value: NONE, label: "Choose an initiative" }, ...sorted.map((i) => ({ value: i.id, label: i.title }))]}
            onChange={(next) => {
              setEpicId(next);
              setStoryId(NONE);
            }}
          />
        </label>
        <label className="flex flex-col gap-1.5 text-xs font-medium text-muted-foreground">
          Role
          <Select
            ariaLabel="Role"
            value={storyId}
            disabled={!epic}
            options={[{ value: NONE, label: "Choose a role" }, ...(epic?.roles ?? []).map((r) => ({ value: r.id, label: r.title }))]}
            onChange={setStoryId}
          />
        </label>
        {!fixedAlumIds && (
          <label className="flex flex-col gap-1.5 text-xs font-medium text-muted-foreground">
            Alumni
            <MultiSelect
              ariaLabel="Alumni"
              values={alumIds}
              options={options}
              onChange={setAlumIds}
              placeholder="Search alumni"
              searchPlaceholder="Search alumni"
            />
          </label>
        )}
        {warnings.length > 0 && (
          <ul role="status" className="flex flex-col gap-1 rounded-os-item bg-os-amber/10 p-2.5 text-sm text-os-amber">
            {warnings.map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
        )}
        <label className="flex flex-col gap-1.5 text-xs font-medium text-muted-foreground">
          Owner
          <Select
            ariaLabel="Owner"
            value={ownerId}
            options={[{ value: NONE, label: "Unassigned" }, ...ownerOptions.map(personOption)]}
            onChange={setOwnerId}
          />
        </label>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      </div>
      <div className="mt-6 flex items-center gap-2">
        <Button variant="ghost" className="ml-auto" onClick={onClose} disabled={busy}>
          Cancel
        </Button>
        <Button onClick={() => void submit()} disabled={!canSubmit}>
          Add alum
        </Button>
      </div>
    </Modal>
  );
}

export function AddAlumHost() {
  const { state, open, close } = useNewTask();
  const { canEdit, data, currentUserId } = useProgress();
  const openRef = useRef(state.open);
  openRef.current = state.open;

  useEffect(() => {
    if (!canEdit) return;
    const onEvent = (e: Event) => {
      e.preventDefault();
      if (!openRef.current) open();
    };
    window.addEventListener(NEW_TASK_EVENT, onEvent);
    return () => window.removeEventListener(NEW_TASK_EVENT, onEvent);
  }, [canEdit, open]);

  if (!state.open || !canEdit) return null;
  return (
    <AddAlumDialog
      key={state.nonce}
      seed={state.seed}
      ownerOptions={data.members}
      currentUserId={currentUserId}
      onClose={close}
    />
  );
}
