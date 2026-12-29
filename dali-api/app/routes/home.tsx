import { useEffect, useRef, useState } from "react";
import { Link, useLoaderData } from "react-router";
import { TaskCardMedia } from "~/components/home/TaskCardMedia";
import { requireLabViewer } from "~/lib/lab-viewer.server";
import { listMyProjectTasks, listOpenTasks } from "~/lib/tasks.server";
import { loadShellUser } from "~/lib/shell-user.server";
import { loadLabProgress, savedOnboardingStep } from "~/alumni/lib/alumni-onboarding.server";
import { isBirthdayToday } from "~/members/lib/warmth";
import { timed } from "~/lib/server-timing";
import { prisma } from "~/lib/db.server";
import { ACTIVE_LAB_MEMBER_WHERE } from "~/lib/prisma-shapes";
import { resolvePhotoUrl } from "~/lib/photo";
import { fullName, formatDateShort, formatDateRange } from "~/lib/display";
import MilestoneHero from "~/components/home/MilestoneHero";
import BakerHero from "~/components/home/baker/BakerHero";
import AlumniHome, { type AlumniHomeData } from "~/components/home/alumni/AlumniHome";
import { HOME_PHOTO_LIMIT } from "~/components/home/alumni/LabPhotos";
import { loadGalleryHighlights } from "~/community/lib/gallery.server";
import { isFeatureEnabled } from "~/lib/feature-flags.server";
import { loadHomeUpdates } from "~/members/lib/home-updates.server";
import { AlumniProfileCard } from "~/components/home/AlumniProfileCard";
import Timeline from "~/components/home/timeline/Timeline";
import { termGapLine, type ProjectPeer, type TermGap, type TimelineEvent, type TimelineTerm } from "~/components/home/timeline/term-timeline";
import { loadHomeEvents, loadOpenTo, loadProjectPeers, loadTermGap, loadTermProjects } from "~/members/lib/home-timeline.server";
import { AlumniOpenToCard } from "~/components/home/AlumniOpenToCard";
import { buttonClasses } from "~/components/ui/Button";
import { isComposing } from "~/components/ui/composing";
import { readOnlyRoles } from "~/lib/read-only-roles.server";
import { BirthdayLine, type BirthdayPerson } from "~/components/home/BirthdayLine";
import SearchIcon from "~/components/home/landing/SearchIcon";
import { isLandingBackgroundId, landingWeek } from "~/components/home/landing/backgrounds/schedule";
import { currentTermStrict } from "~/lib/roles";
import { labWeekNumber, labWeekOf, easternToday } from "~/lib/lab-weeks.shared";
import { resultIcon } from "~/components/CommandPalette";
import { MIN_QUERY_LENGTH, type SearchResult } from "~/lib/search";
import { Avatar } from "~/components/ui/Avatar";
import {
  APPLICATION_TZ,
  getZonedHourFraction,
  resolveUserTimeZone,
} from "~/lib/timezone";
import type { Route } from "./+types/home";
import { TextInput } from "~/components/ui/TextInput";

export async function loader({ request }: Route.LoaderArgs) {
  const __loaderStart = performance.now();
  const { auth } = await requireLabViewer(request);

  const preview = new URL(request.url).searchParams.get("background");
  const shell = loadShellUser(auth.user.sub, request).then((me) => {
    const tz = resolveUserTimeZone(me);
    // en-CA formats as YYYY-MM-DD, the schedule's date format.
    const today = new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(new Date());
    return { me, tz, today, landing: landingWeek(today, preview) };
  });

  const homeKind = whichHome(auth.user.sub, request);
  const [{ me, tz, landing }, tasks, week, birthdays, kind, timeline, onePage] = await Promise.all([
    shell,
    timed(request, 'home.tasks', () => loadHomeTasks(auth.user.sub, request)),
    shell.then(({ today, landing }) => loadTermWeek(isLandingBackgroundId(preview) ? landing.from : today, request)),
    timed(request, 'home.birthdays', () => loadBirthdaysToday()),
    homeKind,
    timed(request, 'home.timeline', async () =>
      (await homeKind) === "baker" ? loadTimeline(auth.user.sub, request) : null,
    ),
    timed(request, 'home.onePage', async () =>
      (await homeKind) === "onePage" ? loadOnePage(auth.user.sub, request) : null,
    ),
  ]);
  const alumniHome = kind !== "member";

  const alumniProfile = alumniHome && me && !me.alumniOnboardedAt ? await loadAlumniProfile(auth.user.sub, me.alumniOnboardingStep) : null;
  const openTo = kind === "baker" && me?.alumniOnboardedAt ? await loadOpenTo(auth.user.sub) : null;

  const __loaderTotal = performance.now() - __loaderStart;
  if (__loaderTotal >= 400) console.log(`[perf-total] home loader ${__loaderTotal.toFixed(0)}ms`);

  // Time-of-day greeting, resolved server-side in the viewer's own zone: the
  // browser's clock would disagree with every other time on the page (all of
  // which are formatted in `tz`) and would differ between render and hydration.
  const greetingHour = getZonedHourFraction(new Date(), alumniHome ? APPLICATION_TZ : tz);
  const greeting = isBirthdayToday(me?.birthday ?? null, new Date())
    ? "Happy birthday"
    : greetingHour < 12
      ? "Good morning"
      : greetingHour < 18
        ? "Good afternoon"
        : "Good evening";

  return {
    greeting,
    milestoneTitle: landing.title,
    background: landing.id,
    week,
    user: auth.user,
    tasks,
    birthdays,
    alumniHome,
    alumniProfile,
    openTo,
    timeline,
    onePage,
    tz,
    now: Date.now(),
  };
}

