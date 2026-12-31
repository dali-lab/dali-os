import { useEffect, useRef, useState } from "react";
import { useActionData, useNavigation } from "react-router";

export function useCloseOnSave(onClose: () => void) {
  const saving = useNavigation().state !== "idle";
  const error = useActionData<{ error?: string }>()?.error;
  const [sent, setSent] = useState(false);
  const started = useRef(false);
  useEffect(() => {
    if (saving) {
      started.current = sent;
      return;
    }
    if (!started.current) return;
    started.current = false;
    if (!error) onClose();
  }, [saving, sent, error, onClose]);
  return { saving: saving && sent, error: sent && !saving ? error : undefined, onSubmit: () => setSent(true) };
}
