import { useCallback, useEffect, useRef, useState } from "react";
import { useSaveError } from "~/hooks/useSaveError";
import { focusQuietly } from "~/lib/focus-quietly";

const read = (form: HTMLFormElement) =>
  JSON.stringify([...new FormData(form)].map(([name, value]) => [name, typeof value === "string" ? value : value.name]));

/** The label's own name, without the hint, error or "Optional" that sit inside it. */
const nameOf = (label: HTMLLabelElement | undefined): string | null => {
  if (!label) return null;
  const texts = document.createTreeWalker(label, NodeFilter.SHOW_TEXT, (t) =>
    t.textContent?.trim() && !t.parentElement?.closest("select, button") ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP);
  const holder = texts.nextNode()?.parentNode;
  return holder ? [...holder.childNodes].filter((n) => n.nodeType === Node.TEXT_NODE).map((n) => n.textContent).join("") : null;
};

const labelOf = (form: HTMLFormElement, name: string): string | null => {
  const field = form.elements.namedItem(name);
  const el = field instanceof RadioNodeList ? field[0] : field;
  if (!(el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement)) return null;
  const label = el.getAttribute("aria-label") ?? nameOf(el.labels?.[0]);
  return label?.trim() || null;
};

const changedLabels = (form: HTMLFormElement, before: string): string[] => {
  const values = (text: string) => {
    const byName = new Map<string, string>();
    for (const [name, value] of JSON.parse(text) as [string, string][]) byName.set(name, `${byName.get(name) ?? ""}\n${value}`);
    return byName;
  };
  const from = values(before);
  const to = values(read(form));
  const names = [...new Set([...from.keys(), ...to.keys()])].filter((name) => from.get(name) !== to.get(name));
  const labels = names.map((name) => labelOf(form, name));
  return labels.some((label) => label === null) ? [] : (labels as string[]);
};

/**
 * Whether a form whose fields keep their own values differs from what was last
 * saved. Give the form `formRef` and `formKey`: `discard` remounts it, so each
 * field goes back to its default. `saving` is whether this form is being saved,
 * and `error` why the last save was refused, handed back for the bar until it is
 * discarded. `changed` holds the edited fields' labels, when each has one.
 */
export function useFormDirty({ saving, error }: { saving: boolean; error: string | null }) {
  const failed = error !== null;
  const [shownError, clearError] = useSaveError(error, saving);
  const ref = useRef<HTMLFormElement>(null);
  const baseline = useRef("");
  const submitted = useRef<string | null>(null);
  const wasSaving = useRef(false);
  const readFor = useRef(-1);
  const [version, setVersion] = useState(0);
  const [dirty, setDirty] = useState(false);
  const [changed, setChanged] = useState<string[]>([]);

  useEffect(() => {
    const form = ref.current;
    if (!form) return;
    const check = () => {
      const edited = read(form) !== baseline.current;
      setDirty(edited);
      if (!edited) return;
      const next = changedLabels(form, baseline.current);
      setChanged((prev) => (prev.join("\n") === next.join("\n") ? prev : next));
    };
    if (readFor.current === version) check();
    else {
      readFor.current = version;
      if (version > 0 && document.activeElement === document.body) focusQuietly(form);
      baseline.current = read(form);
      submitted.current = null;
      setDirty(false);
    }
    const submit = () => {
      submitted.current = read(form);
    };
    // A picker writes to a hidden input and a list adds or drops fields, and neither fires an event.
    const observer = new MutationObserver(check);
    observer.observe(form, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ["value"] });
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
  return { dirty, changed, discard, error: shownError, formRef: ref, formKey: version };
}