async function loadTimeline(
  userId: string,
  request: Request,
): Promise<{ events: TimelineEvent[]; term: TimelineTerm | null; gap: TermGap | null; peers: ProjectPeer[] }> {
  const term = await currentTermStrict(request);
  const startMs = term ? Date.UTC(term.startDate.getUTCFullYear(), term.startDate.getUTCMonth(), term.startDate.getUTCDate()) : 0;
  const endMs = term ? Date.UTC(term.endDate.getUTCFullYear(), term.endDate.getUTCMonth(), term.endDate.getUTCDate()) : 0;
  const index = term ? labWeekNumber(easternToday(), { startMs, endMs }) : 0;
  const [events, projects, gap, peers] = await Promise.all([
    loadHomeEvents({ id: userId, hasAlumniView: true }),
    term && index >= 1 ? loadTermProjects(userId, term.id) : null,
    term ? null : loadTermGap(),
    loadProjectPeers(userId),
  ]);
  return {
    events,
    gap,
    peers,
    term:
      term && projects
        ? {
            index,
            term: term.code,
            startLabel: formatDateShort(new Date(startMs), "UTC"),
            projects,
          }
        : null,
  };
}

async function loadAlumniProfile(userId: string, rawStep: string | null) {
  const step = savedOnboardingStep(rawStep);
  if (step !== "lab") return { step };
  return { step, ...(await loadLabProgress(userId)) };
}

async function whichHome(userId: string, request: Request): Promise<"member" | "baker" | "onePage"> {
  const roles = await readOnlyRoles(userId, request);
  if (!roles.hasAlumniView) return "member";
  return (await isFeatureEnabled("alumni-home", userId, roles, request)) ? "onePage" : "baker";
}

const HOME_EVENT_LIMIT = 2;

async function loadOnePage(userId: string, request: Request): Promise<AlumniHomeData & { gap: TermGap | null }> {
  const term = await currentTermStrict(request);
  const [events, updates, photos, gap] = await Promise.all([
    loadHomeEvents({ id: userId, hasAlumniView: true }),
    loadHomeUpdates(),
    loadGalleryHighlights({ id: userId, core: false, name: "" }, HOME_PHOTO_LIMIT, { display: true }),
    term ? null : loadTermGap(),
  ]);
  return { events: events.slice(0, HOME_EVENT_LIMIT), updates, photos, gap };
}

async function loadBirthdaysToday(): Promise<BirthdayPerson[]> {
  const members = await prisma.user.findMany({
    where: { ...ACTIVE_LAB_MEMBER_WHERE, birthday: { not: null } },
    select: { id: true, firstName: true, lastName: true, photoUrl: true, birthday: true },
  });
  const now = new Date();
  return Promise.all(
    members
      .filter((m) => isBirthdayToday(m.birthday, now))
      .map(async (m) => ({
        id: m.id,
        name: fullName(m),
        photoUrl: await resolvePhotoUrl(m.photoUrl),
      })),
  );
}

type HomeTask = { id: string; title: string; detail: string | null; href: string; project: boolean };

/* Project work first, in My tasks' order (soonest due), then everything else
   waiting on the viewer. */
