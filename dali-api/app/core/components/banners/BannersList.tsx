import { NoResults } from "~/components/ui/empty-state/NoResults";
import { PageRowControls } from "~/components/os-page";
import { useMemo, useState } from "react";
import { useSearchParamChoice, useSearchParamState } from "~/hooks/useSearchParamState";
import { Link, useNavigate } from "react-router";
import { Eye, ListChecks, Info, Plus } from "lucide-react";
import { FilterBar, choiceFilter, filterCountText } from "~/components/FilterBar";
import { EmptyState } from "~/components/ui/empty-state/EmptyState";
import { InfoTip } from "~/components/ui/floating";
import { IconButton } from "~/components/ui/IconButton";
import { useOsChrome } from "~/components/os-chrome";
import { BannerOverlay } from "~/components/banners/BannerContent";
import { Pill } from "~/components/ui/Pill";
import { cn } from "~/lib/cn";
import {
  BANNER_ROLE_LABELS,
  FREQUENCY_LABEL,
  STATUS_DOT,
  STATUS_LABEL,
  bannerStatus,
  pageLabel,
  type BannerStatus,
} from "~/core/lib/banners";
import type { BannerDTO, BannerStats } from "~/core/lib/banners.server";

type Row = BannerDTO & { stats: BannerStats; untilFormName: string | null };
const STATUSES = ["live", "scheduled", "draft", "ended"] as const satisfies readonly BannerStatus[];

/** Live and scheduled banners first, then drafts, then ended ones, each newest first. */
export function sortBanners<T extends { status: BannerStatus; startsAt: string }>(rows: readonly T[]): T[] {
  return [...rows].sort((a, b) => STATUSES.indexOf(a.status) - STATUSES.indexOf(b.status) || b.startsAt.localeCompare(a.startsAt));
}

const KIND_TEXT: Record<BannerDTO["kind"], string> = { Image: "Image", Poster: "Poster", Video: "Video", Text: "Text" };
const DAY: Intl.DateTimeFormatOptions = { month: "short", day: "numeric" };

export function audienceLabel(b: Pick<BannerDTO, "everyone" | "roles" | "groupIds">, groupName: (id: string) => string) {
  if (b.everyone) return "Everyone";
  const labels = [...b.roles.map((r) => BANNER_ROLE_LABELS[r]), ...b.groupIds.map(groupName)];
  if (labels.length === 0) return "No one yet";
  return labels.length > 2 ? `${labels.slice(0, 2).join(", ")} +${labels.length - 2}` : labels.join(", ");
}

