import { useFetcher } from "react-router";
import { X } from "lucide-react";
import { Select } from "~/components/ui/floating";

export function SessionModules({
  sessionId,
  linkedIds,
  modules,
  finishedCount,
  studentCount,
}: {
  sessionId: string;
  linkedIds: string[];
  modules: { id: string; title: string }[];
  finishedCount: (moduleId: string) => number;
  studentCount: number;
}) {
  const fetcher = useFetcher();
  const pending = fetcher.formData ? fetcher.formData.getAll("moduleId").map(String) : null;
  const current = pending ?? linkedIds;
  const linked = modules.filter((m) => current.includes(m.id));
  const available = modules.filter((m) => !current.includes(m.id));

  const save = (ids: string[]) => {
    const body = new FormData();
    body.set("intent", "set-session-modules");
    body.set("sessionId", sessionId);
    for (const id of ids) body.append("moduleId", id);
    fetcher.submit(body, { method: "post" });
  };

  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="text-muted-foreground">Journey modules:</span>
      {linked.map((m) => (
        <span key={m.id} className="inline-flex items-center gap-1.5 rounded-full bg-muted px-3 py-1">
          <span className="text-foreground">{m.title}</span>
          {studentCount > 0 && (
            <span className="text-muted-foreground">
              {finishedCount(m.id)}/{studentCount} done
            </span>
          )}
          <button
            type="button"
            onClick={() => save(current.filter((id) => id !== m.id))}
            aria-label={`Unlink ${m.title} from this session`}
            className="text-muted-foreground transition-colors hover:text-destructive"
          >
            <X className="size-icon-sm" />
          </button>
        </span>
      ))}
      {linked.length === 0 && <span className="text-muted-foreground">None linked.</span>}
      {available.length > 0 && (
        <Select
          value=""
          onChange={(id) => save([...current, id])}
          placeholder="Link module"
          ariaLabel="Link a journey module"
          options={available.map((m) => ({ value: m.id, label: m.title }))}
          buttonClassName="inline-flex items-center gap-1 rounded-full bg-muted px-3 py-1 text-sm text-muted-foreground transition-colors hover:text-foreground" bare
        />
      )}
    </div>
  );
}
