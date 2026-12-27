import { useEffect, useState } from "react";
import { useFeatureFlag } from "~/components/FeatureFlags";
import { isAiEnvEnabled } from "./env";

export const BLOCKNOTE_AI_FLAG = "blocknote-ai" as const;

export type BlockNoteAiKit = typeof import("./blocknote-ai");

let loaded: BlockNoteAiKit | null = null;
let loading: Promise<BlockNoteAiKit> | null = null;

export function loadBlockNoteAi(): Promise<BlockNoteAiKit> {
  loading ??= import("./blocknote-ai").then(
    (kit) => (loaded = kit),
    (error: unknown) => {
      loading = null;
      throw error;
    },
  );
  return loading;
}

/**
 * BlockNote's AI for this mount: null when off (the surface doesn't opt in, the server has no key,
 * or the flag is off for this member), "loading" while its code downloads, then the loaded kit.
 */
export function useBlockNoteAi(aiEnabled: boolean | undefined): BlockNoteAiKit | null | "loading" {
  const on = useFeatureFlag(BLOCKNOTE_AI_FLAG) && (aiEnabled ?? false) && isAiEnvEnabled();
  const [kit, setKit] = useState<BlockNoteAiKit | null>(loaded);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!on || kit || failed) return;
    let live = true;
    loadBlockNoteAi().then(
      (next) => live && setKit(next),
      () => live && setFailed(true),
    );
    return () => {
      live = false;
    };
  }, [on, kit, failed]);

  if (!on || failed) return null;
  return kit ?? "loading";
}
