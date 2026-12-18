import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { useFetcher } from "react-router";
import { Modal, ModalHeader } from "~/components/Modal";
import { Button } from "~/components/ui/Button";
import { Select } from "~/components/ui/floating";
import { Field } from "~/components/ui/modal-fields";
import { TextInput } from "~/components/ui/TextInput";
import { TextArea } from "~/components/ui/TextArea";
import { useToast } from "~/components/ui/toast";
import {
  BULK_BODY_MAX,
  BULK_MESSAGE_MAX_RECIPIENTS,
  BULK_SUBJECT_MAX,
  CORE_TITLE_MAX,
} from "~/members/lib/bulk-limits";

export type BulkGroupOption = { id: string; name: string; memberCount: number };
export type BulkDomainOption = { id: string; name: string };
export type BulkModalKind = "group" | "message" | "core-title" | "domain-lead" | "status";

export const BULK_INTENT: Record<BulkModalKind, string> = {
  group: "add-to-group",
  message: "message",
  "core-title": "core-title",
  "domain-lead": "domain-lead",
  status: "set-status",
};

type BulkResult = { ok?: boolean; error?: string } & Record<string, unknown>;

function useBulkSubmit(intent: string, memberIds: string[], onDone: (data: BulkResult) => void) {
  const fetcher = useFetcher<BulkResult>();
  const handled = useRef<unknown>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    const data = fetcher.data;
    if (fetcher.state !== "idle" || !data || handled.current === data) return;
    handled.current = data;
    if (typeof data !== "object" || data.error || !data.ok) {
      setError(typeof data === "object" && data.error ? data.error : "That didn't work. Try again.");
      return;
    }
    onDone(data);
  });
  return {
    busy: fetcher.state !== "idle",
    error,
    submit(fields: Record<string, string>) {
      setError(null);
      const fd = new FormData();
      fd.set("intent", intent);
      fd.set("memberIds", JSON.stringify(memberIds));
      for (const [k, v] of Object.entries(fields)) fd.set(k, v);
      fetcher.submit(fd, { method: "post", action: "/members/bulk" });
    },
  };
}

function Shell({
  title,
  count,
  onClose,
  onSubmit,
  busy,
  error,
  submitLabel,
  submitDisabled,
  children,
}: {
  title: string;
  count: number;
  onClose: () => void;
  onSubmit: () => void;
  busy: boolean;
  error: string | null;
  submitLabel: string;
  submitDisabled?: boolean;
  children: ReactNode;
}) {
  const titleId = useId();
  return (
    <Modal open onClose={onClose} labelledBy={titleId}>
      <ModalHeader
        titleId={titleId}
        title={title}
        subtitle={`${count} ${plural(count, "person", "people")} selected`}
        onClose={onClose}
      />
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          onSubmit();
        }}
      >
        {children}
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={busy || submitDisabled}>
            {busy ? "Working…" : submitLabel}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);

const NEW_GROUP = "__new__";