async function loadHomeTasks(userId: string, request: Request): Promise<HomeTask[]> {
  const [projectTasks, openTasks] = await Promise.all([
    listMyProjectTasks(userId),
    listOpenTasks(userId, request),
  ]);
  return [
    ...projectTasks.map((t) => ({
      id: `project:${t.id}`,
      title: t.title,
      detail: t.projectName,
      href: t.link,
      project: true,
    })),
    ...openTasks.map((t) => ({
      id: t.id,
      title: t.title,
      detail: null,
      href: t.link ?? MY_TASKS_PATH,
      project: false,
    })),
  ].slice(0, HOME_TASK_LIMIT);
}

const MY_TASKS_PATH = "/notifications";

/* The term week `day` (YYYY-MM-DD) falls in, for the hero's badge: week 1 starts on the
   current term's start date and each week is labelled with its first five days,
   e.g. "Week 1 Sep 15 – 19". Null between terms, where the badge is dropped. */
async function loadTermWeek(day: string, request: Request) {
  const term = await currentTermStrict(request);
  if (!term) return null;
  const start = Date.UTC(
    term.startDate.getUTCFullYear(),
    term.startDate.getUTCMonth(),
    term.startDate.getUTCDate(),
  );
  const end = Date.UTC(term.endDate.getUTCFullYear(), term.endDate.getUTCMonth(), term.endDate.getUTCDate());
  const [y, m, d] = day.split("-").map(Number);
  const week = labWeekOf(Date.UTC(y, m - 1, d), { startMs: start, endMs: end });
  if (!week || week.week < 1) return null;
  const number = week.week;
  const first = new Date(week.startMs);
  const last = new Date(first.getTime() + 4 * DAY_MS);
  const dates = formatDateRange(first, last, "UTC");
  return { index: number, dates, term: term.code };
}

const DAY_MS = 86_400_000;

/* How many tasks home shows. My tasks has the rest: home is a landing page,
   not an index, and an unbounded list pushed everything else off the screen. */
const HOME_TASK_LIMIT = 6;

// The hero fills the shell's main column edge to edge: the column hands it a
// height (fitViewport) and drops its gutter (bleedPane).
export const handle = { fitViewport: true, bleedPane: true };

