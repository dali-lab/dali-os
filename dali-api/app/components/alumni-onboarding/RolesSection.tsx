import { useEffect, useRef, useState } from "react";
import { useFetcher } from "react-router";
import { Select } from "~/components/ui/floating";
import { ToggleChip } from "~/components/ui/ToggleChip";
import { Button } from "~/components/ui/Button";
import { FormField } from "~/components/ui/FormField";
import { useOsChrome } from "~/components/os-chrome";
import { cn } from "~/lib/cn";
import type { ProjectRoleRow, RolesView } from "~/members/lib/legacy-roles.server";

type ActionData = { ok?: boolean; error?: string };

export const ROLE_UNSET = "__unset";
const ROLE_OTHER = "__other";
const ON_RECORD = "On record at DALI.";

function RoleError({ error }: { error?: string }) {
  return error ? (
    <p role="alert" className="text-sm text-[var(--os-danger-ink)]">
      {error}
    </p>
  ) : null;
}

function ProjectRow({ row, roles }: { row: ProjectRoleRow; roles: RolesView }) {
  const fetcher = useFetcher<ActionData>();
  const [showAll, setShowAll] = useState(false);
  const chosen = roles.options.filter((o) => roles.selected.includes(o.id));
  const others = roles.options.filter((o) => !roles.selected.includes(o.id));
  const save = (domainId: string) =>
    fetcher.submit(
      { intent: "set-role", projectId: row.projectId, domainId: domainId === ROLE_UNSET ? "" : domainId },
      { method: "post" },
    );
  return (
    <div className="flex flex-col gap-1.5 py-2">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="truncate text-[15px] font-semibold leading-[18px] text-foreground">{row.name}</div>
          <div className="text-sm text-muted-foreground">{row.terms.join(", ")}</div>
          {row.editable && row.role ? <div className="text-sm text-muted-foreground">On record: {row.role}</div> : null}
        </div>
        {row.editable ? (
          <Select
            value={showAll ? ROLE_OTHER : (row.domainId ?? "")}
            options={[
              ...chosen.map((o) => ({ value: o.id, label: o.label })),
              { value: ROLE_UNSET, label: "Not sure" },
              ...(others.length > 0 ? [{ value: ROLE_OTHER, label: "Something else" }] : []),
            ]}
            placeholder="Pick a role"
            ariaLabel={`Your role on ${row.name}`}
            disabled={fetcher.state !== "idle"}
            onChange={(value) => {
              if (value === ROLE_OTHER) {
                setShowAll(true);
                return;
              }
              setShowAll(false);
              save(value);
            }}
          />
        ) : (
          <span className="text-sm text-muted-foreground">{row.role}</span>
        )}
      </div>
      {showAll && row.editable ? (
        <div className="flex justify-end">
          <Select
            options={others.map((o) => ({ value: o.id, label: o.label }))}
            placeholder="Pick from every role"
            ariaLabel={`Any role on ${row.name}`}
            disabled={fetcher.state !== "idle"}
            onChange={(value) => {
              setShowAll(false);
              save(value);
            }}
          />
        </div>
      ) : null}
      <RoleError error={fetcher.data?.error} />
    </div>
  );
}

export function RolesSection({ roles }: { roles: RolesView }) {
  const fetcher = useFetcher<ActionData>();
  const [selected, setSelected] = useState(roles.selected);
  const pending = useRef<string[] | null>(null);
  const key = roles.selected.join(",");
  useEffect(() => {
    if (!pending.current) setSelected(roles.selected);
  }, [key]);
  const send = (ids: string[]) => fetcher.submit({ intent: "save-roles", domainIds: JSON.stringify(ids) }, { method: "post" });
  useEffect(() => {
    if (fetcher.state !== "idle" || !pending.current) return;
    const ids = pending.current;
    pending.current = null;
    send(ids);
  }, [fetcher.state]);
  const toggle = (id: string) => {
    const next = selected.includes(id) ? selected.filter((s) => s !== id) : [...selected, id];
    setSelected(next);
    if (fetcher.state === "idle") send(next);
    else pending.current = next;
  };
  const shown: RolesView = { ...roles, selected };
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-2">
        <span className="text-sm font-semibold text-foreground">Which roles did you have at DALI?</span>
        <div className="flex flex-wrap gap-2">
          {roles.coreLine ? (
            <ToggleChip on locked title={ON_RECORD} onToggle={() => {}}>
              Core
            </ToggleChip>
          ) : null}
          {roles.options.map((o) => (
            <ToggleChip
              key={o.id}
              on={selected.includes(o.id)}
              locked={roles.fixed.includes(o.id)}
              title={roles.fixed.includes(o.id) ? ON_RECORD : undefined}
              onToggle={() => toggle(o.id)}
            >
              {o.label}
            </ToggleChip>
          ))}
        </div>
        <RoleError error={fetcher.data?.error} />
      </div>
      <div className="flex flex-col">
        {roles.coreLine ? (
          <div className="py-2 text-[15px] font-semibold leading-[18px] text-foreground">{roles.coreLine}</div>
        ) : null}
        {roles.rows.map((row) => (
          <ProjectRow key={row.projectId} row={row} roles={shown} />
        ))}
      </div>
    </div>
  );
}

export function ReportCorrection({ className }: { className?: string }) {
  const fetcher = useFetcher<ActionData>();
  const [open, setOpen] = useState(false);
  const sent = fetcher.state === "idle" && fetcher.data?.ok === true;
  const { formClass } = useOsChrome();
  if (sent) {
    return (
      <p role="status" className={cn("text-sm text-muted-foreground", className)}>
        Sent to DALI staff, who update the record.
      </p>
    );
  }
  return (
    <div className={cn("flex flex-col gap-2", className)}>
      <button
        type="button"
        className="self-start text-sm font-bold text-os-accent-ink hover:text-os-accent-hover"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
      >
        {open ? "Cancel" : "Report a correction"}
      </button>
      {open ? (
        <fetcher.Form method="post" className={cn(formClass, "flex flex-col gap-2")}>
          <input type="hidden" name="intent" value="report-history" />
          <FormField
            label="What's wrong or missing?"
            name="note"
            multiline
            rows={3}
            maxLength={1000}
            placeholder="Also on Rauner Archive in 24W, as a designer."
          />
          <RoleError error={fetcher.data?.error} />
          <div className="flex items-center justify-between gap-3">
            <span className="text-sm text-os-muted">This goes to DALI staff, who update the record.</span>
            <Button type="submit" disabled={fetcher.state !== "idle"}>
              Send
            </Button>
          </div>
        </fetcher.Form>
      ) : null}
    </div>
  );
}
