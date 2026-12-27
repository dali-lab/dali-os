import { useEffect, useRef } from "react";
import { useFetcher } from "react-router";

/** For a form in a dialog: posts to the page it is on, and closes once the save goes through. */
export function useCloseOnSave(onClose: () => void) {
  const { Form, state, data } = useFetcher<{ error?: string }>();
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    if (data && !data.error) close.current();
  }, [data]);
  const pending = state !== "idle";
  return { Form, pending, error: pending ? null : (data?.error ?? null) };
}