export default function Home() {
  const { user, greeting, week, milestoneTitle, background, tasks, birthdays, alumniHome, alumniProfile, openTo, timeline, onePage, tz, now } =
    useLoaderData<typeof loader>();
  const firstName = user.firstName || user.email.split("@")[0];

  if (alumniHome) {
    const gap = (onePage ?? timeline)?.gap;
    const header = {
      now,
      greeting: `${greeting}, ${firstName}`,
      detail: week ? `Week ${week.index} of ${week.term}` : gap ? termGapLine(gap) : undefined,
      action: (
        <Link to="/projects" className={buttonClasses("primary")}>
          {!week && gap?.last ? `See ${gap.last}'s projects` : "See this term's projects"}
        </Link>
      ),
    };
    if (onePage) return <AlumniHome {...header} tz={tz} profile={alumniProfile} data={onePage} />;
    return (
      <BakerHero {...header}>
        {(alumniProfile || openTo || timeline) && (
          <div className="baker-panel">
            {alumniProfile && <AlumniProfileCard profile={alumniProfile} />}
            {openTo && <AlumniOpenToCard openTo={openTo} />}
            {timeline && <Timeline events={timeline.events} term={timeline.term} peers={timeline.peers} tz={tz} />}
          </div>
        )}
      </BakerHero>
    );
  }

  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      <MilestoneHero
        weekBadge={week ? `Week ${week.index} ${week.dates}` : undefined}
        milestoneTitle={milestoneTitle}
        greeting={greeting}
        userName={firstName}
        belowGreeting={<BirthdayLine people={birthdays} />}
        search={<HomeSearch />}
        background={background}
        recentsHeading="My tasks"
        // With nothing to do there is no card row at all, just the search field.
        recents={tasks.map((task) => ({
          id: task.id,
          title: task.title,
          href: task.href,
          media: <TaskCardMedia task={task} />,
        }))}
      />
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Search — a real input, answered in place. It queries the same         */
/* /api/search endpoint the command palette uses (so permissions and     */
/* ranking stay in one place), but the home page is the search surface:  */
/* typing here does not open the palette modal.                          */
/* ------------------------------------------------------------------ */

function HomeSearch() {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SearchResult[]>([]);
  // The query `results` belong to. Compared against the live query during
  // render, so a keystroke reads as "searching" in the frame it paints — a
  // boolean flipped from the effect lands a frame late and flashes "No matches".
  const [resultsQuery, setResultsQuery] = useState("");
  const [active, setActive] = useState(0);
  const [open, setOpen] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);

  // Debounced + abortable, mirroring the palette: aborting per keystroke also
  // drops stale in-flight responses so a slow one can't overwrite a newer query.
  useEffect(() => {
    const q = query.trim();
    if (q.length < MIN_QUERY_LENGTH) {
      setResults([]);
      setResultsQuery(q);
      return;
    }
    const ctrl = new AbortController();
    const t = setTimeout(() => {
      fetch(`/api/search?q=${encodeURIComponent(q)}`, {
        credentials: "include",
        signal: ctrl.signal,
      })
        .then((r) => (r.ok ? r.json() : { results: [] }))
        .then((d) => {
          setResults(d.results ?? []);
          setActive(0);
          setResultsQuery(q);
        })
        .catch(() => {
          // Abort means a newer query already owns the state; a real failure
          // still has to settle the query or "Searching…" would never clear.
          if (!ctrl.signal.aborted) setResultsQuery(q);
        });
    }, 150);
    return () => {
      clearTimeout(t);
      ctrl.abort();
    };
  }, [query]);

  // Close the result list on an outside click, leaving the query in the field.
  useEffect(() => {
    if (!open) return;
    const onDown = (e: globalThis.MouseEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  const trimmed = query.trim();
  const show = open && trimmed.length >= MIN_QUERY_LENGTH;
  // Results still catching up to the query (debounce window + in-flight fetch):
  // show a pending state instead of flashing "No matches" before the first hit.
  const isSearching = trimmed.length >= MIN_QUERY_LENGTH && resultsQuery !== trimmed;

  const openResult = (r: SearchResult) => {
    window.location.assign(r.url);
    setOpen(false);
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (isComposing(e)) return;
    if (e.key === "Escape") {
      setOpen(false);
      return;
    }
    if (!show || results.length === 0) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((i) => (i + 1) % results.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((i) => (i - 1 + results.length) % results.length);
    } else if (e.key === "Enter") {
      e.preventDefault();
      const hit = results[active];
      if (hit) openResult(hit);
    }
  };

  return (
    <div ref={boxRef} className="landing-search-box">
      <div className="landing-search landing-glass">
        <TextInput
          variant="bare"
          type="search"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onKeyDown={onKeyDown}
          placeholder="Search people, projects, documents"
          aria-label="Search"
          role="combobox"
          aria-expanded={show}
          aria-controls="home-search-results"
          autoComplete="off"
          className="landing-search-input"
        />
        <SearchIcon className="landing-search-icon" />
      </div>

      {/* Always mounted so opening and closing can fade; `inert` keeps the
          hidden list out of the tab order and away from clicks. Absolute so a
          long result list never pushes the shortcut tiles down. */}
      <div
        id="home-search-results"
        role="listbox"
        data-open={show || undefined}
        inert={!show}
        className="landing-search-results"
      >
        {results.length === 0 ? (
          isSearching ? (
            <p className="landing-search-empty" role="status" aria-live="polite">
              Searching…
            </p>
          ) : (
            <p className="landing-search-empty">No matches for “{trimmed}”</p>
          )
        ) : (
          results.map((r, i) => {
            const Icon = resultIcon(r);
            return (
              <button
                key={`${r.type}-${r.id}`}
                type="button"
                role="option"
                aria-selected={i === active}
                onMouseEnter={() => setActive(i)}
                onClick={() => openResult(r)}
                className="landing-search-result"
              >
                {r.type === "person" ? (
                  <Avatar photoUrl={r.photoUrl} name={r.title} size="xs" />
                ) : r.iconEmoji ? (
                  <span className="flex h-5 w-5 flex-shrink-0 items-center justify-center leading-none">
                    {r.iconEmoji}
                  </span>
                ) : (
                  <Icon className="size-icon flex-shrink-0 text-[var(--os-on-art-ink)] opacity-60" aria-hidden />
                )}
                <span className="min-w-0 flex-1 truncate text-sm text-[var(--os-on-art-ink)]">{r.title}</span>
                {(r.context ?? r.subtitle) && (
                  <span className="max-w-[40%] flex-shrink-0 truncate text-xs text-[var(--os-on-art-ink)] opacity-55">
                    {r.context ?? r.subtitle}
                  </span>
                )}
              </button>
            );
          })
        )}
      </div>
    </div>
  );
}
