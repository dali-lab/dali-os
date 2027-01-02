# DALI OS style guide

How the web app (`dali-api/`) looks, as short rules. **Values come from the
code. Rules come from this guide. Where they disagree, that is a bug to fix.**

Change a token or a rule and you change this file with it. The tables in [section 12](#12-values)
are generated from `app.css`: run `npm run docs:style` in `dali-api/`.

## 1. The short version

- One look everywhere, sign-in, the portals and guest booking included. Only certificates, games,
  landing scenes and slides have their own.
- Use the shared component. If it can't do what you need, extend it. `guards/look-rules.table.ts`
  has a test for each way around one; its baseline only shrinks.
- Tokens only. No hex, no raw Tailwind palette color, no `text-[Npx]`. Cards are white, flat, with a
  1px line. Only things that float cast a shadow.
- The section color is for the main button, the open tab, the open sidebar row and links. Everything
  else is neutral.
- Calm by default, expressive where a page has something to say, with a part from
  [section 11](#11-expressive-parts).
- Look at your page in light, in dark and at 390px wide before you call it done.

## 2. Page titles and the trail

A page about one named thing shows its name. A place you go to find things doesn't.

- **No visible title**: lists, boards, calendars, dashboards, settings and every Admin section.
  `<PageTitle hidden>` keeps the `h1` for screen readers, and the trail has the name.
- **Title**: one project, person, organization, application, meeting, cycle, course or album, on all
  its tabs, with its status beside it. Also a document, a full-page form or agreement, and a page
  with no sidebar or trail. Use `<PageTitle>`, or `RecordHeader` with a line and actions.
- Home keeps its greeting, and Stories opens with a `Masthead`. They are the only exceptions.
- An Admin page has no description line. Put an explanation in an `InfoTip` beside the main action.
- **The trail** is section / page / open tab / record, in sentence case. Each part is that place's own
  label; a record goes last by its name, and its own tabs stay out. The last part never links, and a
  page with a trail has no "Back to" link. Every other part is a plain link, never a menu: tabs
  and the rail move between neighbors.
- Write the trail once, in the route's `handle.breadcrumbTrail`, with parents from
  `app/lib/page-trails.ts`. The section is added for you.
- Add a new route and its trail to `app/__tests__/guards/page-titles.table.ts`.
- **Calendar, Rooms and Timesheet** share `CalendarHeader`: the date, the tabs and the actions on one
  row, with the view switch above the small month. The grid is a sheet that runs to the right and
  bottom of the window (`CALENDAR_SHEET_CLASS`), and a card on a phone. Its corner names the time zone.
- **Width**: lists and boards are full. Settings, forms and record text are `max-w-reading` (720px)
  from the page's left edge. Only one-piece reading, like a document to sign, sits in the center.
- **Document card**: it fits its 720px text column (`DOC_CARD_WIDTH`), except on a Full width page. The
  title is the largest text in it, above Heading 1.
- **Section headings** are `SectionHeading`, 15px bold, above a card people read and inside one they
  fill in. A link goes to another page; what changes data is a small grey button.

## 3. Tabs, switches and filters

Pick the control by what it does. First match wins.

| What it does | Use | Looks like |
|---|---|---|
| Opens different content | **Tabs** (`Tabs`) | On a thin line. Open tab: soft tint of the section color, bold, a 2px mark on the line |
| Shows the same things another way (list or board, week or month) | **Switch** (`Segmented`) | Small grey box, never the section color |
| Picks the one record the page is about, from a list that can grow (term, cycle, domain) | **Select**; `TermPicker` or `CyclePicker` | A field, first in the row |
| Picks which set the page lists, with no All (Active or Alumni) | **Switch**, first in the row | Grey box |
| Narrows a list, and can be cleared (status, role, type, person) | **Filter** (`FilterBar`) | Filter button beside search, applied filters as chips |
| Sets a value that is saved | **Switch** inside the form | Grey box |

**Tabs**

- 38px tall, 34px in a panel or dialog (`size="sm"`), 40px on touch. The component owns them all.
- One row per page. A second row that narrows a list is a filter; one that opens more content means
  the page needs splitting.
- Every page tab is a link with its own URL (`useTabHref`); arrow keys move along the row.
- Tabs in a page's row have a 16px icon; tabs in a panel or dialog have none.
  No two icons repeat. Labels are one or two words. Aim for seven at most.
- A count is plain text after the label. Zero is left off.
- Hide a tab someone can't use. One tab alone gets no row, unless it has a gear.
- A row of phases adds a mark after the label, with text for screen readers:
  green tick for done, amber triangle for overdue, dot for current.

**Switch**

- 28px, 12px label, two to four choices. Icons only for views such as Board
  and List.
- When a pick saves right away, set `activation="manual"` so arrow keys only
  move focus. `look="tiles"` is for scores from 1 to 5.

**Never**: an underline without the tint, a colored switch, tabs inside a box, a
clearable filter drawn as tabs, a tab bar built in a page.

## 4. The rows above a list

- **Row 1**: the tabs, then every button at the right end, 6px above the line
  (below it when narrow): grey, the one filled, the gear (`settings`, also in ⋯).
  `PageTabRow` with `controls`, or `PageRowControls` in a `PageRowControlsScope`.
  `shrinks` lets a button drop to its icon before the row wraps.
- **Row 2**: the term, search (280px), Filter, the applied chips, then at the right
  the count and the List or Board switch. `FilterBar` draws it.
- With no tabs, buttons go beside the title, or end row 2 if there is no title.
- "New X" is the one filled button there; a section's own "+ New key" is small and grey.
- **Row 3**, on a queue worked by status, or a list whose counts are the news: `StatusCounts` ("In review 4"),
  in place of Status in Filter and of the count. Zeros stay. `bar` adds a split bar for a set that
  moves from the first status to the last, like the alumni roster. `label` names counts that aren't
  statuses, like roles, and those have no dot.
- The count comes from `filterCountText`: "4 of 18 applications" when filtered.
  The info icon follows it. Search boxes say "Search" and what they search.
- Build filters with `choiceFilter`, `listFilter` (several values) or `dateRangeFilter`, or
  `ColumnFilters` when the choices come from the rows. Types, kinds, spaces and drives show their icons.
- Clear removes the filters and the search, but not a filter marked `scope`.
- Filters live in the URL: `useSearchParamChoice`, `useSearchParamState` or
  `useColumnFilters({ inUrl: true })`. Pass `resets: "page"` on a paged list,
  and run its search and filters on the server.
- A list of things with a status shows it on every row and has a Status filter.
  Unsent or active first, then newest first.

## 5. Status

- A status is a grey tag with a colored dot and its name: `StatusTag`, or `Pill`
  with `dot`. Never a colored wash, never color alone. A judgment or a problem can take a `tone` (section 11).
- Pick the word from `STATUS_WORDS` in `app/lib/status-meaning.ts`, which gives it
  its dot. Stored values and APIs keep their own names.

| Meaning | Dot | Statuses |
|---|---|---|
| `unset` | grey | Draft, Not started, Closed, Archived, Expired |
| `queued` | violet | To do, Scheduled, Interview |
| `active` | teal | New, In progress, Submitted, Running |
| `waiting` | amber | In review, Needs changes, Paused, Waitlisted |
| `done` | green | Done, Approved, Sent, Live, Open |
| `stopped` | red | Rejected, Cancelled, Overdue, Failed |

- `Pill` without a dot is a plain label. A domain, term or tag keeps its own
  chip (`DomainChips`, `BoardCardChip`).
- **Board columns** are a card: 1px line, 12px corners. The header is the dot, the name and the count.
  The header is colored only by a column's `tint` (section 11). No stripe on a card. Task boards keep a quiet "Add task" in each column, which
  starts it in that status; other boards have none. Use `KanbanBoard`, or `board/column.tsx`.
- Tasks, stories and epics: `StatusDot`, `StatusPill` and `TASK_STATUS_OPTIONS`
  in `app/projects/progress/PropertyChip.tsx`.

## 6. Color and surfaces

- One name per color. Where a semantic utility exists, write that: `bg-card`,
  `text-foreground`, `text-muted-foreground`, `border-border`. `os-*` is for
  roles with no semantic name, such as `bg-os-well` or `text-os-muted`.
- `bg-background` is only ever the page. A card is `bg-card` with a 1px
  `border-border`, 12px corners and no shadow. Something raised is `bg-popover`.
- Lines are `border-border` or `border-os-container-hi`, never at an opacity.
- **The accent has two halves.** `bg-os-accent` is the fill, always labelled
  `text-os-on-accent`: deep in light, pale in dark, yellow in both for Education.
  `os-accent-ink` is for text, lines, checked controls and thin washes. No section's color may pass for the red of Delete.
- The shell sets the accent from the page's section (`AREA_TONES`). Never type a
  section's color, and never mix two on a page.
- Hover is `bg-os-hover` on a row, `bg-os-hover-strong` on a lone control. Scrims
  are `bg-os-overlay`; shadows use `--color-os-shadow`.
- Levels (`--os-epic-*` and so on) and categories (`--os-role-*`) come in fill
  and ink pairs. Don't add hues.
- On a band (`bg-os-band`), text and chips use the `os-on-band` and `os-band-*`
  tokens. Over cover art, use `--os-on-art-*`. Art keeps its colors in dark.
- Code in the journey lab uses `--os-code-*`, and `--os-code-bracket-{1,2,3}` by nesting depth. Each
  is at least 4.5:1 on `os-well`.
- Calendar events wear `.event-pastel`. `.os-glass` is only for tools over a canvas.
  The alumni home panel is translucent too, because it sits on the Baker tower art (`.baker-panel`).
- `desktop/`, `ios/`, `jobx-extension/` and `ems-extension/` copy these values: change them too.

## 7. Type, corners and space

Mulish for everything. Plus Jakarta Sans is only the `dali.os` wordmark (`font-os-logo`) and
`DisplayTitle` (section 11).

| Size | Class | Use |
|---|---|---|
| 12 | `text-xs` | Hints, counts, tags, table headers |
| 13 | `text-sm` | Body and controls |
| 15 | `text-base` | Section title |
| 18 | `text-lg` | Dialog title |
| 24 | `text-2xl` | Page title |
| 32 | `text-3xl` | Document titles, bands and big numbers |

- Weights are 400 to 700. The sidebar is 14px, a badge count 10px, dense grids 10 to 11px.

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
- Objects get a card (`chrome.panel`); prose sits on the page (`chrome.sectionShell`).
- Organizations are rounded squares (`OrgAvatar`), people circles (`Avatar`), also in every list you pick people from (`personOption`).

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
- Icon only: `IconButton` or `IconLink`, 28px or 32px (`md`). Its label names it.
- A toggle is a grey button with `aria-pressed`; pressed adds a grey ring.
- While it works, pass `pending`. The words and width stay and a spinner takes
  the icon's place. Never swap the label. A grey button, `IconButton` too, says why: `disabledReason`.

### Fields

- One look for text, area, select, date, time, combobox, number and search:
  34px in forms, 32px in toolbars (`size="sm"`). The component owns the look; a
  caller passes layout classes only. `readOnly` draws a well with no edge.
- `FormField` draws the label, "Optional", the hint and the error. An error is a
  red edge with a message.
- Look in `app/components/ui/` first: there is one for each kind of value.
- No native select, checkbox, date input or `window.confirm`. ESLint blocks them
  outside `app/components/ui` and the editor node views.
- A checkbox that stands for a list shows a dash (`indeterminate`) when some of
  it is selected.
- The round tick only marks work done (tasks, checklists, attendance).

### Dialogs and panels

Ask: does the person need the page behind it while they use it?

| Surface | Use for | Not for |
|---|---|---|
| Side panel (`?side=`) | A record opened from a list or board; documents, Help, Ask | Creating; confirms |
| `Modal` | Creating something from a few fields (`FormDialog`); a picker, consent | Records worked down a list; a modal from a modal |
| `useDialog`, `useConfirmSubmit` | Confirm, alert, prompt, pick one | More than one field |
| `Drawer` | Writing something long, such as an announcement or an email; mobile nav | Records |
| `AnchoredCard`, `Popover` | Quick create or a peek at the click | Many sections |
| Page | Long work with its own list or sections | Quick actions |

- `ModalHeader` puts an 18px title with a close button at the right.
  `ModalFooter` puts a ghost Cancel then your buttons at the bottom right. No
  divider lines.
- Widths go by name, `modalCardClass(size)`: small 420, medium 480, large 640,
  wide 840, full 960, and `week` (88rem) for a form beside a week calendar. The
  header and footer stay put and the body scrolls.
- Closing never throws work away: it autosaves, or `Modal`, `ModalCancel` and `ModalClose` ask.
- A record panel uses `useRecordPanel` and `SidePanelContent`, with `j` / `k`. Its values are
  `PanelRow`s: `PANEL_FIELD` for one people can change, `PanelFact` for one they can't.
- Feedback is `useToast()`. A dropdown with a search scrolls only its rows (`SEARCH_PANEL_CLASS`, `PANEL_ROWS_CLASS`), never `sticky`.

### Creating from New

- An item with its own page is made at once as "Untitled …" and opened. Never ask for a
  name first. Its name must be editable on that page.
- A folder stays in the list with its name ready to type. A copy of a template or a file
  takes that name.
- If creating fails, say so in a toast, or in the picker it was made from.

### Destructive actions

- Anything that deletes, revokes, or can't be undone in the app confirms first
  with `tone: "destructive"`. So does something that reaches outside the lab and
  can't be walked back, such as making a document public.
- A reversible move (a status change, an archive) offers Undo, or asks in the
  default tone. Removing an empty row from an unsaved draft needs no confirm.
- The title is a question that names the thing, a typed title in “ ” (`quoted()`),
  a person or place bare. The button is the verb alone.
  The description says what is lost and whether it comes back. For a project or
  a database, `dialog.prompt` has them type the name.

### Tables and picture cards

- `Table` for records in columns, `ROWS_CLASS` with `ROW_CLASS` for linked rows.
  They own padding, size and lines: a 36px header and 44px rows.
- Row height follows what the row holds. 44px for lists people work in, like tasks and the
  outline. 36px (`dense`) for admin, developer and reference tables you scan. A timeline with
  labeled bars to drag (`PlanTimeline`) has 60px rows and 44px nested ones, zoom at its top left, and
  a grid that fills the page. Thin bars with no words take 44px.
- In a table, numbers go right, row actions last, `SortableTh` sorts, `sticky left-0` pins.
  `RowLink` on the name makes the whole row open it.
- `CoverCard` for a thing with a picture: the cover, the title on up to two lines with a 32px ⋯ beside
  it (`menu`), one grey line of facts, then the status. Nothing sits on the picture.

### Menus, notices and other parts

- `Menu` for actions. All rows have an icon or none do. Delete is last, after a line.
- `Notice` for a message in the page or a dialog. Its icon carries the tone; the
  box stays white. Only the impersonation strip is tinted.
- Stack with `Z` from `ui/z.ts`, or `isolate` and a small `z-*` inside one component.
- Facts lists: `OS_DETAIL_CARD` with `DetailRow` / `DetailEditRow`. No value is `EMPTY_VALUE`.
- `SectionNavLayout` with `NavSection` lists a long page's sections beside it.

### Empty states

- First use, on every page, list, board and folder: `EmptyState` with an `art`,
  a title saying what is missing, one line on what shows up there, and the
  page's create action. Dash a line in a drawing only where something gets added.
- Search or filters that match nothing: `NoResults`. It has the search drawing, what
  didn't match, and Clear filters, which clears both. In a menu or popover, where the
  drawing would crowd the list, use `compact`.
- Inside a card: one 13px grey line. A menu or picker that opens with nothing in it says why
  (`emptyLabel`). Never an empty box.

### Saving and loading

- Your own writing and drafts save by themselves and say so with `SaveStatus`.
- Settings that other people see save from one floating `SaveBar`, shown for an edit
  not saved yet (`useFormDirty`). It asks before leaving and shows a failed save. Two on a page: `what`.
- Lists and panels load as `SkeletonRows` or `SkeletonText`. No "Loading…".

### The shell

- `LayoutOS` draws the rail (264px), the page bar (54px) and the page. The bar
  holds the trail, Help (in ⋯ on phones), Ask, the star, the menu and what you do with the page
  itself: Share, Preview, Comments, Download, save status (`page-bar-slot.tsx`).
- Every page has one ⋯ menu, "More actions", even if Copy link is all it holds;
  ⌘K repeats it. Rows go in with `PageBarMenuItems`, each in a `group`, sorted
  by `page-menu.ts`: other views, link, name and place, contents, end, facts.
  About 12 rows, one level of submenu. Any other ⋯ is "Actions for" its thing.
- What moves work forward is a button in the page, placed as in section 4. Only an
  editor has it in the bar: `EditorBar` draws the state, Preview and Publish.
- Dialogs portal to `<body>`, so write shell CSS as `.os-shell .x`.
- Offset page `sticky` by `var(--os-shell-header-h)`. Full screen: `fitViewport`.
- Below 768px the rail is a 56px bar and a drawer. Nothing floats over the page.
- `LayoutPortalOS` gives applicants and partners the same shell with one flat
  list of rows. Sign-in uses `AuthShellV2`; guest booking keeps its navy panel.

### Icons

`lucide-react`, grey, in four sizes: `size-icon-sm` (14) in a line of text,
`size-icon` (16) in tabs, buttons, menus and rows, `size-icon-lg` (18) in the
rail and page bar, `size-icon-xl` (24) in tiles. One rule draws every line at
1.25px, so don't set `strokeWidth`, except on a check in a small mark.

## 9. Motion and copy

- One curve (`--ease-os`) and three speeds: 100ms for press and hover, which a plain `transition-*`
  already is; 180ms (`duration-open`) for menus, dialogs and the switch thumb; 220ms (`duration-slide`)
  for panels, drawers and the rail.
- A press is `motion-safe:active:scale-[0.98]`. Pages don't animate in, except a Resources hub.
  Under reduced motion nothing slides, lifts or shrinks.
- Short, plain, sentence case down to the smallest label, no em dashes, no marketing.
- Terms are "26S" in lists, pickers and tags, "Spring 2026" in sentences and for
  anyone outside the lab. Dates and times come from `app/lib/display.ts`: "Dec 25", the year
  only in another year and another term, ET on deadlines and for outsiders.

## 10. Access

- Focus is a 2px `ring-ring` with a 2px gap on buttons, a 3px halo on fields. Never the section color, never removed.
- Clickable cards are links or buttons.
- Touch targets are 40px. For your own dense control add
  `touch:min-h-[40px] touch:min-w-[40px]`, or `TOUCH_HIT_AREA` where the glyph
  can't grow.
- What opens on hover has a tap or long-press path too.

## 11. Expressive parts

Calm by default, expressive where a page has something to say. A celebration, a front page or a
choice someone made can have color, large type or a mood of its own. It comes from a named part,
so the page still belongs here.

- Each part owns its color, type and size. A page picks a part and passes words and data. Restyling
  one with classes, or drawing the look by hand, fails the guard tests.
- One loud thing per view. If everything on a page is special, nothing is.
- Color always comes with words or an icon that say the same thing.
- If no part fits, add one: component, tests, and a section here. Don't list your page as an exception.

### Display heading: `DisplayTitle`

- **For**: the name on a front page, a color card or a result. Plus Jakarta Sans, 600.
- **Not for**: toolbars, tables, tabs, dialogs, panels, settings or a record's name. Those are
  `PageTitle` and `SectionHeading`.
- **Props**: `size` is `page` (32 to 48px), `moment` (24 to 32px) or `card` (20px); `as` is the
  heading level.

### Front page: `Masthead`

- **For**: the front page of something the lab publishes. Today that is Stories.
- **Not for**: an article, an editor, a list, a board or a dashboard.
- **Props**: `eyebrow` (the date), `title`, and `actions`, which sit at the right and move below
  the title when the page is narrow.

### Color card: `CoverCard variant="color"`

- **For**: a thing with a color of its own that people tell apart by it, like a Resources hub, or
  one with no picture, like a course with no cover. The name is larger, three lines of facts fit,
  the cover sits at the side, and an arrow or the card's action ends it.
- **Not for**: projects, people, or cards that would all be the same color. Those use a plain
  `CoverCard`.
- **Props**: `color` is an id from `CARD_COLORS`: the owner's pick, or one color for each kind. The
  rest are the same as a plain `CoverCard`.

### Column tint: `tint` on a `KanbanBoard` column

- **For**: `tint="status"` washes the header in its dot's color, on a board people scan by stage:
  partner applications, renewals, outreach. `tint="quiet"` gives a column a quiet ground when it
  isn't one of the steps, like Unassigned in Staffing.
- **Not for**: task boards, where the cards matter more than the columns. Never tint the cards.
- The dot, the name and the count stay, so the color is never the only sign. `status` needs a
  `meaning` and does nothing without one.

### Tone: `tone` on `Pill`, `Card` and `ToggleChip`

- **For**: a judgment or a problem that should be seen at a glance. Hire or no hire, a blocked
  task, a student running out of sessions, a mentor's vibe check, a note the student never sees.
- **Not for**: statuses, which stay grey with a dot, or a message that comes and goes, which is a
  `Notice`. One or two on a screen, never a whole row of them.
- **Props**: `tone` is `good`, `warning` or `danger`. The words, or an icon with them, always say it
  too. `RecommendationPill` gives a hiring recommendation its tone.
- **A card that needs a look**: `BoardCard attention` draws an amber outline. The card says why, with
  an `AttentionChip`.

### Result: `ResultMoment`

- **For**: the end of something people waited for or did. Accepted to DALI, checked in at the
  scanner, a finished module.
- **Not for**: a save, a sent message or a small step, which are a toast or `SaveStatus`. An empty
  page is an `EmptyState`. One on a screen.
- **Props**: `icon`, `title` and one line as children. `tone` is `good` or `danger`. `photoUrl`
  shows a face in place of the icon. `align="start"` in a dialog or a card. `fill` covers its box in
  color, for a screen read from across a room.

### Pixel character: `PixelCharacter` and `PixelLinks`

- **For**: a member's own pixel lab character on their profile, with cream links only they see.
- **Not for**: a photo or a list of people, which use `Avatar`, or any other button on a page.
- It keeps the game's art, font and colors, and holds still under reduced motion.

### Member card: `ProfileIdCard`

- **For**: who a member is, beside their profile's tabs. Edit turns its lines into fields in place.
- **Not for**: lists of people, which use `Avatar`. Only it uses `os-id-*`. Its hovers are `os-id-*-hover`.

### Learner pages: `JourneyGround`

- **For**: a journey's lesson, slides and quiz. A soft glow sits behind the page so learning has a
  mood of its own.
- **Not for**: the map, editors, reviews or any other page. A lab fills the screen with its own
  panels, so it has none.
- It draws only the ground. Panels on it are solid `Card`s, never glass, and nothing moves.

## 12. Values

<!-- generated: npm run docs:style -->

### Colors

| Token | Semantic class | Light | Dark | Use |
| --- | --- | --- | --- | --- |
| `os-bg` | `bg-background` | `#f1f4f8` | `#1c1f26` | The page, and nothing else |
| `os-nav` |  | `#e7ecf2` | `#171920` | The sidebar |
| `os-card` | `bg-card` | `#ffffff` | `#272b34` | Cards |
| `os-raised` | `bg-popover` | `#ffffff` | `#313540` | Menus, dialogs, panels, and items inside a card |
| `os-field` |  | `#ffffff` | `#1c1f26` | Fields |
| `os-well` |  | `#e3e9f0` | `#12141a` | The switch box, code blocks and other insets |
| `os-switch-thumb` |  | `#ffffff` | `#3c414d` | The picked option in a switch |
| `os-container` | `border-border`, `bg-muted` | `#ccd7e2` | `#3b404c` | Lines, and grey fills |
| `os-container-hi` |  | `#a9b9c9` | `#4f5563` | Stronger lines |
| `os-field-edge` |  | `#8496a8` | `#808694` | The edge of a field |
| `os-fg` | `text-foreground` | `#13293a` | `#ebecf1` | Text |
| `os-grey` | `text-muted-foreground` | `#4d5c69` | `#b7bac2` | Secondary text, labels, icons |
| `os-muted` |  | `#586a7b` | `#9ca1ae` | Hints, counts, placeholders |
| `os-focus` | `ring-ring` | `#2f5fb5` | `#8fb6f2` | Focus, the same blue in every section |
| `os-green` |  | `#0f7a4d` | `#9fe0a8` | Success text |
| `os-amber` |  | `#8f5400` | `#f2b84b` | Warning text |
| `os-red` | `text-destructive` | `#c0362f` | `#ff6b6b` | Error text |
| `os-danger` |  | `#b02e27` | `#ff8f8f` | The label of a button that removes or rejects |
| `os-danger-fill` |  | `#b02e27` | `#b02e27` | The confirm button in a destructive dialog |
| `os-band` |  | `#1b2a47` | `#253c66` | The project band |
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
| `os-fg` | 13.5 / 14.0 | 12.6 / 14.9 | 14.9 / 12.0 | 14.9 / 10.4 | 12.2 / 15.6 |
| `os-grey` | 6.2 / 8.5 | 5.8 / 9.0 | 6.9 / 7.3 | 6.9 / 6.3 | 5.6 / 9.5 |
| `os-muted` | 5.1 / 6.4 | 4.7 / 6.8 | 5.6 / 5.5 | 5.6 / 4.7 | 4.6 / 7.1 |
| `os-green` | 4.9 / 10.8 | 4.5 / 11.5 | 5.4 / 9.2 | 5.4 / 8.0 | 4.4 / 12.0 |
| `os-amber` | 5.5 / 9.2 | 5.1 / 9.8 | 6.1 / 7.9 | 6.1 / 6.8 | 5.0 / 10.3 |
| `os-red` | 5.0 / 5.9 | 4.6 / 6.3 | 5.5 / 5.1 | 5.5 / 4.4 | 4.5 / 6.6 |

### Section colors

| Section | Tint | Ink |
| --- | --- | --- |
| projects | `#8fb6f2` | `#2f5fb5` |
| community | `#80d5cd` | `#0f6e7d` |
| education | `#ffd461` | `#855d00` |
| hiring | `#c9b2f5` | `#6b4ac2` |
| core | `#e68fbe` | `#a03078` |
| admin | `#9fb8d1` | `#46637f` |

<!-- /generated -->
