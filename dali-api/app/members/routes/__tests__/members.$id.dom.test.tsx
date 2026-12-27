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
  member: m, roleLabels: [], history: [], isStaff: false, hasAlumniView: false, rolesView: null, termCode: null, editableAssignments: [],
  pendingReviews: 0, isSelf: true, resume: null, requests: { coffeeChat: { state: "open" }, resumeReview: { state: "open" }, history: [] },
  openTo: {}, canEdit: true, canEditWork: true, levelUpRequest: null, canManageEligibility: false, allDomains: [], photoUrlResolved: null,
  collabToken: null, hasPixelBoard: false, pixelCharacter: null, currentUserId: "u1", presenceUserName: "", presencePhotoUrl: null,
  presenceSubtitle: null, allowedLevels: [], warningCase: null, mentorship: null, achievements: [], compliance: null, wallet: null,
  canRevokeWalletPass: false, groups: [], canSeeGroups: false, education: null, ...over,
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
const edit = (c: HTMLElement) => click(c.querySelector('[aria-label="Edit your profile"]')!);

describe("editing the profile card", () => {
  it("closes when another member's profile opens, so nothing carries over", async () => {
    const { container, router } = await mount([
      profile(member("ada", { hometown: "London" })),
      profile(member("grace", { hometown: "New York" })),
    ]);
    edit(container);
    typeInto(field(container, "hometown")!, "Paris");
    await act(async () => void (await router.navigate("/members/grace")));
    expect(field(container, "hometown")).toBeNull();
    expect(container.textContent).toContain("grace Tester");
    edit(container);
    expect(field(container, "hometown")!.value).toBe("New York");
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

it("offers one personal email, which is all a profile holds, and emptying it clears the primary pick", async () => {
  const { container } = await mount([profile(member("ada", { personalEmail: "ada@example.org", preferredEmail: "ada@example.org" }))]);
  edit(container);
  expect(container.querySelectorAll("input[name=personalEmail]")).toHaveLength(1);
  const primary = container.querySelector<HTMLInputElement>("input[name=preferredEmail]")!;
  expect(primary.value).toBe("ada@example.org");
  typeInto(field(container, "personalEmail")!, "");
  expect(primary.value).toBe("");
});

it("dates the resume by the reader's own day", async () => {
  const resume = { fileName: "ada.pdf", uploadedAt: "2026-12-26T02:00:00.000Z", sizeBytes: 1 };
  const { container } = await mount([profile(member("ada"), { resume })], { timeZone: "America/New_York" });
  expect(container.textContent).toContain("Uploaded Dec 25");
});
