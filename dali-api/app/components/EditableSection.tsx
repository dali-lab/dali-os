import { Button, buttonClasses } from "~/components/ui/Button";
// Reusable "section with its own edit toggle" wrapper. Wraps a section
// header + body; the body gets a render-prop `editing` flag so it can swap
// between read-only and input rendering. Save/Cancel buttons appear in
// edit mode; the pencil button appears in read-only mode.
//
// Cancel reverts the form's inputs by remounting the body (a bumped key
// resets <input defaultValue> back to the initial value). Save submits the
// surrounding <Form> via useSubmit.
//
// Pages compose this around their existing per-intent forms: the body
// renders the same fields it did before, the only change is that the
// fields are inputs when `editing` and read-only spans otherwise. No
// changes are required to the route's action handlers.

import { useContext, useRef, useState, type ReactNode } from "react";
import { UNSAFE_DataRouterContext } from "react-router";
import { Pencil } from "lucide-react";
import { Tooltip } from "~/components/ui/floating";
import { useOsChrome } from "~/components/os-chrome";

type PageRouter = NonNullable<React.ContextType<typeof UNSAFE_DataRouterContext>>["router"];

function saveWasRefused(router: PageRouter | undefined): boolean {
  if (!router) return false;
  if (router.state.navigation.state !== "idle") return true;
  return Object.values(router.state.actionData ?? {}).some((data) => Boolean(data?.error));
}

export function EditableSection({
  title,
  icon,
  description,
  canEdit,
  children,
  onSave,
  className,
}: {
  title: string;
  /** Optional icon rendered before the title. Use a Lucide icon node sized
   *  to match the other section headers (`w-4 h-4`). */
  icon?: ReactNode;
  description?: string;
  /** Loader-determined permission. When false, no Edit button appears. */
  canEdit: boolean;
  /** Render-prop body. `editing` is true only when the section is in edit
   *  mode AND the user has permission. */
  children: (state: {
    editing: boolean;
    /** Stable per-edit-cycle id — use on a wrapping <div key={resetKey}> to
     *  force defaultValue inputs back to their initial values when Cancel
     *  is pressed. */
    resetKey: number;
  }) => ReactNode;
  /** Called when Save is clicked. Submit the section's form and return
   *  submit()'s promise: the section stays open until it settles, and keeps
   *  the typed values when the action answers with `{ error }`.
   *  Optional: a `canEdit={false}` section shows no Edit button, so it never
   *  has a Save to handle — it is using this component purely as a titled
   *  container. */
  onSave?: () => void | Promise<void>;
  /** Overrides the section's own dress. Left unset, the section wears the
   *  shell's default — a bordered card on the brand shell, a bare title over
   *  its content under dali.os. */
  className?: string;
}) {
  const { sectionShell, sectionTitle } = useOsChrome();
  const [editing, setEditing] = useState(false);
  // Bumped on Cancel so child inputs (which read defaultValue) remount and
  // pick up the original values again instead of keeping the user's typing.
  const [resetKey, setResetKey] = useState(0);
  const [busy, setBusy] = useState(false);
  const sectionRef = useRef<HTMLElement>(null);
  const router = useContext(UNSAFE_DataRouterContext)?.router;

  function cancel() {
    setResetKey((k) => k + 1);
    setEditing(false);
  }

  async function save() {
    const form = sectionRef.current?.closest("form") ?? sectionRef.current?.querySelector("form");
    if (form && !form.reportValidity()) return;
    setBusy(true);
    try {
      const saving = onSave?.();
      await saving;
      if (!saving || !saveWasRefused(router)) setEditing(false);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section ref={sectionRef} className={className ?? sectionShell}>
      <div className="flex items-start justify-between gap-2">
        <div>
          {/* The os design titles a section in plain text — the glyph belongs
              to its eyebrow-labelled settings panels, not here. */}
          <h2
            className={sectionTitle}
          >
            {title}
          </h2>
          {description && (
            <p className="text-xs text-muted-foreground mt-0.5">
              {description}
            </p>
          )}
        </div>
        {canEdit && (
          <div className="flex items-center gap-1.5 shrink-0">
            {editing ? (
              <>
                {/* The os design labels its buttons — a bare glyph pair reads
                    as toolbar chrome next to a 19px section title. */}
                <Tooltip content="Cancel" disabled={true}>
                  <button
                    type="button"
                    onClick={cancel}
                    disabled={busy}
                    aria-label="Cancel"
                    className="inline-flex items-center rounded-full px-3.5 py-1.5 text-sm font-semibold text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:opacity-60"
                  >
                    Cancel
                  </button>
                </Tooltip>
                <Tooltip content="Save changes" disabled={true}>
                  <Button
                    variant="primary"
                    onClick={() => void save()}
                    pending={busy}
                    aria-label="Save changes"
                  >
                    Save
                  </Button>
                </Tooltip>
              </>
            ) : (
              <Tooltip content={`Edit ${title}`} disabled={true}>
                <button
                  type="button"
                  onClick={() => setEditing(true)}
                  aria-label={`Edit ${title}`}
                  className={buttonClasses("secondary")}
                >
                  <Pencil className="size-icon-sm" />
                  Edit
                </button>
              </Tooltip>
            )}
          </div>
        )}
      </div>

      <div key={resetKey}>{children({ editing: editing && canEdit, resetKey })}</div>
    </section>
  );
}
