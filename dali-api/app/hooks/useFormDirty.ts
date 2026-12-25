import { useCallback, useEffect, useRef, useState } from "react";

const read = (form: HTMLFormElement) =>
  JSON.stringify([...new FormData(form)].map(([name, value]) => [name, typeof value === "string" ? value : value.name]));

/**
 * Whether a form whose fields keep their own values differs from what was last
 * saved. Give the form `formRef` and `formKey`: `discard` remounts it, so each
 * field goes back to its default. `saving` is whether this form is being saved,
 * and `failed` whether that save was refused.
 */
export function useFormDirty({ saving, failed }: { saving: boolean; failed: boolean }) {
  const ref = useRef<HTMLFormElement>(null);
  const baseline = useRef("");
  const submitted = useRef<string | null>(null);
  const wasSaving = useRef(false);
  const [version, setVersion] = useState(0);
  const [dirty, setDirty] = useState(false);

  useEffect(() => {
    const form = ref.current;
    if (!form) return;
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

  const discard = useCallback(() => setVersion((v) => v + 1), []);
  return { dirty, discard, formRef: ref, formKey: version };
}
