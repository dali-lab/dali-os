import type { ReactNode } from "react";
import type { useFetcher } from "react-router";
import { ChevronDown, Pencil, Plus, Trash2 } from "lucide-react";
import type { FormVersion } from "~/forms/components/FormDetail";
import { useOsChrome } from "~/components/os-chrome";
import { buttonClasses } from "~/components/ui/Button";
import type { useConfirmSubmit } from "~/components/ui/dialog";
import { Popover } from "~/components/ui/floating";
import { IconButton } from "~/components/ui/IconButton";
import { StatusTag } from "~/components/ui/Pill";
import { Z } from "~/components/ui/z";
import { cn } from "~/lib/cn";
import { formatDateTime } from "~/lib/display";

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** The draft and every saved version, newest first: open one, see its responses, or edit from it. */
export function FormVersionMenu({
  formId,
  versions,
  draftQuestionCount,
  currentLabel,
  selectedVersionId,
  editingDraft,
  tz,
  onOpenDraft,
  onNewVersion,
  onSelect,
  onResults,
  onEdit,
  deleteFetcher,
  confirmSubmit,
  live,
}: {
  formId: string;
  versions: FormVersion[];
  draftQuestionCount: number | null;
  currentLabel: ReactNode;
  selectedVersionId: string | null;
  editingDraft: boolean;
  tz: string;
  onOpenDraft: () => void;
  onNewVersion: () => void;
  onSelect: (v: FormVersion) => void;
  onResults: (v: FormVersion) => void;
  onEdit: (v: FormVersion) => void;
  deleteFetcher: ReturnType<typeof useFetcher<{ ok?: boolean; error?: string }>>;
  confirmSubmit: ReturnType<typeof useConfirmSubmit>;
  live: boolean;
}) {
  const { popover } = useOsChrome();
  const latestId = versions[versions.length - 1]?.id;
  const rowClass = (active: boolean) =>
    cn(
      "w-full text-left px-3 py-2.5 rounded-os-item transition-colors",
      active ? "bg-os-accent-ink/15" : "hover:bg-muted",
    );
  return (
    <Popover
      ariaLabel="Versions"
      panelClassName={cn(
        `${Z.popover} w-80 max-w-[calc(100vw-2rem)] overflow-y-auto overflow-x-hidden p-2 focus:outline-none`,
        popover,
      )}
      trigger={
        <button
          type="button"
          data-form-versions=""
          className="-mx-1.5 inline-flex min-w-0 items-center gap-1 rounded-md px-1.5 py-0.5 text-left text-sm text-muted-foreground transition-colors hover:bg-os-hover hover:text-foreground"
        >
          {currentLabel}
          <ChevronDown className="size-icon-sm shrink-0" aria-hidden />
        </button>
      }
    >
      {(close) => (
        <div className="flex flex-col gap-1">
          {draftQuestionCount !== null ? (
            <button
              type="button"
              onClick={() => {
                onOpenDraft();
                close();
              }}
              className={rowClass(editingDraft)}
            >
              <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
                <Pencil className="size-icon-sm text-os-accent-ink" />
                Draft
              </div>
              <div className="text-xs text-muted-foreground mt-0.5">
                {count(draftQuestionCount, "question", "questions")}, saved automatically
              </div>
            </button>
          ) : (
            versions.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  onNewVersion();
                  close();
                }}
                className={cn(rowClass(false), "flex items-center gap-2 text-sm font-semibold text-foreground")}
              >
                <Plus className="size-icon text-os-accent-ink" />
                New version
              </button>
            )
          )}
          {versions.length > 0 && <div className="h-px bg-muted my-1" />}
          {versions.length === 0 && (
            <p className="px-3 py-2 text-sm text-muted-foreground">No versions yet.</p>
          )}
          {[...versions].reverse().map((v) => (
            <div key={v.id} className={cn(rowClass(v.id === selectedVersionId), "group")}>
              <button
                type="button"
                onClick={() => {
                  onSelect(v);
                  close();
                }}
                className="w-full text-left"
              >
                <span className="flex items-center gap-2">
                  <span className="text-sm font-semibold text-foreground">Version {v.versionNumber}</span>
                  {live && v.id === latestId && <StatusTag word="Live" />}
                </span>
                <span className="mt-0.5 block text-xs text-muted-foreground">
                  {`${count(v.questions.length, "question", "questions")}, saved by ${v.createdByName}, ${formatDateTime(v.createdAt, tz)}`}
                </span>
              </button>
              <div className="mt-2 flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    onResults(v);
                    close();
                  }}
                  className={buttonClasses("secondary", "sm")}
                >
                  {count(v.submissionCount, "response", "responses")}
                </button>
                <IconButton
                  label={`Edit version ${v.versionNumber}`}
                  tooltip="Edit in a draft"
                  icon={Pencil}
                  className="ml-auto"
                  onClick={() => {
                    onEdit(v);
                    close();
                  }}
                />
                {!v.locked && (
                    <deleteFetcher.Form
                      method="post"
                      onSubmit={confirmSubmit({
                        title: `Delete version ${v.versionNumber}?`,
                        description:
                          "This version has no responses yet. Deleting it can't be undone.",
                        confirmLabel: "Delete",
                        tone: "destructive",
                      })}
                    >
                      <input type="hidden" name="intent" value="delete-version" />
                      <input type="hidden" name="id" value={formId} />
                      <input type="hidden" name="versionId" value={v.id} />
                      <IconButton type="submit" label={`Delete version ${v.versionNumber}`} icon={Trash2} tone="destructive" />
                    </deleteFetcher.Form>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </Popover>
  );
}

