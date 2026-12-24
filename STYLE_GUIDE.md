# DALI OS style guide

How the web app (`dali-api/`) looks, as short rules. **Values come from the
code. Rules come from this guide. Where they disagree, that is a bug to fix.**

Change a token or a rule and you change this file with it. The tables in
[section 11](#11-values) are generated from `app.css`: run `npm run docs:style`
in `dali-api/`. A test fails when they are stale.

## 1. The short version

- One look everywhere. No page has its own dress. Sign-in, guest booking,
  certificates, games, landing scenes, slides and emails are the only
  exceptions.
- Use the shared component. If it can't do what you need, extend it.
- Tokens only. No hex, no raw Tailwind palette color, no `text-[Npx]`.
- The section color is for the main button, the open tab, the open sidebar row
  and links. Everything else is neutral.
- Cards are white, flat, with a 1px line. Only things that float cast a shadow.
- Look at your page in light, in dark and at 390px wide before you call it done.

## 2. Page titles

A page about one named thing shows its name. A place you go to find things
doesn't.

- **No visible title**: lists, boards, calendars, dashboards, settings and
  every Admin section. `<PageTitle hidden>` keeps the `h1` for screen readers,
  and the name must be in the trail.
- **Title**: one project, person, organization, application, meeting, cycle,
  course or album, on all its tabs, with its status and actions beside it. Also
  a document, a full-page form or agreement, and a page with no sidebar or
  trail. Use `<PageTitle>`, or `RecordHeader` with a line and actions.
- Home keeps its greeting. It is the only exception.
- An Admin page has no description line. If people need the explanation, put it
  in an `InfoTip` beside the main action.
- Add a new route to `app/__tests__/guards/page-titles.table.ts`. Its test fails
  until you do.

## 3. Tabs, switches and filters

Pick the control by what it does. First match wins.

| What it does | Use | Looks like |
|---|---|---|
| Opens different content | **Tabs** (`Tabs`) | On a thin line. Open tab: soft tint of the section color, bold, a 2px mark on the line |
| Shows the same things another way (list or board, week or month) | **Switch** (`Segmented`) | Small grey box, never the section color |
| Picks the one record the page is about, from a list that can grow (cycle, domain, term) | **Select** | A field |
| Picks which set the page lists, with no All (Active or Alumni) | **Switch**, first in the row | Grey box |
| Narrows a list, and can be cleared (status, role, type, person) | **Filter** (`FilterBar`) | Filter button beside search, applied filters as chips |
| Sets a value that is saved | **Switch** inside the form | Grey box |

**Tabs**

- 38px tall, 34px in a panel or dialog (`size="sm"`), 40px on touch. The
  component owns every measurement.
- One row per page. A second row that narrows a list is a filter. A second row
  that opens more content means the page needs splitting.
- Every page tab has its own URL. Refresh returns to it.
- Tabs in a page's row have a 16px icon; tabs in a panel or dialog have none.
  No two icons repeat. Labels are one or two words. Aim for seven at most.
- A count is plain text after the label. Zero is left off.
- A tab someone can't use is hidden, not greyed out.
- A row of phases adds a mark after the label: a green tick for done, an amber
  triangle for overdue, a dot for current. Each has text for screen readers.
- A row wider than the page scrolls sideways.

**Switch**

- 28px, 12px label, two to four choices. Icons only for views such as Board
  and List.
- When a pick saves right away, set `activation="manual"` so arrow keys only
  move focus. `look="tiles"` is for scores from 1 to 5.

**Never**: an underline without the tint, a colored switch, tabs inside a box, a
clearable filter drawn as tabs, a tab bar built in a page.

## 4. The rows above a list

- **Row 1**: the tabs, with the main action at the right end. `PageTabRow` with
  `controls`, or `PageRowControls` from the tab's content inside a
  `PageRowControlsScope`. The settings gear sits last.
- **Row 2**: search (280px), Filter, the applied chips, then at the right the
  count and the List or Board switch. `FilterBar` draws it.
- With no tabs there is no row 1, and the main action ends row 2.
- The count comes from `filterCountText`: "18 applications", or "4 of 18
  applications" when filtered.
- Build filters with `choiceFilter` (one value), `listFilter` (several) or
  `dateRangeFilter`. Use `ColumnFilters` when the choices come from the rows.
- Clear removes the filters and the search. A filter marked `scope` (a term)
  says what the page is about, so Clear leaves it.
- Filters live in the URL: `useSearchParamChoice`, `useSearchParamState` or
  `useColumnFilters({ inUrl: true })`. Pass `resets: "page"` on a paged list,
  and run its search and filters on the server.
- A list of things with a status shows it on every row and has a Status filter.
  Unsent or active first, then newest first.

## 5. Status

- A status is a grey tag with a colored dot and its name: `Pill` with `dot`.
  Never a colored wash, never color alone.
- The dot says what the status means, whatever the page calls it. The one map
  is `StatusMeaning` in `app/lib/status-meaning.ts`.

| Meaning | Dot | Statuses |
|---|---|---|
| `unset` | grey | Draft, Backlog, Ended, Cleared, Archived |
| `queued` | violet | To do, Scheduled, Interview |
| `active` | teal | New, In progress, Submitted, Ready to send |
| `waiting` | amber | In review, Needs review, Deciding, Waitlisted |
| `done` | green | Done, Accepted, Sent, Live, Open for applications |
| `stopped` | red | Rejected, Cancelled, Overdue |

- `Pill` without a dot is a plain label. A domain, term or tag keeps its own
  chip (`DomainChips`, `BoardCardChip`).
- **Board columns** are a card: 1px line, 12px corners. The header is the dot,
  the name and the count. No colored header, no stripe on a card, no Add button
  per column. Use `KanbanBoard`, or `app/components/board/column.tsx`.
- Tasks, stories and epics: `StatusDot`, `StatusPill` and `TASK_STATUS_OPTIONS`
  in `app/projects/progress/PropertyChip.tsx`.

## 6. Color and surfaces

- One name per color. Where a semantic utility exists, write that: `bg-card`,
  `text-foreground`, `text-muted-foreground`, `border-border`. `os-*` is for
  roles with no semantic name, such as `bg-os-well` or `text-os-muted`.
- `bg-background` is only ever the page. A card is `bg-card` with a 1px
  `border-border`, 12px corners and no shadow. Something raised is `bg-popover`.
- Lines have two weights, `border-border` and `border-os-container-hi`. Don't
  thin one with an opacity step.
- **The accent has two halves.** `bg-os-accent` is the pastel fill, and its
  label is always `text-os-on-accent`. `os-accent-ink` is for text, lines and
  thin washes (`text-os-accent-ink`, `bg-os-accent-ink/10`).
- The shell sets the accent from the page's section (`AREA_TONES`). Never type a
  section's color, and never mix two on a page.
- Hover is `bg-os-hover` on a row and `bg-os-hover-strong` on a lone control.
- Dialog scrims are `bg-os-overlay`; shadows use `--color-os-shadow`.
- Levels (`--os-epic-*`, `--os-story-*`, `--os-task-*`) and categories
  (`--os-role-*`) come in fill and ink pairs. Don't add hues.
- On a band (`bg-os-band`), text and chips use the `os-on-band` and `os-band-*`
  tokens. Over cover art, use `--os-on-art-*`. Art keeps its colors in dark.
- Calendar events wear `.event-pastel` on a `.cal-surface`.
- Journey and Drive pages may use `.os-glass` for cards. Nothing else does.
- `desktop/`, `ios/` and `jobx-extension/` copy these values. Change them
  together.

## 7. Type, corners and space

Mulish for everything. Plus Jakarta Sans (`font-os-logo`) is only the `dali.os`
wordmark.

| Size | Class | Use |
|---|---|---|
| 12 | `text-xs` | Hints, counts, tags, table headers |
| 13 | `text-sm` | Body and controls |
| 15 | `text-base` | Section title |
| 18 | `text-lg` | Dialog title |
| 24 | `text-2xl` | Page title |
| 32 | `text-3xl` | Bands and big numbers |

- Weights are 400, 500, 600 and 700. The sidebar is 14px.
- Two exceptions: a count in a badge is 10px, and calendar cells, week grids
  and score grids may use 10 to 11px where 12 cuts a label off.

| Corner | Class | Use |
|---|---|---|
| 12px | `rounded-os-card`, `rounded-xl` | Cards, dialogs, menus |
| 8px | `rounded-os-item`, `rounded-lg` | Controls 30px and taller, wells |
| 6px | `rounded-md` | Anything smaller or nested |
| Round | `rounded-full` | People, tags, toggles, count badges |

- Panels pad 20px, smaller cards 16px, dialogs 20px. Fields sit 20px apart,
  with 8px between a label and its field.
- The root is 15px, so a spacing step is 3.75px: `h-8` is 30px. Text and
  corners are fixed px.
- A few deliberate cards, not one per section. Objects get a card
  (`chrome.panel`); prose sits on the page (`chrome.sectionShell`). Don't nest a
  card in a boxed section.
- Organizations are rounded squares (`OrgAvatar`). People are circles
  (`Avatar`).

## 8. Components

### Buttons

`<Button>`, or `buttonClasses(variant, size)` on a link. Never by hand.

| Kind | Use |
|---|---|
| Main (`primary`) | The one thing this view is for. One per view. A create action has a plus |
| Grey (`secondary`) | Everything else |
| Ghost (`ghost`) | Cancel and other quiet actions |
| Destructive (`secondary`, `tone="danger"`) | Removes, rejects or withdraws |
| Filled red (`destructive`) | The confirm button in a destructive dialog, and nowhere else |

- 32px, or 28px (`size="sm"`) inside a row or card. 40px on touch.
- Icon only: `IconButton`. Its label is the tooltip and the accessible name.
- A toggle is a grey button with `aria-pressed`.

### Fields

- One look for text, area, select, date, time, combobox, number and search:
  34px in forms, 32px in toolbars (`size="sm"`). The component owns the look; a
  caller passes layout classes only.
- `FormField` draws the label, "Optional", the hint and the error. An error is a
  red edge with a message.
- Pick the first that fits: `FormField`, `TextInput` / `TextArea`, `InlineEdit`,
  `Composer`, `NumberField`, `SearchInput`, `Select`, `Combobox`,
  `MultiSelect`, `PersonPicker`, `DateField`, `TimeField`, `Checkbox`, `Radio`,
  `Toggle`, `ToggleChipGroup`.
- No native select, checkbox, date input or `window.confirm`. ESLint blocks them
  outside `app/components/ui` and the editor node views.
- The round tick only marks work done (tasks, checklists, attendance).

### Dialogs and panels

Ask: does the person need the page behind it while they use it?

| Surface | Use for | Not for |
|---|---|---|
| Side panel (`?side=`) | A record opened from a list or board; documents, Help, Ask | Creating; confirms |
| `Modal` | Short focused work: a small form, a picker, consent | Records worked down a list; a modal from a modal |
| `useDialog`, `useConfirmSubmit` | Confirm, alert, prompt, pick one | More than one field |
| `Drawer` | Secondary work that needs height: compose, mobile nav | Records |
| `AnchoredCard`, `Popover` | Quick create or a peek at the click | Many sections |
| Page | Long work with its own list or sections | Quick actions |

- `ModalHeader` puts an 18px title with a close button at the right.
  `ModalFooter` puts a ghost Cancel then your buttons at the bottom right. No
  divider lines.
- Pass a width through `modalCardClass(size)`. Don't build an overlay.
- Closing never throws work away: it autosaves, or `isDirty` asks first.
- A record panel uses `useRecordPanel` and `SidePanelContent`, with previous and
  next (`j` / `k`) and Copy link.
- Feedback is `useToast()`.

### Destructive actions

- Anything that deletes, revokes, or can't be undone in the app confirms first
  with `tone: "destructive"`. So does something that reaches outside the lab and
  can't be walked back, such as making a document public.
- A move that can be reversed (a status change, an archive with an unarchive)
  uses the default tone. Removing an empty row from an unsaved draft needs no
  confirm.
- The title is a question that names the thing. The button is the verb alone.
  The description says what is lost and whether it comes back.
- For a project or a database, use `dialog.prompt` and have them type the name.

### Menus and other parts

- `Menu`, `ContextMenu`, `Popover`, `Tooltip` and `InfoTip` wear the shared
  floating dress. A hand-made popover uses `chrome.popover`.
- Stack with `Z` from `ui/z.ts`, never a typed `z-[NN]`. A component that only
  stacks its own pieces uses `isolate` and a small local `z-*`.
- Facts lists: `OS_DETAIL_CARD` with `DetailRow` / `DetailEditRow`.
- Also shared: `Pager`, `Spinner`, `ProgressBar`, `Truncated`, `SortableTh`,
  `MetaList`, `modal-fields`.

### Empty states

- Every page, list, board, folder, feed and search result has one:
  `EmptyState` with an `art` from `ui/empty-state/art/`, a title saying what is
  missing, one line on what shows up there, and the page's create action.
- A filtered list has its own "No X match", usually with `art="search"`.
- A small line inside a card stays plain text.

### The shell

- `LayoutOS` draws the rail (264px), the page bar (54px) and the page. The page
  bar holds the trail and the page's own slots (`page-bar-slot.tsx`): status,
  actions, presence and menu items. Help, Ask, the star and the menu follow.
- Dialogs portal to `<body>`. Write shell CSS as `.os-shell .x` so it reaches
  them.
- Page-level `sticky` offsets by `var(--os-shell-header-h)`. A page that fills
  the screen sets `handle.fitViewport`.
- Below 768px the rail is a 56px bar and a drawer. Nothing floats over the page.
- Icons are `lucide-react`: 15px in controls, 18px on the page bar and the rail
  (stroke 1.5 there only). Grey, and full text color on hover.

## 9. Motion and copy

- Hover answers in 75ms. Things that appear in place enter in 120 to 280ms.
  Pages don't animate in. The one exception is opening a Resources hub.
  Everything stops under `prefers-reduced-motion`.
- Short, plain, sentence case, no em dashes, no marketing. Label first. If a
  control needs explaining, use a tooltip.

## 10. Access

- Focus is a 2px `ring-ring` with a 2px gap on buttons, and a 3px halo on
  fields. Never the section color, never removed.
- Icon-only controls have a label. Clickable cards are links or buttons.
- Touch targets are 40px. For your own dense control add
  `touch:min-h-[40px] touch:min-w-[40px]`, or `TOUCH_HIT_AREA` where the glyph
  can't grow.
- Text fields are 16px on touch, or iOS zooms. One rule in `app.css` does it.
- What opens on hover has a tap or long-press path too.
- Check contrast in both modes and in more than one section.

## 11. Values

<!-- generated: npm run docs:style -->

### Colors

| Token | Semantic class | Light | Dark | Use |
| --- | --- | --- | --- | --- |
| `os-bg` | `bg-background` | `#f1f4f8` | `#1e1e24` | The page, and nothing else |
| `os-nav` |  | `#e7ecf2` | `#19191e` | The sidebar |
| `os-card` | `bg-card` | `#ffffff` | `#2a2a32` | Cards |
| `os-raised` | `bg-popover` | `#ffffff` | `#34343e` | Menus, dialogs, panels, and items inside a card |
| `os-field` |  | `#ffffff` | `#1e1e24` | Fields |
| `os-well` |  | `#e3e9f0` | `#141418` | The switch box, code blocks and other insets |
| `os-switch-thumb` |  | `#ffffff` | `#40404c` | The picked option in a switch |
| `os-container` | `border-border`, `bg-muted` | `#ccd7e2` | `#3f3f48` | Lines, and grey fills |
| `os-container-hi` |  | `#a9b9c9` | `#54545f` | Stronger lines |
| `os-field-edge` |  | `#8496a8` | `#85858f` | The edge of a field |
| `os-fg` | `text-foreground` | `#13293a` | `#ececf0` | Text |
| `os-grey` | `text-muted-foreground` | `#4d5c69` | `#bababa` | Secondary text, labels, icons |
| `os-muted` |  | `#586a7b` | `#a0a0ac` | Hints, counts, placeholders |
| `os-focus` | `ring-ring` | `#2f5fb5` | `#8fb6f2` | Focus, the same blue in every section |
| `os-green` |  | `#0f7a4d` | `#9fe0a8` | Success text |
| `os-amber` |  | `#8f5400` | `#f2b84b` | Warning text |
| `os-red` | `text-destructive` | `#c0362f` | `#ff6b6b` | Error text |
| `os-danger` |  | `#b02e27` | `#ff8f8f` | The label of a button that removes or rejects |
| `os-danger-fill` |  | `#b02e27` | `#b02e27` | The confirm button in a destructive dialog |
| `os-band` |  | `#1b2a47` | `#2f4d7d` | The project band |
| `os-dot-unset` |  | `#6d7f91` | `#9a9aa8` | Status dot: not started |
| `os-dot-queued` |  | `#7c5ce0` | `#a48bf0` | Status dot: waiting its turn |
| `os-dot-active` |  | `#00908e` | `#2fc7c4` | Status dot: in progress |
| `os-dot-waiting` |  | `#a86400` | `#f2b84b` | Status dot: in review |
| `os-dot-done` |  | `#23875b` | `#6ccb95` | Status dot: done |
| `os-dot-stopped` |  | `#c0362f` | `#ff6b6b` | Status dot: rejected or cancelled |

### Text contrast

Light / dark. Text needs 4.5. Don't put small green text on `os-well`, or small red text on `os-raised`.

| Text | `os-bg` | `os-nav` | `os-card` | `os-raised` | `os-well` |
| --- | --- | --- | --- | --- | --- |
| `os-fg` | 13.5 / 14.1 | 12.6 / 14.9 | 14.9 / 12.1 | 14.9 / 10.4 | 12.2 / 15.6 |
| `os-grey` | 6.2 / 8.5 | 5.8 / 9.0 | 6.9 / 7.3 | 6.9 / 6.3 | 5.6 / 9.5 |
| `os-muted` | 5.1 / 6.4 | 4.7 / 6.8 | 5.6 / 5.5 | 5.6 / 4.8 | 4.6 / 7.1 |
| `os-green` | 4.9 / 10.8 | 4.5 / 11.4 | 5.4 / 9.3 | 5.4 / 8.0 | 4.4 / 12.0 |
| `os-amber` | 5.5 / 9.3 | 5.1 / 9.8 | 6.1 / 8.0 | 6.1 / 6.9 | 5.0 / 10.3 |
| `os-red` | 5.0 / 6.0 | 4.6 / 6.3 | 5.5 / 5.1 | 5.5 / 4.4 | 4.5 / 6.6 |

### Section colors

| Section | Tint | Ink |
| --- | --- | --- |
| projects | `#8fb6f2` | `#2f5fb5` |
| community | `#80d5cd` | `#0f6e7d` |
| education | `#ffd461` | `#8f6500` |
| hiring | `#c9b2f5` | `#6b4ac2` |
| core | `#ff8b81` | `#c13d33` |
| admin | `#9fb8d1` | `#46637f` |

<!-- /generated -->
