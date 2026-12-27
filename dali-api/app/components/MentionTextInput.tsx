import { isComposing } from "~/components/ui/composing";
import { Z } from "~/components/ui/z";
import {
  useImperativeHandle,
  useRef,
  useState,
  type ChangeEvent,
  type KeyboardEvent,
  type Ref,
} from "react";
import { autoUpdate, flip, FloatingPortal, offset, shift, size as fitSize, useFloating } from "@floating-ui/react";
import { cn } from "~/lib/cn";
import { TextArea } from "~/components/ui/TextArea";
import { TextInput } from "~/components/ui/TextInput";
import type { FieldSize, FieldVariant } from "~/components/ui/field-styles";
import { OS_SURFACE_CLASS } from "~/components/ui/floating/styles";
import { mentionUserCache, type MentionUser } from "~/lib/mention-search";
import { searchWithCache } from "~/lib/search-cache";

export type { MentionUser } from "~/lib/mention-search";

// A plain <textarea>/<input> with an @-mention autocomplete dropdown, for
// composers that aren't rich-text editors (comment + reply boxes). The stored
// value is plain text with "@handle" tokens — the server parses those
// (extractHandlesFromText) to notify, so no rich node model is needed here.

// Find an active "@query" token ending at the caret. Only fires when the "@" is
// at the start or preceded by whitespace, so emails ("a@b") don't trigger it.
function activeMention(text: string, caret: number): { start: number; query: string } | null {
  const before = text.slice(0, caret);
  const m = /(^|\s)@([a-zA-Z0-9_]*)$/.exec(before);
  if (!m) return null;
  const query = m[2] ?? "";
  return { start: caret - query.length - 1, query };
}

// Re-export the shared segment types and helpers from the server-safe module
// so callers can import them from either location.
export type {
  TextSegment,
  MentionSegment,
  BodySegment,
} from "~/lib/comment-body";
export { parseBodySegments, segmentsToPlainText, segmentMentionUserIds } from "~/lib/comment-body";

/** Imperative handle for composers that drive the input from a toolbar
 *  button (the minimal comment composer's "@" affordance). */
export type MentionInputHandle = {
  focus: () => void;
  /** Inserts an "@" at the caret and opens the mention dropdown. */
  insertMentionTrigger: () => void;
  /**
   * Returns the resolved mention map (handle → userId) from the most recent
   * typeahead insertion, so the caller can build bodyJson segments. Only
   * handles the user actually selected from the dropdown are in this map.
   */
  getMentionMap: () => Map<string, string>;
};

type Props = {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  /** Accessible name, for a field with no visible label. */
  ariaLabel?: string;
  disabled?: boolean;
  autoFocus?: boolean;
  multiline?: boolean;
  rows?: number;
  maxLength?: number;
  /** "bare" when the composer around it draws the field. */
  variant?: FieldVariant;
  size?: FieldSize;
  /** Layout only; the field draws its own look. */
  className?: string;
  /** Applied to the positioning wrapper (e.g. "flex-1" in a flex row). */
  wrapperClassName?: string;
  /** Forwarded for keys the mention dropdown doesn't consume (e.g. an
   *  Enter-to-submit handler). Not called while the dropdown handles the key. */
  onKeyDown?: (e: KeyboardEvent) => void;
  /** Multiline only: grow the textarea with its content instead of scrolling
   *  inside a fixed `rows` box. Cap the growth with a max-height class. */
  autoGrow?: boolean;
  /** Open the suggestions above the field, for a composer pinned to the
   *  bottom of a clipped panel. */
  dropUp?: boolean;
  inputRef?: Ref<MentionInputHandle>;
};

