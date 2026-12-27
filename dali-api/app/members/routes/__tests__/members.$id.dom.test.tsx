// @vitest-environment jsdom
import { act } from "react";
import { RouterProvider, createMemoryRouter, redirect } from "react-router";
import { describe, expect, it, vi } from "vitest";
import { DialogProvider } from "~/components/ui/dialog";
import { ToastProvider } from "~/components/ui/toast";
import { click, getButton, renderDom, typeInto } from "~/test-utils/render";

vi.mock("~/members/lib/profile-page.server", () => ({ loadProfilePage: vi.fn(), runProfileAction: vi.fn() }));
vi.mock("~/lib/auth", () => ({ requireAuth: vi.fn() }));
vi.mock("~/lib/user-pages.server", () => ({ recordRouteVisit: vi.fn() }));
vi.mock("~/components/collab/PresenceProvider", () => ({ PresenceProvider: ({ children }: { children: React.ReactNode }) => children }));
vi.mock("~/components/collab/PresenceBar", () => ({ PresenceBar: () => null }));
vi.mock("~/members/components/PixelCharacter", () => ({ PixelCharacter: () => null }));
vi.mock("~/components/ProfilePhotoAvatar", () => ({ ProfilePhotoAvatar: () => null }));

import MemberDetail from "../members.$id";

const member = (id: string, over: Record<string, unknown> = {}) => ({
  id, firstName: id, lastName: "Tester", daliEmail: `${id}@example.edu`, dartmouthEmail: null, personalEmail: null, preferredEmail: null,
  pronouns: null, classYear: null, gradProgram: null, majors: [], minors: [], hometown: null, currentLocation: null,
  workExperiences: [], linkedinUrl: null, githubUsername: null, personalSite: null, timeZone: null, netId: null, handle: null,
  phoneNumber: null, birthday: null, createdAt: "2020-01-01T00:00:00.000Z", onboardedAt: null, dietaryRestrictions: null,
  funFact: null, outsideOfWork: null, labGreeting: null, askMeAbout: [], domainEligibilities: [], ...over,
});
const profile = (m: ReturnType<typeof member>, over: Record<string, unknown> = {}) => ({
  member: m, roleLabels: [], isStaff: false, hasAlumniView: false, termCode: "26F", history: [], editableAssignments: [], levelUpRequest: null, rolesView: null, pendingReviews: 0,
  isSelf: true, resume: null, requests: { coffeeChat: { state: "open" }, resumeReview: { state: "open" }, history: [] }, openTo: {}, canEdit: true, canManageEligibility: false, allDomains: [], photoUrlResolved: null,
  collabToken: null, hasPixelBoard: false, pixelCharacter: null, currentUserId: "u1", presenceUserName: "", presencePhotoUrl: null,
  presenceSubtitle: null, allowedLevels: [], mentorship: null, achievements: [], compliance: null, canRevokeWalletPass: false,
  groups: [], canSeeGroups: false, ...over,
});

const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 20))));
const field = (c: HTMLElement, name: string) => c.querySelector<HTMLInputElement>(`input[name=${name}]:not([type=hidden])`);

async function mount(profiles: Record<string, unknown>[], { action, timeZone }: { action?: (args: { request: Request }) => unknown; timeZone?: string } = {}) {
  const byId = new Map(profiles.map((p) => [(p.member as { id: string }).id, p]));
  const router = createMemoryRouter(
    [
      {
        id: "routes/layout",
        loader: () => ({ userTimeZone: timeZone }),
        children: [
          {
            path: "/members/:id",
            loader: ({ params }) => byId.get(params.id!),
            action: action as never,
            Component: () => <ToastProvider><DialogProvider><MemberDetail /></DialogProvider></ToastProvider>,
          },
        ],
      },
    ],
    { initialEntries: ["/members/ada"] },
  );
  const { container } = renderDom(<RouterProvider router={router} />);
  await settle();
  return { container, router };
}
const edit = (c: HTMLElement) => click(getButton(c, "Edit"));

