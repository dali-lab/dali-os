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
    <figure className="my-4 overflow-hidden rounded-xl border border-os-container bg-os-card">
      <figcaption className="flex h-9 items-center justify-between border-b border-os-container px-3.5">
        <span className="text-[13px] font-semibold text-os-grey">{languageLabel(language)}</span>
        <button
          type="button"
          onClick={copy}
          className="flex items-center gap-1.5 text-[13px] font-semibold text-os-accent hover:text-os-accent-hover"
        >
          <Copy size={14} aria-hidden />
          Copy
        </button>
      </figcaption>
      <pre className="overflow-x-auto px-4 py-3.5 font-mono text-[13px] leading-[21px] text-os-fg">
        <code>{code}</code>
      </pre>
    </figure>
  );
}