export function BulkModal({
  kind,
  memberIds,
  groups,
  domains,
  onClose,
  onDone,
}: {
  kind: BulkModalKind;
  memberIds: string[];
  groups: BulkGroupOption[];
  domains: BulkDomainOption[];
  onClose: () => void;
  onDone: () => void;
}) {
  const toast = useToast();
  const count = memberIds.length;
  const finish = (message: string) => {
    toast.success(message);
    onDone();
  };

  const [groupId, setGroupId] = useState(groups[0]?.id ?? NEW_GROUP);
  const [newName, setNewName] = useState("");
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [title, setTitle] = useState("");
  const [domainId, setDomainId] = useState(domains[0]?.id ?? "");
  const [status, setStatus] = useState<"Alumni" | "Active">("Alumni");

  const action = useBulkSubmit(BULK_INTENT[kind], memberIds, (d) => {
    if (kind === "group") {
      finish(`Added ${d.added} to ${d.groupName}.`);
    } else if (kind === "message") {
      const skipped = Number(d.skippedNoEmail ?? 0);
      finish(
        `Sent to ${d.queued} ${plural(Number(d.queued), "person", "people")}.${skipped ? ` ${skipped} had no email.` : ""}`,
      );
    } else if (kind === "core-title") {
      finish(`Gave the title to ${d.granted} ${plural(Number(d.granted), "person", "people")}.`);
    } else if (kind === "domain-lead") {
      finish(`Made ${d.added} ${plural(Number(d.added), "person", "people")} a domain lead.`);
    } else {
      finish(`Updated ${d.changed} ${plural(Number(d.changed), "person", "people")}.`);
    }
  });

  const common = { count, onClose, busy: action.busy, error: action.error };

  if (kind === "group") {
    const creating = groupId === NEW_GROUP;
    return (
      <Shell
        {...common}
        title="Add to group"
        submitLabel={creating ? "Create group" : "Add"}
        submitDisabled={creating && !newName.trim()}
        onSubmit={() =>
          action.submit(creating ? { newGroupName: newName } : { groupId })
        }
      >
        <Field label="Group">
          <Select
            ariaLabel="Group"
            value={groupId}
            onChange={setGroupId}
            options={[
              ...groups.map((g) => ({
                value: g.id,
                label: `${g.name} (${g.memberCount})`,
              })),
              { value: NEW_GROUP, label: "New group…" },
            ]}
          />
        </Field>
        {creating && (
          <Field label="Group name">
            <TextInput value={newName} onChange={(e) => setNewName(e.target.value)} autoFocus />
          </Field>
        )}
      </Shell>
    );
  }

  if (kind === "message") {
    const tooMany = count > BULK_MESSAGE_MAX_RECIPIENTS;
    return (
      <Shell
        {...common}
        title="Send an email"
        submitLabel={`Send to ${count}`}
        submitDisabled={tooMany || !subject.trim() || !body.trim()}
        onSubmit={() => action.submit({ subject, body })}
      >
        {tooMany && (
          <p className="text-sm text-destructive">
            You can email up to {BULK_MESSAGE_MAX_RECIPIENTS} people at a time.
          </p>
        )}
        <Field label="Subject">
          <TextInput value={subject} maxLength={BULK_SUBJECT_MAX} onChange={(e) => setSubject(e.target.value)} autoFocus />
        </Field>
        <Field label="Message" hint="Each person gets their own email. Replies go to you.">
          <TextArea value={body} rows={7} maxLength={BULK_BODY_MAX} onChange={(e) => setBody(e.target.value)} />
        </Field>
      </Shell>
    );
  }

  if (kind === "core-title") {
    return (
      <Shell
        {...common}
        title="Add a Core title"
        submitLabel="Add title"
        submitDisabled={!title.trim()}
        onSubmit={() => action.submit({ leadTitle: title })}
      >
        <Field label="Title" hint="Applies to this Core cycle.">
          <TextInput value={title} maxLength={CORE_TITLE_MAX} onChange={(e) => setTitle(e.target.value)} autoFocus />
        </Field>
      </Shell>
    );
  }

  if (kind === "domain-lead") {
    return (
      <Shell
        {...common}
        title="Make domain lead"
        submitLabel="Make domain lead"
        submitDisabled={!domainId}
        onSubmit={() => action.submit({ domainId })}
      >
        <Field label="Domain">
          <Select
            ariaLabel="Domain"
            value={domainId}
            onChange={setDomainId}
            options={domains.map((d) => ({ value: d.id, label: d.name }))}
          />
        </Field>
      </Shell>
    );
  }

  return (
    <Shell
      {...common}
      title="Change status"
      submitLabel="Update"
      onSubmit={() => action.submit({ status })}
    >
      <Field label="Set to" hint="This overrides the status DALI works out from graduation dates.">
        <Select
          ariaLabel="Status"
          value={status}
          onChange={setStatus}
          options={[
            { value: "Alumni", label: "Alumni" },
            { value: "Active", label: "Active" },
          ]}
        />
      </Field>
    </Shell>
  );
}
