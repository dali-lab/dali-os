# DALI OS Style Guide

The design language of the DALI OS app (`dali-api/`): quiet, blue-tinted
surfaces, compact controls with soft 8px corners, and one accent per page taken
from the section you're in. This guide describes the **dali.os design system**
as it lives in code. When the guide and the code disagree, the code wins, so
update this file.


Where it lives:

| File                                            | What it holds                                                                                                                                                   |
| ----------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `dali-api/app/app.css`                          | The tokens (`--color-os-*`, `--radius-os-*`, `--font-os`), the light-mode palette, the accent, and the `.os-*` component rules                                  |
| `dali-api/app/components/os-chrome.ts`          | `useOsChrome()`, the page dress as class strings, and `modalCardClass(size)`                                                                                    |
| `dali-api/app/components/os-page.tsx`           | Hub-page parts: `PageTabRow`, `PageRowControls`, `DetailRow`, `DetailEditRow`, `OS_DETAIL_CARD`, `HeroClusterLabel`                                             |
| `dali-api/app/components/ui/floating/styles.ts` | Popover, menu, select and filter-pill dress (`OS_SURFACE_CLASS`, `OS_PANEL_CLASS`, `OS_FILTER_PILL_CLASS`)                                                      |
| `dali-api/app/components/LayoutOS.tsx`          | The member shell: rail, page bar, mobile top bar and drawer, and the per-page accent                                                                            |
| `dali-api/app/components/shell/`                | `Rail`, `PageBar` (+ `page-bar-slot.tsx`, `OverflowMenu`, `PageBarTitleCrumb`), `AreaTile`, `RailEdgeHandle`, `RoutedPage`, `rail-model.ts`                     |
| `dali-api/app/lib/nav-areas.ts`                 | The nav sections and their area tones (`AREA_TONES`, `areaTint`, `areaInk`)                                                                                     |
| `dali-api/app/components/os-shell-chrome.ts`    | Rail menu and partner-portal rail dress (`osMenuClass`, `osMenuItemClass`, `railRowClass`)                                                                      |
| `dali-api/app/components/Modal.tsx`             | `Modal`, `ModalHeader`, `ModalFooter`, `MODAL_TITLE_CLASS`                                                                                                      |
| `dali-api/app/components/ui/`                   | Shared primitives (§6.9): `Button`, `IconButton`, `SearchInput`, `Checkbox`, `Radio`, `Toggle`, `DateField`, `TimeField`, `Segmented`, `dialog`, `toast`, `floating/*` |
| `dali-api/app/components/ui/z.ts`               | The stacking layers (§4.1)                                                                                                                                      |
| `dali-api/app/lib/theme.ts`                     | The Appearance setting (`html.light` / `html.dark`)                                                                                                             |

Pixel sizes in this guide are what renders. The root is 15px (§1), so a
rem-based class renders at 15/16 of its nominal size: `h-8` is 30px, `h-11` is
41px, `text-sm` is 13px. Literal `px` values render as written. Chrome heights
that must be exact are px tokens: `os-topbar` 56px, `os-pagebar` 44px,
`os-pagebar-btn` 32px and `os-touch` 44px (`h-os-touch`). The rail is the
exception: `.os-rail-scale` puts it back on the 16px grid on desktop and in the
mobile drawer (§6.7).

`app.css` states each value once. The only `html:root` rules left are the
utility patches at the end of the file (§2.3, §3); a test
(`app/__tests__/css-single-layer.test.ts`) fails if one ever shadows another
`app.css` rule again.

---

## 1. Principles

- **Soft, not round.** Cards and dialogs take a 12px corner, controls and
  fields 8px. Full pills are kept for status pills, avatars and toggles.
- **Compact.** The app sets the root to 15px, so every rem-based utility
  renders at 15/16 of its nominal size. Controls are 13px type, 32px tall (36px for `size="md"` buttons).
- **One accent per page.** The accent is the tone of the page's section
  (§2.2, §2.6). A page never mixes two section tones, and status colors come
  from the status palettes, not from another section's tone.
- **Quiet chrome.** Cards carry no shadow; the ground does the work. Only
  floating things (popovers, dialogs, the mobile drawer) cast one. Journey
  pages are the exception: their cards are glass (§4.0).
- **Reuse, don't restyle.** Draw from `useOsChrome()`, the `.os-*` classes and
  the shared primitives instead of hand-rolling Tailwind. One-offs drift.

---

## 2. Color

All colors are tokens. Use the Tailwind utilities (`bg-os-card`,
`text-os-grey`, `border-os-container`) or the semantic aliases the shell maps
onto them (`bg-card`, `text-foreground`, `border-border`,
`text-muted-foreground`). Never hardcode a hex in a component.

### 2.1 Surface ramp

| Token | Light | Dark | Use |
|---|---|---|---|
| `os-bg` | `#f1f4f8` | `#1e1e24` | The page |
| `os-nav` | `#e7ecf2` | `#19191e` | The sidebar |
| `os-card` | `#ffffff` | `#2a2a32` | Cards |
| `os-raised` | `#ffffff` | `#34343e` | Menus, dialogs, panels, and items inside a card |
| `os-field` | `#ffffff` | `#1e1e24` | Text fields, selects, date and time fields |
| `os-well` | `#e3e9f0` | `#141418` | The switch box, code blocks and other insets |
| `os-container` | `#ccd7e2` | `#3f3f48` | Lines |
| `os-container-hi` | `#a9b9c9` | `#54545f` | Stronger lines |
| `os-field-edge` | `#8496a8` | `#85858f` | The edge of a field |

- A card is `bg-os-card` with a 1px `os-container` line, 12px corners and no
  shadow. Menus and dialogs keep theirs.
- `os-bg` is only ever the page. For something white or raised, use `os-card`
  or `os-raised`.
- Every element's border defaults to `border-border` from the base layer, so a
  border color class always wins. Don't set `border-color` outside a layer.
- Lines have two weights. Don't thin one with an opacity step.
- `desktop/`, `ios/` and `jobx-extension/` keep copies of these values. Change
  them together.

### 2.2 Ink and accent

| Token             | Light     | Dark      | Use                                 |
| ----------------- | --------- | --------- | ----------------------------------- |
| `os-fg`           | `#13293a` | `#ececf0` | Primary text (navy in light)        |
| `os-grey`         | `#4d5c69` | `#bababa` | Secondary text, labels, icons       |
| `os-muted`        | `#586a7b` | `#a0a0ac` | Tertiary text, placeholders         |
| `os-green`        | `#0f7a4d` | `#9fe0a8` | Success, active                     |
| `os-amber`        | `#8f5400` | `#f2b84b` | Warning, in progress                |
| `os-red`          | `#c0362f` | `#ff6b6b` | Status red: the danger `Pill` dot, `tone="danger"` buttons |
| `--os-danger-ink` | `#c0362f` | `#ff6b6b` | Errors, required marks, destructive (same values as `os-red`) |

