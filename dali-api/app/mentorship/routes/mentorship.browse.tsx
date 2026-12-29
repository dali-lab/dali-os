import { LISTS } from "~/lib/page-trails";
import { PageTitle } from "~/components/PageTitle";
import { Button, buttonClasses } from "~/components/ui/Button";
import { useEffect, useMemo, useState } from "react";
import {
  Link,
  redirect,
  useLoaderData,
  useSearchParams,
} from "react-router";
import type { ShouldRevalidateFunctionArgs } from "react-router";
import { useSearchParamState } from "~/hooks/useSearchParamState";
import { useRememberedSearch } from "~/hooks/useRememberedSearch";
import { skipClientOnlySearchChange } from "~/lib/should-revalidate";
import {
  Activity,
  FolderKanban,
  Layers,
  LayoutTemplate,
  FilePlus2,
  Link2,
  Send,
} from "lucide-react";
import type { Route } from "./+types/mentorship.browse";
import { requireAuth, isLabMemberSession } from "~/lib/auth";
import { redirectToLogin } from "~/lib/login-next";
import { prisma } from "~/lib/db.server";
import { getCollabToken } from "~/lib/collab-token.server";
import {
  canViewMentorship,
  mentorNoteWhere,
  mentorshipPairWhere,
} from "../lib/visibility";
import { isCore, currentTerm, getUserRoles } from "~/lib/roles";
import { isFeatureEnabled } from "~/lib/feature-flags.server";
import { MentorshipTabs } from "../components/MentorshipTabs";
import { TemplatesModal } from "../components/TemplatesModal";
import { NudgeModal } from "../components/NudgeModal";
import { MentorGridTable } from "../components/MentorGrid";
import { MentorshipGridEmpty } from "~/mentorship/components/MentorshipEmptyStates";
import { TermPicker } from "~/components/TermPicker";
import { browseTermId } from "../lib/browse-term";
import { ALL_TERMS, type TermOption } from "~/lib/terms.shared";
import { openWarningMemberIds, warningsEnabledFor } from "../lib/warnings.server";
import { useToast } from "~/components/ui/toast";
import { cn } from "~/lib/cn";
import { buildGrid, type MentorGridResult } from "../lib/mentor-grid.server";
import { isUnfilled } from "../lib/grid-cell";
import { buildMockMentorship } from "../lib/mock-grid";
import {
  ColumnFilters,
  useColumnFilters,
  type FilterColumn,
} from "~/projects/components/ColumnFilters";
import type { ColumnFilter, FilterCells } from "~/projects/lib/submission-filters";
import { VIBES, VIBE_META, type Vibe } from "../lib/vibe";
import { isTermFormRole, type TermForms } from "../lib/term-forms";
import { loadTermForms, setTermForm } from "../lib/term-forms.server";
import { assignFormToTerm, countTermPairs, loadFormAssignments } from "../lib/form-assignments.server";
import type { FormAssignment } from "../lib/form-assignments";
import { LinkFormsModal } from "../components/TermFormStatus";
import { AssignFormModal } from "../components/AssignFormModal";
import type { BindableForm } from "~/forms/lib/form-picker";
import { listSelectableForms } from "~/projects/lib/form-slots";

export const handle = {
  breadcrumbTrail: [LISTS.mentorship, LISTS.mentorshipNotes],
};

export const meta: Route.MetaFunction = () => [
  { title: "Notes · DALI OS" },
];

type FilterOption = { id: string; label: string };

// The filter bar's columns. Values are the display strings each row carries
// (project name, domain label, vibe label), matched in the browser.
const FILTER_COLUMNS: FilterColumn[] = [
  { key: "project", label: "Project", icon: FolderKanban },
  { key: "domain", label: "Domain", icon: Layers },
  { key: "status", label: "Status", icon: Activity },
];

// The synthetic status value for a due week with no rating (see isUnfilled).
const UNFILLED_LABEL = "Not filled in";

