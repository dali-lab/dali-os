import { Bell, SquareCheck } from "lucide-react";

export function TaskCardMedia({ task }: { task: { title: string; detail: string | null; project: boolean } }) {
  const Icon = task.project ? SquareCheck : Bell;
  return (
    <span className="relative z-[2] flex size-full flex-col items-center justify-center gap-1 px-3 py-2 text-center">
      <Icon className="size-icon-lg shrink-0 text-[var(--os-on-art-ink)] opacity-80" aria-hidden />
      <span className="line-clamp-2 w-full shrink-0 text-sm text-[var(--os-on-art-ink)]">{task.title}</span>
      {task.detail && <span className="w-full shrink-0 truncate text-xs text-[var(--os-on-art-ink)] opacity-60">{task.detail}</span>}
    </span>
  );
}
