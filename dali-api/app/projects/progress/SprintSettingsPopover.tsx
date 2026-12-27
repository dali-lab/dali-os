import { useState } from "react";
import { useRevalidator } from "react-router";
import { Select } from "~/components/ui/floating";
import { Button } from "~/components/ui/Button";
import { useToast } from "~/components/ui/toast";
import { useProgress } from "./context";
import { WEEKDAY_OPTIONS, nextSprintAfter, sprintSettingsFooter, type FlatSprint } from "./sprints";
import type { SprintAnchorKind } from "~/lib/board-sprints.shared";

export type SprintSettingsDraft = { anchor: "Monday" | "Weekday" | "Meeting"; weekday: number; meetingId: string | null };

const ANCHOR_OPTIONS = [
  { value: "Monday", label: "Every Monday" },
  { value: "Weekday", label: "Every week on" },
  { value: "Meeting", label: "The day after a meeting" },
] as const;

export function draftFromData(data: {
  anchor: SprintAnchorKind;
  weekday: number | null;
  meetingId: string | null;
}): SprintSettingsDraft {
  const anchor = data.anchor === "Weekday" || data.anchor === "Meeting" ? data.anchor : "Monday";
  return { anchor, weekday: data.weekday ?? 1, meetingId: data.meetingId };
}

export function settingsRequestBody(draft: SprintSettingsDraft): Record<string, unknown> {
  if (draft.anchor === "Weekday") return { anchor: "Weekday", weekday: draft.weekday };
  if (draft.anchor === "Meeting") return { anchor: "Meeting", meetingId: draft.meetingId };
  return { anchor: "Monday" };
}

export function SprintSettingsPopover({
  sprints,
  currentStart,
  onClose,
}: {
  sprints: readonly FlatSprint[];
  currentStart: number | null;
  onClose: () => void;
}) {
  const { data, projectId } = useProgress();
  const toast = useToast();
  const revalidator = useRevalidator();
  const [draft, setDraft] = useState(() => draftFromData(data));
  const [saving, setSaving] = useState(false);
  const editable = data.canEditSettings;
  const canSave = editable && !saving && (draft.anchor !== "Meeting" || !!draft.meetingId);
  const footer = sprintSettingsFooter(data.anchor, nextSprintAfter(sprints, currentStart, data.todayMs));

  async function save() {
    setSaving(true);
    try {
      const res = await fetch(`/api/projects/${projectId}/sprint-settings`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(settingsRequestBody(draft)),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { error?: string } | null;
        throw new Error(body?.error ?? "Sprint settings could not be saved");
      }
      toast.success("Sprint settings saved");
      void revalidator.revalidate();
      onClose();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Sprint settings could not be saved");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="flex w-72 flex-col gap-3 p-1" data-testid="sprint-settings">
      <div className="flex flex-col gap-1.5">
        <span className="text-xs font-medium text-muted-foreground">New sprint starts</span>
        <Select
          ariaLabel="When a new sprint starts"
          value={draft.anchor}
          disabled={!editable}
          options={ANCHOR_OPTIONS.map((o) => ({ value: o.value, label: o.label }))}
          onChange={(anchor) => setDraft((d) => ({ ...d, anchor }))}
        />
        {draft.anchor === "Weekday" && (
          <Select
            ariaLabel="Sprint start weekday"
            value={String(draft.weekday)}
            disabled={!editable}
            options={WEEKDAY_OPTIONS}
            onChange={(v) => setDraft((d) => ({ ...d, weekday: Number(v) }))}
          />
        )}
        {draft.anchor === "Meeting" && (
          <Select
            ariaLabel="Recurring meeting"
            value={draft.meetingId ?? ""}
            placeholder="Choose a recurring meeting"
            emptyLabel="No repeating meetings here yet. Add one in the Calendar."
            disabled={!editable}
            options={data.meetingOptions.map((m) => ({ value: m.id, label: m.title }))}
            onChange={(meetingId) => setDraft((d) => ({ ...d, meetingId }))}
          />
        )}
      </div>
      <div className="flex flex-col gap-0.5 text-xs text-muted-foreground">
        {footer.map((line) => (
          <p key={line}>{line}</p>
        ))}
      </div>
      {editable && (
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button pending={saving} disabled={!canSave} onClick={save}>
            Save
          </Button>
        </div>
      )}
    </div>
  );
}
