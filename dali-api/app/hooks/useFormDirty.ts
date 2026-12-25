import { useCallback, useEffect, useRef, useState } from "react";
import { useSaveError } from "~/hooks/useSaveError";
import { focusQuietly } from "~/lib/focus-quietly";

const read = (form: HTMLFormElement) =>
  JSON.stringify([...new FormData(form)].map(([name, value]) => [name, typeof value === "string" ? value : value.name]));

/**
 * Whether a form whose fields keep their own values differs from what was last
 * saved. Give the form `formRef` and `formKey`: `discard` remounts it, so each
 * field goes back to its default. `saving` is whether this form is being saved,
 * and `error` why the last save was refused, handed back for the bar until it is discarded.
 */
export function useFormDirty({ saving, error }: { saving: boolean; error: string | null }) {
  const failed = error !== null;
  const [shownError, clearError] = useSaveError(error, saving);
  const ref = useRef<HTMLFormElement>(null);
  const baseline = useRef("");
  const submitted = useRef<string | null>(null);
  const wasSaving = useRef(false);
  const [version, setVersion] = useState(0);
  const [dirty, setDirty] = useState(false);

  useEffect(() => {
    const form = ref.current;
    if (!form) return;
    if (version > 0 && document.activeElement === document.body) focusQuietly(form);
    baseline.current = read(form);
    submitted.current = null;
    setDirty(false);
    const check = () => setDirty(read(form) !== baseline.current);
    const submit = () => {
      submitted.current = read(form);
    };
    // A picker writes to a hidden input and a list adds or drops fields, and neither fires an event.
    const observer = new MutationObserver(check);
    observer.observe(form, { subtree: true, childList: true, attributes: true, attributeFilter: ["value"] });
    form.addEventListener("input", check);
    form.addEventListener("change", check);
    form.addEventListener("submit", submit);
    return () => {
      observer.disconnect();
      form.removeEventListener("input", check);
      form.removeEventListener("change", check);
      form.removeEventListener("submit", submit);
    };
  }, [version]);

  useEffect(() => {
    const finished = wasSaving.current && !saving;
    wasSaving.current = saving;
    if (!finished || submitted.current === null) return;
    if (!failed) {
      baseline.current = submitted.current;
      if (ref.current) setDirty(read(ref.current) !== baseline.current);
    }
    submitted.current = null;
  }, [saving, failed]);

  const discard = useCallback(() => {
    clearError();
    setVersion((v) => v + 1);
  }, [clearError]);
  return { dirty, discard, error: shownError, formRef: ref, formKey: version };
}