type LoaderData = {
  filters: {
    // Free-text people search, matched against the mentor and the mentee of
    // every row. Seeded from the URL; typing filters in the browser.
    query: string;
    termId: string;
  };
  // Seed for the filter bar, mapped from the legacy ?projectId / ?domainId /
  // ?status deep-link params (the Members profile and saved filter sets still
  // send them). An unknown id is ignored so a stale link just shows everyone.
  initialFilters: ColumnFilter[];
  options: {
    domains: FilterOption[];
    terms: TermOption[];
  };
  grid: MentorGridResult;
  // Mentors with at least one unfilled note in the current term/project/domain
  // scope (ignoring the status + text-search view lenses, to match what the
  // nudge action re-derives server-side). Feeds the bulk-nudge recipient
  // preview and the per-mentor nudge buttons.
  nudgeRecipients: { id: string; name: string; count: number }[];
  // Core only: each domain's week 5 forms for the selected term, and the forms
  // that can be linked. Mentees' answers may be about their mentor.
  termForms: TermForms | null;
  assignFormEnabled: boolean;
  formAssignments: FormAssignment[];
  pairCount: number;
  formOptions: BindableForm[];
  isCore: boolean;
  warningsEnabled: boolean;
  warnedIds: string[];
  viewerId: string;
  collabToken: string | null;
  userName: string;
};

function pickFilter(value: string | null): string {
  return value ?? "";
}

// Search and the filter builder run in the browser; these params scope the
// loader or seed it.
export function shouldRevalidate(args: ShouldRevalidateFunctionArgs) {
  return skipClientOnlySearchChange(args, [
    "term",
    "termId",
    "menteeId",
    "mentorId",
    "projectId",
    "domainId",
    "status",
  ]);
}

