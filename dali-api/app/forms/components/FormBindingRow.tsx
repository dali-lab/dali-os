import { useEffect, useId, useRef, useState } from "react";
import { Link, useFetcher } from "react-router";
import { SEARCH_THRESHOLD, Select } from "~/components/ui/floating";
import { Button } from "~/components/ui/Button";
import { Toggle } from "~/components/ui/Toggle";
import { useConfirmSubmit, useDialog } from "~/components/ui/dialog";

type ActionResult = { ok?: boolean; error?: string; needsMove?: boolean };

export type BoundForm = { formId: string; published: boolean; hasVersion: boolean };
export type BindableForm = { id: string; name: string; published: boolean };

export function useOnSaved(fetcher: { state: string; data?: ActionResult }, onSaved?: () => void) {
  const [wasBusy, setWasBusy] = useState(false);
  useEffect(() => {
    if (fetcher.state !== "idle") setWasBusy(true);
    else if (wasBusy) {
      setWasBusy(false);
      if (!fetcher.data?.error) onSaved?.();
    }
  }, [fetcher.state, fetcher.data, wasBusy, onSaved]);
}

export function bindableFormOptions(forms: BindableForm[]) {
  return forms.map((f) => ({
    value: f.id,
    label: f.name,
    description: f.published ? undefined : "Unpublished",
  }));
}

export function FormBindingRow({
  title,
  description,
  binding,
  forms,
  action,
  bindIntent,
  clearIntent,
  fields,
  publishSlot,
  removeDescription,
  openNote,
  unpublishedNote,
  create,
  locked,
  onSaved,
  changeConfirm,
}: {
  title: string;
  description: string;
  binding: BoundForm | null;
  forms: BindableForm[];
  action?: string;
  bindIntent: string;
  /** Leave out where a binding can't be removed, only changed. */
  clearIntent?: string;
  fields?: Record<string, string>;
  publishSlot?: string;
  removeDescription?: string;
  /** Asked before switching an existing binding to another form. */
  changeConfirm?: { title: string; description: string };
  openNote?: string;
  unpublishedNote?: string;
  create?: { intent: string; label: string };
  locked?: string;
  onSaved?: () => void;
}) {
  const bindFormId = useId();
  const confirmSubmit = useConfirmSubmit();
  const { confirm } = useDialog();
  const bind = useFetcher<ActionResult>();
  const clear = useFetcher<ActionResult>();
  const publish = useFetcher<ActionResult>();
  const make = useFetcher<ActionResult>();
  useOnSaved(bind, onSaved);
  useOnSaved(clear, onSaved);
  useOnSaved(publish, onSaved);
  useOnSaved(make, onSaved);
  const needsMove = bind.state === "idle" && bind.data?.needsMove ? bind.data : null;
  const tried = useRef<string | null>(null);
  useEffect(() => {
    const triedFormId = tried.current;
    if (!needsMove || !triedFormId) return;
    void confirm({
      title: "Move this form here?",
      description: needsMove.error ?? "",
      confirmLabel: "Move",
      tone: "destructive",
    }).then((ok) => {
      if (ok) {
        bind.submit(
          { intent: bindIntent, formId: triedFormId, allowMove: "1", ...fields },
          { method: "post", action },
        );
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [needsMove]);
  const error =
    (needsMove ? null : bind.data?.error) ?? clear.data?.error ?? publish.data?.error ?? make.data?.error;
  const pendingPublished = publish.formData?.get("published");
  const published =
    pendingPublished != null ? pendingPublished === "1" : !!binding?.published;
  const openForm = binding && (
    <Link to={`/forms/edit/${binding.formId}`} className="shrink-0 px-1 text-sm font-semibold text-os-accent-ink hover:underline">
      Open form
    </Link>
  );
  const hidden = Object.entries(fields ?? {});

  return (
    <div className="flex flex-col gap-2">
      <div className="min-w-0">
        <p className="text-sm font-semibold text-foreground">{title}</p>
        <p className="text-sm text-muted-foreground">{description}</p>
      </div>
      {locked ? (
        <p className="text-sm text-muted-foreground">
          {locked} {openForm}
        </p>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <bind.Form
            id={bindFormId}
            method="post"
            action={action}
            className="min-w-0 flex-[1_1_220px]"
            onSubmit={(e) => {
              const id = new FormData(e.currentTarget).get("formId");
              tried.current = typeof id === "string" ? id : null;
              if (binding && changeConfirm) {
                void confirmSubmit({ ...changeConfirm, confirmLabel: "Use this form" })(e);
              }
            }}
          >
            <input type="hidden" name="intent" value={bindIntent} />
            {hidden.map(([name, value]) => (
              <input key={name} type="hidden" name={name} value={value} />
            ))}
            <Select
              name="formId"
              defaultValue={binding?.formId ?? ""}
              placeholder="Choose a form"
              emptyLabel="No forms yet"
              ariaLabel={title}
              options={bindableFormOptions(forms)}
              buttonClassName="w-full"
              searchable={forms.length > SEARCH_THRESHOLD}
              searchPlaceholder="Search forms"
              noMatchesLabel="No forms match"
            />
          </bind.Form>
          <div className="flex flex-wrap items-center gap-2">
            {openForm}
            <Button type="submit" form={bindFormId} variant="secondary" pending={bind.state !== "idle"}>
              {binding ? "Change" : "Use form"}
            </Button>
            {create && !binding && (
              <make.Form method="post" action={action}>
                <input type="hidden" name="intent" value={create.intent} />
                {hidden.map(([name, value]) => (
                  <input key={name} type="hidden" name={name} value={value} />
                ))}
                <Button type="submit" variant="secondary" pending={make.state !== "idle"}>
                  {create.label}
                </Button>
              </make.Form>
            )}
            {binding && clearIntent && (
              <clear.Form
                method="post"
                action={action}
                onSubmit={confirmSubmit({
                  title: `Remove the ${title.toLowerCase()}?`,
                  description: removeDescription ?? "",
                  confirmLabel: "Remove",
                  tone: "destructive",
                })}
              >
                <input type="hidden" name="intent" value={clearIntent} />
                {hidden.map(([name, value]) => (
                  <input key={name} type="hidden" name={name} value={value} />
                ))}
                <Button type="submit" variant="secondary" pending={clear.state !== "idle"}>
                  Remove
                </Button>
              </clear.Form>
            )}
          </div>
        </div>
      )}
      {publishSlot && binding?.hasVersion && (
        <Toggle
          tone="os"
          checked={published}
          disabled={publish.state !== "idle"}
          onChange={(e) =>
            publish.submit(
              { intent: "set-form-published", slot: publishSlot, published: e.currentTarget.checked ? "1" : "0" },
              { method: "post", action },
            )
          }
          label="Open for responses"
          description={published ? openNote : `Closed. ${unpublishedNote ?? ""}`.trim()}
        />
      )}
      {error && <p className="text-sm text-destructive">{error}</p>}
      {binding && !publishSlot && !binding.published && (
        <p className="text-sm text-os-amber">{unpublishedNote ?? "This form is unpublished."}</p>
      )}
      {binding && !binding.hasVersion && (
        <p className="text-sm text-os-amber">
          This form has no saved version yet. {unpublishedNote}
        </p>
      )}
    </div>
  );
}