Inside the shell `--color-destructive` is remapped to `os-red` (and
`--color-destructive-foreground` to `os-bg`), so `text-destructive` /
`bg-destructive` and `os-red` are the same red in both modes. Outside the shell
destructive keeps the brand `hsl()` red.

**The accent has two halves**, both keyed on the page's section. `LayoutOS`
sets `--mode-accent` (the area's tint) and `--mode-accent-ink` (its ink) from
the page's own area, or from the rail's selected section on the shared pages
(calendar, email, drive). Modeless pages (home) fall back to the Projects
blue (`#8fb6f2` tint, `#2f5fb5` ink).

| Token                                | Value inside the shell                                                        | Use                                                               |
| ------------------------------------ | ----------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| `--color-os-accent` (`bg-os-accent`) | The area tint mixed 70% over white, in both modes                             | Fills: primary buttons, the pressed edit toggle, checked controls |
| `--color-os-accent-hover`            | The area tint mixed 55% over white                                            | Hover on those fills                                              |
| `--os-accent-ink` (`os-accent-ink`)  | The area tint in dark, the area ink in light (fallback `#8fb6f2` / `#2f5fb5`) | Text, borders, thin selection washes                              |
| `os-on-accent`                       | The area ink mixed 55% with black, in both modes                              | The label on any `bg-os-accent` fill                              |
| `os-focus` (and `--color-ring`)      | `#2f5fb5` light, `#8fb6f2` dark, the same blue in every section              | Focus rings: `focus-visible:ring-os-focus`, no opacity            |

The fill is pastel in both modes, so a label on it is never `os-bg`,
`os-card` or white: it is always `text-os-on-accent`. `<Button>` and the
checked `Checkbox` print it. A primary action is always a `<Button>` (or
`buttonClasses("primary")`); there is no other primary button class.

Outside the shell (auth screens, the partner portal) `os-accent` is the older
solid accent: `#0f6e7d` in light, `#a8d3de` in dark.

### 2.3 Washes, overlays and the accent utilities

- `bg-os-hover` (quiet, list rows) and `bg-os-hover-strong` (a lone control)
  flip with the mode. Don't write `hover:bg-white/5`; it vanishes in light mode.
- `--color-os-overlay` is the scrim behind a dialog or the mobile nav.
- `--color-os-shadow` tints every cast shadow.
- New code that wants the ink writes `text-os-accent-ink`,
  `border-os-accent-ink/40`, `bg-os-accent-ink/10` and so on; `os-accent` is
  the **fill**. A patch at the end of `app.css` still points the older
  `text-os-accent`, `text-os-accent/80`, `border-os-accent` (and `/30`, `/35`,
  `/40`, `/50`, `/60`) and `bg-os-accent/5` to `/25` at the ink until those
  call sites move to the ink utilities.

### 2.4 Category palettes

Record types and statuses carry fill/ink/edge sets defined in `app.css`. Use
the variables, not new hues:

- Levels: `--os-epic-*`, `--os-story-*`, `--os-task-*`, `--os-sprint-*`
- Task board columns: `--os-status-{backlog,todo,progress,review,done,cancelled}-{fill,ink,edge}`.
  Kanban headers read them through `osStatusAccent()`, which prefers the
  tinted `--os-status-*-header` / `-header-ink` set (a wash of the stage hue
  over the card: the edge at 22% in dark, 40% for backlog and 50% for
  cancelled; the fill at 28–30% in light, 40% for backlog and cancelled), with
  an 8px stage dot (`--os-board-dot`) before the title via `.os-board-title`. Hiring views that read the raw set keep solid bands.
- Categorical chips (see `DomainChips`): `--os-role-{amber,teal,violet,pink,blue,green,orange,magenta,slate,cyan,red,lime,indigo,sand}-{fill,ink}`
- Smaller sets read only from `app.css`: `--os-partner-{fill,fill-hover,ink}`
  (the partner type badge), `--os-incomplete-{fill,ink}`, `os-add-bg` /
  `os-add-bg-hover` (the Add button), `os-sprint-band` and `os-sprint-ink`.
- Calendar events wear `.event-pastel` on a `.cal-surface`; don't restyle them
  per view.

- Band header: `os-band` is the ground. Everything on it uses the on-band
  tokens, the same in both modes: `os-on-band` (`#ffffff`, title and chip text,
  14.3:1 on light, 8.5:1 on dark), `os-on-band-meta` (white at 78%, the
  partner and terms line, 9.3:1 / 5.9:1), `os-band-line` (white at 28%, chip
  borders) and `os-band-chip` (`#141822` at 50%, chip fill, 16:1 / 12.8:1
  under chip text). Avatars on the band ring with `ring-os-band`.
- Cover art (project and hub covers): `--art-*` hues (`--art-coral`, `-apricot`,
  `-butter`, `-sage`, `-teal`, `-orchid`, `-mist`, `-navy`), `--art-ground-{lilac,mint,blush,sky,peach,sage}`
  backgrounds, and `--art-{ink,charcoal,plum,forest,wine,slate}` card colors.
  Art does not flip with the mode. Hues the brand palette already has
  (`--color-accent-pink`, `--color-accent-coral-light`, `--color-navy`,
  `--color-accent-teal-light`) are used directly, not repeated. Over art, use the
  fixed dark chip `--os-on-art-chip` (hover `--os-on-art-chip-hover`) with
  `--os-on-art-ink` text and `--os-on-art-line` borders, never `bg-white/*` or
  `text-white`. Covers live in `app/components/cover/` (`CoverTile`,
  `buildCoverUrl`, `parseCover`, `CoverStudio`); a pattern cover is the string
  `pattern:<id>` or `pattern:<id>?c=<card color>`, stored wherever the surface
  keeps its image.

### 2.5 Light and dark

The design honors the Appearance setting (`html.light` / `html.dark`, see
`lib/theme.ts`). The light block in `app.css` redefines every `--color-os-*`
variable (the accent has its own blocks, §2.2), so anything built from tokens
works in both modes for free. Check
every new surface in both.

### 2.6 Area tones

Each nav section carries a two-half tone in `AREA_TONES`
(`app/lib/nav-areas.ts`): a pale **tint** that reads on the dark nav, and a
deep **ink** for light mode.

| Area      | Tint (dark) | Ink (light) |
| --------- | ----------- | ----------- |
| Projects  | `#8FB6F2`   | `#2F5FB5`   |
| Community | `#80D5CD`   | `#0f6e7d`   |
| Education | `#FFD461`   | `#8F6500`   |
| Hiring    | `#C9B2F5`   | `#6B4AC2`   |
| Core      | `#FF8B81`   | `#C13D33`   |
| Admin     | `#9FB8D1`   | `#46637F`   |

The shell sets both halves inline (`--area-tint` / `--area-ink`) and `app.css`
resolves `--area` per mode, so anything inside the shell colors from
`var(--area)`. `AreaTile` carries its own pair (`--tile-tint` / `--tile-ink` →
`--tile`) because a tile can show any area, not just the active one.

Washes of the area tone are `color-mix` with a mode-tuned share, never a fixed
alpha: `--os-rail-pill-mix` (the active rail row, mixed from `--area-tint`:
16% dark, 55% light) and `--os-area-wash-mix` / `--os-area-wash-mix-hover`
(the section switcher, mixed from `--area`: 9%/15% dark, 7%/11% light). Never
hardcode an area hex in a component; read it through `var(--area)`,
`AreaTile`, or `areaTint()` / `areaInk()`.

---

## 3. Typography

Two faces inside the shell: **Mulish** for body and controls (`--font-os`,
mapped onto `font-sans`) and **Plus Jakarta Sans** for headings
(`--font-os-logo`, mapped onto `font-heading`, so `h1`–`h6` pick it up). The
wordmark also uses Plus Jakarta Sans.

Sizes below are rendered pixels at the 15px root.

| Role                       | Class                 | Size / weight                                           |
| -------------------------- | --------------------- | ------------------------------------------------------- |
| Page title                 | `chrome.pageTitle`    | `text-2xl` (22.5px), bold, Mulish (`font-os`)           |
| Section title              | `chrome.sectionTitle` | `text-base` (15px), semibold, heading face              |
| Dialog title               | `MODAL_TITLE_CLASS` (via `ModalHeader`) | `text-xl` (18.75px), heading face, `font-semibold` |
| Panel eyebrow              | `chrome.heading`      | `text-xs`, semibold, uppercase, `tracking-widest`, grey |
| Section header in a dialog | `.os-section-header`  | 12px, bold, uppercase                                   |
| Field caption              | `.os-field-label`     | 14px, semibold, sentence case, grey (`chrome.fieldLabel` is `text-sm`, 13px) |
| Tab label                  | `Tabs`                | 13px, medium; bold on the open tab                      |
| Body                       | `chrome.bodyText`     | `text-sm` (13px), grey                                  |
| Controls, buttons, menus   |                       | 13px (12px for `--sm`)                                  |

A section title and a panel eyebrow are different jobs: content pages title
their sections, settings panels label theirs with the eyebrow.

A page title must name `font-os`: a bare `h1`–`h6` takes the heading face
from the base layer. Older pages write titles as literal `font-heading
text-4xl`, `text-[32px]` or `text-[19px]`. A patch at the end of `app.css`
renders the first two as the page title and the third at the section-title size
(keeping the heading face); `text-4xl` with `md:text-5xl` or `text-dark-blue`
is left alone. Use the `chrome` strings in new code.

---

## 4. Shape and spacing

| Token              | Value | Use                                                                   |
| ------------------ | ----- | --------------------------------------------------------------------- |
| `rounded-os-card`  | 12px  | Cards, panels, dialogs, popovers and menus (`OS_SURFACE_CLASS`)       |
| `rounded-os-item`  | 8px   | Nested wells, icon buttons                                            |
| `rounded-lg` / 8px | 8px   | Buttons, fields, item rows, filter pills, rail rows, page-bar buttons |
| 6px                | 6px   | Type badges, label chips                                              |
| `rounded-full`     | pill  | Status pills, avatars, toggles, count badges                          |

Padding: panels `p-5` (`chrome.panelPad`), smaller cards `p-4`
(`chrome.cardPad`), dialogs 20px (built into `.os-modal-card`). Fields sit 20px
apart, with 8px between a caption and its field.

Elevation: cards are flat. Popovers wear `OS_SURFACE_CLASS`
(`shadow-[0_16px_40px_var(--color-os-shadow)]`); dialogs wear
`0 24px 64px var(--color-os-shadow)`.

### 4.0 Glass (journey and Drive pages)

The one place cards are not flat. `.os-glass` (cards, panels, rows) and
`.os-glass-well` (nested wells) are translucent surfaces that blur the soft
neutral ground the journeys layout draws (`.os-glass-backdrop`, built from
`os-container` tokens, never an area tone). A journey route whose `handle` sets
`plainGround: true` (the journeys list) skips that ground and sits on the plain page. Both live in `@layer components`, so
a utility class still overrides them, and they turn solid under
`prefers-reduced-transparency` or where `backdrop-filter` is unsupported. Code
editors, lab panes and dialogs stay solid so text stays easy to read.

### 4.1 Layers

`Z` in `ui/z.ts` holds the stacking classes. Use it for anything that floats
above the page instead of typing a `z-[NN]` value. A component that only
stacks its own pieces (a grid's overlay over its cells) makes itself a stacking
context with `isolate` and uses a small local `z-*` inside it, so it never
competes with the app scale.

| Key             | Class     | Use                                                                                      |
| --------------- | --------- | ---------------------------------------------------------------------------------------- |
| `Z.sticky`      | `z-10`    | Sticky headers and in-flow lifts                                                         |
| `Z.shell`       | `z-20`    | The app's own chrome: rail, mobile top bar, the sticky shell header                      |
| `Z.chrome`      | `z-30`    | Page chrome                                                                              |
| `Z.chromeTop`   | `z-40`    | Chrome that sits over other chrome                                                       |
| `Z.takeover`    | `z-[45]`  | Full-screen editors that cover the shell                                                 |
| `Z.takeoverTop` | `z-[46]`  | A full-screen view opened over a takeover                                                |
| `Z.modal`       | `z-50`    | `Modal`, `Drawer`, toasts                                                                |
| `Z.popover`     | `z-[60]`  | Floating panels (`OS_PANEL_CLASS`), date and time pickers, dialogs opened from a popover |
| `Z.tooltip`     | `z-[70]`  | Tooltips and pickers that must clear a dialog                                            |
| `Z.top`         | `z-[100]` | Navigation progress, the screenshot selector, lightboxes                                 |

---

## 5. The shell

`LayoutOS` lays out every member page: the rail on the left, then a sticky
header (the tab strip, inside the desktop app only, then the page bar), then
the page.

### 5.1 Page bar

`shell/PageBar.tsx`. A single row on `os-bg` with a container hairline
below: 54px tall, 44px (`h-os-pagebar`) under the tab strip.

- **Left:** back/forward (`TablessHistoryNav`, desktop widths only), the
  section's 22px `AreaTile`, the breadcrumb trail, then the `status` slot. The
  trail ends in the page's own title, so a page doesn't repeat its name as a
  big title unless it's a hub.
- **Right, in this order:** the recording pill, the page's `actions` slot, the
  `presence` slot, the route's `handle.headerAction` (e.g. the project view
  switch), **Help** (opens the page's help article in the side panel; only
  shown when an article matches the path), **Ask** (behind `ask-dali`), the
  favorite star and the overflow menu. Help and Ask are labelled text buttons
  (`pageBarTextButton()`).
- **Overflow menu:** the page's own `PageBarMenuItems`, a separator, the
  favorite item (mobile only), "Open in desktop app" (desktop-capable browsers)
  and "Copy link" (⌘⇧C).
- Pages fill the bar from `page-bar-slot.tsx` rather than a toolbar row of
  their own: `PageBarPortal slot="status" | "actions" | "presence"`,
  `PageBarMenuItems`, and `PageBarTitle` (makes the last crumb the title,
  renameable with `onRename`, optional emoji). Icon buttons use
  `PAGE_BAR_BUTTON` (`h-os-pagebar-btn`, 32px square, `rounded-lg`, 18px grey icon,
  `bg-os-hover` on hover, presses to 0.94).

### 5.2 Mobile

Below `md` the rail becomes a 56px (`h-os-topbar`) top bar on `os-nav` (menu,
wordmark, feedback, search, the My Tasks link with its count badge, and the avatar, which opens the same account menu as the rail's user row) and a 276px drawer that slides over an
`os-overlay` scrim. The feedback button moves from its floating corner into
this bar, so nothing floats over the page. The partner portal's bar has its
own bell.

- **Page bar:** the right cluster scrolls sideways and the overflow menu
  stays pinned at the end. The favorite star moves into the overflow menu.
- **Anchored cards** (`AnchoredCard`: event composer, booking details)
  ignore their anchor and center near the top, capped to the screen.
- **Hover-only things have a touch path.** `Menu.Sub` opens on mouse hover
  and toggles on tap; tooltips open from a mouse or focus, never a tap;
  `ContextMenu` opens on a 500ms long-press (cancelled by moving more than
  8px), so a right-click menu still needs no extra trigger. Keyboard hints
  (`⌘K`, menu shortcuts) are hidden on touch.
- **Wide controls scroll, not overflow:** `Segmented` scrolls sideways below
  `md`; grids that can't fit (the notification settings matrix) stack into
  rows with small labels; the project timeline keeps its labels still and
  scrolls its week grid, at least 30px a week.
- The page bar's Help and Ask drop to their icons below `md`, so the
  breadcrumb keeps room.
- Use `dvh`, not `vh`, for heights that must clear the browser toolbar and
  keyboard (modal cards, the command palette).

### 5.3 Page layout

- Open with the content. Hub pages (project detail, member profile) put
  `chrome.pageTitle` on the ground under the bar, then `PageTabRow`,
  `HeroClusterLabel` for labelled clusters, and `OS_DETAIL_CARD` with
  `DetailRow` / `DetailEditRow` for facts.
- Use **a few deliberate cards**, not one per section and not none. Things
  that are objects (a facts summary, a sidebar list, a table) get a
  `chrome.panel`; prose sits on the ground. Two blocks on a page read well;
  four do not.
- A section that is not a card is `chrome.sectionShell`: a title on the ground
  with its content below. Don't nest a card inside a boxed section.
- Row 1 is the tabs with the page's main action at the right end; row 2 is
  search, filters, then the count and any switch (§6.6). No per-column Add buttons.
- **Sticky sidebars:** the shell clips sideways with `overflow-x-clip`, which
  is not a scroll container, so page-level `sticky` works. Offset it by the
  shell header: `md:sticky md:top-[var(--os-shell-header-h)]` (published by
  `useShellHeaderHeight`; the side panel's `PanelFrame` does this).
- **Full-height panes:** set `handle.fitViewport = true` on the route (resolved
  in `shell/RoutedPage.tsx`, used by calendar, booking links and education
  manage), make the page `flex min-h-0 flex-1 flex-col`, and let one
  `min-h-0 flex-1 md:overflow-y-auto` child scroll. `flushPane` drops the
  page's top gutter; `bleedPane` paints edge to edge (the home hero).

---

## 6. Components

### 6.1 Buttons

Buttons are 13px with an 8px corner.

| Button | Class | Look |
|---|---|---|
| Primary | `<Button>` / `buttonClasses("primary", size)` | Pastel accent fill, `os-on-accent` label |
| Solid primary | `<Button solid>` (`.dali-btn--solid`) | Solid accent fill (`--os-accent-ink`) with the page background as its label, for the one decisive action on an auth or onboarding screen; pastel is for everything else |
| Ghost | `.os-btn-ghost` | Grey text, container fill on hover |
| Add | `.os-add-btn` (`--sm`, or `chrome.quietBtn`) | Bordered, heavy plus, for "make a new one" |
| Mode toggle | `.os-edit-btn` + `aria-pressed` | Outlined; fills with the accent when pressed |
| Page action | `chrome.actionBtn(active)` + `chrome.actionIcon` | 30px (`h-8`), bordered, `rounded-lg`; accent ink and wash when active |
| Page bar | `PAGE_BAR_BUTTON` | 32px icon square, borderless |
| Page bar, labelled | `pageBarTextButton(active)` | 32px, 13px grey label (Help, Ask) |
| Icon only | `IconButton` (`ui/IconButton.tsx`) | Label becomes the tooltip and accessible name; `tone="destructive"`, `shortcut`, `tooltipSide` |

`<Button>` from `ui/Button.tsx` is restyled inside the shell (`.dali-btn`):
8px corner, 13px, a fixed 32px height (36px for `size="md"`), primary on the
pastel accent, secondary outlined, ghost quiet, `destructive` filled red (what
destructive confirms use). Sizes `xs`, `sm`, `md`. `tone="danger"` turns a
secondary or ghost label to the danger ink (`--color-os-red`) without filling
it. For a `<Link>` or a bare submit button, `buttonClasses(variant, size,
className, solid, tone)` gives the same dress. Use it freely.

The `.os-edit-btn--sm` / `--strong` modifiers exist but have one or two users
each; don't reach for them in new code.

Secondary actions on cards and list rows ("Open", "Mark as read") are
icon-only `IconButton`s in the card's top right. Choices the user must make
(Accept / Maybe / Decline) keep visible text; on dense task cards they are
26px chips (`.os-cta`).

### 6.2 Forms

- Wrap the form in `chrome.formClass` (`.os-form`). Inside the shell it dresses
  native inputs, selects, textareas and the `Select` / `DateField` popover
  triggers with the well fill, container hairline, 8px corner, 13px type and
  accent focus border. Fields then carry only sizing classes.
- `.os-form` matches inputs **by type**. Always write `type="text"`; an input
  with no type renders bare.
- Captions: `label > span:first-child` and `dt` inside `.os-form` get the
  caption style automatically (14px semibold, sentence case). A caption inside
  a `<div>` must name `.os-field-label`.
- Layout with `.os-field-group` (stacked caption and field) and
  `.os-field-row` (side-by-side groups). `.os-field-hint` for help text,
  `.os-required-mark` for the asterisk.
- Invalid fields: pass `invalid` to `FormField` to set `aria-invalid`. The
  field gets the red (`--color-destructive`) border inside `.os-form`. Show the
  message beneath it in the error style; do not color the label.
- Outside a form: `chrome.formTrigger` for a lone Select trigger,
  `chrome.compactField` for a field in a table cell or toolbar.
- Read-then-edit records: `.os-form-readonly` shows the same form as plain
  labels and values until the pencil flips it.
- Text entry goes through one family in `ui/`; reach for the first that fits:
  - `FormField`: a captioned field in a form (label, hint, `invalid`). Text,
    email, url, number, password, tel, or `multiline`.
  - `TextInput` / `TextArea`: the bare control when the caption is laid out
    separately. `size` sm, md or lg (lg is 16px type below the `sm`
    breakpoint, 15px above, so iOS does not zoom on focus; 44px tall, `os-touch`);
    `invalid`, `mono`, `align="right"` (tabular numbers), `chars` (the native
    `size`). `variant`: `field`
    (well fill, hairline), `quiet` (field geometry, no fill or border at rest;
    hairline on hover, accent border and well fill on focus; for inline
    editors that read as text until touched), `bare` (borderless, transparent,
    inheriting type, for a title, chip or table cell). `tone`: `os`, `guest`
    (booking pages), `auth` (sign-in forms, which ignores `size`). `TextArea`
    adds `resize`, and
    `autosize` with `maxRows` to grow with its content.
  - The look lives in `.os-input` classes in `@layer components` (`app.css`),
    so caller classes override the base look (`w-24`, `border-os-amber`,
    `rounded-full`, `leading-relaxed`). Prefer a variant or tone over an
    override, and put `className` only on what is genuinely one-off.
  - `InlineEdit`: a bare (or `variant="quiet"`) field that saves on Enter or
    blur and restores on Escape (page titles, rail names). Skips unchanged and
    empty values unless `allowEmpty`. Also `fit`, `selectOnFocus`, `id`.
  - `Composer`: an autosizing message box. Enter sends, Shift+Enter adds a
    line, IME composition never sends. `trailing` holds the send button. With
    `name` and `defaultValue` and no `onSubmit` it is uncontrolled and Enter
    submits the enclosing form. `submitKey="mod-enter"` sends on ⌘Enter
    instead.
  - `NumberField`: a small box for whole or decimal numbers. Controlled with
    `onCommit`, or `name` + `defaultValue` inside a plain form.
  - `SearchInput`: `size` xs to lg; `variant="bare"` inside another surface
    (command palette, pickers); `leading` swaps the search glyph for a scope
    chip. Its focus is a soft accent ring, not the border.
  - `CodeInput`: one-time code boxes. `tone="auth"` for sign-in, `"guest"` for
    booking.
  - Choice groups that post with a plain `<Form>`: `Segmented` with `name`
    (`look` track or tiles), `ToggleChipGroup` with `name` for several
    values, `Radio` with children when the whole row is the option.
- Use the shared `SearchInput`, `Select`, `Combobox`, `MultiSelect`,
  `DateField`, `TimeField`, `Checkbox`, `Radio`, `Toggle`. No native `<select>`
  or `window.confirm` in new UI.
  ESLint (`dali-api/eslint.config.js`, `.tsx` outside tests) bans native
  `<select>`, textareas, checkbox, radio, date, time, month and week inputs,
  any `<input>` that isn't `hidden`, `file`, `range` or `color`, and
  `window.confirm` / `alert` / `prompt`, outside `app/components/ui`. Editor
  node views keep native text fields and are exempt by path: doc editors and
  schema, slides, the journey canvas and lab, and `MentionTextInput`. The
  exemption covers text fields only; selects, choices, dates and `window.*`
  dialogs stay banned there.

### 6.3 Dialogs

- Card: `modalCardClass(size)`, which is `.os-modal-card` (12px corner,
  hairline, cast shadow, 20px padding) capped at 85vh and scrolling inside.
- Dialogs portal to `<body>` and still get the shell dress: `useOsShellRoot`
  puts `.os-shell` on `<html>`. Write shell rules as `.os-shell .x` so they
  reach portals too.
- Every dialog is `Modal` (`components/Modal.tsx`: `role="dialog"`,
  `aria-modal`, focus trap, Escape closes the topmost). It takes `labelledBy`
  (required), `placement` (`center` or `top` for tall cards), `layer`
  (`Z.popover` to open over a popover), `initialFocusRef`, `disableEscape` and
  `containerClassName`; the default card is `modalCardClass("max-w-md")`. Pass
  a width through `modalCardClass(size)`, not a hand-written card. The scrim
  is `bg-os-overlay`. Don't hand-roll a portal overlay.
- Furniture: `ModalHeader` (title in `MODAL_TITLE_CLASS`, optional subtitle and
  `actions`, a `.os-icon-btn` close; `hideClose`, `closeLabel`) and
  `ModalFooter` (a ghost Cancel then your buttons, `gap-2`, `mt-6`;
  `cancelLabel`, `cancelDisabled`). `.os-modal-divider` and
  `.os-section-header` divide a long dialog. The older `.os-modal-title` and
  `.os-modal-footer` classes have one or two users; don't add more.
- A side sheet is `Drawer` (`ui/Drawer.tsx`, built on `Modal`): `title`,
  `headerActions`, a pinned `footer`, `width` 360 or 480, `side` right
  (default) or left (mobile nav).
- A card anchored beside a clicked rect (calendar composer, booking detail)
  is `AnchoredCard` (`ui/floating/AnchoredCard.tsx`), not a Modal.
- Confirm, alert, prompt and pick-one (`dialog.choice({ title, options,
  selected })`) go through `useDialog()` / `useConfirmSubmit()`;
  feedback through `useToast()`. Never a hand-rolled `<Modal>` confirm, an
  inline "Delete → Confirm delete" button swap, or a two-click armed button.

### 6.3.0 Which surface

Ask: does the person need the page behind it while they use it?

| Surface | Use for | Not for |
| --- | --- | --- |
| Side panel (`?side=`) | A record opened from a list or board that people read, edit and step through; documents, Help, Ask | Creating; confirms; small read-only cards |
| `Modal` | Short focused work: a create form of a few fields, a picker, media, consent, a small read-only card. Up to `max-w-2xl` except media | Records worked down a list; long editors with their own list; a modal opened from a modal |
| `useDialog` / `useConfirmSubmit` | Confirm, alert, prompt, pick one | More than one field or a preview |
| `Drawer` | Secondary work that needs height but not the page: compose, mobile nav, a rail that doesn't fit | Records |
| `AnchoredCard` / `Popover` | Quick create or a peek at the click; editing one field | Multi-section content |
| Page | Long-lived work with its own list or sections | Quick actions |

Record panels: a page renders `SidePanelContent` (`components/side-panel/`)
while `useRecordPanel(type)` names it in the url; the panel portals into the
shell's frame. Every panel runs the full height of the main area and its
header shares the page bar's row. The header carries crumbs, a position
("3 of 24", "Not in this list"), previous and next (`j` / `k`), Copy link and
the page's actions. Records open at 480px, documents at 45%, both resizable.
The panel slides in from the right and slides out on close or Esc; reduced motion skips both.
One panel shows at a time. A list whose record wants most of the screen (an
expense with its receipt) keeps its own layout rather than squeezing into the
panel.

Dismissing never throws away work. Content autosaves, or the surface passes
`isDirty` and close, Esc, the scrim, previous and next, and navigating away
ask "Discard changes?".

Names: "panel" is the `?side=` panel, "drawer" is `Drawer`, "pane" or "rail"
is a fixed column inside a page or editor.

### 6.3.1 Destructive actions

**Every action that deletes data, revokes access, or can't be undone from the
UI confirms first, with `tone: "destructive"`.** That covers deletes, removals
from a roster or group, revoking a pass/session/invite, discarding unsaved or
in-progress work, and clearing a configured binding.

Destructive tone is also right where an action can't be walked back and the
consequence lands outside the lab — exposing a document or project to the
public internet, putting an agreement in force, releasing a hiring decision.
Nothing is deleted, but the red button and the focus-on-Cancel are the point.

- Reversible state moves use the **default** tone: a status change, moving an
  item, unlink-and-relink, and archive **where an unarchive exists** (a room
  archives reversibly, so it's default; an agreement doesn't, so it's
  destructive — check before you pick).
- Removing a row from an unsaved draft (a form-builder question, a rubric
  criterion being composed) needs no confirm at all. Removing one that carries
  written content does.
- Copy: the title is a question ending in `?`, naming the thing
  (`Delete "Weekly sync"?`). `confirmLabel` is the verb alone (`Delete`,
  `Remove`, `Revoke`) — never leave it as the `Confirm` default. `description`
  says what is lost and whether it comes back.
- Catastrophic and unrecoverable (a project, a database) escalates to
  `dialog.prompt` with `tone: "destructive"` and a `validate` that requires
  typing the name.
- When the action's failure has nowhere else to land, pass `onConfirm` (on
  `confirm` only) so the dialog holds open and shows the error inline.
- The destructive confirm shows a warning icon (override with `icon`) and
  focuses Cancel.

### 6.4 Popovers and menus

`Select`, `Menu`, `ContextMenu`, `Popover`, `Combobox` and `MultiSelect`
already wear `OS_PANEL_CLASS` / `OS_MENU_ITEM_CLASS`. A hand-rolled popover
uses `chrome.popover` (`OS_SURFACE_CLASS`). Page toolbar filters use
`OS_FILTER_PILL_CLASS` plus a width. The rail's area and account menus are the
one exception: `osMenuClass` / `osMenuItemClass` in `os-shell-chrome.ts`.

Picking a member is `PersonPicker` (`ui/PersonPicker.tsx`): `mode="multi"` is a searchable `MultiSelect` with removable chips, the default single mode is a `Combobox` that shows the chosen person and takes `onQueryChange` with `filterLocally={false}` when `people` comes from a search. Rows are an avatar, the name and a secondary line (email or handle). Don't hand-roll a member list; mixed pickers that add groups or typed addresses (the calendar `ParticipantPicker`) reuse `PersonLabel` for the member row.

A row of per-column filters (Filter button with count badge, pills, Clear all,
result count) is `FilterBar` in `app/components/FilterBar.tsx`. Pass it columns
with a `renderPicker`; `ColumnFilters` (value lists over rows) and the form
results bar (`ResultsFilterBar`) are built on it. A single "Filters" button
that opens a panel is `FiltersPopover` from `ui/filter-panel.tsx`, filled with
`FilterField`, `FilterGroup`, `FilterToggleRow` and `FilterPill`, with
`FilterCountBadge` and `FilterResetButton`.

### 6.5 Status badges and chips

- Status is **one neutral pill with a colored dot**: `Pill` from
  `app/components/ui/Pill.tsx` with `dot={tone}` (`size` `xs`, `sm` for dense
  rows and tables, `md`). The dot reads the status edges: `accent` is the
  progress edge, `success` the done edge, `warning` the review edge, `danger`
  `os-red`. `outline` is for applicant-facing pages. Don't tint the whole chip. Existing tinted chips use
  `tone={tone}` on the same `Pill` until the look is decided.
- Task, story and epic status has six colors, more than the pill tones hold.
  Use `StatusDot`, `StatusPill`, `StatusText` or `TASK_STATUS_OPTIONS` from
  `app/projects/progress/PropertyChip.tsx`, never a tone or a new color list.
- Tones: `success` (accepted, submitted, completed, open), `accent` (invited,
  scheduled, in review), `warning` (waitlisted, in progress, awaiting),
  `danger` (rejected, cancelled), `neutral` (draft, unknown).
- The filled `tone` variant is reserved for a section header's readiness pill
  ("Ready", "Locked").
- Record type badges: `.os-type-badge--{epic,story,task,partner}` (6px corner).

### 6.6 Lists, tabs and switches

- Linked item rows: `.os-item-list` of `.os-item-row`.

**Pick the control by what it does. First match wins.**

| What it does | Use | Looks like |
|---|---|---|
| Opens different content | **Tabs** (`Tabs`) | Sits on a thin line. Open tab: soft tint of the section color, bold, with a 2px mark on the line |
| Shows the same things another way (list or board, week or month) | **Switch** (`Segmented`) | Grey box, small, never the section color |
| Picks the one record the page is about, from a list that can grow (cycle, domain, term) | **Select** | Select field |
| Picks which set the page lists, with no All (Active or Alumni, Waiting or Reviewed) | **Switch**, first in the toolbar | Grey box |
| Narrows a list, and can be cleared (status, role, type, person) | **Filter** | Filter button beside search, applied filters as chips |
| Sets a value that is saved | **Switch** inside the form | Grey box |

**Page tabs** (not the desktop app's window tabs)
- Tabs sit on a 1px `os-container` line as wide as the content. The open tab has round top corners, a flat base and a 2px `os-accent-ink` mark on the line.
- 38px tall, 13px side padding (11px on the icon side), 8px top corners, 4px between tabs. 34px tall in a panel or dialog (`size="sm"`).
- The page's main button or settings gear sits at the right end of the row, above the line. If the page has a title, its actions sit beside the title instead.
- Open: background `os-tab`, label `foreground` weight 700, icon `os-accent-ink`. Others: no background, label and icon `os-grey`, weight 500. Hover: 4% of the text color in light, 8% in dark. Keyboard focus: a 2px `os-focus` ring inside the tab.
- A tab someone cannot use is hidden, not greyed out.
- `os-tab` is the section color mixed into the page: 36% in light (55% in Education, whose yellow is too faint), 24% in dark, over transparent so it works on cards and dialogs. It is only for the open tab.
- Icons: every tab in a page's row has one, and tabs in a panel or dialog have none. It is 16px, before the label. A label is always shown. No two tabs in a row share an icon, except tabs built from data such as interview rounds.
- Counts are plain text after the label. No badge. Zero is left off.
- Keep labels to one or two words where possible. Aim for seven tabs at most.
- Every page tab has its own URL: a path or a search param. Refresh returns to it.
- A row that is a sequence of phases also shows a mark after the label: a green tick for done, an amber triangle for overdue, a dot for current, nothing for not started. Each has text for screen readers.
- **One row of tabs per page.** A second row that only narrows a list is a filter. A second row that opens more content means the page needs splitting.
- A row wider than the page scrolls sideways, with the open tab in view. 40px tall on touch screens.

**Switch**
- 28px, `os-well` box, 8px corners, 2px padding; 6px thumb in its own token (`os-switch-thumb`, `#ffffff` light, `#40404c` dark) with a 1px `os-container-hi` ring. Label 12px.
- Two to four choices. Icons only for views such as Board and List or Calendar and Timesheet. An amber option may warn about a consequence, such as a promotion.
- When a pick saves right away, set `activation="manual"` so arrow keys only move focus. `look="tiles"` is for 1 to 5 scores.

**Never:** an underline without the tint, a colored switch, tabs inside a box, a clearable filter drawn as tabs or a switch in a page toolbar, a tab bar built in a page.

- **Page row** (`PageTabRow` in `os-page.tsx`): one row under the header. The
  tabs sit on the left, the open tab's own controls on the right, and,
  when the page passes `onSettings`, a settings gear (`IconButton`, label from
  `settingsLabel`) pinned far right after a 1px divider, outside the tablist,
  on every tab. Controls (button, toggle, search, menu or custom) are
  secondary (ghost, 26px, `h-7`) and at most one primary (an accent pill that
  keeps its label at every width).
  Tab content can hand its own toolbar to the row with `PageRowControls` inside a
  `PageRowControlsScope`. Nothing above the row changes when the tab changes.
  The row measures its own width (not the viewport, so a side panel counts)
  and the controls at each density, then picks the first that fits: full
  labels, then icons, then a "⋯" `Menu`, and otherwise the controls take their
  own row under the tabs. There are no fixed breakpoints. The tabs never
  fold and the gear never moves: the tabs leave room for it, so on a phone
  the gear stays on their line and a long row scrolls instead.
- **Band header** (projects, behind `project-band-header`): an `os-band` band
  (navy) with the emoji, title, partner and terms, outlined role chips and team
  avatars on the left, and the cover on the right at 342px by 128px with 12px
  corners, hidden below `md`. A pattern cover paints the band in its card color
  and draws `CoverTile`; an uploaded image fills the box; no cover shows the
  generated art. Editors get a "Change cover" button on hover that opens
  `CoverStudio` (style, card color, upload, remove); below `md` that button is
  a chip in the band. The compact header stays on Partners and Admin pages.
- `.os-subtab-active` (container fill with an accent stripe) marks the active
  row in the partner portal's rail (`railRowClass`). The member rail uses the
  sliding area pill instead (§6.7).
- Empty states: `EmptyState` (`ui/empty-state/EmptyState.tsx`, the only one:
  admin and mentorship use it too), a small dashed illustration drawn in CSS
  (`art`, from the library in `ui/empty-state/art/`, one file per subject) above an
  optional bold `title` and one muted line, with optional actions below. Use it for an
  empty folder, board, list or filter result instead of a bare line of text.
  Every new or reworked page, list, board, folder, feed or search result ships
  with one. Pick the `art` from `ui/empty-state/art/` that names
  the object (pairs for people, search for no
  matches). Add a variant only when none fits. The title says what is missing ("No
  rooms yet"), the line says what shows up there, and the page's create action
  goes in `actions`. Lines inside a panel or card stay plain muted text.

### 6.7 Rail

The desktop sidebar is `Rail` (`app/components/shell/Rail.tsx`) on `os-nav`
with a container hairline at its edge, tinted by the active section's area
tone (§2.6).

- **Geometry.** 264px (the mobile drawer is 276px). It is drawn on the 16px
  grid the design was made on:
  `.os-rail-scale` restates Tailwind's spacing, text and radius variables at
  16px so the rail doesn't shrink with the 15px root. It can be hidden
  (`⌘\`, the edge handle, or the page-bar button), which leaves the toggle in
  the page bar or tab strip.
- **Icons.** 18px lucide at `strokeWidth={1.5}`. The lighter stroke is
  deliberate and stays inside the rail; everywhere else keeps the default.
- **Rows.** 32px tall, `rounded-lg`, 14px type. Inactive rows are grey and
  wash with `bg-os-hover` on hover; active rows carry the foreground ink in
  semibold.
- **Quick items** (Calendar, Email, pinned pages) are icon-only until active;
  the active row's label morphs open with a 0fr↔1fr grid-track animation.
  Unread state is a 7px accent dot on the icon's top-right corner, ringed in
  `os-nav`, not a dot floating in the row.
- **Header.** The wordmark, the bell (with a danger-ink count badge) and the
  hide toggle (`⌘\`).
- **Search** is a 36px bordered card button (`os-card` fill, container
  hairline, `rounded-lg`) with the ⌘K kbd plate at its right edge.
- **Section switcher.** A card washed with the area tone
  (`color-mix(var(--area) var(--os-area-wash-mix), var(--color-os-card))`,
  hover share `--os-area-wash-mix-hover`), bordered in `var(--area)`, led by
  the section's `AreaTile`.
- **Subtabs.** One sliding pill marks the active row:
  `color-mix(var(--area-tint) var(--os-rail-pill-mix), transparent)`, with no
  stripe, animating between rows at 220ms. Row icons tint to `var(--area)`
  when active or hovered; labels stay in the ink. Count badges wear the area
  color.
- **User row.** The avatar is a circle, like every avatar (§6.8).

### 6.8 Avatars

Organizations are rounded squares (`OrgAvatar`: `rounded-lg` small,
`rounded-os-card` large), so a partner logo never reads as a person.

People are circles. `Avatar`, `ProfilePhotoAvatar`, the `PhotoUploadField`
preview and the rail's user row all use `rounded-full`. Never use a rounded
square for a person. Initials fallbacks keep the same circle with the tinted
fill. `Avatar` sizes are `xs`, `compact`, `sm`, `md` and `lg`; pass `userId`
for the presence dot.

### 6.9 Other shared primitives

Reach for these before writing your own (all in `ui/` unless noted):

| Component | Use |
|---|---|
| `Checkbox` | `label`, `description`, `size` md or lg (a 20px round check), `shape` auto or square |
| `Toggle` | A switch over a checkbox: `label`, `description` |
| `ToggleChip` / `ToggleChipGroup` | `aria-pressed` pills (`on`, `onToggle`, `locked`, `shape` pill or circle); the group takes `options`, a value array and `name` |
| `DateField` | `mode` date, datetime-local or time; controlled or `name` + `defaultValue`; `min`, `max`. Popover picker on `MonthGrid` |
| `TimeField` | A typed 12-hour time (`value`, `onChange`, `step`) |
| `Combobox` / `MultiSelect` (`floating/`) | Searchable single select (`allowCustom`, `onQueryChange`, `filterLocally`) / multi select (`searchable`, `chips`, `name`) |
| `Tooltip` / `InfoTip` (`floating/`) | `content`, `placement`, `variant` label or rich, 250ms delay; `InfoTip` is a muted ⓘ with a rich tooltip |
| `AnchoredCard` (`floating/`) | A card beside a clicked rect (§6.3) |
| `modal-fields` | `Field`, `FieldPair`, `ModalSection`, `PropRow` for dialog forms |
| `Pager` | `LoadMore` (load-more button with counts) and `PagerLinks` (prev/next links) |
| `Spinner` | `Loader2` with a required screen-reader `label`; `size` sm/md/lg |
| `ProgressBar` | `pct`, `tone` accent or success |
| `Truncated` | One line that shows a tooltip only when cut |
| `SortableTh` | A sortable table header |
| `MetaList` | A label/value grid; values can be muted, urgent or positive |

`Card` (`ui/Card.tsx`) is legacy; pages use `chrome.panel`. Other
`useOsChrome()` keys: `card`, `cardPad`, `iconBtn`, `fieldLabel`,
`fieldRadius`, `bodyText`. `PageRowControlsBoundary` (`os-page.tsx`) keeps a
dialog's tab row from showing the page's controls; `Modal` already wraps its
content in one.

---

## 7. Icons

`lucide-react` line icons, sized by class (`h-4` renders 15px): `h-4` in
controls, `IconButton` and labelled page-bar buttons (`chrome.actionIcon`),
17px in detail rows (`OS_DETAIL_ICON`), `h-3.5` in eyebrows
(`chrome.headingIcon`), a literal 18px on page-bar icon buttons (star,
overflow, share). Icons are monochrome grey (`text-os-grey`) and go to
`text-foreground` on hover. The rail is the exception twice over: its icons
run 18px at `strokeWidth={1.5}` (§6.7), and its subtab icons tint to the area
tone. Never use a colored icon alone to mean a state; pair it with a label or
a `Pill`.

---

## 8. Motion

Keep it quiet. Hover responses run at 75ms (the default transition duration);
the `.os-*` buttons and fields keep their 0.15s color and border transitions.
The Add button and rail rows press to `scale(0.97)`, page-bar buttons to 0.94.
The rail's pill and label morph at 220ms, the switch's thumb slides in 200ms.

Entrances are short and only where content appears in place: floating panels
(`animate-panel-in`, 120ms), side and detail panels, and the meeting, recorder
and notebook surfaces (`.os-enter-rise`, `.os-enter-slide`, `.os-pop`,
220–280ms). No entrance on a page load, with one exception: opening a
Resources hub. The clicked card presses and launches its arrow, morphs into
the hub's band through a view transition (`hub-band`, `hub-title`,
`hub-cover`, 480ms with a slight overshoot), and the hub's parts rise in
60–220ms apart (`.hub-rise`, `--hub-delay`). Every animation stops under
`prefers-reduced-motion`.

---

## 9. Copy

- Short and plain. Label-first; if a control needs explaining, put it in a
  tooltip, not helper text under the label.
- **No em dashes** in UI strings. Use a period or comma instead. A bare "—" as
  an empty table cell is fine.
- Sentence case for titles, buttons and field captions. Uppercase only comes
  from the eyebrow and dialog section-header classes.

---

## 10. Accessibility

- Focus: fields show the accent border (`SearchInput` a soft accent ring),
  buttons a 2px `os-focus` ring with a 2px gap. Never remove focus without a replacement.
- Icon-only controls need a label (`IconButton` requires one).
- Clickable cards are real links or buttons.
- Touch targets are 40px on touch screens. `IconButton`, `Button` `sm`/`xs`,
  `PAGE_BAR_BUTTON`, `OVERFLOW_BUTTON`, `.os-icon-btn`, `Segmented`, `Tabs`,
  `FilterBar` pills and the mobile top bar already grow; for a dense control of your own add
  `touch:min-h-[40px] touch:min-w-[40px]` (not `min-h-10`: the root is 15px,
  so `10` is 37.5px). Where a glyph can't grow without moving its row (a chip's
  remove "x"), add `TOUCH_HIT_AREA` (`ui/touch-target.ts`) for an invisible
  larger hit area.
- Text fields are at least 16px on touch screens, or iOS zooms the page on
  focus. One rule at the end of `app.css` does this for every input, textarea
  and select; don't fight it with a smaller font on touch, and never add
  `maximum-scale` to the viewport meta.
- Check contrast in both modes, and on more than one section tone: the accent
  changes per page. Tokens pass; custom colors might not.

---

## 11. Checklist for a new page

1. `const chrome = useOsChrome();`
2. Put page actions in the page bar (`PageBarPortal slot="actions"`, extra
   items in `PageBarMenuItems`), not a toolbar of their own. One controls row
   below it, at most; tabs go through `PageTabRow`, and §6.6 says which control is a tab.
3. Box only the objects, in `chrome.panel` with `chrome.panelPad`; sections
   with `chrome.sectionShell` and `chrome.sectionTitle`.
4. Forms in `chrome.formClass`, every input typed, shared field primitives.
5. Buttons from §6.1, icon-only secondary actions through `IconButton`.
6. Status as a neutral `Pill` with a dot; empty lists through `EmptyState`.
7. Dialogs through `Modal` with `ModalHeader` / `ModalFooter`, or
   `useDialog()`; destructive confirms with a verb label.
8. Dense controls of your own reach 40px on touch.
9. Tokens only, no hex. Accent from `bg-os-accent` (fill) or
   `--os-accent-ink` (text, borders). Check light and dark, and two sections.
10. Short copy, no em dashes.
