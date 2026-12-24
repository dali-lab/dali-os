import { PAGE_TITLE_CLASS } from "~/components/PageTitle";
import { cn } from "~/lib/cn";
import { OS_SURFACE_CLASS } from "~/components/ui/floating/styles";

// The dali.os page dress, in one place. Every page draws from the same handful
// of shapes — a card, a panel, a popover, an eyebrow heading, a pill action, a
// dressed form — so a page's settings rail can repeat them four times over and
// read from one source.

/** Dialog widths: a confirm or one field, a form, a longer form, a picker or two columns, a workspace. */
const MODAL_WIDTH = {
  small: "max-w-[420px]",
  medium: "max-w-[480px]",
  large: "max-w-[640px]",
  wide: "max-w-[840px]",
  full: "max-w-[960px]",
} as const;
export type ModalSize = keyof typeof MODAL_WIDTH;

export function modalCardClass(size: ModalSize = "small", className?: string) {
  return cn(
    "os-modal-card",
    // Cap the card to the viewport and let it scroll inside: a tall dialog (a
    // long edit form) was overflowing the centered overlay so its lower fields
    // and Save button were unreachable. The Select menus portal out, so an
    // overflow here doesn't clip their dropdowns.
    "w-full my-auto max-h-[85vh] overflow-y-auto max-md:max-h-[85dvh]",
    MODAL_WIDTH[size],
    className,
  );
}

export function useOsChrome() {
  return {
    /** A panel surface: a settings card, an inline form, a section header. */
    card: "rounded-os-card bg-card border border-border",
    /** A page's large surfaces — a full-width table, a grid, a long form. */
    panel: "rounded-os-card bg-card border border-border",
    /** A hand-rolled popover: the dress the floating primitives wear. */
    popover: OS_SURFACE_CLASS,
    pageTitle: PAGE_TITLE_CLASS,
    /** A page section that is not itself a card. Drawn as a title on the page
     *  ground with its content on a surface below it (`.pd-section`), rather
     *  than boxing the whole thing — so a section that holds a card no longer
     *  shows two nested borders. */
    sectionShell: "flex flex-col gap-3",
    /** That section's title — a different job from the uppercase eyebrow
     *  `heading` a settings panel wears; the two are not interchangeable. */
    sectionTitle: "text-base font-semibold text-foreground",
    /** A panel's heading. The design labels its panels with an eyebrow. */
    heading:
      "inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-widest text-muted-foreground",
    /** The glyph in that heading — the design keeps its panel labels monochrome. */
    headingIcon: "w-3.5 h-3.5 text-muted-foreground",
    /** Lays out a form's captions. Fields draw their own look. */
    formClass: "os-form",
    /** A caption stacked over its field. */
    fieldLabel: "flex flex-col gap-1.5 text-sm font-semibold text-foreground",
    /** Corners for a nested well that isn't a field (a picker's result list). */
    fieldRadius: "rounded-os-item",
    /** Explanatory copy under a heading. The design sets its body at 14px. */
    bodyText: "text-sm text-muted-foreground",
    panelPad: "p-5",
    cardPad: "p-4",
    /** An icon-only control: week arrows, refresh, reset, remove. */
    iconBtn:
      "rounded-os-item p-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground",
    /** The glyph inside a button. */
    actionIcon: "h-4 w-4",
  };
}
