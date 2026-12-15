import { useEffect, useRef, useState } from "react";
import { Link, useFetcher } from "react-router";
import { Plus, X } from "lucide-react";
import { useOsChrome } from "~/components/os-chrome";
import { buttonClasses } from "~/components/ui/Button";
import { Select, Tooltip } from "~/components/ui/floating";
import { useDialog } from "~/components/ui/dialog";
import { formatVersionName, type VersionLabelInput } from "~/lib/formatVersion";
import { DomainSubRow, SubRowEmpty, SubRowVersion } from "./DomainSubRow";
import { AlertIcon, rowTrigger } from "./SetupCard";

export type DomainChallenge = {
  forms: ({ id: string; formId: string } & VersionLabelInput)[];
  /** Existing forms the lead can still link as a challenge. */
  pickable: { id: string; name: string }[];
};

/** Pick an existing form as a challenge, or start a new one. */
export function ChallengeFormPicker({ pickable, onAdd, onCancel }: {
  pickable: { id: string; name: string }[];
  /** Called with the picked form's id, or nothing for a new form. */
  onAdd: (formId?: string) => void;
  onCancel: () => void;
}) {
  const { formTrigger } = useOsChrome();
  const small = buttonClasses("secondary", "sm");
  return (
    <div className="flex flex-wrap items-center gap-2">
      {pickable.length > 0 && (
        <div className="min-w-[14rem] flex-1">
          <Select
            ariaLabel="Challenge form"
            defaultValue=""
            placeholder="Pick a form"
            onChange={(id) => id && onAdd(id)}
            options={pickable.map((f) => ({ value: f.id, label: f.name }))}
            buttonClassName={rowTrigger(formTrigger)}
          />
        </div>
      )}
      <button type="button" onClick={() => onAdd()} className={small}>
        <Plus className="h-3.5 w-3.5" aria-hidden /> New form
      </button>
      <button type="button" onClick={onCancel} className={small}>
        Cancel
      </button>
    </div>
  );
}

// A domain's challenge forms on its setup row, each linking to its editor.
// Adding and removing follow the domain-lead page's rules (Draft only, and a
// form an applicant already picked stays), enforced server-side.
export function ChallengeLine({
  domainId,
  challenge,
  editable,
}: {
  domainId: string;
  challenge: DomainChallenge;
  /** The cycle is in Draft, so challenges can still be added or removed. */
  editable: boolean;
}) {
  const fetcher = useFetcher<{ error?: string; needsMove?: boolean }>();
  const dialog = useDialog();
  const busy = fetcher.state !== "idle";
  const [picking, setPicking] = useState(false);
  const small = buttonClasses("secondary", "sm");
  const tried = useRef<string | null>(null);
  const add = (formId?: string, allowMove?: boolean) => {
    setPicking(false);
    tried.current = formId ?? null;
    fetcher.submit(
      { intent: "create-challenge-form", domainId, ...(formId && { formId }), ...(allowMove && { allowMove: "1" }) },
      { method: "post", preventScrollReset: true },
    );
  };
  const refused = fetcher.state === "idle" ? fetcher.data : undefined;
  useEffect(() => {
    const triedId = tried.current;
    if (!refused?.needsMove || !triedId) return;
    void dialog
      .confirm({
        title: "Move this form here?",
        description: refused.error ?? "",
        confirmLabel: "Move it here",
        tone: "destructive",
      })
      .then((ok) => ok && add(triedId, true));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refused]);

  async function removeForm(cdfId: string, label: string) {
    const ok = await dialog.confirm({
      title: `Remove ${label} from this domain's challenge?`,
      description:
        "Applicants who haven't started it lose access. Anyone who already picked it keeps theirs.",
      confirmLabel: "Remove",
      tone: "destructive",
    });
    if (!ok) return;
    fetcher.submit({ intent: "remove-challenge-form", cdfId }, { method: "post", preventScrollReset: true });
  }

  return (
    <DomainSubRow
      label="Challenge"
      value={
        challenge.forms.length === 0 ? (
          <SubRowEmpty>None yet</SubRowEmpty>
        ) : (
          challenge.forms.map((f) => (
            <SubRowVersion key={f.id} version={f}>
              <Link to={`/forms/edit/${f.formId}`} className="min-w-0 truncate hover:underline">
                {formatVersionName(f)}
              </Link>
              {editable && (
                <Tooltip content="Remove">
                  <button
                    type="button"
                    disabled={busy}
                    aria-label={`Remove ${f.name}`}
                    onClick={() => void removeForm(f.id, formatVersionName(f))}
                    className="rounded-os-item p-0.5 text-os-grey hover:bg-os-container hover:text-foreground"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </Tooltip>
              )}
            </SubRowVersion>
          ))
        )
      }
      action={
        editable &&
        !picking && (
          <button type="button" disabled={busy} onClick={() => setPicking(true)} className={small}>
            <Plus className="h-3.5 w-3.5" aria-hidden /> {busy ? "Adding…" : "Add challenge"}
          </button>
        )
      }
      editor={
        editable &&
        (picking || (refused?.error && !refused.needsMove)) && (
          <>
            {picking && (
              <ChallengeFormPicker pickable={challenge.pickable} onAdd={(id) => add(id)} onCancel={() => setPicking(false)} />
            )}
            {refused?.error && !refused.needsMove && <p className="text-sm text-destructive">{refused.error}</p>}
          </>
        )
      }
    />
  );
}

/** Marks a domain that isn't ready yet; ready domains show nothing. */
export function NotReadyIcon() {
  return <AlertIcon label="Not ready" />;
}
