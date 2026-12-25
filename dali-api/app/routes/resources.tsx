import { PageTitle } from "~/components/PageTitle";
import { FilterBar, filterCountText } from "~/components/FilterBar";
import { NoResults } from "~/components/ui/empty-state/NoResults";
import { Button } from "~/components/ui/Button";
import { EmptyState } from "~/components/ui/empty-state/EmptyState";
import { useSearchParamState } from "~/hooks/useSearchParamState";
import { isPatternCover } from "~/components/cover/CoverPattern";
import { HubCard } from "~/components/resources/HubCard";
import { HubCoverStudio, hubDescription, hubDomainSelectOptions } from "~/components/resources/HubCoverStudio";
import { useState } from "react";
import { redirect, useFetcher, useLoaderData } from "react-router";
import { Plus } from "lucide-react";
import type { Route } from "./+types/resources";
import { prisma } from "~/lib/db.server";
import { createResourcesPage } from "~/resources/lib/resources-page.server";
import { HUB_EXISTS, LAB_WIDE_HUB } from "~/resources/lib/hubs";
import { hubDomainOptions, ledDomainIds, requireResourcesViewer } from "~/resources/lib/resources.server";

export const meta: Route.MetaFunction = () => [{ title: "Resources · DALI OS" }];

// Everyone sees published hubs. Drafts show only to who can edit them: their
// creator, the leads of their domain, and Core.
export async function loader({ request }: Route.LoaderArgs) {
  const { user, core } = await requireResourcesViewer(request);
  const led = core ? [] : await ledDomainIds(user.sub);
  const rows = await prisma.resourcesPage.findMany({
    where: core
      ? {}
      : {
          OR: [
            { publishedAt: { not: null } },
            { createdById: user.sub },
            ...(led.length ? [{ domainId: { in: led } }] : []),
          ],
        },
    orderBy: { createdAt: "asc" },
    select: { id: true, title: true, description: true, coverUrl: true, publishedAt: true },
  });
  return {
    domains: await hubDomainOptions(user.sub, core),
    cards: rows.map((r) => ({
      id: r.id,
      title: r.title,
      description: r.description,
      coverUrl: r.coverUrl,
      published: r.publishedAt !== null,
    })),
  };
}

export async function action({ request }: Route.ActionArgs) {
  const { user, core } = await requireResourcesViewer(request);
  const form = await request.formData();
  if (form.get("intent") !== "create") throw new Response("Bad request", { status: 400 });

  const domainId = String(form.get("domainId") ?? "");
  if (!domainId) return Response.json({ error: "Pick a domain." }, { status: 400 });
  const option = (await hubDomainOptions(user.sub, core)).find((d) => d.id === domainId);
  if (!option) return Response.json({ error: "You can't create a hub for that domain." }, { status: 403 });
  if (option.taken) return Response.json({ error: HUB_EXISTS }, { status: 409 });
  const title = String(form.get("title") ?? "").replace(/\s+/g, " ").trim().slice(0, 120);
  const cover = String(form.get("cover") ?? "");
  if (cover && !isPatternCover(cover)) throw new Response("Bad request", { status: 400 });
  let page;
  try {
    page = await createResourcesPage({
      actorId: user.sub,
      domainId: domainId === LAB_WIDE_HUB ? null : domainId,
      title,
      description: hubDescription(form.get("description")),
      coverUrl: cover,
      request,
    });
  } catch (e) {
    if ((e as { code?: string }).code === "P2002") return Response.json({ error: HUB_EXISTS }, { status: 409 });
    throw e;
  }
  return redirect(`/resources/${page.id}`);
}

export default function ResourcesIndex() {
  const { cards, domains } = useLoaderData<typeof loader>();
  const fetcher = useFetcher<{ error?: string }>();
  const [studio, setStudio] = useState(false);
  const [staleResult, setStaleResult] = useState<unknown>(null);
  const [query, setQuery] = useSearchParamState("q", { debounceMs: 300 });
  const needle = query.trim().toLowerCase();
  const shown = cards.filter((c) => `${c.title} ${c.description ?? ""}`.toLowerCase().includes(needle));
  const openStudio = () => {
    setStaleResult(fetcher.data);
    setStudio(true);
  };

  const newHub = domains.length > 0 && (
    <Button
      variant="primary"
      onClick={openStudio}
      pending={fetcher.state !== "idle"}
      disabledReason={domains.every((d) => d.taken) ? "Every domain you lead already has a hub" : undefined}
    >
      <Plus className="size-icon-sm" aria-hidden />
      New hub
    </Button>
  );

  return (
    <div className="flex flex-col gap-4">
      <PageTitle hidden>Resources</PageTitle>

      {studio && (
        <HubCoverStudio
          busy={fetcher.state !== "idle"}
          heading="Design the banner"
          submitLabel="Create and edit"
          initialTitle=""
          initialCover={null}
          onClose={() => setStudio(false)}
          domainOptions={hubDomainSelectOptions(domains)}
          serverError={fetcher.data === staleResult ? null : (fetcher.data?.error ?? null)}
          onSubmit={({ title, description, cover, domainId }) =>
            fetcher.submit({ intent: "create", title, description, cover, domainId: domainId ?? "" }, { method: "post" })
          }
        />
      )}

      {cards.length === 0 ? (
        <EmptyState art="card-grid" title="No hubs yet" actions={newHub}>
          Each domain's guides and links show up here once its hub is published.
        </EmptyState>
      ) : (
        <>
          <FilterBar
            columns={[]}
            search={{ value: query, onChange: setQuery, placeholder: "Search resources" }}
            count={filterCountText(shown.length, cards.length, ["hub", "hubs"])}
            end={newHub}
          />
          {shown.length === 0 ? (
            <NoResults title="No hubs match" onClear={() => setQuery("")} />
          ) : (
            <ul className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {shown.map((card) => (
                <li key={card.id}>
                  <HubCard cover={card.coverUrl} title={card.title} description={card.description} href={`/resources/${card.id}`} draft={!card.published} />
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  );
}
