import { personOption } from "~/components/ui/PersonPicker";
import { partnerTabHandle } from "~/partners/components/PartnerCrmNav";
import { useMemo } from "react";
import { UserRound } from "lucide-react";
import { FilterBar, filterCountText, listFilter } from "~/components/FilterBar";
import { matchesRenewal, NO_PI } from "../lib/partner-renewals";
import { redirect, useLoaderData, type ShouldRevalidateFunctionArgs } from "react-router";
import { useSearchParamState } from "~/hooks/useSearchParamState";
import { skipClientOnlySearchChange } from "~/lib/should-revalidate";
import type { Route } from "./+types/core.partners.renewals";
import { requireAuth, isLabMemberSession } from "~/lib/auth";
import { redirectToLogin } from "~/lib/login-next";
import { isCore, currentTerm } from "~/lib/roles";
import { prisma } from "~/lib/db.server";
import { TermPicker } from "~/components/TermPicker";
import { RenewalsBoard } from "../components/RenewalsBoard";
import {
  isMaintenancePlan,
  normalizeNextStep,
  type MaintenancePrices,
  type RenewalCardModel,
} from "../lib/partner-renewals";
import { listActiveCoreMembers } from "~/lib/core-members.server";

type TermRef = { id: string; code: string; sortKey: number };
import {
  applyContinue,
  applyMaintain,
  applyNotContinuing,
  applyUndecided,
  loadRenewalCards,
  setTermPi,
} from "../lib/partner-renewals.server";

export const handle = { ...partnerTabHandle("/core/partners/renewals"), areaSubnav: true };

export const meta: Route.MetaFunction = () => [{ title: "Partner renewals · DALI OS" }];

async function gate(request: Request) {
  const auth = await requireAuth(request);
  if (!auth.ok) return { redirect: redirectToLogin(request) } as const;
  if (!(await isLabMemberSession(auth, request))) return { redirect: redirect("/portal") } as const;
  if (!(await isCore(auth.user.sub))) return { redirect: redirect("/") } as const;
  return { userId: auth.user.sub } as const;
}

// Search runs in the browser; only the term scopes the loader.
export function shouldRevalidate(args: ShouldRevalidateFunctionArgs) {
  return skipClientOnlySearchChange(args, ["term"]);
}

export async function loader({ request }: Route.LoaderArgs) {
  const g = await gate(request);
  if ("redirect" in g) throw g.redirect;

  const [terms, current, domains, settings] = await Promise.all([
    prisma.term.findMany({ orderBy: { sortKey: "asc" }, select: { id: true, code: true, sortKey: true } }),
    currentTerm(request),
    prisma.domain.findMany({ where: { active: true }, orderBy: { displayName: "asc" }, select: { id: true, displayName: true } }),
    prisma.partnerCrmSettings.findUnique({
      where: { id: "default" },
      select: { maintenanceHostingCents: true, maintenanceMildCents: true, maintenanceMediumCents: true },
    }),
  ]);
  const maintenancePrices: MaintenancePrices = {
    Hosting: settings?.maintenanceHostingCents ?? null,
    Mild: settings?.maintenanceMildCents ?? null,
    Medium: settings?.maintenanceMediumCents ?? null,
  };
  // Older links carry the term code rather than its id.
  const wanted = new URL(request.url).searchParams.get("term");
  const picked =
    terms.find((t) => t.id === wanted) ??
    terms.find((t) => t.code === wanted) ??
    terms.find((t) => t.id === current?.id) ??
    terms.at(-1) ??
    null;
  const termOptions = [...terms]
    .reverse()
    .map((t) => ({ id: t.id, code: t.code, isCurrent: t.id === current?.id }));
  if (!picked) {
    return {
      terms,
      termOptions,
      picked: null as TermRef | null,
      decisionTerm: null as TermRef | null,
      cards: [] as RenewalCardModel[],
      domains: [] as { id: string; name: string }[],
      coreMembers: [] as { userId: string; name: string; photoUrl: string | null }[],
      maintenancePrices,
    };
  }
  const [{ decisionTerm, cards }, coreMembers] = await Promise.all([
    loadRenewalCards(picked, terms),
    listActiveCoreMembers(request),
  ]);
  return {
    terms,
    termOptions,
    picked,
    decisionTerm,
    cards,
    domains: domains.map((d) => ({ id: d.id, name: d.displayName })),
    coreMembers,
    maintenancePrices,
  };
}

