// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("react-router", () => ({
  useSearchParams: () => [new URLSearchParams(), vi.fn()],
  Link: ({ to, children, className }: { to: string; children?: React.ReactNode; className?: string }) => (
    <a href={to} className={className}>
      {children}
    </a>
  ),
}));
vi.mock("~/components/FeatureFlags", () => ({ useFeatureFlag: () => true }));
vi.mock("~/components/ui/Avatar", () => ({ Avatar: () => null }));
vi.mock("~/components/ui/Pager", () => ({ LoadMore: () => null }));
vi.mock("~/components/os-chrome", () => ({
  useOsChrome: () => ({ card: "", panelPad: "", heading: "", pageTitle: "" }),
}));
vi.mock("~/hooks/useLoadMore", () => ({ fetchCursorPage: vi.fn() }));
vi.mock("~/hooks/useRefreshedLoadMore", () => ({
  useRefreshedLoadMore: ({ items }: { items: unknown[] }) => ({ items, pager: {} }),
}));
vi.mock("~/community/lib/opportunities", () => ({ OPPORTUNITY_IDS_MAX: 50 }));
vi.mock("~/partners/lib/referral-status", () => ({ REFERRAL_STATUS_LABEL: {}, REFERRAL_STATUS_MEANING: {} }));
vi.mock("~/community/components/opportunities/OpportunityPostCard", () => ({
  OpportunityPostCard: ({ post }: { post: { id: string } }) => <article data-post={post.id} />,
}));
vi.mock("~/community/components/opportunities/OpportunityComposer", () => ({ OpportunityComposer: () => null }));

import { OpportunitiesView, type OpportunitiesPageData } from "../OpportunitiesView";

function page(overrides: Partial<OpportunitiesPageData> = {}): OpportunitiesPageData {
  return {
    items: [],
    nextCursor: null,
    pinned: [],
    show: "all",
    counts: { all: 0, jobs: 0, chats: 0 },
    referrals: [],
    me: { name: "Ada Lovelace", photoUrl: null },
    canPostJob: true,
    ...overrides,
  } as unknown as OpportunitiesPageData;
}

const render = (data: OpportunitiesPageData) => renderToStaticMarkup(<OpportunitiesView data={data} />);

describe("OpportunitiesView empty state", () => {
  it.each([
    ["all", "job-coffee", "No opportunities yet", "Jobs and coffee chats that alumni and members share show up here."],
    ["jobs", "job", "No jobs yet", "Jobs that alumni and members share show up here."],
    ["chats", "coffee", "No coffee chats yet", "Alumni and members open to a coffee chat show up here."],
  ] as const)("shows the %s filter its own art and copy", (show, art, title, body) => {
    const html = render(page({ show }));
    expect(html).toContain(`data-empty-state-art="${art}"`);
    expect(html).toContain(title);
    expect(html).toContain(body);
  });

  it("shows posts instead of the empty state when the feed has any", () => {
    const html = render(page({ items: [{ id: "p1" }] } as unknown as Partial<OpportunitiesPageData>));
    expect(html).toContain('data-post="p1"');
    expect(html).not.toContain("data-empty-state-art");
  });

  it("shows pinned asks instead of the empty state", () => {
    const html = render(page({ pinned: [{ id: "pin" }] } as unknown as Partial<OpportunitiesPageData>));
    expect(html).toContain('data-post="pin"');
    expect(html).not.toContain("data-empty-state-art");
  });
});

describe("OpportunitiesView layout", () => {
  it("puts the composer and the kind filter in the feed column", () => {
    const doc = new DOMParser().parseFromString(render(page()), "text/html");
    const composerPrompt = [...doc.querySelectorAll("span")].find((el) => el.textContent === "Hiring, or open to a chat?");
    const empty = doc.querySelector("[data-empty-state-art]");
    const feedColumn = empty?.closest(".flex-1");
    expect(feedColumn).toBeTruthy();
    expect(feedColumn?.contains(composerPrompt ?? null)).toBe(true);
    expect(feedColumn?.querySelector("[data-slot=filter-bar]")).toBeTruthy();
  });
});
