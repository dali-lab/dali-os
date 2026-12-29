import { STATUS_WORDS } from "~/lib/status-meaning";
import { inside, within, words, type El } from "./lib/elements";

export type Rule = {
  /** What to write instead. */
  use: string;
  /** Lines that break the rule. `els` is every element of one file, in the order written. */
  find: (els: El[], source: string, file: string) => (El | number)[];
  /** Files, or folders ending in "/", that are right to differ, and why. */
  except?: Record<string, string>;
  /** Snippets the rule must catch, and look-alikes it must leave alone. A pair names the file. */
  breaks: (string | [file: string, source: string])[];
  allows: (string | [file: string, source: string])[];
};

/** The games, slides, landing scenes, sign-in, certificates, guest booking, authored lessons and emails keep their own look. */
export const OWN_LOOK =
  /^(generated\/|email\/lib|activities\/|alumni\/lab|booking\/(components\/guest|routes\/book\.)|journeys\/components\/lab|components\/(slides\/|alumni-|home\/|auth\/|dino\/|pixel-transition\/|activities\/|LaunchWelcome|banners\/BannerContent))|certificates?\./i;

/** A class with no variant in front of it. */
const has = (cls: string, name: string) => new RegExp(`(?<![\\w:/!-])!?(?:${name})!?(?![\\w/.-])`).test(cls);
const each = (test: (el: El) => boolean) => (els: El[]) => els.filter(test);
const PRESSED = /^(button|Link|a)$/;
const BUTTONS = /^(Button|IconButton|IconLink)$/;
const isIcon = (el: El) => /(?<![\w-])size-icon/.test(el.cls) || (/^[A-Z]/.test(el.name) && el.children.length === 0 && el.attr("aria-hidden") !== undefined);
const label = (el: El) => [...el.strings("aria-label"), ...el.strings("ariaLabel"), ...el.strings("label")];
const ROW = "text-left|justify-between|w-full|absolute|rounded-os-card|rounded-xl|items-start|cursor-grab";
const WASH = "bg-(?:os-amber|os-green|os-red|os-danger|destructive|os-accent-ink)/\\d+";
const lineOf = (source: string, index: number) => source.slice(0, index).split("\n").length;
const matches = (source: string, re: RegExp) => [...source.matchAll(re)].map((m) => lineOf(source, m.index));
const scrollerOf = (el: El): El | undefined => (el.parent && !/(?<![\w:-])overflow-(?:y-)?(?:auto|scroll)/.test(el.parent.cls) ? scrollerOf(el.parent) : el.parent);
const level = (el: El) =>
  el.name === "PageTitle" || el.name === "RecordHeader" ? 1
  : el.name === "DisplayTitle" ? Number(/\d/.exec(el.attr("as") ?? "")?.[0] ?? (el.attr("as") ? 0 : 2))
  : el.name === "SectionHeading" ? (el.attr("level") === "{3}" ? 3 : 2)
  : Number(/^h([1-6])$/.exec(el.name)?.[1] ?? 0);

