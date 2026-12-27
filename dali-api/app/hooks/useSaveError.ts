import { useCallback, useEffect, useState } from "react";

/** A refused save's message, until the edits are discarded or another save starts. */
export function useSaveError(error: string | null, saving: boolean): [string | null, () => void] {
  const [cleared, setCleared] = useState(false);
  useEffect(() => {
    if (saving) setCleared(false);
  }, [saving]);
  return [cleared || saving ? null : error, useCallback(() => setCleared(true), [])];
}
