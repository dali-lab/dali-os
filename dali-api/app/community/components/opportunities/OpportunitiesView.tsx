import { PageTitle } from "~/components/PageTitle";
import { FilterBar, choiceFilter, filterCountText } from "~/components/FilterBar";
import { useState } from "react";
import { Link, useSearchParams } from "react-router";
import { Briefcase, Coffee, ExternalLink, Plus, Shapes } from "lucide-react";
import type { OpportunityFeedPost, OpportunityShow } from "~/community/lib/opportunities-feed.server";
import type { loadOpportunitiesPage } from "~/community/lib/opportunities-feed.server";
import { OpportunityPostCard } from "~/community/components/opportunities/OpportunityPostCard";
import { OpportunityComposer, type ComposerKind } from "~/community/components/opportunities/OpportunityComposer";
import { Pill } from "~/components/ui/Pill";
import { REFERRAL_STATUS_LABEL, REFERRAL_STATUS_MEANING } from "~/partners/lib/referral-status";
import { cn } from "~/lib/cn";
import { fetchCursorPage } from "~/hooks/useLoadMore";
import { useRefreshedLoadMore } from "~/hooks/useRefreshedLoadMore";
import { OPPORTUNITY_IDS_MAX } from "~/community/lib/opportunities";
import { LoadMore } from "~/components/ui/Pager";
import { useOsChrome } from "~/components/os-chrome";
import { Avatar } from "~/components/ui/Avatar";
import { Button, buttonClasses } from "~/components/ui/Button";
import { EmptyState, type EmptyStateArt } from "~/components/ui/empty-state/EmptyState";

export type OpportunitiesPageData = Awaited<ReturnType<typeof loadOpportunitiesPage>> & { canPostJob: boolean };

const EMPTY: Record<OpportunityShow, { art: EmptyStateArt; title: string; body: string }> = {
  all: { art: "job-coffee", title: "No opportunities yet", body: "Jobs and coffee chats that alumni and members share show up here." },
  jobs: { art: "job", title: "No jobs yet", body: "Jobs that alumni and members share show up here." },
  chats: { art: "coffee", title: "No coffee chats yet", body: "Alumni and members open to a coffee chat show up here." },
};

const FEED_URL = "/api/opportunities/posts";

function Feed({ data }: { data: OpportunitiesPageData }) {
  const { show, items, nextCursor } = data;
  const query = (params: string) => `${FEED_URL}?${params}${show === "all" ? "" : `&show=${show}`}`;
  const { items: posts, pager } = useRefreshedLoadMore<OpportunityFeedPost>({
    items,
    nextCursor,
    fetchPage: (cursor) => fetchCursorPage<OpportunityFeedPost>(query(`cursor=${encodeURIComponent(cursor)}`)),
    fetchByIds: async (ids) => {
      const chunks: string[][] = [];
      for (let i = 0; i < ids.length; i += OPPORTUNITY_IDS_MAX) chunks.push(ids.slice(i, i + OPPORTUNITY_IDS_MAX));
      const pages = await Promise.all(
        chunks.map((chunk) => fetchCursorPage<OpportunityFeedPost>(query(`ids=${encodeURIComponent(chunk.join(","))}`))),
      );
      return pages.flatMap((page) => page.items);
    },
  });
  const empty = posts.length === 0 && data.pinned.length === 0;
  return (
    <div className="flex min-w-0 flex-col gap-4">
      {data.pinned.length > 0 && (
        <section aria-label="Asks for you" className="flex flex-col gap-4">
          {data.pinned.map((post) => (
            <OpportunityPostCard key={post.id} post={post} />
          ))}
        </section>
      )}
      {empty ? (
        <EmptyState art={EMPTY[show].art} title={EMPTY[show].title} className="py-16">
          {EMPTY[show].body}
        </EmptyState>
      ) : (
        <>
          {posts.map((post) => (
            <OpportunityPostCard key={post.id} post={post} />
          ))}
          <LoadMore {...pager} />
        </>
      )}
    </div>
  );
}

