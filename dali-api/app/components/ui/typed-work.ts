import { useCallback, useEffect, useRef, type RefObject } from "react";

const TEXT_TYPES = new Set(["text", "email", "url", "tel", "number", "password"]);

function textField(target: EventTarget | null): HTMLElement | null {
  if (!(target instanceof HTMLElement)) return null;
  if (target instanceof HTMLTextAreaElement) return target.readOnly ? null : target;
  if (target instanceof HTMLInputElement) {
    const role = target.getAttribute("role");
    return TEXT_TYPES.has(target.type) && !target.readOnly && role !== "combobox" && role !== "searchbox" ? target : null;
  }
  return target.closest<HTMLElement>("[contenteditable='true']");
}

const read = (el: HTMLElement) =>
  el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement ? el.value : (el.textContent ?? "");

/** Whether someone typed in `container` and the text is still there. Search boxes don't count. */
export function useTypedWork(container: RefObject<HTMLElement | null>, active: boolean) {
  const before = useRef(new Map<HTMLElement, string>());
  const edited = useRef(new Set<HTMLElement>());

  useEffect(() => {
    const el = container.current;
    if (!active || !el) return;
    before.current = new Map();
    edited.current = new Set();
    const remember = (target: EventTarget | null) => {
      const field = textField(target);
      if (field && !edited.current.has(field)) before.current.set(field, read(field));
    };
    const onBefore = (e: Event) => remember(e.target);
    const onInput = (e: Event) => {
      const field = textField(e.target);
      if (field) edited.current.add(field);
    };
    if (el.contains(document.activeElement)) remember(document.activeElement);
    el.addEventListener("focusin", onBefore);
    el.addEventListener("beforeinput", onBefore);
    el.addEventListener("input", onInput);
    return () => {
      el.removeEventListener("focusin", onBefore);
      el.removeEventListener("beforeinput", onBefore);
      el.removeEventListener("input", onInput);
    };
  }, [container, active]);

  return useCallback(
    () => [...edited.current].some((field) => field.isConnected && read(field) !== (before.current.get(field) ?? "")),
    [],
  );
}
