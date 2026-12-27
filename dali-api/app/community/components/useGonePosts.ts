import { useEffect, useState } from "react";
import { useFetchers } from "react-router";

// Later feed pages live in component state, not loader data, so a revalidation
// can't take out a post someone just deleted or reported from them.
export function useGonePosts(core: boolean) {
  const fetchers = useFetchers();
  const [gone, setGone] = useState<ReadonlySet<string>>(new Set());
  useEffect(() => {
    const ids = fetchers.flatMap((f) => {
      const intent = f.formData?.get("intent");
      const postId = f.formData?.get("postId");
      const landed = f.state !== "submitting" && (f.data as { ok?: boolean } | undefined)?.ok === true;
      const leaves = landed && (intent === "delete" || (intent === "report" && !core));
      return leaves && typeof postId === "string" ? [postId] : [];
    });
    if (ids.some((id) => !gone.has(id))) setGone(new Set([...gone, ...ids]));
  }, [fetchers, core, gone]);
  return gone;
}
