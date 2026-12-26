import { Tabs } from "~/components/ui/Tabs";
import { GripVertical, ImagePlus, Plus } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useToast } from "~/components/ui/toast";
import { Button } from "~/components/ui/Button";
import { FormField } from "~/components/ui/FormField";
import { useOutsideDismiss } from "~/components/ui/floating";
import { safeHref, type ComponentData } from "../kinds";
import { startItemDrag, reorderDirection, focusGrip } from "./reorder";
import { EditPopover, PopoverActions, PopoverError, ToneSwatches, useTriggerAnchor } from "./EditPopover";
import { IMAGE_UPLOAD_ACCEPT, uploadEditorImage } from "../../upload";

export function GalleryEditor({
  draft,
  setDraft,
  onSave,
  onClose,
}: {
  draft: ComponentData;
  setDraft: React.Dispatch<React.SetStateAction<ComponentData>>;
  onSave: (data: ComponentData) => void;
  onClose: () => void;
}) {
  const [sel, setSel] = useState<number | null>(null);
  const [subOpen, setSubOpen] = useState(!!draft.fields.subtitle);
  const [dragFrom, setDragFrom] = useState<number | null>(null);
  const [dragReady, setDragReady] = useState<number | null>(null);
  const [uploading, setUploading] = useState(false);
  const uploadTo = useRef<number | null>(null);
  const uploads = useRef(0);
  const itemsRef = useRef(draft.items);
  itemsRef.current = draft.items;
  const [linkError, setLinkError] = useState<string | null>(null);
  const [tab, setTab] = useState<"upload" | "link">("upload");
  const [focusNew, setFocusNew] = useState(false);
  const titleRefs = useRef<(HTMLInputElement | null)[]>([]);
  const { ref: pieceRef, anchor } = useTriggerAnchor<HTMLDivElement>(sel);
  const gridRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const toast = useToast();

  const setField = (key: string, value: string) => setDraft((d) => ({ ...d, fields: { ...d.fields, [key]: value } }));
  const setItem = (i: number, patch: Record<string, string>) =>
    setDraft((d) => ({ ...d, items: d.items.map((it, j) => (j === i ? { ...it, ...patch } : it)) }));
  const select = (i: number | null) => {
    setSel(i);
    setLinkError(null);
  };
  const move = (from: number, to: number) => {
    if (to < 0 || to >= draft.items.length || from === to) return;
    setDraft((d) => {
      const items = [...d.items];
      const [it] = items.splice(from, 1);
      items.splice(to, 0, it!);
      return { ...d, items };
    });
    const at = uploadTo.current;
    if (at === from) uploadTo.current = to;
    else if (at !== null && from < at && at <= to) uploadTo.current = at - 1;
    else if (at !== null && to <= at && at < from) uploadTo.current = at + 1;
    setSel((c) => (c === from ? to : c));
  };
  const remove = (i: number, piece: Record<string, string>) => {
    select(null);
    const at = uploadTo.current;
    const wasTarget = at === i;
    if (wasTarget) uploadTo.current = null;
    else if (at !== null && i < at) uploadTo.current = at - 1;
    setDraft((d) => ({ ...d, items: d.items.filter((_, j) => j !== i) }));
    const upload = uploads.current;
    const undo = () => {
      const now = uploadTo.current;
      const to = Math.min(i, itemsRef.current.length);
      if (wasTarget && upload === uploads.current) uploadTo.current = to;
      else if (now !== null && to <= now) uploadTo.current = now + 1;
      setDraft((d) => ({ ...d, items: [...d.items.slice(0, to), piece, ...d.items.slice(to)] }));
    };
    toast.error(<span className="font-medium text-destructive">Piece deleted</span>, {
      duration: 8000,
      actions: [{ label: "Undo", onClick: undo }],
    });
  };
  const tryDone = () => {
    if (uploading) return;
    const bad = draft.items.findIndex((it) => (it.href ?? "").trim() && !safeHref(it.href));
    if (bad >= 0) {
      setSel(bad);
      setLinkError("Enter a valid link, like https://… or mailto:…");
      return;
    }
    onSave({ ...draft, items: draft.items.filter((it) => it.title?.trim() || it.image?.trim() || it.byline?.trim()) });
  };

  useEffect(() => {
    if (!focusNew) return;
    titleRefs.current[draft.items.length - 1]?.focus();
    setFocusNew(false);
  }, [focusNew, draft.items.length]);

  useOutsideDismiss(sel !== null, ".dali-cmp-piece--edit", () => select(null));

  return (
    <div className="dali-cmp-gal-edit">
      <div className="dali-cmp-head">
        <input aria-label="Gallery title" value={draft.fields.title ?? ""} placeholder="Title" onChange={(e) => setField("title", e.target.value)} className="dali-cmp-title dali-cmp-bare" />
        {subOpen ? (
          <input aria-label="Subtitle" value={draft.fields.subtitle ?? ""} placeholder="Subtitle" autoFocus={!draft.fields.subtitle} onChange={(e) => setField("subtitle", e.target.value)} className="dali-cmp-sub dali-cmp-bare" />
        ) : (
          <button type="button" className="dali-cmp-mini dali-cmp-mini--flush self-start" onClick={() => setSubOpen(true)}>
            Add subtitle
          </button>
        )}
      </div>
      <div className="dali-cmp-foot">
        <button type="button" className="dali-cmp-mini dali-cmp-cancel" onClick={onClose}>
          Cancel
        </button>
        <Button className="dali-cmp-done" pending={uploading} onClick={tryDone}>
          Done
        </Button>
      </div>

      <div ref={gridRef} className="dali-cmp-grid dali-cmp-grid--edit">
        {draft.items.map((it, i) => (
          <div
            key={i}
            ref={sel === i ? pieceRef : undefined}
            draggable={dragReady === i}
            className={`dali-cmp-piece dali-cmp-piece--edit dali-cmp-tone--${it.tone || "neutral"}${sel === i ? " dali-cmp-piece--selected" : ""}${dragFrom === i ? " dali-cmp-piece--dragging" : ""}`}
            onFocusCapture={() => sel !== i && select(i)}
            onKeyDown={(e) => {
              if (e.key === "Escape" && sel === i) {
                e.stopPropagation();
                select(null);
              } else {
                const dir = reorderDirection(e, ["ArrowLeft", "ArrowRight"]);
                if (dir) {
                  e.preventDefault();
                  move(i, i + dir);
                  focusGrip(gridRef.current, i + dir);
                }
              }
            }}
            onDragStart={(e) => {
              startItemDrag(e, i);
              setDragFrom(i);
            }}
            onDragOver={(e) => {
              if (dragFrom === null) return;
              e.preventDefault();
              if (dragFrom !== i) {
                move(dragFrom, i);
                setDragFrom(i);
              }
            }}
            onDrop={(e) => {
              e.preventDefault();
              setDragFrom(null);
              setDragReady(null);
            }}
            onDragEnd={() => {
              setDragFrom(null);
              setDragReady(null);
            }}
          >
            <button
              type="button"
              className="dali-cmp-piece__artbtn"
              aria-label={it.image ? `Change image for ${it.title || "piece"}` : `Add image for ${it.title || "piece"}`}
              disabled={uploading}
              onClick={() => {
                select(i);
                fileRef.current?.click();
              }}
            >
              {it.image ? <img className="dali-cmp-piece__art" src={it.image} alt="" /> : <span className="dali-cmp-piece__art" />}
              <span className="dali-cmp-piece__edithint" aria-hidden>
                <ImagePlus className="size-icon" />
              </span>
            </button>
            <button
              type="button"
              data-reorder-grip
              className="dali-cmp-piece__grip"
              aria-label={`Reorder ${it.title || "piece"}. Drag, or use the left and right arrow keys.`}
              onMouseDown={() => setDragReady(i)}
              onMouseUp={() => setDragReady(null)}
              onKeyDown={(e) => {
                if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
                  e.preventDefault();
                  e.stopPropagation();
                  move(i, i + (e.key === "ArrowLeft" ? -1 : 1));
                }
              }}
            >
              <GripVertical className="size-icon-sm" aria-hidden />
            </button>
            <input
              ref={(el) => {
                titleRefs.current[i] = el;
              }}
              aria-label={`Piece ${i + 1} title`}
              value={it.title ?? ""}
              placeholder="Title"
              onChange={(e) => setItem(i, { title: e.target.value })}
              className="dali-cmp-row__title dali-cmp-piece__titlefield"
            />
            <input
              aria-label={`Piece ${i + 1} credit`}
              value={it.byline ?? ""}
              placeholder="Credit"
              onChange={(e) => setItem(i, { byline: e.target.value })}
              className="dali-cmp-sub dali-cmp-piece__titlefield"
            />
            {sel === i && (
              <EditPopover anchor={anchor} excludeRef={pieceRef} ariaLabel={`Edit ${it.title || "piece"}`} onClose={() => select(null)}>
                <Tabs
                  size="sm"
                  label="Image source"
                  items={[
                    { label: "Upload", active: tab === "upload", onClick: () => setTab("upload") },
                    { label: "Link", active: tab === "link", onClick: () => setTab("link") },
                  ]}
                />
                {tab === "upload" ? (
                  <div className="flex items-center gap-2">
                    <Button variant="secondary" pending={uploading} onClick={() => fileRef.current?.click()}>
                      <ImagePlus className="size-icon-sm" aria-hidden />
                      {it.image ? "Replace image" : "Upload image"}
                    </Button>
                    {it.image && (
                      <Button variant="ghost" size="sm" onClick={() => setItem(i, { image: "" })}>
                        Remove image
                      </Button>
                    )}
                  </div>
                ) : (
                  <FormField label="Image link" labelHidden type="url" inputMode="url" value={it.image ?? ""} placeholder="Paste an image link" onChange={(v) => setItem(i, { image: v })} />
                )}
                <FormField
                  label="Opens"
                  type="url"
                  inputMode="url"
                  value={it.href ?? ""}
                  placeholder="https://..."
                  invalid={!!linkError}
                  onChange={(v) => {
                    setLinkError(null);
                    setItem(i, { href: v });
                  }}
                />
                {linkError && <PopoverError>{linkError}</PopoverError>}
                <div className="flex flex-col gap-1.5">
                  <span className="text-sm font-semibold text-muted-foreground">Color</span>
                  <ToneSwatches label="Color" value={it.tone || "neutral"} onPick={(tn) => setItem(i, { tone: tn })} />
                </div>
                <PopoverActions
                  deleteLabel="Delete"
                  saveLabel="Done"
                  onSave={() => select(null)}
                  onDelete={() => remove(i, it)}
                />
              </EditPopover>
            )}
          </div>
        ))}
        <button
          type="button"
          className="dali-cmp-piece dali-cmp-piece--add"
          onClick={() => {
            const cycle = ["accent", "success", "warning", "danger", "neutral"];
            setSel(draft.items.length);
            setDraft((d) => ({ ...d, items: [...d.items, { image: "", title: "", byline: "", tone: cycle[d.items.length % cycle.length]!, href: "" }] }));
            setFocusNew(true);
          }}
        >
          <span className="dali-cmp-piece__art">
            <Plus className="size-icon-sm" aria-hidden />
            Add piece
          </span>
        </button>
      </div>
      <input
        ref={fileRef}
        type="file"
        accept={IMAGE_UPLOAD_ACCEPT}
        className="hidden"
        onChange={async (e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (!file || sel === null) return;
          uploadTo.current = sel;
          setUploading(true);
          try {
            const image = await uploadEditorImage(file);
            if (uploadTo.current !== null) setItem(uploadTo.current, { image });
          } catch {
            toast.error("Upload failed.");
          } finally {
            uploadTo.current = null;
            uploads.current += 1;
            setUploading(false);
          }
        }}
      />
    </div>
  );
}

