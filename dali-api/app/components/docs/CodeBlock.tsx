import { Copy } from "lucide-react";
import { copyText } from "~/lib/clipboard";
import { useToast } from "~/components/ui/toast";

const LANGUAGE_LABELS: Record<string, string> = {
  js: "JavaScript",
  javascript: "JavaScript",
  ts: "TypeScript",
  typescript: "TypeScript",
  tsx: "TSX",
  json: "JSON",
  bash: "Shell",
  sh: "Shell",
  shell: "Shell",
  python: "Python",
  sql: "SQL",
  prisma: "Prisma",
  yaml: "YAML",
  diff: "Diff",
  http: "HTTP",
};

export function languageLabel(language: string | null): string {
  if (!language) return "Text";
  return LANGUAGE_LABELS[language.toLowerCase()] ?? language;
}

export function CodeBlock({ code, language }: { code: string; language: string | null }) {
  const toast = useToast();
  const copy = async () => {
    if (await copyText(code)) toast.success("Copied");
    else toast.error("Couldn't copy. Select the text and copy it instead.");
  };
  return (
    <figure className="my-4 overflow-hidden rounded-xl border border-border bg-card">
      <figcaption className="flex h-9 items-center justify-between border-b border-border px-3.5">
        <span className="text-sm font-semibold text-muted-foreground">{languageLabel(language)}</span>
        <button
          type="button"
          onClick={copy}
          className="flex items-center gap-1.5 text-sm font-semibold text-os-accent-ink hover:text-os-accent-hover"
        >
          <Copy className="size-icon-sm" aria-hidden />
          Copy
        </button>
      </figcaption>
      <pre className="overflow-x-auto px-4 py-3.5 font-mono text-sm leading-[21px] text-foreground">
        <code>{code}</code>
      </pre>
    </figure>
  );
}