export async function action({ request }: Route.ActionArgs) {
  const g = await gate(request);
  if ("redirect" in g) return g.redirect;
  const form = await request.formData();
  const intent = String(form.get("intent") ?? "");
  const projectId = String(form.get("projectId") ?? "");
  const decisionTermId = String(form.get("decisionTermId") ?? "");

  if (intent === "pi") {
    const termId = String(form.get("termId") ?? "");
    const piUserId = String(form.get("piUserId") ?? "") || null;
    if (piUserId && !(await isCore(piUserId))) return { error: "A PI must be a Core member." };
    if (!(await setTermPi({ projectId, termId, piUserId, actorId: g.userId, request }))) {
      return { error: "That project is not active in that term." };
    }
    return { ok: true };
  }

  if (!projectId || !decisionTermId) return { error: "Missing project or term." };

  const next = normalizeNextStep(String(form.get("nextStep") ?? ""), String(form.get("nextStepDue") ?? ""));

  if (intent === "continue") {
    const termId = String(form.get("termId") ?? "");
    const [chosen, decision] = await Promise.all([
      prisma.term.findUnique({ where: { id: termId }, select: { sortKey: true } }),
      prisma.term.findUnique({ where: { id: decisionTermId }, select: { sortKey: true } }),
    ]);
    if (!chosen || !decision || chosen.sortKey < decision.sortKey) return { error: "Pick a valid term." };
    let roles: { domainId: string; slots: number }[] = [];
    try {
      const parsed = JSON.parse(String(form.get("roles") ?? "[]"));
      if (Array.isArray(parsed)) roles = parsed;
    } catch {
      return { error: "Spots could not be read." };
    }
    const feeRaw = String(form.get("feeCents") ?? "");
    const feeCents = feeRaw === "" ? null : Number(feeRaw);
    if (feeCents != null && !Number.isInteger(feeCents)) return { error: "Fee is not a valid amount." };
    await applyContinue(prisma, { projectId, decisionTermId, chosenTermId: termId, feeCents, roles, userId: g.userId, request, ...next });
  } else if (intent === "maintain") {
    const plan = form.get("plan");
    if (!isMaintenancePlan(plan)) return { error: "Pick a maintenance plan." };
    const feeRaw = String(form.get("feeCents") ?? "");
    const feeCents = feeRaw === "" ? null : Number(feeRaw);
    if (feeCents != null && (!Number.isInteger(feeCents) || feeCents < 0)) return { error: "Fee is not a valid amount." };
    await applyMaintain(prisma, { projectId, decisionTermId, plan, feeCents, userId: g.userId, request, ...next });
  } else if (intent === "not-continuing") {
    const reason = String(form.get("reason") ?? "").trim();
    if (!reason) return { error: "Add a reason." };
    await applyNotContinuing(prisma, { projectId, decisionTermId, reason, userId: g.userId, request, ...next });
  } else if (intent === "undecided") {
    await applyUndecided(prisma, { projectId, decisionTermId, userId: g.userId, request, ...next });
  } else {
    return { error: "Unknown action." };
  }

  return { ok: true };
}

export default function PartnersRenewals() {
  const data = useLoaderData<typeof loader>();
  const [query, setQuery] = useSearchParamState("q", { debounceMs: 300 });
  const [piParam, setPiParam] = useSearchParamState("pi");
  const pis = useMemo(() => piParam.split(",").filter(Boolean), [piParam]);
  const { terms, termOptions, picked, decisionTerm, cards, domains, coreMembers, maintenancePrices } = data;

  return (
    <div className="flex flex-col gap-4">
      <FilterBar
        lead={
          picked && (
            <TermPicker
              terms={termOptions}
              selected={picked.id}
              includeAll={false}
              replace
            />
          )
        }
        search={{ value: query, onChange: setQuery, placeholder: "Search projects" }}
        columns={[
          listFilter({
            key: "pi",
            label: "PI",
            icon: UserRound,
            values: pis,
            options: [
              ...[
                ...new Map(
                  cards.flatMap((c) =>
                    c.piUserId
                      ? [[c.piUserId, { id: c.piUserId, name: c.piName ?? "Unknown", photoUrl: c.piPhotoUrl }] as const]
                      : [],
                  ),
                ).values(),
              ]
                .sort((a, b) => a.name.localeCompare(b.name))
                .map(personOption),
              { value: NO_PI, label: "No PI" },
            ],
            onChange: (next) => setPiParam(next.join(",")),
          }),
        ]}
        count={cards.length > 0 && filterCountText(cards.filter((c) => matchesRenewal(c, query, pis)).length, cards.length, ["project", "projects"])}
      />
      {!picked || !decisionTerm ? (
        <p className="text-sm text-muted-foreground">
          {picked ? `There is no term after ${picked.code} yet, so renewals cannot be decided.` : "No terms yet."}
        </p>
      ) : cards.length === 0 ? (
        <p className="text-sm text-muted-foreground">No projects are active or in maintenance in {picked.code}.</p>
      ) : (
        <RenewalsBoard
          key={picked.id}
          cards={cards}
          query={query}
          pis={pis}
          onClearSearch={() => {
            setQuery("");
            setPiParam("");
          }}
          lastTermCode={picked.code}
          decisionTerm={decisionTerm}
          termOptions={terms.filter((t) => t.sortKey >= decisionTerm.sortKey).map((t) => ({ id: t.id, code: t.code }))}
          domains={domains}
          coreMembers={coreMembers}
          pickedTermId={picked.id}
          maintenancePrices={maintenancePrices}
        />
      )}
    </div>
  );
}