export function BannersList({
  data,
}: {
  data: { banners: Row[]; groups: { id: string; name: string }[]; now: string };
}) {
  const os = useOsChrome();
  const navigate = useNavigate();
  const [status, setStatus] = useSearchParamChoice<BannerStatus | "">("status", STATUSES, "");
  const [query, setQuery] = useSearchParamState("q", { debounceMs: 300 });
  const [preview, setPreview] = useState<Row | null>(null);
  const now = useMemo(() => new Date(data.now), [data.now]);
  const groupName = (id: string) => data.groups.find((g) => g.id === id)?.name ?? "A group";

  const withStatus = useMemo(() => sortBanners(data.banners.map((b) => ({ ...b, status: bannerStatus(b, now) }))), [data.banners, now]);
  const q = query.trim().toLowerCase();
  const visible = withStatus.filter(
    (b) => (!status || b.status === status) && (!q || b.name.toLowerCase().includes(q) || (b.headline ?? "").toLowerCase().includes(q)),
  );

  return (
    <div className="flex flex-col gap-5">
      <PageRowControls
        controls={[
          { kind: "custom", key: "about", label: "About", icon: Info, render: () => <InfoTip content="Banners take over the screen when people open DALI OS or visit a page. They can close one, or hide it for the rest of the day." /> },
          { key: "new", label: "New banner", icon: Plus, primary: true, onClick: () => navigate("/core/communications/banners/new") },
        ]}
      />
      <FilterBar
        search={{ value: query, onChange: setQuery, placeholder: "Search banners" }}
        columns={[
          choiceFilter({
            key: "status",
            label: "Status",
            icon: ListChecks,
            value: status || null,
            options: STATUSES.map((value) => ({
              value,
              label: STATUS_LABEL[value],
              count: withStatus.filter((b) => b.status === value).length,
            })),
            onChange: (next) => setStatus(next ?? ""),
          }),
        ]}
        count={filterCountText(visible.length, withStatus.length, ["banner", "banners"])}
      />

      {withStatus.length === 0 ? (
        <EmptyState art="easel" title="No banners yet">
          Banners you make show up here.
        </EmptyState>
      ) : visible.length === 0 ? (
        <NoResults title="No banners match" onClear={() => {
              setQuery("");
              setStatus("");
            }}>
          Nothing fits the search and filter.
        </NoResults>
      ) : (
      <ul className={cn(os.panel, "overflow-hidden")}>
        {visible.map((b, i) => (
          <li
            key={b.id}
            className={cn("flex items-center gap-2 pr-4 transition-colors hover:bg-os-card-hover", i > 0 && "border-t border-border")}
          >
            <Link to={`/core/communications/banners/${b.id}`} className="flex min-w-0 flex-1 items-center gap-5 py-4 pl-6">
              <Thumb banner={b} />
              <span className="min-w-0 flex-1">
                <span className="flex flex-wrap items-center gap-2">
                  <span className="truncate font-semibold text-foreground">{b.name}</span>
                  <Pill dot={STATUS_DOT[b.status]}>{STATUS_LABEL[b.status]}</Pill>
                </span>
                <span className="mt-0.5 block truncate text-sm text-muted-foreground">
                  {KIND_TEXT[b.kind]} · {audienceLabel(b, groupName)} ·{" "}
                  {new Date(b.startsAt).toLocaleDateString("en-US", DAY)} to {new Date(b.endsAt).toLocaleDateString("en-US", DAY)}
                </span>
                <span className="mt-0.5 block truncate text-xs text-os-muted">
                  {b.trigger === "AppOpen" ? "On opening DALI OS" : `On visiting ${pageLabel(b.triggerPath)}`} ·{" "}
                  {FREQUENCY_LABEL[b.frequency]}
                  {b.untilFormName ? ` · until they fill ${b.untilFormName}` : ""} · by {b.author}
                </span>
              </span>
              <span className="hidden w-48 shrink-0 grid-cols-3 gap-3 text-right lg:grid">
                <Stat label="Views" value={b.stats.views} />
                <Stat label="Clicks" value={b.stats.clicks} />
                <Stat label="Hid today" value={b.stats.snoozes} />
              </span>
            </Link>
            <IconButton label={`Preview ${b.name}`} icon={Eye} onClick={() => setPreview(b)} />
          </li>
        ))}
      </ul>
      )}

      {preview && <BannerOverlay banner={preview} preview onClose={() => setPreview(null)} />}
    </div>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <span>
      <span className="block text-sm tabular-nums text-foreground">{value.toLocaleString()}</span>
      <span className="block whitespace-nowrap text-xs text-os-muted">{label}</span>
    </span>
  );
}

function Thumb({ banner }: { banner: BannerDTO }) {
  if (banner.kind === "Text" || !banner.mediaUrl) {
    const tone =
      banner.tone === "Accent" ? "bg-os-accent text-os-on-accent" : banner.tone === "Amber" ? "bg-os-amber text-background" : "bg-os-well text-foreground";
    return (
      <span className={cn("flex h-[72px] w-28 shrink-0 items-center overflow-hidden rounded-lg p-2.5 text-xs font-semibold leading-tight", tone)}>
        <span className="line-clamp-3">{banner.headline || "Text banner"}</span>
      </span>
    );
  }
  return <img src={banner.mediaUrl} alt="" className="h-[72px] w-28 shrink-0 rounded-lg object-cover" />;
}
