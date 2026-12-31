import { isComposing } from "~/components/ui/composing";
import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from "react";
import {
  autoUpdate,
  flip,
  offset,
  shift,
  size,
  useClick,
  useDismiss,
  useFloating,
  useInteractions,
  useListNavigation,
  useRole,
  useTypeahead,
  FloatingFocusManager,
  FloatingPortal,
} from "@floating-ui/react";
import { Check, ChevronDown } from "lucide-react";
import { cn } from "~/lib/cn";
import { SearchInput } from "~/components/ui/SearchInput";
import { fieldTriggerClass } from "../field-styles";
import { usePanelClass } from "./os-styles";
import { PANEL_ROWS_CLASS, SEARCH_PANEL_CLASS } from "./styles";
import { matchesQuery } from "./search";

// The app's single-select value picker, built on @floating-ui/react. Replaces
// native <select> (which can't be styled/portaled) and the old hand-rolled
// SelectMenu. Real keyboard support (arrows, Home/End, type-ahead), focus moves
// into the list on open and returns to the trigger on close, and the panel
// repositions on scroll instead of vanishing.
//
// Two modes — a drop-in for the element it replaces:
//   • Controlled / filter: pass `value` + `onChange` (onChange gets the VALUE).
//   • Form field: pass `name` (+ optional `defaultValue`). A visually-hidden
//     native <select name> carries the value for request.formData() AND native
//     `required` validation. Its DOM value is written imperatively the instant a
//     choice is made (see `choose`), so a synchronous submit(formRef) / new
//     FormData(form) reads the fresh value — no stale-value auto-submit trap.

export type SelectOption<T extends string = string> = {
  value: T;
  label: string;
  description?: string;
  /** Extra text a search matches but the row doesn't show. */
  keywords?: string;
  /** A row led by a bold code, then `detail` in grey: "26S Spring 2026". The trigger still shows `label`. */
  code?: string;
  detail?: string;
  /** Draws a divider above this option. */
  separatorBefore?: boolean;
  disabled?: boolean;
  icon?: ReactNode;
  /** Steps the row in under the one above it when the list is not being searched. */
  indent?: 0 | 1;
  /** A colored bar before the label, for epics and stories. */
  edge?: "epic" | "story";
  /** A small muted word at the right of the row when the list is not being searched. */
  hint?: string;
  /** The second line while the list is searched flat, matched by the search too. */
  context?: { text: string; accent?: string };
};

export const EDGE_CLASS = {
  epic: "bg-[var(--os-epic-edge)]",
  story: "bg-[var(--os-story-edge)]",
} as const;

const LABEL_TONE = {
  epic: "font-bold text-[var(--os-epic-title)]",
  story: "font-semibold text-[var(--os-story-title)]",
} as const;

function OptionBody<T extends string>({ option, searching }: { option: SelectOption<T>; searching: boolean }) {
  const detail = searching ? option.context : undefined;
  return (
    <>
      {option.edge && (
        <span aria-hidden className={cn("mt-[3px] h-3.5 w-[3px] shrink-0 rounded-full", EDGE_CLASS[option.edge])} />
      )}
      <span className="flex min-w-0 flex-1 flex-col">
        <span className={cn("flex items-center gap-1.5 font-medium text-foreground", option.edge && LABEL_TONE[option.edge])}>
          {option.icon}
          {option.code ? (
            <>
              <span className="min-w-[28px] font-semibold">{option.code}</span>
              <span className="font-normal text-muted-foreground">{option.detail}</span>
            </>
          ) : (
            option.label
          )}
        </span>
        {option.description && !detail && (
          <span className="text-xs text-muted-foreground">{option.description}</span>
        )}
        {detail && (
          <span className="text-xs text-muted-foreground">
            {detail.text}
            {detail.accent && <span className="text-[var(--os-epic-title)]">{detail.accent}</span>}
          </span>
        )}
      </span>
      {option.hint && !searching && <span className="mt-0.5 shrink-0 text-xs text-muted-foreground">{option.hint}</span>}
    </>
  );
}

function Tick({ on }: { on: boolean }) {
  return <Check className={cn("mt-0.5 size-icon-sm shrink-0", on ? "text-os-accent-ink" : "opacity-0")} />;
}

