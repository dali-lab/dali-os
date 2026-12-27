import { isComposing } from "~/components/ui/composing";
import { useId, useMemo, useRef, useState, type ReactNode } from "react";
import {
  autoUpdate,
  flip,
  offset,
  shift,
  size,
  useDismiss,
  useFloating,
  useInteractions,
  useListNavigation,
  useRole,
  FloatingPortal,
} from "@floating-ui/react";
import { Check, ChevronDown } from "lucide-react";
import { cn } from "~/lib/cn";
import { fieldTriggerClass } from "../field-styles";
import { usePanelClass } from "./os-styles";
import type { SelectOption } from "./Select";
import { matchesQuery } from "./search";

// A Select you can type into: the trigger is the input, and what you type
// narrows the list under it. Select stays the right control for a short, fixed
// set of choices; this one is for lists long enough that scanning them is the
// slow part (terms, tags, people).
//
// Focus stays in the input the whole time — the list is navigated virtually via
// aria-activedescendant, which is what lets the caret keep working while the
// arrow keys move the highlight. Blur and Escape restore the selected label, so
// an abandoned query can never leave the trigger reading as something that
// isn't the current value. Escape closes an open list and keeps focus; with the
// list closed it passes through, so a surrounding dialog closes on the first
// press.

export function Combobox<T extends string = string>({
  value,
  options,
  onChange,
  disabled = false,
  ariaLabel,
  placeholder,
  align = "left",
  className,
  size: fieldSize = "md",
  bare = false,
  /** Rendered inside the trigger, left of the text (a filter's icon). */
  icon,
  /** Shown in place of the list when nothing matches what was typed. */
  emptyLabel = "No matches",
  /**
   * Let a typed value that isn't already an option be committed. Given the
   * trimmed query, return the option to offer for it (e.g. parse "45" into a
   * "45 min" row) or null to reject. The row is appended to the filtered list
   * and chosen like any other; the caller must include the committed value in
   * `options` so the trigger can render its label once selected.
   */
  allowCustom,
  /** Fires on every keystroke in the input (the typed query, trimmed of
   *  nothing — the caller trims/debounces). For a caller whose `options`
   *  come from an async search (not a fixed, already-loaded list): fetch on
   *  this and merge the results into `options`, which this component then
   *  filters/displays like any other row. */
  onQueryChange,
  filterLocally = true,
  autoFocus,
  displayValue,
  renderLabel,
  openOnFocus = true,
}: {
  value: T;
  options: SelectOption<T>[];
  onChange: (value: T) => void;
  disabled?: boolean;
  ariaLabel?: string;
  placeholder?: string;
  align?: "left" | "right";
  /** Layout only, unless `bare`. */
  className?: string;
  /** "sm" is the 32px toolbar height; "md" is 34px in forms. */
  size?: "sm" | "md";
  /** Drops the field box, so className is the whole look. */
  bare?: boolean;
  icon?: ReactNode;
  emptyLabel?: string;
  allowCustom?: (query: string) => SelectOption<T> | null;
  onQueryChange?: (query: string) => void;
  /** Off when `options` already hold only what matches the query. */
  filterLocally?: boolean;
  autoFocus?: boolean;
  /** Text the closed input shows, when it differs from the selected option's row label. */
  displayValue?: string;
  /** Replaces the plain label in each row, given what is currently typed. */
  renderLabel?: (option: SelectOption<T>, query: string) => ReactNode;
  /** Off when an empty query has nothing to show (an async search): the list
   *  then opens on typing, a click or the arrow keys, not on tabbing in. */
  openOnFocus?: boolean;
}) {
  const panelClass = usePanelClass();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState<number | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<Array<HTMLElement | null>>([]);

  const current = options.find((o) => o.value === value);
  const selectedLabel = displayValue ?? current?.label ?? "";

  // Typing filters; opening without typing shows everything, so the control
  // still works as a plain dropdown for anyone who never touches the keyboard.
  const filtered = useMemo(() => {
    const q = query.trim();
    const base = q && filterLocally ? options.filter((o) => matchesQuery(o, q)) : options;
    // Offer a typed-but-unlisted value (e.g. a custom number) as its own row so
    // Enter/click can commit it — unless it already resolves to a known option.
    if (allowCustom && q) {
      const custom = allowCustom(q);
      if (custom && !options.some((o) => o.value === custom.value)) {
        return [...base, custom];
      }
    }
    return base;
  }, [options, query, allowCustom, filterLocally]);

  function close() {
    setOpen(false);
    setQuery("");
    setActiveIndex(null);
  }

  const { refs, floatingStyles, context } = useFloating({
    open,
    onOpenChange: (o) => (o ? setOpen(true) : close()),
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
            minWidth: `${rects.reference.width}px`,
            maxHeight: `${Math.min(availableHeight, 320)}px`,
          });
        },
      }),
    ],
  });

  const dismiss = useDismiss(context);
  const role = useRole(context, { role: "listbox" });
  const listNav = useListNavigation(context, {
    listRef,
    activeIndex,
    onNavigate: setActiveIndex,
    // The highlight moves without stealing focus from the input.
    virtual: true,
    loop: true,
  });
  const { getReferenceProps, getFloatingProps, getItemProps } = useInteractions([
    dismiss,
    role,
    listNav,
  ]);

  function choose(v: T) {
    onChange(v);
    close();
    inputRef.current?.blur();
  }

  const listId = useId();

  return (
    <>
      <div
        ref={refs.setReference}
        data-combobox=""
        className={cn(
          "relative inline-flex items-center gap-2",
          !bare && fieldTriggerClass(fieldSize),
          className,
        )}
      >
        {icon}
        <input
          ref={inputRef}
          type="text"
          role="combobox"
          aria-expanded={open}
          aria-controls={open ? listId : undefined}
          aria-activedescendant={
            open && activeIndex !== null ? `${listId}-${activeIndex}` : undefined
          }
          aria-autocomplete="list"
          aria-label={ariaLabel}
          disabled={disabled}
          autoFocus={autoFocus}
          placeholder={placeholder}
          // Closed, the field reads as the current value; open, it holds
          // whatever is being typed (empty = "everything", not "nothing").
          value={open ? query : selectedLabel}
          className="min-w-0 flex-1 bg-transparent text-inherit placeholder:text-muted-foreground focus:outline-none disabled:cursor-not-allowed"
          {...getReferenceProps({
            onFocus: () => {
              if (openOnFocus) setOpen(true);
            },
            onClick: () => setOpen(true),
            onChange: (e) => {
              const next = (e.target as HTMLInputElement).value;
              setQuery(next);
              setOpen(true);
              setActiveIndex(0);
              onQueryChange?.(next);
            },
            onKeyDown: (e) => {
              if (isComposing(e)) return;
              if (e.key === "Enter") {
                const pick = activeIndex !== null ? filtered[activeIndex] : undefined;
                if (open && pick && !pick.disabled) {
                  e.preventDefault();
                  choose(pick.value);
                }
              } else if (e.key === "Escape" && open) {
                e.preventDefault();
                e.stopPropagation();
                close();
              }
            },
            onBlur: () => close(),
          })}
        />
        {/* The whole control opens the list, not just the text: the chevron is a
            press target that keeps focus in the input. */}
        <span
          aria-hidden
          onMouseDown={(e) => {
            if (disabled) return;
            e.preventDefault();
            if (open) close();
            else {
              inputRef.current?.focus();
              setOpen(true);
            }
          }}
          className={cn("-my-2 flex shrink-0 cursor-pointer items-center self-stretch pr-3 pl-1", disabled && "cursor-not-allowed")}
        >
          <ChevronDown className={cn("size-icon-sm text-muted-foreground transition-transform", open && "rotate-180")} />
        </span>
      </div>
      {open && (
        <FloatingPortal>
          <ul
            ref={refs.setFloating}
            id={listId}
            style={floatingStyles}
            className={`${panelClass} max-w-[18rem]`}
            {...getFloatingProps()}
          >
            {filtered.length === 0 ? (
              <li className="px-3 py-2 text-sm text-muted-foreground">{emptyLabel}</li>
            ) : (
              filtered.map((o, i) => {
                const isSelected = o.value === value;
                const isActive = i === activeIndex;
                return (
                  <li key={o.value} role="none">
                    <button
                      type="button"
                      role="option"
                      id={`${listId}-${i}`}
                      aria-selected={isSelected}
                      disabled={o.disabled}
                      tabIndex={-1}
                      ref={(node) => {
                        listRef.current[i] = node;
                      }}
                      className={cn(
                        "flex w-full items-start gap-2 rounded-lg px-3 py-2 text-left text-sm transition-colors disabled:opacity-50",
                        isActive ? "bg-os-container" : "hover:bg-os-container",
                      )}
                      {...getItemProps({
                        // The input's blur would otherwise close the panel
                        // before the click could land on the row.
                        onMouseDown: (e) => e.preventDefault(),
                        onClick: () => {
                          if (!o.disabled) choose(o.value);
                        },
                      })}
                    >
                      <Check
                        className={cn(
                          "mt-0.5 size-icon-sm shrink-0",
                          isSelected ? "text-os-accent-ink" : "opacity-0",
                        )}
                      />
                      <span className="flex min-w-0 flex-1 flex-col">
                        <span className="flex items-center gap-1.5 font-medium text-foreground">
                          {o.icon}
                          {renderLabel ? renderLabel(o, query.trim()) : o.label}
                        </span>
                        {o.description && (
                          <span className="text-xs text-muted-foreground">{o.description}</span>
                        )}
                      </span>
                    </button>
                  </li>
                );
              })
            )}
          </ul>
        </FloatingPortal>
      )}
    </>
  );
}
