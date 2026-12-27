import { useEffect, useState } from "react";
import type { Problem } from "~/journeys/lib/lab-lint";
import type { LabFiles } from "~/journeys/lib/types";

const LINT_DELAY_MS = 350;

export interface LintResult {
  /** The files the problems were found in; offsets only fit this text. */
  files: LabFiles;
  problems: Record<string, Problem[]>;
}

const EMPTY: LintResult = { files: {}, problems: {} };

export function useLabLint(files: LabFiles): LintResult {
  const [result, setResult] = useState<LintResult>(EMPTY);
  useEffect(() => {
    let stale = false;
    const timer = window.setTimeout(async () => {
      try {
        const { lintFiles } = await import("~/journeys/lib/lab-lint");
        const problems = lintFiles(files, (property, value) => CSS.supports(property, value));
        if (!stale) setResult({ files, problems });
      } catch (err) {
        console.error("lab lint failed", err);
      }
    }, LINT_DELAY_MS);
    return () => {
      stale = true;
      window.clearTimeout(timer);
    };
  }, [files]);
  return result;
}
