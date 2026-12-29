import { isComposing } from "~/components/ui/composing";
import { useUserTimeZone } from "~/hooks/useUserTimeZone";
import { formatDateTime } from "~/lib/display";
import { SkeletonRows, SkeletonText } from "~/components/ui/Skeleton";
import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "~/components/ui/Button";
import { X, Tag, Pencil, Check, X as XIcon } from "lucide-react";
import { Modal } from "~/components/Modal";
import { useDialog } from "~/components/ui/dialog";
import { useToast } from "~/components/ui/toast";
import { Tooltip, InfoTip } from "~/components/ui/floating";
import { Pill } from "~/components/ui/Pill";
import { Segmented } from "~/components/ui/Segmented";
import { Select } from "~/components/ui/floating";
import { AUTOMATIC_VERSION_LABELS } from "~/collab/version-labels";
import { versionSourceLabel, versionSourceTag } from "~/collab/version-sources";
import { VersionChanges, changeSummary, useVersionChanges, type CompareWith } from "./VersionChanges";
import { relativeTime } from "~/lib/relative-time";
import { TextInput } from "~/components/ui/TextInput";

interface Author {
  id: string;
  name: string;
}

interface VersionListItem {
  id: string;
  createdAt: string;
  label: string | null;
  plainTextPreview: string;
  authors: Author[];
  sources: string[];
}

interface VersionDetail {
  id: string;
  createdAt: string;
  label: string | null;
  plainText: string;
  html: string;
  authors: Author[];
  sources: string[];
}

interface VersionHistoryPanelProps {
  documentName: string;
  canEdit: boolean;
  onClose: () => void;
}

const POLL_INTERVAL_MS = 30_000;

function authorLabel(authors: Author[]): string {
  if (authors.length === 0) return "Unknown editor";
  if (authors.length === 1) return authors[0]!.name;
  if (authors.length === 2) return `${authors[0]!.name} & ${authors[1]!.name}`;
  return `${authors[0]!.name} & ${authors.length - 1} others`;
}

function creditLabel({ authors, sources }: { authors: Author[]; sources: string[] }): string {
  const used = sources.map(versionSourceLabel).filter((label) => label !== null);
  return used.length > 0 ? `${authorLabel(authors)} with ${used.join(" and ")}` : authorLabel(authors);
}

// Inline label editor shown when the user clicks the pencil/tag button on a
// version row. Submits on Enter or the checkmark; cancels on Escape or the X.
function InlineLabelEditor({
  initialValue,
  onSave,
  onCancel,
}: {
  initialValue: string;
  onSave: (label: string) => void;
  onCancel: () => void;
}) {
  const [value, setValue] = useState(initialValue);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
  }, []);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (isComposing(e)) return;
    if (e.key === "Enter") {
      e.preventDefault();
      onSave(value);
    } else if (e.key === "Escape") {
      e.preventDefault();
      onCancel();
    }
  };

  return (
    <div className="flex items-center gap-1 mt-1" onClick={(e) => e.stopPropagation()}>
      <TextInput
        ref={inputRef}
        size="sm"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={handleKeyDown}
        placeholder="Name this version…"
        maxLength={200}
        className="flex-1 px-1.5 py-0.5 text-xs"
      />
      <button
        type="button"
        onClick={() => onSave(value)}
        className="text-os-green rounded-md p-0.5 hover:bg-muted"
        aria-label="Save name"
      >
        <Check className="size-icon-sm" aria-hidden />
      </button>
      <button
        type="button"
        onClick={onCancel}
        className="text-muted-foreground hover:text-foreground rounded-md p-0.5 hover:bg-muted"
        aria-label="Cancel"
      >
        <XIcon className="size-icon-sm" aria-hidden />
      </button>
    </div>
  );
}