export async function loader({ request }: Route.LoaderArgs) {
  const auth = await requireAuth(request);
  if (!auth.ok) return redirectToLogin(request);
  if (!(await isLabMemberSession(auth, request))) return redirect("/portal");
  if (!(await canViewMentorship(auth.user.sub))) {
    throw new Response("Forbidden", { status: 403 });
  }

  const url = new URL(request.url);
  const current = await currentTerm(request);
  // A person search used to be two id-valued pickers, and the Members profile
  // still links here with ?menteeId=<id>. Both id params are accepted as a
  // seed for the search box so those links keep landing on the right person.
  const seedId =
    url.searchParams.get("menteeId") ?? url.searchParams.get("mentorId");
  const seeded = seedId
    ? await prisma.user.findUnique({
        where: { id: seedId },
        select: { firstName: true, lastName: true },
      })
    : null;

  const filters = {
    query:
      url.searchParams.get("q") ??
      (seeded ? `${seeded.firstName} ${seeded.lastName}`.trim() : ""),
    termId: browseTermId(url.searchParams, current?.id ?? null),
  };
  const projectParam = pickFilter(url.searchParams.get("projectId"));
  const domainParam = pickFilter(url.searchParams.get("domainId"));
  const statusParam = pickFilter(url.searchParams.get("status"));

  // Every lab mentor sees all pairs/notes lab-wide (Core included); the scope
  // helpers only narrow a caller who isn't a mentor at all.
  const [pairScope, noteScope] = await Promise.all([
    mentorshipPairWhere(auth.user.sub),
    mentorNoteWhere(auth.user.sub),
  ]);

  // Build pickers from projects/domains/terms touched by pairs. Skipping
  // pure-lookup tables keeps the option lists short and relevant — no Domain
  // picker entries for domains never mentored. People need no list: the search
  // box reads the names off the grid it is filtering.
  const [projectsWithPairs, domainsWithPairs, terms] =
    await Promise.all([
      prisma.project.findMany({
        where: { mentorshipPairs: { some: pairScope } },
        select: { id: true, name: true },
        orderBy: { name: "asc" },
      }),
      prisma.domain.findMany({
        where: { mentorshipPairs: { some: pairScope } },
        select: { id: true, code: true, displayName: true },
        orderBy: { code: "asc" },
      }),
      prisma.term.findMany({
        orderBy: { sortKey: "desc" },
        select: { id: true, code: true, startDate: true, endDate: true },
      }),
    ]);

  // The selected term (defaulted to current) drives the grid's week axis.
  const selectedTerm = terms.find((t) => t.id === filters.termId) ?? null;

  const options = {
    domains: domainsWithPairs.map((d) => ({
      id: d.id,
      label: `${d.displayName} (${d.code})`,
    })),
    terms: terms.map((t) => ({ id: t.id, code: t.code, isCurrent: t.id === current?.id })),
  };

  const linkedProject = projectsWithPairs.find((p) => p.id === projectParam);
  const linkedDomain = options.domains.find((d) => d.id === domainParam);
  const statusLabel =
    statusParam === "unfilled"
      ? UNFILLED_LABEL
      : VIBES.includes(statusParam as Vibe)
        ? VIBE_META[statusParam as Vibe].label
        : null;
  const initialFilters: ColumnFilter[] = [
    ...(linkedProject ? [{ columnKey: "project", values: [linkedProject.name] }] : []),
    ...(linkedDomain ? [{ columnKey: "domain", values: [linkedDomain.label] }] : []),
    ...(statusLabel ? [{ columnKey: "status", values: [statusLabel] }] : []),
  ];

  // The grid is a mentor → mentees → weeks matrix, scoped to one term. Without
  // a selected term there's no week axis, so we render an empty-state prompt.
  // Project/domain/status narrowing happens in the browser (the filter bar),
  // so the grid loads the viewer's full term scope.
  // Dev only: fake mentor/mentee pairs are appended after the real ones so the
  // layout can be judged at scale (`?mock=0` turns it off). Nothing is read
  // from or written to the database for them.
  const mock =
    process.env.NODE_ENV !== "production" && url.searchParams.get("mock") !== "0"
      ? buildMockMentorship()
      : null;
  const realGrid: LoaderData["grid"] = selectedTerm
    ? await buildGrid({
        term: selectedTerm,
        viewerId: auth.user.sub,
        pairScope,
        noteScope,
      })
    : { weeks: [], currentWeek: null, mentors: [], termSelected: false };
  const grid: LoaderData["grid"] = mock
    ? {
        weeks: realGrid.termSelected ? realGrid.weeks : mock.grid.weeks,
        currentWeek: realGrid.termSelected ? realGrid.currentWeek : mock.grid.currentWeek,
        termSelected: true,
        mentors: [
          ...realGrid.mentors,
          // The real viewer's own pair already stands in for the mock admin.
          ...mock.grid.mentors.filter((m) => m.mentor.id !== "mock-admin" || realGrid.mentors.length === 0),
        ],
      }
    : realGrid;

  // Who's behind on notes, computed over the full term scope (before the
  // filter-bar/search view lenses) so it matches what the nudge action
  // re-derives server-side.
  const nudgeRecipients = grid.mentors
    .map((m) => ({
      id: m.mentor.id,
      name: `${m.mentor.firstName} ${m.mentor.lastName}`.trim(),
      count: m.rows.reduce(
        (acc, r) => acc + r.cells.filter(isUnfilled).length,
        0,
      ),
    }))
    .filter((r) => r.count > 0);

  const me = await prisma.user.findUnique({
    where: { id: auth.user.sub },
    select: { firstName: true, lastName: true },
  });

  const viewerIsCore = await isCore(auth.user.sub);
  const people = grid.mentors.flatMap((m) => [m.mentor.id, ...m.rows.map((r) => r.menteeId)]);
  const assignFormEnabled = viewerIsCore && (await assignFormEnabledFor(auth.user.sub, request));
  const [realTermForms, formOptions, formAssignments, pairCount] = viewerIsCore
    ? await Promise.all([
        selectedTerm
          ? loadTermForms(selectedTerm, [...new Set(people.filter((id) => !id.startsWith("mock-")))])
          : {},
        listSelectableForms(),
        selectedTerm && assignFormEnabled
          ? loadFormAssignments(selectedTerm, [...new Set(people.filter((id) => !id.startsWith("mock-")))])
          : [],
        selectedTerm && assignFormEnabled ? countTermPairs(selectedTerm.id) : 0,
      ])
    : [null, [], [], 0];
  const termForms = mock ? { ...(realTermForms ?? {}), ...mock.termForms } : realTermForms;

  const warningsEnabled = await warningsEnabledFor(auth.user.sub, request);
  const warnedIds = warningsEnabled ? await openWarningMemberIds() : [];

  const data: LoaderData = {
    warnedIds,
    warningsEnabled,
    filters,
    initialFilters,
    options,
    grid,
    nudgeRecipients,
    termForms,
    assignFormEnabled,
    formAssignments,
    pairCount,
    formOptions,
    isCore: viewerIsCore,
    viewerId: auth.user.sub,
    collabToken: await getCollabToken(request),
    userName: [me?.firstName, me?.lastName].filter(Boolean).join(" ") || "Core",
  };
  return data;
}

