import { FileText } from "lucide-react";
import { BLANK_ANSWER } from "~/forms/lib/form-answers";
import { parseSkillsRating } from "~/lib/skills-rating";

export type AnswerFileLink = { name: string; key: string; href?: string | null };

export type AnswerValueProps = {
  value: string;
  files?: AnswerFileLink[];
  kind?: "url" | "skills";
};

export function uploadHref(key: string): string {
  return `/api/upload/raw?key=${encodeURIComponent(key)}`;
}

function SkillsGrid({ value }: { value: string }) {
  const ratings = Object.entries(parseSkillsRating(value));
  if (ratings.length === 0) return <span>{BLANK_ANSWER}</span>;
  return (
    <div className="grid grid-cols-2 gap-x-4 gap-y-1.5 sm:grid-cols-3">
      {ratings.map(([skill, rating]) => (
        <div key={skill} className="flex items-center justify-between gap-2">
          <span className="truncate text-sm text-foreground">{skill}</span>
          <span className="w-8 shrink-0 rounded-md border border-border bg-card py-0.5 text-center text-sm font-semibold text-foreground">
            {rating}
          </span>
        </div>
      ))}
    </div>
  );
}

const LINK = "break-all text-os-accent-ink underline-offset-2 hover:underline";

export function AnswerValue({ value, files, kind }: AnswerValueProps) {
  if (files?.length) {
    return (
      <span className="flex flex-col gap-1">
        {files.map((file) => {
          const href = file.href === undefined ? uploadHref(file.key) : file.href;
          return href ? (
            <a
              key={file.key}
              href={href}
              target="_blank"
              rel="noreferrer"
              className={`inline-flex items-center gap-1.5 ${LINK}`}
            >
              <FileText className="size-icon shrink-0" aria-hidden />
              {file.name}
            </a>
          ) : (
            <span key={file.key} className="inline-flex items-center gap-1.5 text-foreground">
              <FileText className="size-icon shrink-0 text-os-accent-ink" aria-hidden />
              {file.name}
            </span>
          );
        })}
      </span>
    );
  }
  if (!value.trim()) return <span>{BLANK_ANSWER}</span>;
  if (kind === "skills") return <SkillsGrid value={value} />;
  if (kind === "url" && /^https?:\/\//i.test(value)) {
    return (
      <a href={value} target="_blank" rel="noopener noreferrer" className={LINK}>
        {value}
      </a>
    );
  }
  return <>{value}</>;
}
