import { useCallback } from "react";
import { useSearchParamState } from "~/hooks/useSearchParamState";
import { initialRecordTab, type RecordTab } from "./record-tab";

export function useRecordTab(): [RecordTab, (next: RecordTab) => void] {
  const [raw, setRaw] = useSearchParamState("tab");
  const set = useCallback((next: RecordTab) => setRaw(next === "overview" ? "" : next), [setRaw]);
  return [initialRecordTab(raw || null), set];
}