async function assignFormEnabledFor(userId: string, request: Request): Promise<boolean> {
  return isFeatureEnabled("mentorship-assign-form", userId, await getUserRoles(userId, request), request);
}

export async function action({ request }: Route.ActionArgs) {
  const auth = await requireAuth(request);
  if (!auth.ok) return redirectToLogin(request);
  if (!(await isCore(auth.user.sub))) {
    return Response.json({ error: "Forbidden" }, { status: 403 });
  }
  const form = await request.formData();
  if (form.get("intent") === "assign-form") {
    if (!(await assignFormEnabledFor(auth.user.sub, request))) {
      return Response.json({ error: "Not found" }, { status: 404 });
    }
    const week = Number(form.get("week"));
    const result = await assignFormToTerm({
      termId: String(form.get("termId") ?? ""),
      formId: String(form.get("formId") ?? ""),
      week,
      userId: auth.user.sub,
    });
    return result.ok ? result : Response.json({ ok: false, error: result.error }, { status: result.status });
  }
  const termId = form.get("termId");
  const domainId = form.get("domainId");
  const role = form.get("role");
  const formId = form.get("formId");
  if (
    form.get("intent") !== "link-form" ||
    typeof termId !== "string" ||
    !termId ||
    typeof domainId !== "string" ||
    !domainId ||
    !isTermFormRole(role) ||
    typeof formId !== "string"
  ) {
    return Response.json({ error: "Bad request" }, { status: 400 });
  }
  const result = await setTermForm(termId, domainId, role, formId || null, auth.user.sub, request, undefined, {
    allowMove: form.get("allowMove") === "1",
  });
  if (!result.ok) {
    return Response.json({ error: result.error, needsMove: result.needsMove ?? false }, { status: result.needsMove ? 409 : 400 });
  }
  return { ok: true };
}


function nameOf(p: { firstName: string; lastName: string }) {
  return `${p.firstName} ${p.lastName}`.trim().toLowerCase();
}

// One search box across both sides of a pairing: a hit on the mentor keeps the
// whole group (all of their mentees), a hit on a mentee keeps just that row.
// Matching runs here rather than in the loader because the grid already holds
// every row the viewer may see, so the results land without a round trip.
function searchGrid(
  mentors: MentorGridResult["mentors"],
  query: string,
): MentorGridResult["mentors"] {
  const q = query.trim().toLowerCase();
  if (!q) return mentors;
  return mentors
    .map((m) =>
      nameOf(m.mentor).includes(q)
        ? m
        : { ...m, rows: m.rows.filter((r) => nameOf(r.mentee).includes(q)) },
    )
    .filter((m) => m.rows.length > 0);
}