function SideColumn({ data }: { data: OpportunitiesPageData }) {
  const { card, panelPad, heading } = useOsChrome();
  if (data.referrals.length === 0) return null;
  return (
    <aside className="flex flex-col gap-4 lg:w-[340px]">
        <section aria-label="Your referrals" className={cn(card, panelPad, "flex flex-col gap-3")}>
          <h2 className={heading}>Your referrals</h2>
          <ul className="flex flex-col gap-2">
            {data.referrals.map((referral) => (
              <li key={referral.id} className="flex items-center justify-between gap-3 text-sm">
                <span className="min-w-0 truncate text-foreground">{referral.partnerName}</span>
                {referral.status === "Project" && referral.projectId ? (
                  <Link to={`/projects/${referral.projectId}`} className="shrink-0 text-xs text-os-accent-ink hover:underline">
                    {REFERRAL_STATUS_LABEL.Project}
                  </Link>
                ) : (
                  <Pill dot={REFERRAL_STATUS_MEANING[referral.status]}>{REFERRAL_STATUS_LABEL[referral.status]}</Pill>
                )}
              </li>
            ))}
          </ul>
          <Link to="/refer" className="text-sm text-os-accent-ink hover:underline">
            Refer a partner
          </Link>
        </section>
    </aside>
  );
}

export function OpportunitiesView({ data }: { data: OpportunitiesPageData }) {
  const { card, panelPad } = useOsChrome();
  const [, setParams] = useSearchParams();
  const [composing, setComposing] = useState<ComposerKind | null>(null);
  const defaultKind: ComposerKind = data.canPostJob ? "Job" : "ChatAsk";
  return (
    <div className="flex flex-col gap-6">
      <PageTitle hidden>Opportunities</PageTitle>
      <div className="flex flex-col gap-6 lg:flex-row lg:items-start">
        <div className="flex min-w-0 flex-1 flex-col gap-4">
          <div className={cn(card, panelPad, "flex flex-wrap items-center gap-3")}>
            <Avatar size="md" name={data.me.name} photoUrl={data.me.photoUrl} />
            <span className="mr-auto text-sm text-muted-foreground">Hiring, or open to a chat?</span>
            {data.canPostJob && (
              <Button variant="secondary" size="sm" onClick={() => setComposing("Job")}>
                Job
              </Button>
            )}
            <Button variant="secondary" size="sm" onClick={() => setComposing("ChatAsk")}>
              Coffee chat
            </Button>
            <Link to="/refer" className={buttonClasses("secondary", "sm")}>
              Refer a partner
              <ExternalLink className="size-icon-sm" aria-hidden />
            </Link>
          </div>
          <FilterBar
            columns={[
              choiceFilter({
                key: "show",
                label: "Kind",
                icon: Shapes,
                value: data.show === "all" ? null : data.show,
                options: [
                  { value: "jobs", label: "Jobs", icon: <Briefcase className="size-icon shrink-0 text-muted-foreground" aria-hidden />, count: data.counts.jobs },
                  { value: "chats", label: "Coffee chats", icon: <Coffee className="size-icon shrink-0 text-muted-foreground" aria-hidden />, count: data.counts.chats },
                ],
                onChange: (next) => setParams(next ? { show: next } : {}, { replace: true }),
              }),
            ]}
            count={filterCountText(data.counts[data.show], data.counts.all, ["post", "posts"])}
            end={
              <Button onClick={() => setComposing(defaultKind)}>
                <Plus className="size-icon" aria-hidden />
                Share
              </Button>
            }
          />
          <Feed key={data.show} data={data} />
        </div>
        <SideColumn data={data} />
      </div>
      {composing && (
        <OpportunityComposer open onClose={() => setComposing(null)} initialKind={composing} canPostJob={data.canPostJob} />
      )}
    </div>
  );
}
