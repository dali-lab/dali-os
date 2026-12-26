import { lazy, Suspense, useRef, useState } from "react";
import { FileCode2 } from "lucide-react";
import type { Problem } from "~/journeys/lib/lab-lint";
import type { LabFiles } from "~/journeys/lib/types";
import type { CodeEditorHandle } from "./CodeEditor";
import { EditorStatus, type Cursor } from "./EditorStatus";
import { EditorTabs } from "./EditorTabs";
import { LabProblems } from "./LabProblems";
import { useLabLint } from "./useLabLint";

const CodeEditor = lazy(() => import("./CodeEditor"));
const NO_PROBLEMS: Problem[] = [];

export function EditorPane({
  files,
  tabs,
  activePath,
  onSelect,
  onClose,
  onChange,
}: {
  files: LabFiles;
  tabs: string[];
  activePath: string | null;
  onSelect: (path: string) => void;
  onClose: (path: string) => void;
  onChange: (path: string, value: string) => void;
}) {
  const editorRef = useRef<CodeEditorHandle>(null);
  const [cursor, setCursor] = useState<Cursor>({ line: 1, column: 1, selected: 0 });
  const lint = useLabLint(files);
  const code = activePath ? (files[activePath] ?? "") : "";
  const checked = activePath ? lint.files[activePath] : undefined;
  const problems = (activePath && lint.problems[activePath]) || NO_PROBLEMS;
  const withErrors = new Set(
    Object.entries(lint.problems)
      .filter(([, found]) => found.some((p) => p.severity === "error"))
      .map(([path]) => path),
  );

  return (
    <section aria-label="Code editor" className="flex h-full min-w-0 flex-col bg-os-well">
      {tabs.length > 0 && <EditorTabs tabs={tabs} activePath={activePath} onSelect={onSelect} onClose={onClose} withErrors={withErrors} />}
      {activePath ? (
        <>
          <p className="shrink-0 truncate border-b border-border px-4 py-1.5 font-mono text-xs text-os-muted">
            {activePath}
          </p>
          <div className="min-h-0 flex-1">
            <Suspense fallback={<pre className="h-full overflow-hidden p-4 font-mono text-sm leading-6 text-muted-foreground">{code}</pre>}>
              <CodeEditor
                path={activePath}
                value={code}
                files={files}
                problems={checked === code ? problems : null}
                onChange={onChange}
                onCursor={setCursor}
                handleRef={editorRef}
              />
            </Suspense>
          </div>
          <LabProblems code={checked ?? ""} problems={problems} onSelect={(p) => editorRef.current?.goTo(p.from, p.to)} />
          <EditorStatus path={activePath} cursor={cursor} problems={problems} />
        </>
      ) : (
        <div className="grid flex-1 place-items-center p-6 text-center">
          <div>
            <FileCode2 className="mx-auto h-8 w-8 text-os-muted" aria-hidden />
            <p className="mt-3 text-sm text-muted-foreground">Open a file from the explorer to start editing.</p>
          </div>
        </div>
      )}
    </section>
  );
}
