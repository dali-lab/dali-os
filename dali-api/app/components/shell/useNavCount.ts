import { useEffect } from "react";
import { useFetcher } from "react-router";

export function useNavCount(url: string, enabled: boolean, refreshKey: string): number {
  const fetcher = useFetcher<{ count?: number }>({ key: `nav-count:${url}` });
  useEffect(() => {
    if (enabled) fetcher.load(url);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url, enabled, refreshKey]);
  return enabled ? (fetcher.data?.count ?? 0) : 0;
}
