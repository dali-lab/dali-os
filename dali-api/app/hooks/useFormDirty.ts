import { useCallback, useEffect, useRef, useState } from "react";

const read = (form: HTMLFormElement) =>
  JSON.stringify([...new FormData(form)].map(([name, value]) => [name, typeof value === "string" ? value : value.name]));

/**
 * Whether a form whose fields keep their own values differs from what was
 * saved. Give it `formRef` and `formKey`: `discard` remounts it, so each field
 * goes back to its default. `saved` is the saved data, so a finished save clears it.
 */
export function useFormDirty(saved: unknown) {
  const ref = useRef<HTMLFormElement>(null);
  const [version, setVersion] = useState(0);
  const [dirty, setDirty] = useState(false);
  const savedKey = JSON.stringify(saved);

  useEffect(() => {
    const form = ref.current;
    if (!form) return;
    const start = read(form);
    setDirty(false);
    const check = () => setDirty(read(form) !== start);
    // A picker writes to a hidden input, which fires no event.
    const observer = new MutationObserver(check);
    observer.observe(form, { subtree: true, attributes: true, attributeFilter: ["value"] });
    form.addEventListener("input", check);
    form.addEventListener("change", check);
    return () => {
      observer.disconnect();
      form.removeEventListener("input", check);
      form.removeEventListener("change", check);
    };
  }, [version, savedKey]);

  const discard = useCallback(() => setVersion((v) => v + 1), []);
  return { dirty, discard, formRef: ref, formKey: version };
}
