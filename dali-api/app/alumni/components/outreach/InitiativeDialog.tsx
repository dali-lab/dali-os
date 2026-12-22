import { useId, useState } from "react";
import { personOption } from "~/components/ui/PersonPicker";
import { Plus, Trash2 } from "lucide-react";
import { useRevalidator } from "react-router";
import { Modal, ModalHeader } from "~/components/Modal";
import { modalCardClass } from "~/components/os-chrome";
import { Button } from "~/components/ui/Button";
import { DateField } from "~/components/ui/DateField";
import { FormField } from "~/components/ui/FormField";
import { IconButton } from "~/components/ui/IconButton";
import { Select } from "~/components/ui/floating";
import { useToast } from "~/components/ui/toast";
import { postOutreachAction } from "~/alumni/lib/outreach-client";
import type { OutreachInitiative } from "~/alumni/lib/outreach-model";
import { useOutreach } from "./outreach-context";

type LinkKind = "none" | "event" | "meeting";
type RoleDraft = { id?: string; title: string; slots: string };

const NONE = "";
const dayOf = (iso: string | null) => (iso ? iso.slice(0, 10) : "");

export function initiativePayload(input: {
  id?: string;
  title: string;
  startsAt: string;
  endsAt: string;
  ownerId: string;
  link: LinkKind;
  linkId: string;
  roles: RoleDraft[];
}) {
  return {
    id: input.id,
    title: input.title.trim(),
    startsAt: input.startsAt || null,
    endsAt: input.endsAt || null,
    ownerId: input.ownerId || null,
    communityEventId: input.link === "event" && input.linkId ? input.linkId : null,
    scheduledMeetingId: input.link === "meeting" && input.linkId ? input.linkId : null,
    roles: input.roles
      .filter((r) => r.title.trim())
      .map((r) => ({ id: r.id, title: r.title.trim(), slots: r.slots.trim() ? Number(r.slots) : null })),
  };
}

export function InitiativeDialog({
  initiative,
  owners,
  onClose,
  onSaved,
}: {
  initiative: OutreachInitiative | null;
  owners: { id: string; name: string; photoUrl?: string | null }[];
  onClose: () => void;
  onSaved?: (id: string) => void;
}) {
  const titleId = useId();
  const toast = useToast();
  const { revalidate } = useRevalidator();
  const { eventOptions, meetingOptions } = useOutreach();
  const [title, setTitle] = useState(initiative?.title ?? "");
  const [startsAt, setStartsAt] = useState(dayOf(initiative?.startsAt ?? null));
  const [endsAt, setEndsAt] = useState(dayOf(initiative?.endsAt ?? null));
  const [ownerId, setOwnerId] = useState(initiative?.ownerId ?? NONE);
  const [link, setLink] = useState<LinkKind>(initiative?.communityEventId ? "event" : initiative?.scheduledMeetingId ? "meeting" : "none");
  const [linkId, setLinkId] = useState(initiative?.communityEventId ?? initiative?.scheduledMeetingId ?? NONE);
  const [roles, setRoles] = useState<RoleDraft[]>(
    initiative?.roles.filter((r) => !r.archived).map((r) => ({ id: r.id, title: r.title, slots: r.slots ? String(r.slots) : "" })) ?? [{ title: "", slots: "" }],
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const setRole = (index: number, patch: Partial<RoleDraft>) =>
    setRoles((cur) => cur.map((r, i) => (i === index ? { ...r, ...patch } : r)));

  async function save() {
    if (!title.trim() || busy) return;
    setBusy(true);
    setError(null);
    try {
      const saved = await postOutreachAction<{ id: string }>({
        intent: "saveInitiative",
        initiative: initiativePayload({ id: initiative?.id, title, startsAt, endsAt, ownerId, link, linkId, roles }),
      });
      toast.success(initiative ? "Saved the initiative." : "Created the initiative.");
      revalidate();
      onSaved?.(saved.id);
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save the initiative.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal open onClose={onClose} labelledBy={titleId} disableEscape={busy} containerClassName={modalCardClass("max-w-[560px]")}>
      <ModalHeader titleId={titleId} title={initiative ? "Edit initiative" : "New initiative"} onClose={onClose} />
      <div className="os-form flex flex-col gap-4">
        <FormField label="Name" value={title} onChange={setTitle} maxLength={120} autoFocus />
        <div className="grid grid-cols-2 gap-3">
          <label className="flex flex-col gap-1.5 text-xs font-medium text-muted-foreground">
            Starts
            <DateField mode="date" ariaLabel="Starts" value={startsAt} onChange={setStartsAt} />
          </label>
          <label className="flex flex-col gap-1.5 text-xs font-medium text-muted-foreground">
            Ends
            <DateField mode="date" ariaLabel="Ends" value={endsAt} onChange={setEndsAt} />
          </label>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <label className="flex flex-col gap-1.5 text-xs font-medium text-muted-foreground">
            Linked to
            <Select<LinkKind>
              ariaLabel="Linked to"
              value={link}
              options={[
                { value: "none", label: "Nothing" },
                { value: "event", label: "Community event" },
                { value: "meeting", label: "Calendar meeting" },
              ]}
              onChange={(next) => {
                setLink(next);
                setLinkId(NONE);
              }}
            />
          </label>
          {link !== "none" && (
            <label className="flex flex-col gap-1.5 text-xs font-medium text-muted-foreground">
              {link === "event" ? "Event" : "Meeting"}
              <Select
                ariaLabel={link === "event" ? "Event" : "Meeting"}
                value={linkId}
                options={[
                  { value: NONE, label: link === "event" ? "Choose an event" : "Choose a meeting" },
                  ...(link === "event" ? eventOptions : meetingOptions).map((o) => ({ value: o.id, label: o.title })),
                ]}
                onChange={setLinkId}
              />
            </label>
          )}
        </div>
        <label className="flex flex-col gap-1.5 text-xs font-medium text-muted-foreground">
          Owner
          <Select
            ariaLabel="Owner"
            value={ownerId}
            options={[{ value: NONE, label: "No owner" }, ...owners.map(personOption)]}
            onChange={setOwnerId}
          />
        </label>
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 text-xs font-medium text-muted-foreground">Roles</legend>
          {roles.map((r, i) => (
            <div key={r.id ?? `new-${i}`} className="flex items-end gap-2">
              <div className="min-w-0 flex-1">
                <FormField label="Role name" labelHidden value={r.title} onChange={(v) => setRole(i, { title: v })} maxLength={80} placeholder="Role name" />
              </div>
              <div className="w-24">
                <FormField label="Slots" labelHidden value={r.slots} onChange={(v) => setRole(i, { slots: v.replace(/\D/g, "") })} placeholder="1 slot" />
              </div>
              <IconButton label="Remove role" icon={Trash2} onClick={() => setRoles((cur) => cur.filter((_, j) => j !== i))} />
            </div>
          ))}
          <Button variant="ghost" size="sm" className="self-start" onClick={() => setRoles((cur) => [...cur, { title: "", slots: "" }])}>
            <Plus className="h-3.5 w-3.5" aria-hidden />
            Add role
          </Button>
        </fieldset>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      </div>
      <div className="mt-6 flex items-center gap-2">
        <Button variant="ghost" className="ml-auto" onClick={onClose} disabled={busy}>
          Cancel
        </Button>
        <Button onClick={() => void save()} disabled={!title.trim() || busy}>
          {initiative ? "Save initiative" : "Create initiative"}
        </Button>
      </div>
    </Modal>
  );
}