export default function MentorshipBrowse() {
  const data = useLoaderData() as LoaderData;
    const [params] = useSearchParams();
  const [templatesOpen, setTemplatesOpen] = useState(false);
  const [nudgeOpen, setNudgeOpen] = useState(false);
  const [nudgingId, setNudgingId] = useState<string | null>(null);
  const [query, setQuery] = useSearchParamState("q", { debounceMs: 300 });
  const [linkFormsOpen, setLinkFormsOpen] = useState(false);
  const [assignFormOpen, setAssignFormOpen] = useState(false);
  const toast = useToast();

  const canNudge = data.isCore;
  const warnedIds = useMemo(() => new Set(data.warnedIds), [data.warnedIds]);
  const unfilledById = useMemo(
    () => new Map(data.nudgeRecipients.map((r) => [r.id, r.count])),
    [data.nudgeRecipients],
  );

  // A ?menteeId= / ?mentorId= link seeds the search box with that person's name.
  useEffect(() => {
    if (!params.has("q") && data.filters.query) setQuery(data.filters.query);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data.filters.query]);

  // Opening the page bare (sidebar, breadcrumb) reopens the last view.
  useRememberedSearch("mentorship.browse.filters");

  const columnFilters = useColumnFilters(FILTER_COLUMNS, data.initialFilters, { inUrl: true });

  // What the filter bar matches per row, keyed by the row's grid key: the
  // project name, the domain label (as the pickers once showed it), and every
  // vibe recorded for the pair plus "Not filled in" when a due week lacks one.
  const domainLabelById = useMemo(
    () => new Map(data.options.domains.map((d) => [d.id, d.label])),
    [data.options.domains],
  );
  const cellsByRowKey = useMemo(() => {
    const map = new Map<string, FilterCells>();
    for (const m of data.grid.mentors) {
      for (const r of m.rows) {
        map.set(r.key, {
          project: r.projectName,
          domain: domainLabelById.get(r.domainId) ?? r.domainCode,
          status: [
            ...new Set(
              r.cells.flatMap((c) => (c.vibe ? [VIBE_META[c.vibe].label] : [])),
            ),
            ...(r.cells.some(isUnfilled) ? [UNFILLED_LABEL] : []),
          ],
        });
      }
    }
    return map;
  }, [data.grid.mentors, domainLabelById]);
  const allRows = useMemo(
    () => [...cellsByRowKey.values()].map((cells) => ({ cells })),
    [cellsByRowKey],
  );

  const groups = useMemo(() => {
    const searched = searchGrid(data.grid.mentors, query);
    if (columnFilters.active.length === 0) return searched;
    return searched
      .map((m) => ({
        ...m,
        rows: m.rows.filter((r) =>
          columnFilters.predicate({ cells: cellsByRowKey.get(r.key) ?? {} }),
        ),
      }))
      .filter((m) => m.rows.length > 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data.grid.mentors, query, cellsByRowKey, columnFilters.active]);
  const shownCount = groups.reduce((n, m) => n + m.rows.length, 0);

  async function nudgeMentor(mentorId: string) {
    setNudgingId(mentorId);
    try {
      const res = await fetch("/api/mentorship/nudge", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          termId: data.filters.termId,
          projectId: "",
          domainId: "",
          mentorId,
        }),
      });
      if (!res.ok) throw new Error(`nudge failed: ${res.status}`);
      const d = (await res.json()) as {
        messaged: string[];
        skippedNoSlack: string[];
        sentInEnv: boolean;
      };
      if (!d.sentInEnv) {
        toast("Slack messages only go out in production. Nothing was sent in this environment.", {
          variant: "info",
        });
      } else if (d.skippedNoSlack.length) {
        toast.error(`${d.skippedNoSlack[0]} has no linked Slack account.`);
      } else {
        toast.success(`Reminder sent to ${d.messaged[0] ?? "mentor"}.`);
      }
    } catch {
      toast.error("Couldn't send the reminder. Try again.");
    } finally {
      setNudgingId(null);
    }
  }


  return (
    <main className="flex flex-col gap-6">
      <PageTitle hidden>Mentorship notes</PageTitle>
      <MentorshipTabs open="notes" canOpenWarnings={data.warningsEnabled} />

      {data.isCore && (
        <TemplatesModal
          open={templatesOpen}
          onClose={() => setTemplatesOpen(false)}
          collabToken={data.collabToken}
          userName={data.userName}
        />
      )}

      {canNudge && (
        <NudgeModal
          open={nudgeOpen}
          onClose={() => setNudgeOpen(false)}
          termId={data.filters.termId}
          projectId=""
          domainId=""
          recipients={data.nudgeRecipients.map((r) => ({
            name: r.name,
            count: r.count,
          }))}
        />
      )}

      <ColumnFilters
        lead={
          <TermPicker
            terms={data.options.terms}
            selected={data.filters.termId || ALL_TERMS}
            clearOnChange={["termId"]}
          />
        }
        search={{ value: query, onChange: setQuery, placeholder: "Search mentors and mentees" }}
        end={
          <>
          {data.assignFormEnabled && (
            <Button
              variant="secondary"
              onClick={() => setAssignFormOpen(true)}
              disabledReason={!data.filters.termId && "Pick a term first."}
            >
              <FilePlus2 className="size-icon text-muted-foreground" aria-hidden />
              Assign form
            </Button>
          )}
          {data.termForms && (
            <Button
              variant="secondary"
              onClick={() => setLinkFormsOpen(true)}
              disabledReason={!data.filters.termId && "Pick a term first."}
            >
              <Link2 className="size-icon text-muted-foreground" aria-hidden />
              Link forms
            </Button>
          )}
          {canNudge && (
            <button
              type="button"
              onClick={() => setNudgeOpen(true)}
              className={buttonClasses("secondary")}
            >
              <Send className={cn("size-icon", "text-muted-foreground")} aria-hidden />
              Message unfilled
            </button>
          )}
          {data.isCore && (
            <button
              type="button"
              onClick={() => setTemplatesOpen(true)}
              className={buttonClasses("secondary")}
            >
              <LayoutTemplate
                className={cn("size-icon", "text-muted-foreground")}
                aria-hidden
              />
              Templates
            </button>
          )}
          </>
        }
        columns={FILTER_COLUMNS}
        rows={allRows}
        filters={columnFilters.filters}
        onChange={columnFilters.setFilters}
        shownCount={shownCount}
        noun={["pair", "pairs"]}
      />

      {assignFormOpen && data.assignFormEnabled && data.filters.termId && (
        <AssignFormModal
          open
          onClose={() => setAssignFormOpen(false)}
          termId={data.filters.termId}
          forms={data.formOptions}
          weeks={data.grid.weeks}
          defaultWeek={data.grid.currentWeek}
          pairCount={data.pairCount}
          assignments={data.formAssignments}
        />
      )}

      {linkFormsOpen && data.termForms && data.filters.termId && (
        <LinkFormsModal
          open
          onClose={() => setLinkFormsOpen(false)}
          termId={data.filters.termId}
          domains={data.options.domains}
          initialDomainId=""
          termForms={data.termForms}
          forms={data.formOptions}
        />
      )}

      {!data.grid.termSelected || groups.length === 0 ? (
        <MentorshipGridEmpty
          termSelected={data.grid.termSelected}
          hasMentors={data.grid.mentors.length > 0}
          query={query}
          onClear={() => {
            setQuery("");
            columnFilters.setFilters([]);
          }}
        />
      ) : (
        <MentorGridTable
          groups={groups}
          weeks={data.grid.weeks}
          currentWeek={data.grid.currentWeek}
          termId={data.filters.termId}
          highlightMissing={data.isCore}
          warnedIds={warnedIds}
          canWarn={data.isCore && data.warningsEnabled}
          termForms={data.termForms ?? undefined}
          formAssignments={data.formAssignments}
          nudgeFor={
            canNudge
              ? (group) => ({
                  count: unfilledById.get(group.mentor.id) ?? 0,
                  busy: nudgingId === group.mentor.id,
                  onNudge: () => nudgeMentor(group.mentor.id),
                })
              : undefined
          }
        />
      )}
    </main>
  );
}