export const RULES = {
  "button by hand": {
    use: "Button, ToggleChip, or buttonClasses on a link.",
    find: each((e) =>
      PRESSED.test(e.name) && has(e.cls, "px-[\\d.]+") && !has(e.cls, ROW) && !e.cls.includes("--os-on-art") &&
      (has(e.cls, "border") || has(e.cls, "bg-(?:os-accent|os-container|os-well|muted|foreground|destructive|\\[.+?\\])"))),
    except: {
      "calendar/components/role-fields.tsx": "the hours legend, which also hides a role",
      "community/components/GallerySimilarStrip.tsx": "the last tile of a photo strip",
      "community/routes/community.gallery.tsx": "the last tile of a photo strip",
      "components/ui/": "the shared parts themselves",
      "components/ReactionBar.tsx": "a reaction, drawn once here",
      "components/StatusCounts.tsx": "the counted chips, drawn once here",
      "components/AttendeeScanner.tsx": "on the camera picture",
      "components/MonthCalendarPanel.tsx": "an event in a calendar cell",
      "components/meeting-recorder/": "the recorder's own controls",
      "components/meeting/MeetingStrip.tsx": "the recorder's own controls",
      "components/meeting/NoteMeetingStrip.tsx": "the recorder's own controls",
      "projects/progress/DeadlinePicker.tsx": "a field that opens a calendar",
    },
    breaks: [
      '<button className="rounded-lg border border-border px-4 py-2">Hand made</button>',
      '<button className={cn("rounded-lg px-4", on && "border border-border")}>Hand made</button>',
      'const pill = "rounded-full border px-3"; const A = () => <Link to="/" className={pill}>Hand made</Link>;',
      'const look = (on: boolean) => `px-3 ${on ? "bg-os-accent" : ""}`; const A = () => <button className={look(true)}>x</button>;',
      '<button className="px-3 py-1 bg-[#c0362f]">Delete</button>',
    ],
    allows: [
      '<Button className="border px-4">Fine</Button>',
      '<button className="w-full border px-4 text-left">A row</button>',
      '<button className={buttonClasses("secondary", "sm", "px-4 border")}>x</button>',
      '<button className="px-2 hover:bg-muted">A quiet link</button>',
    ],
  },
  "icon button by hand": {
    use: "IconButton or IconLink, which also gives it a name, a tooltip and a 40px touch target.",
    find: each((e) =>
      PRESSED.test(e.name) && e.text.length === 0 && e.children.length === 1 && isIcon(e.children[0]!) &&
      has(e.cls, "(?:rounded)(?:-[\\w-]+)?") && has(e.cls, "p-(?:1|1\\.5|2|\\[\\d+px\\])|(?:h|size)-(?:6|7|8|9|10|11|\\[\\d\\dpx\\])") &&
      !has(e.cls, ROW) && !has(e.cls, "px-[\\d.]+") && !e.cls.includes("--os-on-art")),
    except: {
      "calendar/components/CalendarsPanel.tsx": "a star that acts as a radio",
      "components/ProjectWorkList.tsx": "a round tick that acts as a checkbox",
      "components/ui/": "the shared parts themselves",
      "components/DesktopTabs.tsx": "the desktop app's own tab strip",
      "ask/components/AskPanel.tsx": "the filled Send of a message box",
      "components/collab/CommentComposer.tsx": "the filled Send of a message box",
      "components/doc/ai/AiBar.tsx": "the filled Send of a message box",
    },
    breaks: [
      '<button aria-label="Close" className="rounded-md p-1 hover:bg-muted"><X className="size-icon" /></button>',
      'const nav = "flex h-9 w-9 rounded-full"; const A = () => <Link to="/" className={nav}><Settings aria-hidden /></Link>;',
    ],
    allows: [
      '<IconButton label="Close" icon={X} />',
      '<button className="rounded-full p-0.5"><X className="size-icon-sm" /></button>',
      '<button className="cursor-grab rounded-md p-1"><Grip className="size-icon" /></button>',
      '<button className="rounded-md p-1"><X className="size-icon" /> Close</button>',
    ],
  },
  "red fill": {
    use: 'variant="secondary" tone="danger". The filled red button only confirms, in a dialog.',
    find: (els) => els.filter((e) => (e.name === "Button" && e.strings("variant").includes("destructive")) || /buttonClasses\(\s*"destructive"/.test(e.attr("className") ?? "")),
    except: {
      "booking/components/DeleteLinkDialog.tsx": "confirms in a dialog",
      "components/infra/ConsoleDialogs.tsx": "confirms in a dialog",
      "hiring/components/lead-cycle/AddApplicantModal.tsx": "confirms in a dialog",
      "hiring/components/lead-cycle/LeadCycleModals.tsx": "confirms in a dialog",
      "hiring/routes/waitlists.tsx": "confirms in a dialog",
      "partners/components/application/RejectForm.tsx": "confirms in a dialog",
    },
    breaks: ['<Button variant={"destructive"}>Delete</Button>', '<Button variant={sure ? "destructive" : "secondary"}>Delete</Button>', '<a className={buttonClasses("destructive")}>Delete</a>'],
    allows: ['<Button variant="secondary" tone="danger">Delete</Button>'],
  },
  "words swapped while working": {
    use: "pending. The words stay and a spinner takes the icon's place.",
    find: each((e) => /^(Button|button|IconButton)$/.test(e.name) && words(e).some((t) => /^(?!Stopping|Going\b)[A-Z][a-z]+ing\b.*(…|\.\.\.)$/.test(t))),
    breaks: [
      '<Button>{busy ? "Saving…" : "Save"}</Button>',
      'const text = busy ? "Saving…" : "Save"; const A = () => <button>{text}</button>;',
      '<button><span>{busy && "Deleting..."}</span></button>',
    ],
    allows: ["<Button pending={busy}>Save</Button>", "<button>Pending review</button>"],
  },
  "two spinners in one button": {
    use: "pending alone, which already draws the spinner.",
    find: each((e) => /^(Button|IconButton)$/.test(e.name) && e.attr("pending") !== undefined && within(e).some((c) => /^(Spinner|Loader2|LoaderCircle)$/.test(c.name))),
    breaks: ["<Button pending={busy}><span>{busy && <Spinner />}</span> Save</Button>"],
    allows: ["<Button pending={busy}><Plus /> Save</Button>"],
  },
  "an empty value in words": {
    use: "EMPTY_VALUE, the dash every facts list shows where there is nothing.",
    find: each((e) => /^(dd|PanelFact|PanelFieldValue)$/.test(e.name) && words(e).some((t) => /^(None|None yet|Not set|Not given|Not provided|Not scored|N\/A)$/.test(t))),
    breaks: ['<dd>{name || "Not set"}</dd>', '<dd><span className="text-os-muted">None</span></dd>', "<PanelFact>None yet</PanelFact>"],
    allows: ["<dd>{name || EMPTY_VALUE}</dd>", '<dd>{name}</dd>', "<p>None</p>"],
  },
  "blocks inside a button": {
    use: "ROW_CLASS on a linked row, or spans. A button centers one line.",
    find: each((e) => (e.name === "Button" || /buttonClasses\(/.test(e.attr("className") ?? "")) && within(e).some((c) => /^(div|p|h[1-6]|ul|li|section)$/.test(c.name))),
    breaks: ['<Link className={buttonClasses("secondary")}><span><p>Name</p></span></Link>', "<Button><div>Name</div></Button>"],
    allows: ["<Button><span>Name</span></Button>"],
  },
  "button with its own display": {
    use: "The button's own layout: block, grid and flex move its label.",
    find: each((e) => (e.name === "Button" && has(e.cls, "block|inline-block|grid|flex")) || /buttonClasses\([^)]*["\s](?:inline-)?block["\s]/.test(e.attr("className") ?? "")),
    breaks: ['<Button className={cn(wide && "block")}>x</Button>', '<Link className={buttonClasses("primary", "md", "inline-block ")}>x</Link>'],
    allows: ['<Button className="hidden sm:inline-flex">x</Button>'],
  },
  "disabled without saying why": {
    use: "disabledReason. A native disabled button shows neither its title nor a Tooltip around it.",
    find: each((e) => {
      if (!/^(Button|button|IconButton)$/.test(e.name) || e.attr("disabled") === undefined || e.attr("disabledReason") !== undefined) return false;
      if (/busy|pending|saving|uploading/i.test(e.attr("disabled")!)) return false;
      const picks = (attr: string | undefined) => /(?<!\?)\?(?![?.])|&&|\bundefined\b/.test(attr ?? "");
      return picks(e.attr("title")) || (e.parent?.name === "Tooltip" && picks(e.parent.attr("content")));
    }),
    except: {
      "components/ReactionBar.tsx": "its tip says who reacted",
      "components/ui/": "the shared parts themselves",
    },
    breaks: [
      '<Button disabled={!ready} title={ready ? "" : "Add a name first"}>Send</Button>',
      '<Tooltip content={ready ? null : "Add a name first"}><Button disabled={!ready}>Send</Button></Tooltip>',
    ],
    allows: ['<Button disabledReason={!ready && "Add a name first"}>Send</Button>', '<button disabled={busy} title={on ? "Turn off" : "Turn on"}>x</button>', '<Tooltip content={TIPS[type] ?? "Insert a field"}><Button disabled={!editor}>x</Button></Tooltip>'],
  },
  "hidden on touch": {
    use: "touch:opacity-100 beside the hover.",
    find: each((e) =>
      has(e.cls, "opacity-0") && /group-hover(?:\/[\w-]+)?:opacity-/.test(e.cls) && !/touch:(?!-)[\w-]*|pointer-coarse:/.test(e.cls) &&
      [e, ...within(e)].some((c) => PRESSED.test(c.name) || BUTTONS.test(c.name))),
    breaks: [
      '<button className="opacity-0 group-hover:opacity-100">x</button>',
      '<div className={cn("opacity-0", "group-hover/row:opacity-100")}><IconButton label="Remove" icon={X} /></div>',
    ],
    allows: ['<button className="opacity-0 group-hover:opacity-100 touch:opacity-100">x</button>', '<span className="opacity-0 group-hover:opacity-100">hint</span>'],
  },
  "main button in a list": {
    use: 'variant="secondary" size="sm". One filled button per view.',
    find: (els) => els.filter((e) => {
      if (e.name !== "Button" || !(e.attr("variant") === undefined || e.strings("variant").includes("primary"))) return false;
      for (let n = e.node.parent; n; n = n.parent) if ("expression" in n && "arguments" in n && /\.map$/.test((n.expression as { getText(): string }).getText())) return true;
      return false;
    }),
    except: {
      "education/components/OfferingDiscussion.tsx": "sends the one reply that is open",
      "education/components/manage/ApplicationsTab.tsx": "one of the three decisions, not one per row",
      "components/settings/PasskeysSettingsBlock.tsx": "saves the one name being edited",
      "partners/components/org/ContactsTab.tsx": "moves the one person whose row is open",
    },
    breaks: ["people.map((p) => <li key={p.id}><Button>Accept</Button></li>)"],
    allows: ['people.map((p) => <Button variant="secondary" key={p.id}>Accept</Button>)', "<Button>Accept</Button>"],
  },
  "button in title case": {
    use: "Sentence case: Create project.",
    find: each((e) =>
      /^(Button|button|MenuItem)$/.test(e.name) &&
      words(e).some((t) => /^[A-Z][a-z]+(?: [A-Za-z]+)*$/.test(t) && t.split(" ").slice(1).some((w) => /^[A-Z][a-z]/.test(w) && !/^(Google|Technigala|Wallet|Slack|Drive|Dartmouth|Core|Admin|Staff|Meet|Figma|Work|Outlook|Apple)$/.test(w)))),
    except: {
      "booking/components/BookingLinksPage.tsx": "General meeting is the link's name",
    },
    breaks: ["<Button>Create Project</Button>", '<button>{on ? "Sign Out" : "Sign in"}</button>'],
    allows: ["<Button>Create project</Button>", "<Button>Connect Slack</Button>"],
  },
  "control with its own height": {
    use: 'size="sm" or "md", or h-control for something beside a control.',
    find: each((e) =>
      /^(Button|IconButton|IconLink|TextInput|SearchInput|NumberField|Select|MultiSelect|DateField)$/.test(e.name) &&
      !e.strings("variant").includes("bare") && e.attr("bare") === undefined &&
      has(`${e.cls} ${e.strings("buttonClassName").join(" ")}`, "(?:h|size)-(?:6|7|8|9|10|\\[\\d\\dpx\\])")),
    except: {
      "community/components/GallerySlideshow.tsx": "a full screen show's controls",
    },
    breaks: ['<Button className={cn(wide && "w-full", "h-8")}>x</Button>', '<Select buttonClassName="h-7" />', '<IconButton className="size-8" />'],
    allows: ['<Button size="sm">x</Button>', '<TextInput variant="bare" className="h-8" />', '<Button className="touch:h-10">x</Button>'],
  },
  "field with its own look": {
    use: "Layout classes only, or bare for a chip.",
    find: each((e) =>
      /^(Select|MultiSelect|DateField)$/.test(e.name) && e.attr("bare") === undefined && !/ITEM_CONTROL_CLASS|PANEL_FIELD/.test(e.attr("buttonClassName") ?? "") &&
      /(?<![\w:-])(?:border|bg-|rounded|px-|py-|text-(?:xs|sm|\[))/.test(e.strings("buttonClassName").join(" "))),
    breaks: ['<Select buttonClassName={cn("w-full", "rounded-full border")} />'],
    allows: ['<Select bare buttonClassName="rounded-full" />', '<Select buttonClassName="w-full sm:w-auto" />'],
  },
  "field drawn inside a shared part": {
    use: "fieldClass from ui/field-styles, or TextInput.",
    find: (els, _, file) => (file.startsWith("components/ui/") ? els.filter((e) => /^(input|textarea)$/.test(e.name) && e.attr("type") !== '"color"' && has(e.cls, "border") && !e.cls.includes("os-input")) : []),
    breaks: [["components/ui/Sample.tsx", '<input className="rounded-lg border border-border focus:border-os-accent-ink" />']],
    allows: [["components/ui/Sample.tsx", '<input className={cn(fieldClass({ size: "sm" }), "w-full")} />']],
  },
  "switch by hand": {
    use: "Toggle.",
    find: each((e) => e.attr("role") === '"switch"' || e.strings("role").includes("switch")),
    except: { "components/ui/Toggle.tsx": "the component", "components/doc/": "a document block's own editor" },
    breaks: ['<button role="switch" aria-checked={on} />'],
    allows: ["<Toggle checked={on} />"],
  },
  "slider": {
    use: "NumberField or Segmented: a slider is hard to set and hard to read.",
    find: each((e) => e.strings("type").includes("range")),
    except: { "components/PhotoCropModal.tsx": "zooms a photo being cropped" },
    breaks: ['<input type="range" />'],
    allows: ['<input type="hidden" />'],
  },

  "search box with an ellipsis": {
    use: 'Search and the things: "Search people".',
    find: each((e) => e.name === "SearchInput" && e.strings("placeholder").some((t) => /(?:…|\.\.\.)$/.test(t))),
    breaks: ['<SearchInput placeholder={wide ? "Search people…" : "Search"} />'],
    allows: ['<SearchInput placeholder="Search people" />'],
  },
  "count by hand": {
    use: "filterCountText.",
    find: each((e) => /^(FilterBar|ColumnFilters)$/.test(e.name) && /[`"]/.test(e.attr("count") ?? "") && !e.attr("count")!.includes("filterCountText")),
    except: { "admin/routes/admin.infrastructure.tsx": "when the figures were last checked" },
    breaks: ["<FilterBar count={`${n} people`} />"],
    allows: ['<FilterBar count={filterCountText(shown, all, ["person", "people"])} />'],
  },
  "two rows of page tabs": {
    use: 'One row of page tabs. A row in a panel or dialog takes size="sm".',
    find: (els) => {
      const rows = els.filter((e) => /^(PageTabRow|Tabs|OsTabStrip|OsSectionHead|AdminSectionHeader)$/.test(e.name) && !e.strings("size").includes("sm"));
      const row = (e: El) => `${e.name} ${e.attr("label") ?? e.attr("section") ?? ""}`;
      return rows.filter((e) => row(e) !== row(rows[0]!));
    },
    except: { "components/os-page.tsx": "draws the row" },
    breaks: ['<div><PageTabRow label="Admin" /><Tabs label="Kind" /></div>'],
    allows: ['<div><PageTabRow label="Admin" /><Tabs label="Kind" size="sm" /></div>', '<div>{a ? <Tabs label="Kind" /> : <Tabs label="Kind" />}</div>'],
  },
  "record action beside the title": {
    use: "The page's own menu: PageBarMenuItems with a group.",
    find: each((e) => /^(IconButton|IconLink)$/.test(e.name) && inside(e, /^(RecordHeader|PageTabRow)$/) && /^\{(Trash2|Archive|Copy|Download)\}$/.test(e.attr("icon") ?? "")),
    breaks: ['<RecordHeader title="Ada" actions={<IconButton label="Delete" icon={Trash2} />} />'],
    allows: ['<PageBarMenuItems items={[{ label: "Delete", icon: Trash2, group: "danger" }]} />', '<li><IconButton label="Delete" icon={Trash2} /></li>'],
  },
  "All in a switch": {
    use: "A filter. A switch has no option that turns it off.",
    find: each((e) => e.name === "Segmented" && (/(?:value: "all"|label: "All\b)/i.test(e.attr("options") ?? "") || e.strings("options").some((t) => /^all( [a-z]+)?$/i.test(t)))),
    except: { "calendar/components/composer.tsx": "an answer that is sent, not a filter that is off" },
    breaks: [
      '<Segmented options={[{ value: "all", label: "All" }]} />',
      'const OPTIONS = [{ value: "", label: "All" }, { value: "me", label: "Mine" }]; const A = () => <Segmented options={OPTIONS} />;',
    ],
    allows: ['<Segmented options={[{ value: "active", label: "Active" }]} />'],
  },
  "underlined tabs by hand": {
    use: "Tabs or PageTabRow.",
    find: each((e) => PRESSED.test(e.name) && has(e.cls, "border-b-(?:2|\\[\\dpx\\])")),
    breaks: ['tabs.map((t) => <button className={cn("px-3", t.on ? "border-b-2 border-os-accent-ink" : "border-b-2 border-transparent")}>{t.name}</button>)'],
    allows: ['<button className="border-b border-border">x</button>'],
  },
  "term or cycle filter": {
    use: "TermPicker or CyclePicker, first in the row.",
    find: (_, source) => matches(source, /\b(?:choiceFilter|listFilter)\(\{[^}]*?\b(?:label|key|param): "(?:Term|Cycle|Hiring cycle|term|cycle)"/g),
    except: { "hiring/routes/onboarding.tsx": "narrows people by the term they start, beside its cycle picker" },
    breaks: ['choiceFilter({\n  key: "cycle",\n  label: "Hiring cycle",\n})'],
    allows: ['choiceFilter({ key: "status", label: "Status" })'],
  },
  "term picker by hand": {
    use: "TermPicker or CyclePicker.",
    find: each((e) =>
      /^(Select|Combobox)$/.test(e.name) && label(e).some((t) => /^(?:Pick a |Choose a |Filter by )?(?:term|cycle|hiring cycle)$/i.test(t)) &&
      (e.strings("size").includes("sm") || inside(e, /^(FilterBar|PageTabRow)$/) || /[sS]earchParams|navigate\(/.test(e.attr("onChange") ?? ""))),
    breaks: ['<Select ariaLabel="Term" size="sm" options={terms} />', '<FilterBar lead={<Select ariaLabel="Hiring cycle" options={cycles} />} />'],
    allows: ['<Select ariaLabel="Term" name="termId" options={termChoices(terms)} />'],
  },

  "save bar by hand": {
    use: "SaveBar with useFormDirty.",
    find: (els) => els.filter((e) =>
      /^(Button|button)$/.test(e.name) && !inside(e, /^(ModalFooter|SaveBar|Menu|InlineForm|Drawer)$/) && words(e).some((t) => /^(?:Save (?:all )?changes|Discard(?: changes)?)$/.test(t))),
    except: {
      "calendar/components/composer.tsx": "the foot of a composer that opens like a dialog",
      "components/ui/": "the shared parts themselves",
    },
    breaks: ['<div className="sticky bottom-4"><Button>{isNew ? "Create" : "Save changes"}</Button></div>', "<Button>Discard</Button>"],
    allows: ["<ModalFooter><Button>Save changes</Button></ModalFooter>", "<SaveBar dirty={dirty} />"],
  },
  "save bars that don't say which": {
    use: 'what="profile" on every bar of a page with more than one.',
    find: (els) => {
      const bars = els.filter((e) => e.name === "SaveBar");
      return bars.length > 1 ? bars.filter((e) => e.attr("what") === undefined) : [];
    },
    breaks: ['<div><SaveBar dirty={a} what="profile" /><SaveBar dirty={b} /></div>'],
    allows: ['<div><SaveBar dirty={a} what="profile" /><SaveBar dirty={b} what="links" /></div>', "<SaveBar dirty={a} />"],
  },
  "save status in the page": {
    use: 'PageBarPortal slot="actions", or EditorBar.',
    find: each((e) => e.name === "SaveStatus" && !inside(e, /^(PageBarPortal|SidePanelContent|PanelHeader|ModalHeader|ModalFooter|EditorBar)$/)),
    except: {
      "education/components/manage/ApplicationsTab.tsx": "beside the one field it saves",
      "components/shell/EditorBar.tsx": "the component",
      "components/DocumentEditor.tsx": "held for the bar of whichever page or panel shows the document",
      "hiring/components/ReviewForm.tsx": "a form beside the application, with its own footer",
      "mentorship/components/TemplatesModal.tsx": "inside a dialog",
      "mentorship/components/MentorNoteView.tsx": "in the week pop-up, beside the rating it saves",
    },
    breaks: ["<main><SaveStatus state={state} /></main>"],
    allows: ['<PageBarPortal slot="actions"><SaveStatus state={state} /></PageBarPortal>'],
  },
  "saved said by a timer": {
    use: "The save's own answer. Saved must never show for a save that failed.",
    find: (_, source) => (source.includes("<SaveStatus") ? matches(source, /setTimeout\(\s*\(\)\s*=>\s*\{?\s*set\w+\(\s*["']saved["']/g) : []),
    breaks: ['setTimeout(() => setState("saved"), 600);\nconst A = () => <SaveStatus state={state} />;'],
    allows: ['setTimeout(() => save(), 600);\nconst A = () => <SaveStatus state={state} />;'],
  },
  "editor bar by hand": {
    use: "EditorBar, which draws the state, Preview and Publish.",
    find: each((e) => /^(Button|button)$/.test(e.name) && !inside(e, /^(ModalFooter|Menu|EditorBar)$/) && words(e).some((t) => /^(?:Publish|Publish changes|Unpublish)$/.test(t))),
    except: {
      "education/components/manage/ManageCourse.tsx": "a course's next step",
    },
    breaks: ['<header><Button>{live ? "Publish changes" : "Publish"}</Button></header>'],
    allows: ['<EditorBar publish={{ label: "Publish", onClick }} />', "<ModalFooter><Button>Publish</Button></ModalFooter>"],
  },

  "page title by hand": {
    use: "PageTitle or RecordHeader, hidden where the trail already says it.",
    find: each((e) => e.name === "h1"),
    except: {
      "components/PageTitle.tsx": "the component",
      "components/Markdown.tsx": "a heading someone wrote",
      "components/DocumentEditor.tsx": "a document's own title, which people type into",
      "components/doc-chrome/PageTitleHeader.tsx": "a document's own title, which people type into",
      "routes/documents.$pageId.public.tsx": "a document's own title",
      "components/blog/StoryArticle.tsx": "a story's own title",
      "components/docs/DocsArticle.tsx": "an article's own title",
      "components/resources/HubHeader.tsx": "on a band",
      "projects/components/detail/ProjectHeader.tsx": "on a band",
      "components/ErrorScreen.tsx": "a screen with no shell",
      "components/SelfCheckInCard.tsx": "a screen with no shell",
      "components/ComingSoon.tsx": "a screen with no shell",
      "forms/components/FormDone.tsx": "the end of a form, with no shell",
      "journeys/components/studio/StudioLabView.tsx": "a full-screen lab with its own header",
      "partners/routes/partner.invite.$token.tsx": "a screen with no shell",
      "partners/routes/partner.onboarding.tsx": "a screen with no shell",
      "routes/download.tsx": "a screen with no shell",
      "routes/link.tsx": "a screen with no shell",
      "routes/oauth.consent.tsx": "a screen with no shell",
      "routes/onboarding.tsx": "a screen with no shell",
      "routes/privacy.tsx": "a legal page",
      "routes/terms.tsx": "a legal page",
    },
    breaks: ['<header><h1 className="text-2xl">Projects</h1><p>Everything we build.</p></header>'],
    allows: ["<PageTitle hidden>Projects</PageTitle>"],
  },
  "back link in the page": {
    use: "handle.breadcrumbTrail: the trail is the way back. A page with no trail uses BackLink.",
    find: each((e) =>
      e.name === "BackLink" ||
      (/^(Link|a)$/.test(e.name) &&
        (within(e).some((c) => /^(ArrowLeft|ChevronLeft)$/.test(c.name)) || (!/buttonClasses/.test(e.attr("className") ?? "") && e.text.some((t) => /^\s*(←|Back to )/.test(t)))))),
    except: {
      "components/ui/BackLink.tsx": "the shared part itself",
      "components/InstructorChrome.tsx": "a header with no trail, for instructors outside the lab",
      "education/routes/education.check-in.$sessionId.tsx": "a check-in card with no trail",
      "routes/login.tsx": "a step of signing in, with no trail",
      "routes/signup.tsx": "a step of signing up, with no trail",
    },
    breaks: [
      '<Link to="/refer"><ArrowLeft className="size-icon-sm" /> Pick a different tier</Link>',
      '<Link to="/partner" className="text-sm">Back to your application</Link>',
      '<Link to="/partner">← Home</Link>',
      '<BackLink to="/hiring">My work</BackLink>',
    ],
    allows: [
      '<Link to="/hiring" className={buttonClasses("secondary")}>Back to My work</Link>',
      '<button onClick={previous}><ArrowLeft className="size-icon" /> Previous</button>',
      '<Link to="/next">Next <ArrowRight className="size-icon" /></Link>',
    ],
  },
  "display heading where people work": {
    use: "PageTitle, SectionHeading or ModalHeader. DisplayTitle is for a front page, a color card or a result.",
    find: each((e) => e.name === "DisplayTitle" && inside(e, /^(Table|FilterBar|PageTabRow|Tabs|RecordHeader|SidePanelContent|PanelHeader|ModalHeader|ModalFooter|KanbanBoard|FormField)$/)),
    breaks: ['<Table><tbody><tr><td><DisplayTitle size="card">Ada</DisplayTitle></td></tr></tbody></Table>', '<ModalHeader><DisplayTitle size="moment">New project</DisplayTitle></ModalHeader>'],
    allows: ['<header><DisplayTitle as="h1" size="page">Everything DALI</DisplayTitle></header>'],
  },
  "display heading restyled": {
    use: "A size of DisplayTitle. className is for layout.",
    find: each((e) => e.name === "DisplayTitle" && /(?<![\w-])(?:font-|text-(?:xs|sm|base|lg|2xl|3xl|\[)|tracking-|leading-)/.test(e.cls)),
    breaks: ['<DisplayTitle size="page" className="text-sm font-bold">Stories</DisplayTitle>'],
    allows: ['<DisplayTitle size="page" className="mt-2 text-center">Stories</DisplayTitle>'],
  },
  "empty header row": {
    use: "PageTitle hidden on its own, with no header around it.",
    find: each((e) => /^(header|div)$/.test(e.name) && e.text.length === 0 && e.children.length === 1 && e.children[0]!.name === "PageTitle" && e.children[0]!.attr("hidden") !== undefined && !/\{/.test(e.node.parent.getText().slice(e.node.getText().length).replace(/<PageTitle[\s\S]*?<\/PageTitle>/, ""))),
    breaks: ['<header className="flex"><PageTitle hidden>{name}</PageTitle></header>'],
    allows: ['<header><PageTitle hidden>Jobs</PageTitle><Button>New</Button></header>', "<PageTitle hidden>Jobs</PageTitle>"],
  },
  "heading level skipped": {
    use: "The next level down. SectionHeading is an h2, or an h3 with level={3}.",
    find: (els) => {
      const headings = els.filter((e) => level(e) > 0);
      return headings.filter((e, i) => i > 0 && level(e) > level(headings[i - 1]!) + 1);
    },
    except: { "hiring/routes/domain-lead.delibs.$id.tsx": "cards under each column's own heading" },
    breaks: ["<div><h2>People</h2><h4>Ada</h4></div>", '<div><PageTitle>Ada</PageTitle><SectionHeading level={3} title="Work" /></div>'],
    allows: ["<div><h2>People</h2><h3>Ada</h3><h2>Files</h2></div>"],
  },
  "white sheet page": {
    use: "The page color. A card is white, a page is not.",
    find: each((e) => has(e.cls, "min-h-(?:dvh|screen)") && has(e.cls, "bg-card")),
    breaks: ['<main className={cn("min-h-dvh", "bg-card")} />'],
    allows: ['<main className="min-h-dvh bg-background" />'],
  },
  "column of its own width": {
    use: "max-w-reading from the left edge, or full width.",
    find: (els, _, file) => els.filter((e) => {
      const own = has(e.cls, "max-w-(?:[2-7]xl|\\[\\d{3,4}px\\])");
      return own && /^(div|main|section|article|form)$/.test(e.name) && (has(e.cls, "mx-auto") || (/(^|\/)routes\//.test(file) && !e.parent));
    }),
    except: {
      "routes/stories.write.$postId.tsx": "the reading width plus the editor's side handles",
      "components/InstructorChrome.tsx": "a chrome with its own frame",
      "hiring/components/RubricDetail.tsx": "a dialog-like editor column",
      "community/routes/community.gallery.$postId.tsx": "a photo beside its comments",
    },
    breaks: ['<div className={cn("mx-auto", "max-w-3xl")} />', ["routes/sample.tsx", '<main className="max-w-[760px]" />']],
    allows: ['<div className="max-w-reading" />', '<p className="mx-auto max-w-sm" />'],
  },
  "floating over the page": {
    use: "SaveBar, a toast, or a place in the page.",
    find: each((e) => has(e.cls, "fixed") && /(?<![\w:-])-?bottom-/.test(e.cls)),
    except: {
      "components/ui/": "the shared parts themselves",
      "components/DocumentEditor.tsx": "the find and format bar over a document",
      "components/TimeZonePrompt.tsx": "asks once, away from the page",
      "components/feedback/FeedbackButton.tsx": "the lab's feedback button",
      "projects/progress/list/bulk-bar-parts.tsx": "what to do with the picked rows",
      "signing/components/SigningFillView.tsx": "the next field to sign, over a document",
    },
    breaks: ['<button className={cn("fixed right-4", "bottom-6")}>Top</button>'],
    allows: ['<div className="sticky bottom-4" />', '<div className="fixed inset-0" />'],
  },

  "tag in a colored wash": {
    use: "StatusTag for a status, Pill for a plain label, Pill with tone for a judgment or a problem.",
    find: each((e) =>
      (/^(Pill|StatusTag)$/.test(e.name) && /(?<![\w:-])(?:bg-|border|rounded)/.test(e.cls)) ||
      (/^(span|p|div|a|Link|td)$/.test(e.name) && has(e.cls, WASH) && has(e.cls, "rounded(?:-(?:full|md))?") && has(e.cls, "p[xy]-[\\d.]+|p[xy]-px|p[xy]-\\[\\d+px\\]") && !has(e.cls, "p[y]?-(?:2|2\\.5|3|4)") && e.children.length <= 2 && !has(e.cls, "absolute"))),
    except: {
      "components/doc/": "a mention inside someone's text",
      "components/TagPicker.tsx": "a tag people made, with its remove button",
      "calendar/components/MonthGrid.tsx": "a mark inside a calendar cell",
      "components/meeting-recorder/RecordingTranscript.tsx": "the line being played",
      "hiring/components/lead-cycle/InterviewCoverage.tsx": "a heat grid",
    },
    breaks: [
      '<span className={cn("rounded-full px-2 py-0.5", ok && "bg-os-green/15")}>Approved</span>',
      '<Pill className="bg-destructive/20">Rejected</Pill>',
      '<span className="rounded-full bg-os-accent-ink/15 px-1.5 text-xs">Shared</span>',
    ],
    allows: ['<StatusTag word="Approved" />', '<Pill tone="danger">Blocked by 2 tasks</Pill>', '<Pill className="shrink-0">Shared</Pill>', '<div className="rounded-lg bg-os-amber/10 p-3" />'],
  },
  "notice in a tinted box": {
    use: "Notice, whose icon carries the tone. A box that stays, like a private note, is a Card with tone.",
    find: each((e) =>
      /^(div|p|section|ul|li|aside|article)$/.test(e.name) && has(e.cls, "rounded(?:-(?!full|md)[\\w-]+)?") &&
      has(e.cls, "p[xy]?-(?:2|2\\.5|3|3\\.5|4|5|6)") &&
      (has(e.cls, "bg-(?:os-amber|os-green|os-red|destructive)/\\d+") ||
        e.strings("className").some((s) => has(s, "bg-os-accent-ink/\\d+") && /(?<![\w:-])rounded/.test(s) && /(?<![\w:-])p[xy]?-\d/.test(s)))),
    breaks: ['<div className={cn("rounded-lg p-3", bad && "bg-destructive/10")}>It failed.</div>', '<section className="rounded-os-card bg-os-accent-ink/10 px-5 py-4">Up next</section>'],
    allows: ["<Notice tone=\"warning\">It failed.</Notice>", '<Card tone="warning" className="p-4">Student never sees this</Card>', '<div className={cn("rounded-lg p-3", on ? "border-os-accent-ink bg-os-accent-ink/5" : "border-border")} />'],
  },
  "status dot by hand": {
    use: "StatusMark, or Pill with dot.",
    find: each((e) =>
      /^(span|div|i)$/.test(e.name) && has(e.cls, "rounded-full") && has(e.cls, "(?:h|size)-(?:1\\.5|2|2\\.5|\\[[5-9]px\\])") && has(e.cls, "(?:w|size)-(?:1\\.5|2|2\\.5|\\[[5-9]px\\])") &&
      has(e.cls, "bg-(?:os-green|os-amber|os-red|destructive|os-dot-\\w+)") && !/animate-pulse/.test(e.cls)),
    except: {
      "members/components/CommunityColumn.tsx": "who has been online",
      "members/components/ProfileIdCard.tsx": "who is online",
      "components/ui/": "the shared parts themselves",
      "components/meeting-recorder/": "the red light of a recording",
      "components/meeting/MeetingStrip.tsx": "the red light of a recording",
      "components/DesktopTabs.tsx": "the red light of a recording",
      "components/docs/DocsArticle.tsx": "a list's bullet",
    },
    breaks: ['<span className={cn("h-2 w-2 rounded-full", ok ? "bg-os-green" : "bg-os-amber")} />'],
    allows: ['<StatusMark meaning="done" />', '<span className="h-2 w-2 rounded-full bg-os-accent" />'],
  },
  "status as colored text": {
    use: "StatusTag, or StatusMark beside plain text.",
    find: each((e) => {
      const cls = e.attr("className") ?? "";
      return !isIcon(e) && /text-os-(?:green|amber)\b/.test(cls) && /\?/.test(cls) && /\b\w*(?:status|state|stage|decision)\w*\b[^?]*\?/i.test(cls);
    }),
    except: {
      "projects/components/ChartStringLedger.tsx": "a date that has passed",
      "projects/components/term-forms/TermFormsOverview.tsx": "the number of a step",
    },
    breaks: ['<span className={row.status === "Approved" ? "text-os-green" : "text-os-amber"}>{row.status}</span>'],
    allows: ['<span className={left < 0 ? "text-os-amber" : ""}>{left} left</span>', "<StatusTag word={row.status} />"],
  },
  "listed status without its tag": {
    use: 'StatusTag word="…", which knows its dot.',
    find: each((e) => e.name === "Pill" && e.text.length > 0 && e.text.every((t) => t in STATUS_WORDS)),
    breaks: ['<Pill dot="done">Live</Pill>', '<Pill dot={off ? "unset" : "active"}>{off ? "Turned off" : "Active"}</Pill>'],
    allows: ['<StatusTag word="Live" />', "<Pill>Everyone</Pill>"],
  },
  "stripe on a card": {
    use: "A status tag. A stripe says something with color alone.",
    find: each((e) => /^(li|div|article|section|button|Link|a)$/.test(e.name) && /(?<![\w:-])border-l-(?:2|4|\[\dpx\])(?![\w-])/.test(e.cls) && /border-(?:l-)?(?:os-(?:accent-ink|amber|green|red)|destructive)/.test(e.cls)),
    except: {
      "booking/components/WindowsWeekGrid.tsx": "a block in a week grid",
      "calendar/components/WeekGrid.tsx": "a block in a week grid",
      "components/portal/apply/SectionNav.tsx": "marks where you are in a long form",
      "components/SectionNav.tsx": "marks where you are in a long form",
    },
    breaks: ['<li className={cn("border-l-2", late && "border-os-amber")} />', '<button className="border-l-4 border-l-os-accent-ink" />'],
    allows: ['<blockquote className="border-l-2 border-border" />', '<div className="border-l-2 border-border pl-3" />'],
  },
  "color card by hand": {
    use: 'CoverCard variant="color", with a color from CARD_COLORS.',
    find: each((e) => /rounded-os-card|rounded-xl/.test(e.cls) && (/cardColorHex\(|--art-/.test(e.attr("style") ?? "") || /bg-\[(?:color:)?var\(--art-/.test(e.cls))),
    breaks: ['<Link className="rounded-os-card p-4" style={{ backgroundColor: cardColorHex(hub.color) }} />', '<div className={cn("rounded-xl", "bg-[var(--art-plum)]")} />'],
    allows: ['<CoverCard variant="color" color="plum" title="Design" cover={art} />', '<span className="rounded-full" style={{ background: cardColorHex(c.id) }} />'],
  },
  "color card restyled": {
    use: "The card's own look. className is for layout.",
    find: each((e) => e.name === "CoverCard" && (/(?<![\w:-])(?:bg-|text-(?!left)|border|shadow|rounded|p[xy]?-)/.test(e.cls) || /backgroundColor|background:|color:/.test(e.attr("style") ?? ""))),
    breaks: ['<CoverCard className="bg-os-green/10" title="Ada" cover={art} />', '<CoverCard variant="color" color="plum" style={{ backgroundColor: hue }} title="Ada" cover={art} />'],
    allows: ['<CoverCard className="h-full" title="Ada" cover={art} />'],
  },
  "glow by hand": {
    use: "JourneyGround, on the pages someone learns on.",
    find: each((e) => /\bos-journey-g/.test(e.cls) || /(?<![\w:-])bg-(?:radial|\[radial-gradient)/.test(e.cls)),
    except: { "journeys/components/JourneyGround.tsx": "the part itself" },
    breaks: ['<div className="os-journey-glow" />', '<main className="bg-[radial-gradient(circle,var(--color-os-accent),transparent)]" />'],
    allows: ['<JourneyGround className="flex">{lesson}</JourneyGround>'],
  },
  "result restyled": {
    use: "tone, align and fill. className is for layout.",
    find: each((e) => (e.name === "ResultMoment" && /(?<![\w:-])(?:bg-|text-|font-|border|shadow|rounded)/.test(e.cls)) || (e.name !== "ResultMoment" && /\bos-moment/.test(e.cls))),
    breaks: ['<ResultMoment icon={Check} title="Done" className="bg-os-green text-3xl" />', '<div className="os-moment os-moment--good">Done</div>'],
    allows: ['<ResultMoment icon={Check} title="Done" className="pt-2" />'],
    except: { "components/ui/ResultMoment.tsx": "the part itself" },
  },
  "shadow on a card": {
    use: "A 1px line. Only what floats casts a shadow.",
    find: each((e) => has(e.cls, "bg-card") && /(?<![\w:-])shadow-(?:sm|md|lg|xl|2xl|\[)/.test(e.cls) && !has(e.cls, "absolute|fixed|sticky") && !/isDragging|dragging|overlay/i.test(e.attr("className") ?? "")),
    except: {
      "education/components/CertificateTemplateEditor.tsx": "a bar floating over the certificate",
      "journeys/components/editor/EditorModuleList.tsx": "a row being dragged",
      "components/meeting-recorder/": "floats over the notes", "components/settings/": "small drawings of the settings they sit in",
    },
    breaks: ['<div className={cn("rounded-os-card bg-card", "shadow-sm")} />'],
    allows: ['<div className={cn("bg-card", isDragging && "shadow-lg")} />', '<div className="absolute bg-popover shadow-lg" />', '<div className="bg-card hover:shadow-md" />'],
  },
  "washed-out surface": {
    use: "bg-card for a card, bg-os-well for an inset. An opacity of grey is neither.",
    find: each((e) =>
      /^(div|section|dl|li|p|ul|aside)$/.test(e.name) &&
      e.strings("className").some((s) => has(s, "bg-(?:muted|os-container|os-well)/\\d+") && /(?<![\w:-])rounded/.test(s) && /(?<![\w:-])p[xy]?-/.test(s))),
    breaks: ['<div className="rounded-os-card bg-muted/40 p-5" />'],
    allows: ['<div className="rounded-lg bg-os-well p-3" />', '<li className="hover:bg-muted/40 rounded-lg p-3" />'],
  },
  "text faded with an opacity": {
    use: "text-os-muted or text-muted-foreground, which keep 4.5:1.",
    find: each((e) => /(?<![\w:-])(?:text-(?:foreground|os-green|os-amber|destructive|os-accent-ink|os-on-accent|os-on-band)\/[1-6]\d|text-(?:muted-foreground|os-muted)\/\d+)(?!\d)/.test(e.cls)),
    breaks: ['<p className={cn("text-sm", "text-foreground/60")} />', '<p className="text-muted-foreground/70" />'],
    allows: ['<p className="text-os-muted" />', '<p className="placeholder:text-foreground/50" />'],
  },
  "look in a style attribute": {
    use: "A type or color class.",
    find: each((e) => /\bfontSize\b|\bfontWeight\b|["'`]#[0-9a-fA-F]{3,8}\b|rgba?\(/.test(e.attr("style") ?? "")),
    except: {
      "components/doc/schema/slash-menu.tsx": "an emoji sized to the menu's own icons",
      "education/components/CertificateTemplateEditor.tsx": "measures a certificate's own text",
    },
    breaks: ['<p style={{ fontSize: 14, color: "#c0362f" }} />'],
    allows: ['<div style={{ width: `${share}%` }} />', '<div style={{ color: "var(--area-ink)" }} />'],
  },
  "progress bar by hand": {
    use: "ProgressBar.",
    find: each((e) => has(e.cls, "h-(?:1|1\\.5|2)") && has(e.cls, "rounded-full") && has(e.cls, "bg-(?:muted|os-well|os-container)") && e.children.some((c) => /\bwidth\b/.test(c.attr("style") ?? ""))),
    except: { "components/ui/ProgressBar.tsx": "the component", "components/meeting-recorder/": "how loud the microphone is", "forms/components/VersionSummary.tsx": "a bar chart", "partners/routes/core.partners.reports.tsx": "a bar chart" },
    breaks: ['<div className="h-1.5 rounded-full bg-muted"><div style={{ width: `${n}%` }} /></div>'],
    allows: ['<ProgressBar value={3} max={5} label="Done" />'],
  },
  "table from divs": {
    use: "Table, or ROWS_CLASS with ROW_CLASS.",
    find: each((e) =>
      /^(div|li|ul)$/.test(e.name) && ((has(e.cls, "grid") && /(?<![\w-])grid-cols-\[/.test(e.cls) && (has(e.cls, "text-xs") || e.children.filter((c) => has(c.cls, "text-xs")).length > 2) && e.children.length > 2 && e.children.every((c) => c.text.length > 0 && c.children.length === 0 && c.name === "span"))
        || /^"(?:table|row|columnheader)"$/.test(e.attr("role") ?? ""))),
    except: { "mentorship/components/MentorGrid.tsx": "a dense grid of pairs against weeks, with a table's roles" },
    breaks: [
      '<div className="grid grid-cols-[1fr_80px_80px] text-xs"><span>Name</span><span>Term</span><span>Status</span></div>',
      '<div role="table" />',
    ],
    allows: ["<Table><thead /></Table>", '<div className="grid grid-cols-[1fr_auto]"><span>Name</span><b>1</b></div>'],
  },

  "icon in its own size": {
    use: "size-icon-sm, size-icon, size-icon-lg or size-icon-xl.",
    find: (els, source) => {
      const names = new Set([...source.matchAll(/import \{([^}]*)\} from ["']lucide-react["']/g)].flatMap(([, list]) => list!.split(",").map((n) => n.trim().split(/\s+as\s+/).pop()!)));
      return els.filter((e) => names.has(e.name) && (e.attr("size") !== undefined || /(?<![\w:-])(?:h|w|size)-(?:\d|\[[\d.]+px)/.test(e.cls)));
    },
    except: { "components/ui/Spinner.tsx": "the spinner's own three sizes", "components/doc/components/": "sized in the block's own stylesheet" },
    breaks: [
      'import { X } from "lucide-react";\nconst A = () => <X size={22} />;',
      'import { X } from "lucide-react";\nconst A = () => <X className="size-5" />;',
      'import { X as Cross } from "lucide-react";\nconst A = () => <Cross className={cn(big && "h-5 w-5")} />;',
    ],
    allows: ['import { X } from "lucide-react";\nconst A = () => <X className="size-icon" />;', '<Avatar size="sm" />'],
  },
  "icon with its own line": {
    use: "The one 1.25px rule. Only a check or a cross in a small mark is heavier.",
    find: (els, source) => (source.includes("lucide-react") ? els.filter((e) => /^[A-Z]/.test(e.name) && !/^(Check|X)$/.test(e.name) && (e.attr("strokeWidth") !== undefined || /stroke-(?:width|\[)/.test(e.cls))) : []),
    breaks: ['import { Star } from "lucide-react";\nconst A = () => <Star strokeWidth={2} />;', 'import { Star } from "lucide-react";\nconst A = () => <Star className="[stroke-width:1.5]" />;'],
    allows: ['import { Check } from "lucide-react";\nconst A = () => <Check strokeWidth={3} />;'],
  },
  "icon drawn by hand": {
    use: "The lucide-react icon.",
    find: each((e) => e.name === "svg" && /0 0 24 24/.test(e.attr("viewBox") ?? "")),
    except: {
      "calendar/components/GoogleIcon.tsx": "Google's own mark",
      "components/doc/ai/AiSparkleIcon.tsx": "Ask DALI's own mark", "components/form-builder/QuestionField.tsx": "service logos",
    },
    breaks: ['<svg viewBox="0 0 24 24"><path d="M4 4" /></svg>'],
    allows: ['<svg viewBox="0 0 120 40" />'],
  },

  "sticky header that rows show around": {
    use: "a column where only the rows scroll: SEARCH_PANEL_CLASS and PANEL_ROWS_CLASS in ui/floating/styles.ts. Sticky stops below the scroller's padding, so rows show above it, and arrow keys park rows behind it.",
    find: (els, _source, file) =>
      els.filter((e) =>
        has(e.cls, "sticky") && has(e.cls, "top-0") &&
        (file.startsWith("components/ui/floating/") ||
          within(e).some((c) => /^(SearchInput|TextInput|input)$/.test(c.name)) ||
          has(scrollerOf(e)?.cls ?? "", "(?:p|py|pt)-(?!0(?![.\\d]))[\\w.\\[\\]]+"))),
    breaks: [
      ["components/ui/floating/Select.tsx", '<div className="sticky top-0 bg-os-raised" />'],
      '<div className="sticky top-0 z-10 bg-card"><div><SearchInput /></div></div>',
      '<div className="overflow-y-auto p-1.5"><div><h3 className="sticky top-0 bg-card">Monday</h3></div></div>',
    ],
    allows: [
      '<div className="overflow-y-auto"><h3 className="sticky top-0 bg-card pb-2">Monday</h3></div>',
      '<div className="overflow-y-auto px-2 pt-0"><h3 className="sticky top-0 bg-card">Monday</h3></div>',
      '<div className={SEARCH_PANEL_CLASS}><SearchInput /><ul className={PANEL_ROWS_CLASS} /></div>',
    ],
  },
  "loading in words": {
    use: "SkeletonRows, SkeletonText or Spinner.",
    find: each((e) => e.text.some((t) => /^Loading\b/.test(t)) && !has(e.cls, "sr-only") && e.name !== "Spinner"),
    breaks: ['<p>{"Loading…"}</p>', "<p>Loading notebooks</p>", '<p>{q ? "No emoji found." : "Loading"}</p>'],
    allows: ["<SkeletonRows />", '<span className="sr-only">Loading</span>'],
  },
  "no matches by hand": {
    use: "NoResults with onClear.",
    find: each((e) =>
      (e.name === "EmptyState" && (e.strings("title").some((t) => /\bmatch(?:es)?\b|^No results/i.test(t)) || e.strings("art").includes("search"))) ||
      (/^(p|td|div|span|li)$/.test(e.name) && e.text.some((t) => /\bmatch(?:es)? (?:the |your |this |these |that |those )?(?:current )?(?:filter|search)/i.test(t)))),
    breaks: ['<EmptyState title={`No ${things} match`} />', '<EmptyState art="search" title="Nothing here" />', "<p>No projects match the current filters.</p>"],
    allows: ['<NoResults title="No projects match" onClear={clear} />', '<EmptyState art="folder" title="No projects yet" />'],
  },
  "menu called More": {
    use: '"Actions for" its thing. Only the page has More actions.',
    find: each((e) => /^(IconButton|IconLink|Button|button)$/.test(e.name) && label(e).some((t) => /^More(?: actions| options| [A-Z]?\w+ actions)?$/.test(t))),
    except: { "components/shell/OverflowMenu.tsx": "the page's one menu" },
    breaks: ['<button aria-label="More"><MoreHorizontal /></button>', '<IconButton label="More Drive actions" icon={MoreHorizontal} />'],
    allows: ["<IconButton label={`Actions for ${name}`} icon={MoreHorizontal} />", '<nav aria-label="More from this set" />'],
  },
  "dialog in its own width": {
    use: "modalCardClass(size).",
    find: each((e) => {
      const cls = e.strings("containerClassName").join(" ");
      return e.name === "Modal" && !/overflow-hidden/.test(cls) && [...cls.matchAll(/(?<![\w:-])max-w-(?:\[(\d+)px\]|(\w+))/g)].some((m) => !["420", "480", "640", "840", "960"].includes(m[1] ?? ""));
    }),
    except: { "components/ui/Drawer.tsx": "the component" },
    breaks: ['<Modal containerClassName={cn("w-full", "max-w-[733px]")} />', 'const box = "max-w-xl"; const A = () => <Modal containerClassName={box} />;'],
    allows: ['<Modal containerClassName={modalCardClass("medium")} />', '<Modal containerClassName="max-w-[640px]" />'],
  },
  "em dash in copy": {
    use: "A period, a comma or a colon.",
    find: each((e) => e.name !== "code" && [...e.text, ...["title", "description", "hint", "label", "placeholder", "content", "body", "message"].flatMap(e.strings)].some((t) => /[\w.,)'’”] ?— ?[\w(“"']|^— ?\w/.test(t))),
    breaks: ["<p>Not saved yet — save this form.</p>", "<p>Pairing code <b>1</b> — after signing in</p>", '<EmptyState description="Nothing here — add one." />'],
    allows: ["<td>—</td>", "<p>Dec 21 – 27</p>"],
  },
} satisfies Record<string, Rule>;
