// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { RouterProvider, createMemoryRouter } from "react-router";
import { renderDom, click } from "~/test-utils/render";

vi.mock("~/lib/db.server", () => ({ prisma: {} }));
vi.mock("~/lib/roles", () => ({ isCore: vi.fn() }));
vi.mock("~/partners/lib/referrals.server", () => ({}));
vi.mock("~/partners/lib/referral-status.server", () => ({}));
vi.mock("../../lib/org-detail.server", () => ({ loadPartnerOrgDetail: vi.fn() }));
vi.mock("../../lib/org-actions.server", () => ({ runPartnerOrgAction: vi.fn() }));
vi.mock("../../components/PartnerActivityFeed", () => ({ PartnerActivityFeed: () => null }));
vi.mock("../../components/org/SettingsTab", () => ({ SettingsTab: () => <p>Organization settings</p> }));

import { OverflowMenu } from "~/components/shell/OverflowMenu";
import { PageBarSlotProvider } from "~/components/shell/page-bar-slot";
import { DialogProvider } from "~/components/ui/dialog";
import { ToastProvider } from "~/components/ui/toast";
import Organization from "../core.partners.orgs.$orgId";
import Referral from "../core.partners.referrals.$id";

const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });
const byText = (selector: string, text: string) =>
  [...document.querySelectorAll<HTMLElement>(selector)].find((e) => e.textContent?.trim() === text);
let view: ReturnType<typeof renderDom>;
let router: ReturnType<typeof createMemoryRouter>;

async function mount(
  Page: () => React.ReactElement | null,
  data: () => object,
  { path = "/", respond = () => ({ ok: true }) }: { path?: string; respond?: () => unknown } = {},
) {
  const posts: Record<string, string>[] = [];
  router = createMemoryRouter([
    { path: "/elsewhere", Component: () => <p>Another page</p> },
    {
      path,
      Component: Page,
      loader: data,
      action: async ({ request }) => {
        posts.push(Object.fromEntries(await request.formData()) as Record<string, string>);
        return respond();
      },
    },
  ], { initialEntries: [path] });
  view = renderDom(
    <ToastProvider>
      <DialogProvider>
        <PageBarSlotProvider>
          <OverflowMenu />
          <RouterProvider router={router} />
        </PageBarSlotProvider>
      </DialogProvider>
    </ToastProvider>,
  );
  await settle();
  return posts;
}

async function openMenu() {
  click(document.querySelector('button[aria-label="More actions"]')!);
  await settle();
  return [...document.querySelectorAll('[role="menuitem"]')].map((e) => e.textContent?.trim());
}

afterEach(() => view.unmount());

describe("an organization's page menu", () => {
  const data = (canDeleteOrg: boolean) => () => ({
    org: { id: "o1", name: "Tuck", type: null, tags: [], applications: [], memberships: [], invoices: [] },
    status: "Prospect",
    pendingInvites: [],
    linkableProjects: [],
    otherOrgs: [],
    allContacts: [],
    activities: [],
    activitiesNextCursor: null,
    actorNames: {},
    chartStrings: [],
    canDeleteOrg,
    canEdit: true,
  });

  it("opens the Settings tab", async () => {
    await mount(Organization as never, data(false));
    expect(await openMenu()).toEqual(["Settings"]);
    click(byText('[role="menuitem"]', "Settings")!);
    await settle();
    expect(document.body.textContent).toContain("Organization settings");
  });

  it("deletes an empty organization only after asking", async () => {
    const posts = await mount(Organization as never, data(true));
    expect(await openMenu()).toEqual(["Settings", "Delete organization"]);
    click(byText('[role="menuitem"]', "Delete organization")!);
    await settle();
    expect(document.body.textContent).toContain("Delete Tuck?");
    expect(posts).toEqual([]);
    click(byText("button", "Delete")!);
    await settle();
    expect(posts).toEqual([{ intent: "org-delete" }]);
  });
});

describe("a referral", () => {
  const data = (reachedOutAt: string | null) => () => ({
    referral: {
      id: "r1",
      partnerName: "Ada",
      tier: "Warm",
      status: "New",
      createdAt: "2026-11-01T00:00:00Z",
      reachedOutAt,
      reachedOutBy: reachedOutAt ? { id: "alex", firstName: "Alex", lastName: "Kim" } : null,
      coreNotes: null,
      partnerApplicationId: null,
      referredBy: { firstName: "Grace", lastName: "Hopper", daliEmail: null },
    },
    applications: [],
  });
  const path = "/core/partners/referrals/r1";
  const takeBack = async () => {
    await openMenu();
    click(byText('[role="menuitem"]', "Mark as not reached out")!);
    await settle();
  };

  it("has its next step by the name until it is done", async () => {
    const posts = await mount(Referral as never, data(null), { path });
    expect(document.querySelector('button[aria-label="More actions"]')).toBeNull();
    click(byText("header button", "Mark as reached out")!);
    await settle();
    expect(posts).toEqual([{ intent: "toggle-reached-out", reached: "1" }]);
  });

  it("takes it back from the menu, and Undo sends the original date and person", async () => {
    const posts = await mount(Referral as never, data("2026-11-02T00:00:00Z"), { path });
    expect(byText("button", "Mark as reached out")).toBeUndefined();
    await takeBack();
    expect(document.body.textContent).toContain("Marked as not reached out");
    click(byText("button", "Undo")!);
    await settle();
    expect(posts).toEqual([
      { intent: "toggle-reached-out", reached: "0" },
      { intent: "restore-reached-out", reachedOutAt: "2026-11-02T00:00:00Z", reachedOutByUserId: "alex" },
    ]);
  });

  it("undoes on the referral after leaving its page", async () => {
    const posts = await mount(Referral as never, data("2026-11-02T00:00:00Z"), { path });
    await takeBack();
    await act(() => router.navigate("/elsewhere"));
    click(byText("button", "Undo")!);
    await settle();
    expect(posts.at(-1)).toMatchObject({ intent: "restore-reached-out" });
    expect(router.state.errors).toBeNull();
    expect(document.body.textContent).toContain("Another page");
  });

  it("says why when taking it back is refused", async () => {
    await mount(Referral as never, data("2026-11-02T00:00:00Z"), {
      path,
      respond: () => Response.json({ error: "Forbidden" }, { status: 403 }),
    });
    await takeBack();
    expect(document.querySelector('[role="alert"]')?.textContent).toContain("Forbidden");
    expect(document.body.textContent).not.toContain("Marked as not reached out");
    expect(byText("button", "Undo")).toBeUndefined();
  });

  it("says why when marking it is refused", async () => {
    await mount(Referral as never, data(null), {
      path,
      respond: () => Response.json({ error: "Forbidden" }, { status: 403 }),
    });
    click(byText("header button", "Mark as reached out")!);
    await settle();
    expect(document.querySelector('[role="alert"]')?.textContent).toContain("Forbidden");
  });

  it("says why when linking an application is refused", async () => {
    vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
    await mount(Referral as never, () => ({ ...data(null)(), applications: [{ id: "a1", title: "Kiosk", orgName: null }] }), {
      path,
      respond: () => Response.json({ error: "Another referral already has it." }, { status: 400 }),
    });
    click(document.querySelector('[aria-label="Partner application"]')!);
    await settle();
    click([...document.querySelectorAll('[role="option"]')].find((o) => o.textContent?.includes("Kiosk"))!);
    await settle();
    expect(document.querySelector('[role="alert"]')?.textContent).toContain("Another referral already has it.");
    vi.unstubAllGlobals();
  });
});
