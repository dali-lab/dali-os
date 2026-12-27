import { useEffect, useRef, useState } from "react";
import { useFetcher } from "react-router";

/** A profile card's own save, which keeps the card open with what was typed until the server takes it. */
export function useCardSave() {
  const fetcher = useFetcher<{ error?: string } | null>();
  const formRef = useRef<HTMLFormElement | null>(null);
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submitted = useRef(false);
  useEffect(() => {
    if (fetcher.state !== "idle") {
      submitted.current = true;
      setError(null);
    } else if (submitted.current) {
      submitted.current = false;
      if (fetcher.data?.error) setError(fetcher.data.error);
      else setEditing(false);
    }
  }, [fetcher.state, fetcher.data]);
  return {
    Form: fetcher.Form,
    formRef,
    editing,
    setEditing(next: boolean) {
      setError(null);
      setEditing(next);
    },
    error,
    busy: fetcher.state !== "idle",
    save() {
      if (formRef.current) void fetcher.submit(formRef.current, { preventScrollReset: true });
    },
  };
}

export type CardSave = ReturnType<typeof useCardSave>;