export function MentionTextInput({
  value,
  onChange,
  placeholder,
  ariaLabel,
  disabled,
  autoFocus,
  multiline = false,
  rows,
  maxLength,
  variant,
  size,
  className,
  wrapperClassName = "relative",
  onKeyDown,
  autoGrow = false,
  dropUp = false,
  inputRef,
}: Props) {
  const ref = useRef<HTMLTextAreaElement & HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<MentionUser[]>([]);
  const [sel, setSel] = useState(0);
  const [mentionStart, setMentionStart] = useState<number | null>(null);
  const reqId = useRef(0);
  // Tracks handle → userId for every user selected from the dropdown. Grows
  // over the lifetime of the composer and is exposed via getMentionMap().
  const mentionMapRef = useRef<Map<string, string>>(new Map());

  const listOpen = open && items.length > 0;
  const { refs, floatingStyles, placement } = useFloating({
    open: listOpen,
    placement: dropUp ? "top-start" : "bottom-start",
    whileElementsMounted: autoUpdate,
    middleware: [
      offset(4),
      flip({ padding: 8 }),
      shift({ padding: 8 }),
      fitSize({
        padding: 8,
        apply({ elements, availableHeight }) {
          elements.floating.style.maxHeight = `${Math.min(availableHeight, 320)}px`;
        },
      }),
    ],
  });

  function refreshMention(el: HTMLTextAreaElement | HTMLInputElement) {
    const caret = el.selectionStart ?? el.value.length;
    const m = activeMention(el.value, caret);
    if (!m) {
      setOpen(false);
      setMentionStart(null);
      setItems([]);
      return;
    }
    setMentionStart(m.start);
    setOpen(true);
    const id = ++reqId.current;
    const { query } = m;
    const showFresh = () => {
      if (id === reqId.current) setItems(mentionUserCache.peek(query)?.items ?? []);
    };
    void searchWithCache(mentionUserCache, query, showFresh).then((r) => {
      if (id === reqId.current) {
        setItems(r);
        setSel(0);
      }
    });
  }

  useImperativeHandle(
    inputRef,
    () => ({
      focus: () => ref.current?.focus(),
      insertMentionTrigger: () => {
        const el = ref.current;
        const caret = el?.selectionStart ?? value.length;
        // The dropdown only fires when "@" starts a word, so add the space.
        const token = caret > 0 && !/\s$/.test(value.slice(0, caret)) ? " @" : "@";
        const pos = caret + token.length;
        onChange(value.slice(0, caret) + token + value.slice(caret));
        // The value is controlled — wait for the re-render before placing the
        // caret and asking for suggestions off the (now current) element.
        requestAnimationFrame(() => {
          if (!el) return;
          el.focus();
          el.setSelectionRange(pos, pos);
          refreshMention(el);
        });
      },
      getMentionMap: () => mentionMapRef.current,
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [value],
  );

  function handleChange(e: ChangeEvent<HTMLTextAreaElement | HTMLInputElement>) {
    onChange(e.target.value);
    refreshMention(e.target);
  }

  function insert(user: MentionUser) {
    const el = ref.current;
    if (!el || mentionStart == null) return;
    const caret = el.selectionStart ?? value.length;
    const before = value.slice(0, mentionStart);
    const after = value.slice(caret);
    const inserted = `@${user.handle} `;
    // Record the handle → userId mapping so the caller can build bodyJson.
    mentionMapRef.current.set(user.handle.toLowerCase(), user.id);
    onChange(before + inserted + after);
    setOpen(false);
    setMentionStart(null);
    setItems([]);
    const pos = before.length + inserted.length;
    // Restore the caret after the inserted handle on the next frame (after the
    // controlled value re-renders).
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(pos, pos);
    });
  }

  // When the dropdown is open we own Arrow/Enter/Tab/Escape; otherwise the key
  // falls through so the surrounding form submits (input) or newlines (textarea)
  // exactly as before.
  function handleKeyDown(e: KeyboardEvent) {
    if (isComposing(e)) return;
    if (listOpen) {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setSel((s) => (s + 1) % items.length);
        return;
      }
      if (e.key === "ArrowUp") {
        e.preventDefault();
        setSel((s) => (s - 1 + items.length) % items.length);
        return;
      }
      if (e.key === "Enter" || e.key === "Tab") {
        e.preventDefault();
        insert(items[sel]!);
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        setOpen(false);
        return;
      }
    }
    onKeyDown?.(e);
  }

  const shared = {
    ref,
    value,
    onChange: handleChange,
    onKeyDown: handleKeyDown,
    // Keep the mention token in sync when the caret moves without a value change.
    onKeyUp: (e: KeyboardEvent) => {
      if (["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) {
        refreshMention(e.currentTarget as HTMLTextAreaElement | HTMLInputElement);
      }
    },
    onBlur: () => setTimeout(() => setOpen(false), 120),
    placeholder,
    "aria-label": ariaLabel,
    disabled,
    autoFocus,
    maxLength,
    variant,
    size,
    className,
  };

  return (
    <div ref={refs.setReference} className={wrapperClassName}>
      {multiline ? <TextArea rows={rows} autosize={autoGrow} {...shared} /> : <TextInput {...shared} />}
      {listOpen && (
        <FloatingPortal>
          <div
            ref={refs.setFloating}
            style={floatingStyles}
            data-side={placement.split("-")[0]}
            className={cn("w-56 overflow-y-auto py-1 text-sm", Z.popover, OS_SURFACE_CLASS)}
          >
            {items.map((u, i) => (
              <button
                key={u.id}
                type="button"
                tabIndex={-1}
                ref={i === sel ? (node) => node?.scrollIntoView?.({ block: "nearest" }) : undefined}
                onMouseDown={(e) => {
                  e.preventDefault();
                  insert(u);
                }}
                className={`flex w-full items-center gap-2 px-3 py-1.5 text-left ${
                  i === sel ? "bg-muted" : "hover:bg-muted/60"
                }`}
              >
                <span className="font-medium text-foreground">{u.name}</span>
                <span className="text-xs text-muted-foreground">@{u.handle}</span>
              </button>
            ))}
          </div>
        </FloatingPortal>
      )}
    </div>
  );
}