export function VersionHistoryPanel({ documentName, canEdit, onClose }: VersionHistoryPanelProps) {
  const tz = useUserTimeZone();
  const dialog = useDialog();
  const toast = useToast();
  const [versions, setVersions] = useState<VersionListItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<VersionDetail | null>(null);
  const [restoring, setRestoring] = useState(false);
  const [view, setView] = useState<"changes" | "document">("changes");
  const [against, setAgainst] = useState<CompareWith>("previous");
  const changes = useVersionChanges(view === "changes" ? selectedId : null, against);
  // Track which version row is being inline-edited (null = none).
  const [editingLabelId, setEditingLabelId] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const fetchList = useCallback(async () => {
    try {
      const res = await fetch(
        `/api/collab/versions?name=${encodeURIComponent(documentName)}`,
        { credentials: "same-origin" },
      );
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as VersionListItem[];
      setVersions(data);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load history");
    }
  }, [documentName]);

  // Initial load + light polling so newly-written snapshots show up while
  // the panel is open.
  useEffect(() => {
    fetchList();
    const t = setInterval(fetchList, POLL_INTERVAL_MS);
    return () => clearInterval(t);
  }, [fetchList]);

  // Fetch full content when a version is selected. Aborts any in-flight
  // request when the selection changes so out-of-order responses can't
  // overwrite the current preview.
  useEffect(() => {
    if (!selectedId) {
      setDetail(null);
      return;
    }
    abortRef.current?.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setDetail(null);
    fetch(`/api/collab/versions/${selectedId}`, {
      credentials: "same-origin",
      signal: ctrl.signal,
    })
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json();
      })
      .then((d: VersionDetail) => setDetail(d))
      .catch((e) => {
        if (e.name !== "AbortError") setError(e.message);
      });
    return () => ctrl.abort();
  }, [selectedId]);

  const handleRestore = useCallback(async () => {
    if (!selectedId) return;
    if (
      !(await dialog.confirm({
        title: "Restore this version?",
        description:
          "This replaces the current content for everyone. What's there now is saved as a version first, so you can go back.",
        confirmLabel: "Restore",
        tone: "destructive",
      }))
    ) {
      return;
    }
    setRestoring(true);
    try {
      const res = await fetch(`/api/collab/versions/${selectedId}`, {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ intent: "restore" }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Restore failed");
    } finally {
      setRestoring(false);
    }
  }, [selectedId, onClose, dialog]);

  // POST label to the server, then refresh the list and detail (if selected).
  const handleSaveLabel = useCallback(
    async (versionId: string, label: string) => {
      setEditingLabelId(null);
      try {
        const res = await fetch(`/api/collab/versions/${versionId}`, {
          method: "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ intent: "name", label }),
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const { label: saved } = (await res.json()) as { label: string | null };
        // Optimistically update the list so the UI reflects the change
        // without waiting for the next poll cycle.
        setVersions((prev) =>
          prev
            ? prev.map((v) => (v.id === versionId ? { ...v, label: saved } : v))
            : prev,
        );
        if (detail?.id === versionId) {
          setDetail((prev) => (prev ? { ...prev, label: saved } : prev));
        }
        toast.success(saved ? "Version named." : "Name cleared.");
      } catch (e) {
        setError(e instanceof Error ? e.message : "Failed to save name");
      }
    },
    [detail, toast],
  );

  const isNamed = (v: VersionListItem) => v.label !== null && !AUTOMATIC_VERSION_LABELS.includes(v.label);
  const namedVersions = versions?.filter(isNamed) ?? [];
  const autoVersions = versions?.filter((v) => !isNamed(v)) ?? [];

  function renderVersionRow(v: VersionListItem) {
    const isSelected = v.id === selectedId;
    const isEditingLabel = editingLabelId === v.id;

    return (
      <Tooltip
        key={v.id}
        content={formatDateTime(v.createdAt, tz)}
        placement="right"
      >
        <div
          className={`w-full text-left px-4 py-3 border-b border-border hover:bg-muted/50 cursor-pointer group ${
            isSelected ? "bg-os-accent-ink/5 hover:bg-os-accent-ink/5" : ""
          }`}
          onClick={() => {
            if (!isEditingLabel) setSelectedId(v.id);
          }}
        >
          <div className="flex items-start justify-between gap-1">
            <div className="flex-1 min-w-0">
              {v.label && (
                <div className="text-xs font-semibold text-os-accent-ink flex items-center gap-1 mb-0.5 truncate">
                  <Tag className="size-icon-sm shrink-0" aria-hidden />
                  {v.label}
                </div>
              )}
              <div className="text-xs font-medium text-foreground">
                {relativeTime(v.createdAt)}
              </div>
              <div className="text-xs text-muted-foreground mt-0.5">
                {authorLabel(v.authors)}
              </div>
            </div>
            {v.sources.map((source) => {
              const tag = versionSourceTag(source);
              return tag && <Pill key={source}>{tag}</Pill>;
            })}
            {canEdit && (
              <>
            <Tooltip content={v.label ? "Rename version" : "Name this version"} placement="right">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setEditingLabelId(isEditingLabel ? null : v.id);
                }}
                className={`shrink-0 p-0.5 rounded-md text-os-muted hover:text-foreground hover:bg-muted opacity-0 group-hover:opacity-100 touch:opacity-100 touch:p-2 transition-opacity ${
                  isEditingLabel || v.label ? "opacity-100" : ""
                } ${isSelected ? "opacity-100" : ""}`}
                aria-label={v.label ? "Rename version" : "Name this version"}
              >
                <Pencil className="size-icon-sm" aria-hidden />
              </button>
            </Tooltip>
              </>
            )}
          </div>
          {canEdit && isEditingLabel ? (
            <InlineLabelEditor
              initialValue={v.label ?? ""}
              onSave={(label) => handleSaveLabel(v.id, label)}
              onCancel={() => setEditingLabelId(null)}
            />
          ) : (
            v.plainTextPreview && (
              <div className="text-xs text-muted-foreground mt-1 line-clamp-2 whitespace-pre-wrap">
                {v.plainTextPreview}
              </div>
            )
          )}
        </div>
      </Tooltip>
    );
  }

  return (
    <Modal
      open
      onClose={onClose}
      labelledBy="version-history-title"
      disableEscape={restoring}
      containerClassName="os-surface w-[min(960px,92vw)] h-[min(640px,86dvh)] flex overflow-hidden flex-col sm:flex-row"
    >
      <>
        {/* Left: version list */}
        <div className="w-full sm:w-72 border-b sm:border-b-0 sm:border-r border-border flex flex-col max-h-[45%] sm:max-h-none" data-testid="version-list">
          <div className="px-4 py-3 border-b border-border flex items-center justify-between bg-muted/50">
            <h2 id="version-history-title" className="text-sm font-semibold text-foreground inline-flex items-center gap-1">
              Version history
              <InfoTip content="Snapshots are saved automatically every ~30 seconds while the document is being edited. Restoring a version replaces the current content for all viewers. Name a version to pin it." />
            </h2>
            <button
              type="button"
              onClick={onClose}
              className="text-os-muted hover:text-foreground rounded-lg p-2.5 hover:bg-muted"
              aria-label="Close"
            >
              <X className="size-icon-lg" aria-hidden />
            </button>
          </div>
          <div className="flex-1 overflow-y-auto">
            {versions === null && !error && (
              <SkeletonRows rows={5} label="Loading versions" className="px-4" />
            )}
            {versions !== null && versions.length === 0 && (
              <div className="p-4 text-sm text-muted-foreground">
                No saved versions yet. Edits are snapshotted every ~30 seconds.
              </div>
            )}
            {/* Named / pinned versions section */}
            {namedVersions.length > 0 && (
              <>
                <div className="px-4 py-1.5 text-xs font-semibold text-muted-foreground bg-muted/30 border-b border-border">
                  Named versions
                </div>
                {namedVersions.map(renderVersionRow)}
              </>
            )}
            {/* Auto-snapshots section */}
            {autoVersions.length > 0 && (
              <>
                {namedVersions.length > 0 && (
                  <div className="px-4 py-1.5 text-xs font-semibold text-muted-foreground bg-muted/30 border-b border-border">
                    Auto-saved
                  </div>
                )}
                {autoVersions.map(renderVersionRow)}
              </>
            )}
          </div>
        </div>

        {/* Right: preview + restore */}
        <div className="flex-1 flex flex-col min-w-0">
          {selectedId === null ? (
            <div className="flex-1 flex items-center justify-center text-sm text-os-muted">
              Select a version to preview.
            </div>
          ) : detail === null ? (
            <SkeletonText lines={6} label="Loading version" className="flex-1 p-6" />
          ) : (
            <>
              <div className="px-6 py-4 border-b border-border flex items-center justify-between gap-4 shrink-0">
                <div className="min-w-0">
                  {detail.label && (
                    <div className="text-xs font-semibold text-os-accent-ink flex items-center gap-1 mb-0.5">
                      <Tag className="size-icon-sm shrink-0" aria-hidden />
                      {detail.label}
                    </div>
                  )}
                  <div className="text-sm font-semibold text-foreground">
                    {formatDateTime(detail.createdAt, tz)}
                  </div>
                  <div className="text-xs text-muted-foreground mt-0.5">
                    {creditLabel(detail)}
                  </div>
                </div>
                {canEdit && (
                <Tooltip
                  content={restoring ? "Restoring. Wait until it finishes." : undefined}
                  variant="rich"
                >
                  <span>
                    <Button
                      onClick={handleRestore}
                      pending={restoring}
                      size="sm"
                    >
                      Restore this version
                    </Button>
                  </span>
                </Tooltip>
                )}
              </div>
              <div className="px-6 pt-4 flex flex-wrap items-center gap-x-3 gap-y-2 shrink-0">
                <Segmented
                  ariaLabel="Show"
                  value={view}
                  onChange={setView}
                  options={[
                    { value: "changes", label: "Changes" },
                    { value: "document", label: "Document" },
                  ]}
                />
                {view === "changes" && (
                  <>
                    <span className="text-xs text-muted-foreground">Compared with</span>
                    <Select<CompareWith>
                      ariaLabel="Compared with"
                      size="sm"
                      value={against}
                      onChange={setAgainst}
                      options={[
                        { value: "previous", label: "Previous version" },
                        { value: "current", label: "Current document" },
                      ]}
                    />
                    <span className="ml-auto text-xs text-muted-foreground" aria-live="polite">
                      {changes?.changes?.rows && changeSummary(changes.changes.rows)}
                    </span>
                  </>
                )}
              </div>
              <div className="flex-1 overflow-y-auto p-6">
                {view === "changes" ? (
                  <VersionChanges key={`${detail.id}:${against}`} result={changes} against={against} />
                ) : detail.html ? (
                  <div
                    className="bn-container prose prose-sm max-w-none text-foreground"
                    // The html is server-generated from trusted Y.Doc state — not
                    // user-typed freeform input — so XSS risk is equivalent to
                    // the existing export/preview paths.
                    dangerouslySetInnerHTML={{ __html: detail.html }}
                  />
                ) : detail.plainText ? (
                  <div className="whitespace-pre-wrap text-sm text-foreground font-mono leading-relaxed">
                    {detail.plainText}
                  </div>
                ) : (
                  <span className="text-os-muted italic text-sm">(empty)</span>
                )}
              </div>
            </>
          )}
          {error && (
            <div className="px-6 py-2 text-xs text-destructive border-t border-destructive/20 bg-destructive/10">
              {error}
            </div>
          )}
        </div>
      </>
    </Modal>
  );
}