export function Select<T extends string = string>({
  value,
  defaultValue,
  name,
  options,
  onChange,
  disabled = false,
  required = false,
  ariaLabel,
  placeholder,
  align = "left",
  buttonClassName,
  size: fieldSize = "md",
  bare = false,
  invalid = false,
  triggerIcon,
  trigger,
  insideEditor = false,
  searchable = false,
  searchPlaceholder = "Search",
  noMatchesLabel = "No matches",
  emptyLabel = "Nothing to choose from",
}: {
  /** Controlled value. Omit for uncontrolled/form usage (see `name`). */
  value?: T;
  /** Initial value when uncontrolled. */
  defaultValue?: T;
  /** When set, renders a hidden native <select name> for <Form> submission. */
  name?: string;
  options: SelectOption<T>[];
  onChange?: (value: T) => void;
  disabled?: boolean;
  required?: boolean;
  ariaLabel?: string;
  /** Shown on the trigger when nothing is selected. */
  placeholder?: string;
  align?: "left" | "right";
  /** Layout only: a width, a margin. The field look belongs to the component. */
  buttonClassName?: string;
  /** "sm" is the 32px toolbar height; "md" is 34px in forms. */
  size?: "sm" | "md";
  /** Drops the field box, so buttonClassName is the whole look (a chip, a value in a panel). */
  bare?: boolean;
  invalid?: boolean;
  /** Rendered in the trigger, left of the selected label. */
  triggerIcon?: ReactNode;
  /** Replaces the whole trigger content (icon, label and chevron). */
  trigger?: ReactNode;
  /** For a Select in or over a ProseMirror document. The focus manager stamps
   *  an attribute on everything outside the panel, and ProseMirror answers that
   *  mutation by rebuilding the blocks, which unmounts a Select living in one. */
  insideEditor?: boolean;
  /** Adds a search box that filters the list as you type. */
  searchable?: boolean;
  searchPlaceholder?: string;
  noMatchesLabel?: string;
  /** What the open list says when there are no options. */
  emptyLabel?: string;
}) {
  const panelClass = usePanelClass();
  const isControlled = value !== undefined;
  const [internal, setInternal] = useState<T | undefined>(defaultValue);
  const selected = isControlled ? value : internal;

  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState<number | null>(null);
  const [query, setQuery] = useState("");
  const hiddenRef = useRef<HTMLSelectElement | null>(null);

  const choose = useCallback(
    (v: T) => {
      // Write the native control's value synchronously so a same-tick FormData /
      // submit reads it (the whole reason the old mirror-<select> was a trap).
      if (hiddenRef.current) hiddenRef.current.value = v;
      if (!isControlled) setInternal(v);
      onChange?.(v);
      setOpen(false);
      setActiveIndex(null);
      setQuery("");
    },
    [isControlled, onChange],
  );

  // Keep the hidden control in sync when a controlled `value` changes externally.
  useEffect(() => {
    if (hiddenRef.current && selected !== undefined) hiddenRef.current.value = selected;
  }, [selected]);

  const selectedIndex = options.findIndex((o) => o.value === selected);

  const { refs, floatingStyles, context } = useFloating({
    open,
    onOpenChange: (o) => {
      setOpen(o);
      if (!o) {
        setActiveIndex(null);
        setQuery("");
      }
    },
    placement: align === "right" ? "bottom-end" : "bottom-start",
    whileElementsMounted: autoUpdate,
    middleware: [
      offset(4),
      flip({ padding: 8 }),
      shift({ padding: 8 }),
      size({
        padding: 8,
        apply({ rects, elements, availableHeight }) {
          Object.assign(elements.floating.style, {
            // Align the panel to the control it drops out of. The 200px floor
            // exists for the compact triggers this replaced a native <select>
            // on (table cells, dense forms), where a content-width menu is
            // unreadably narrow — but a toolbar filter pill is already wider
            // than its labels, so the floor only made the panel overhang it.
            // Either way this is a minimum, not a width: a long option still
            // grows the panel, up to the max-w-[18rem] on the list.
            minWidth: `${rects.reference.width}px`,
            maxHeight: `${Math.min(availableHeight, 320)}px`,
          });
        },
      }),
    ],
  });

  const listRef = useRef<Array<HTMLElement | null>>([]);
  const labelsRef = useRef<Array<string | null>>([]);
  labelsRef.current = options.map((o) => (o.disabled ? null : o.label));
  const disabledIndices = options.flatMap((o, i) => (o.disabled ? [i] : []));

  const click = useClick(context, { enabled: !disabled });
  const dismiss = useDismiss(context);
  const role = useRole(context, { role: "listbox", enabled: !searchable });
  const listNav = useListNavigation(context, {
    listRef,
    activeIndex,
    selectedIndex: selectedIndex >= 0 ? selectedIndex : null,
    onNavigate: setActiveIndex,
    disabledIndices,
    loop: true,
    enabled: !searchable,
  });
  const typeahead = useTypeahead(context, {
    listRef: labelsRef,
    activeIndex,
    selectedIndex: selectedIndex >= 0 ? selectedIndex : null,
    onMatch: (index) => {
      if (open) setActiveIndex(index);
      else choose(options[index].value);
    },
    enabled: !disabled && !searchable,
  });

  const { getReferenceProps, getFloatingProps, getItemProps } = useInteractions([
    click,
    dismiss,
    role,
    listNav,
    typeahead,
  ]);

  const current = options.find((o) => o.value === selected);
  const coded = options.some((o) => o.code);

  return (
    <>
      <button
        ref={refs.setReference}
        type="button"
        disabled={disabled}
        aria-label={ariaLabel}
        aria-invalid={invalid || undefined}
        className={cn(
          "inline-flex items-center",
          !trigger && "justify-between gap-1.5",
          !bare && fieldTriggerClass(fieldSize),
          buttonClassName,
        )}
        {...getReferenceProps()}
        aria-haspopup="listbox"
      >
        {trigger ?? (
          <>
            {triggerIcon}
            <span className={`min-w-0 truncate ${current ? "" : "text-muted-foreground"}`}>
              {current?.label ?? placeholder ?? ""}
            </span>
            <ChevronDown className={`size-icon-sm shrink-0 text-muted-foreground transition-transform duration-open  ${open ? "rotate-180" : ""}`} />
          </>
        )}
      </button>
      {name && (
        // Visually hidden but a real form control: participates in submission and
        // native `required` validation. Driven imperatively via hiddenRef; the
        // button below is the accessible/interactive UI.
        <select
          ref={hiddenRef}
          name={name}
          defaultValue={selected ?? ""}
          required={required}
          disabled={disabled}
          aria-hidden="true"
          tabIndex={-1}
          className="sr-only"
          onChange={(e) => {
            const next = options.find((o) => o.value === e.target.value && !o.disabled);
            if (next) choose(next.value);
            else e.target.value = selected ?? "";
          }}
        >
          <option value="" />
          {options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      )}
      {open && (
        <FloatingPortal>
          <FloatingFocusManager context={context} modal={false} disabled={insideEditor} initialFocus={searchable ? 0 : -1}>
            {searchable ? (
              <div
                ref={refs.setFloating}
                style={floatingStyles}
                className={SEARCH_PANEL_CLASS}
                {...getFloatingProps()}
              >
                <SearchableList
                  options={options}
                  selected={selected}
                  query={query}
                  onQuery={setQuery}
                  onChoose={choose}
                  placeholder={searchPlaceholder}
                  noMatchesLabel={options.length === 0 ? emptyLabel : noMatchesLabel}
                  ariaLabel={ariaLabel}
                />
              </div>
            ) : (
              <ul
                ref={refs.setFloating}
                style={floatingStyles}
                className={`${panelClass} max-w-[18rem]`}
                {...getFloatingProps()}
              >
                {options.length === 0 && (
                  <li className="px-3 py-2 text-sm text-muted-foreground">{emptyLabel}</li>
                )}
                {options.map((o, i) => {
                  const isSelected = o.value === selected;
                  const isActive = i === activeIndex;
                  return (
                    <li
                      key={o.value}
                      role="none"
                      className={o.separatorBefore ? "mt-1 border-t border-os-container pt-1" : undefined}
                    >
                      <button
                        type="button"
                        role="option"
                        tabIndex={isActive ? 0 : -1}
                        aria-selected={isSelected}
                        disabled={o.disabled}
                        ref={(node) => {
                          listRef.current[i] = node;
                        }}
                        className={`flex w-full items-start gap-2 text-left text-sm transition-[background-color,transform]  motion-safe:active:scale-[0.98] disabled:opacity-50 rounded-lg px-3 py-2 ${
                          isActive ? "bg-os-container" : "hover:bg-os-container"
                        }`}
                        {...getItemProps({
                          onClick: () => {
                            if (!o.disabled) choose(o.value);
                          },
                        })}
                      >
                        {!coded && <Tick on={isSelected} />}
                        <OptionBody option={o} searching={false} />
                        {coded && <Tick on={isSelected} />}
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </FloatingFocusManager>
        </FloatingPortal>
      )}
    </>
  );
}

function SearchableList<T extends string>({
  options,
  selected,
  query,
  onQuery,
  onChoose,
  placeholder,
  noMatchesLabel,
  ariaLabel,
}: {
  options: SelectOption<T>[];
  selected: T | undefined;
  query: string;
  onQuery: (q: string) => void;
  onChoose: (value: T) => void;
  placeholder: string;
  noMatchesLabel: string;
  ariaLabel?: string;
}) {
  const [activeIndex, setActiveIndex] = useState<number | null>(() => {
    const at = options.findIndex((o) => o.value === selected);
    return at === -1 ? null : at;
  });
  const listId = useId();
  const listRef = useRef<Array<HTMLElement | null>>([]);
  useEffect(() => {
    if (activeIndex !== null) listRef.current[activeIndex]?.scrollIntoView?.({ block: "nearest" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const searching = query.trim() !== "";
  const shown = options.filter((o) => matchesQuery(o, query));

  function moveActive(step: 1 | -1) {
    const enabled = shown.flatMap((o, i) => (o.disabled ? [] : [i]));
    if (enabled.length === 0) return;
    const at = activeIndex === null ? -1 : enabled.indexOf(activeIndex);
    const next =
      at === -1
        ? enabled[step === 1 ? 0 : enabled.length - 1]
        : enabled[(at + step + enabled.length) % enabled.length];
    setActiveIndex(next);
    listRef.current[next]?.scrollIntoView?.({ block: "nearest" });
  }

  return (
    <>
      <div className="shrink-0 pb-1.5">
        <SearchInput
          size="sm"
          autoFocus
          value={query}
          placeholder={placeholder}
          role="combobox"
          aria-label={placeholder}
          aria-expanded
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={activeIndex !== null ? `${listId}-${activeIndex}` : undefined}
          onChange={(e) => {
            onQuery(e.target.value);
            setActiveIndex(null);
          }}
          onKeyDown={(e) => {
            if (isComposing(e)) return;
            if (e.key === "ArrowDown" || e.key === "ArrowUp") {
              e.preventDefault();
              moveActive(e.key === "ArrowDown" ? 1 : -1);
            } else if (e.key === "Enter") {
              e.preventDefault();
              const pick = activeIndex !== null ? shown[activeIndex] : shown.find((o) => !o.disabled);
              if (pick && !pick.disabled) onChoose(pick.value);
            }
          }}
        />
      </div>
      <ul id={listId} role="listbox" aria-label={ariaLabel} tabIndex={-1} className={PANEL_ROWS_CLASS}>
        {shown.length === 0 ? (
          <li className="px-3 py-2 text-sm text-muted-foreground">{noMatchesLabel}</li>
        ) : (
          shown.map((o, i) => (
            <li
              key={o.value}
              role="none"
              className={!searching && o.separatorBefore ? "mt-1 border-t border-os-container pt-1" : undefined}
            >
              <button
                type="button"
                role="option"
                id={`${listId}-${i}`}
                tabIndex={-1}
                aria-selected={o.value === selected}
                disabled={o.disabled}
                data-indent={!searching && o.indent ? o.indent : undefined}
                ref={(node) => {
                  listRef.current[i] = node;
                }}
                className={cn(
                  "flex w-full items-start gap-2 rounded-lg px-3 py-2 text-left text-sm transition-[background-color,transform] motion-safe:active:scale-[0.98] disabled:opacity-50",
                  i === activeIndex ? "bg-os-container" : "hover:bg-os-container",
                  !searching && o.indent === 1 && "pl-7",
                )}
                onClick={() => {
                  if (!o.disabled) onChoose(o.value);
                }}
              >
                <Check className={cn("mt-0.5 size-icon-sm shrink-0", o.value === selected ? "text-os-accent-ink" : "opacity-0")} />
                <OptionBody option={o} searching={searching} />
              </button>
            </li>
          ))
        )}
      </ul>
    </>
  );
}
