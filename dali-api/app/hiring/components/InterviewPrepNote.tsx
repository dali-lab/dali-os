import { Notice } from "~/components/ui/Notice";

/** What the leads asked the interviewers to look into. */
export function InterviewPrepNote({ children }: { children: string }) {
  return (
    <Notice tone="warning">
      <p className="text-xs font-semibold text-os-amber">Interview prep note</p>
      <p className="mt-1 whitespace-pre-wrap text-sm text-foreground">{children}</p>
      <p className="mt-1 text-xs text-muted-foreground">Set by leads during Initial delibs.</p>
    </Notice>
  );
}