describe("editing a profile card", () => {
  it("closes when another member's profile opens, so nothing carries over", async () => {
    const { container, router } = await mount([
      profile(member("ada", { hometown: "London" })),
      profile(member("grace", { hometown: "New York" })),
    ]);
    edit(container);
    typeInto(field(container, "hometown")!, "Paris");
    await act(async () => void (await router.navigate("/members/grace")));
    expect(field(container, "hometown")).toBeNull();
    click(getButton(container, "Show more"));
    expect(container.textContent).toContain("New York");
  });

  it("keeps what was typed and says why when the save is refused", async () => {
    const { container } = await mount([profile(member("ada", { hometown: "London" }))], { action: () => ({ error: "That handle is taken." }) });
    edit(container);
    typeInto(field(container, "hometown")!, "Paris");
    typeInto(field(container, "handle")!, "grace");
    click(getButton(container, "Save"));
    await settle();
    expect(field(container, "hometown")!.value).toBe("Paris");
    expect(field(container, "handle")!.value).toBe("grace");
    expect(container.querySelector("[data-notice=danger]")!.textContent).toContain("That handle is taken.");
    click(getButton(container, "Cancel"));
    edit(container);
    expect(container.querySelector("[data-notice=danger]")).toBeNull();
    expect(field(container, "hometown")!.value).toBe("London");
  });

  it("closes once the save goes through", async () => {
    const sent: string[] = [];
    const { container } = await mount([profile(member("ada"))], {
      action: async ({ request }) => {
        sent.push(String((await request.formData()).get("hometown")));
        return redirect("/members/ada");
      },
    });
    edit(container);
    typeInto(field(container, "hometown")!, "Paris");
    click(getButton(container, "Save"));
    await settle();
    expect(sent).toEqual(["Paris"]);
    expect(field(container, "hometown")).toBeNull();
  });
});

it("dates the resume by the reader's own day", async () => {
  const resume = { fileName: "ada.pdf", uploadedAt: "2026-12-26T02:00:00.000Z", sizeBytes: 1 };
  const { container } = await mount([profile(member("ada"), { resume })], { timeZone: "America/New_York" });
  expect(container.textContent).toContain("Uploaded Dec 25");
});

describe("the Activity tab", () => {
  Element.prototype.scrollIntoView = vi.fn();
  const assignment = { id: "pa1", level: "P1", eligibilityLevel: "P2", activeMenteeCount: 0, domain: { id: "d1", name: "Engineering" }, project: { id: "p1", name: "Atlas", iconEmoji: null } };
  const history = [
    { termCode: "26F", events: [{ key: "project-pa1", date: "2026-09-14T00:00:00Z", isDay: true, verb: "Joined", title: "Atlas", meta: "Project · Engineering", level: "P1", strong: true, assignmentId: "pa1", href: "/projects/p1" }] },
  ];

  it("opens from a project's link to a member's assignments, with a level editor for each one Core can change", async () => {
    const { container, router } = await mount([profile(member("ada"), { isSelf: false, canManageEligibility: true, history, editableAssignments: [assignment] })]);
    await act(async () => void (await router.navigate("/members/ada#project-assignments")));
    await settle();
    expect(router.state.location.search).toBe("?tab=activity");
    expect(container.querySelector("#project-assignments")!.className).toContain("ring-2");
    expect(container.querySelector('[aria-label="Assignment level in Engineering"]')).not.toBeNull();
    expect(container.querySelector('a[href="/projects/p1"]')!.textContent).toBe("Atlas");
  });

  it("shows waiting reviews, and no level editor on an assignment that can't be changed", async () => {
    const { container, router } = await mount([profile(member("ada"), { history, pendingReviews: 2 })]);
    await act(async () => void (await router.navigate("/members/ada?tab=activity")));
    expect(container.querySelector('a[href="/hiring?view=reviews"]')!.textContent).toBe("2 reviews in progress");
    expect(container.querySelector('[aria-label="Assignment level in Engineering"]')).toBeNull();
    expect(container.textContent).not.toContain("standing");
  });
});

it("shows groups and the pass control only to people who may see them", async () => {
  const groups = [{ id: "g1", name: "Hiring team", kind: "custom" }];
  const shown = await mount([profile(member("ada"), { isSelf: false, groups, canSeeGroups: true, canRevokeWalletPass: true })]);
  expect(shown.container.querySelector('a[href="/members/groups"]')!.textContent).toBe("Hiring team");
  expect(shown.container.textContent).toContain("Check-in pass");
  const hidden = await mount([profile(member("ada"), { groups, canRevokeWalletPass: true })]);
  expect(hidden.container.textContent).not.toContain("Hiring team");
  expect(hidden.container.textContent).not.toContain("Check-in pass");
});

it("keeps an alum's details on their profile, and off a current member's", async () => {
  const { container } = await mount([profile(member("ada"), { hasAlumniView: true })]);
  expect(container.textContent).toContain("Alumni details");
  const current = await mount([profile(member("ada"))]);
  expect(current.container.textContent).not.toContain("Alumni details");
});

it("goes back to Profile when the Mentorship tab isn't there for this viewer", async () => {
  const { container, router } = await mount([profile(member("ada"))]);
  await act(async () => void (await router.navigate("/members/ada?tab=mentorship")));
  expect(container.textContent).toContain("Work experience");
  expect([...container.querySelectorAll("a")].some((a) => a.textContent === "Mentorship")).toBe(false);
});
