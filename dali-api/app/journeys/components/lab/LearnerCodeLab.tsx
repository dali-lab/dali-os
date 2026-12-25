import { useCallback, useEffect, useRef, useState } from "react";
import { useFetcher } from "react-router";
import { useToast } from "~/components/ui/toast";
import { sameContent } from "~/journeys/lib/journey";
import type { LabSite } from "~/journeys/lib/lab-site.server";
import { labSitePath } from "~/journeys/lib/paths";
import type { LabFiles } from "~/journeys/lib/types";
import { LabIDE, type LabIDEProps } from "./LabIDE";

const SAVE_DELAY_MS = 800;
const OFFLINE_RETRY_MS = 5000;

/** The learner's own code lab. Files autosave, and the saved copy is what their site link shows. */
export function LearnerCodeLab({
  moduleId,
  saved,
  onExit,
  onComplete,
  ...ide
}: Omit<LabIDEProps, "savedFiles" | "onFilesChange" | "site"> & { moduleId: string; saved: LabSite | null }) {
  const toast = useToast();
  const saver = useFetcher<{ ok: boolean; offline?: boolean; error?: string; siteId?: string }>();
  const [startFiles] = useState(saved?.files);
  const [files, setFiles] = useState<LabFiles>(saved?.files ?? ide.lab.files);
  const [lastSent, setLastSent] = useState<LabFiles | null>(saved?.files ?? null);
  const siteIdRef = useRef(saved?.id);
  if (saver.data?.siteId) siteIdRef.current = saver.data.siteId;
  const siteId = siteIdRef.current;
  const dirty = lastSent === null || !sameContent(files, lastSent);
  const idle = saver.state === "idle";

  const save = useCallback(() => {
    setLastSent(files);
    void saver.submit({ intent: "lab-files-save", moduleId, files: JSON.stringify(files) }, { method: "post" });
  }, [files, moduleId, saver]);
  const saveRef = useRef(save);
  saveRef.current = save;

  useEffect(() => {
    if (!dirty || !idle) return;
    const timer = window.setTimeout(() => saveRef.current(), lastSent === null ? 0 : SAVE_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [files, dirty, idle, lastSent]);

  const failed = idle && saver.data?.ok === false;
  const offline = failed && saver.data?.offline === true;

  useEffect(() => {
    if (!offline) return;
    const timer = window.setTimeout(() => saveRef.current(), OFFLINE_RETRY_MS);
    return () => window.clearTimeout(timer);
  }, [offline, saver.data]);

  useEffect(() => {
    if (idle && saver.data && !saver.data.ok && !saver.data.offline) toast.error(saver.data.error ?? "Your code didn't save. Try again.");
  }, [idle, saver.data, toast]);

  const leaving = (then: () => void) => () => {
    if (dirty || failed) save();
    then();
  };

  const status = offline ? "offline" : dirty || !idle ? "saving" : failed ? "failed" : "saved";

  return (
    <LabIDE
      {...ide}
      savedFiles={startFiles}
      onFilesChange={setFiles}
      onExit={leaving(onExit)}
      onComplete={leaving(onComplete)}
      site={{ url: siteId ? `${window.location.origin}${labSitePath(siteId)}` : null, status }}
    />
  );
}
