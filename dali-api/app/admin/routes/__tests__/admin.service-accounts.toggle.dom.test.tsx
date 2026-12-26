// @vitest-environment jsdom
import { act } from "react";
import { createRoutesStub } from "react-router";
import { beforeEach, expect, it, vi } from "vitest";
import { DialogProvider } from "~/components/ui/dialog";
import { getButton, renderDom } from "~/test-utils/render";

vi.mock("~/lib/db.server", () => ({ prisma: {} }));
vi.mock("~/lib/auth", () => ({ requireAuth: vi.fn() }));
vi.mock("~/lib/roles", () => ({ isAdmin: vi.fn() }));
vi.mock("~/lib/login-next", () => ({ redirectToLogin: vi.fn() }));
vi.mock("~/lib/service-accounts.server", () => ({ updateServiceAccount: vi.fn(), SERVICE_ACCOUNT_POLICIES: [] }));
vi.mock("~/lib/service-account-panel.server", () => ({ loadServiceAccountRows: vi.fn(), loadServiceAccountFormOptions: vi.fn() }));
vi.mock("~/lib/developer-panel.server", () => ({ loadDeveloperPanel: vi.fn() }));
vi.mock("~/lib/developer-intents.server", () => ({ runDeveloperIntent: vi.fn(), errorResponse: vi.fn() }));
vi.mock("~/components/developer/DeveloperPanels", () => ({ DeveloperPanels: () => null }));
vi.mock("~/admin/components/ServiceAccountDialog", () => ({ ServiceAccountDialog: () => null }));

import AdminServiceAccount from "../admin.service-accounts.$id";

const posts: unknown[] = [];
let refuse: string | null = null;
const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 20))));
const click = async (scope: ParentNode, label: string) => {
  await act(async () => getButton(scope, label).click());
  await settle();
};
async function mount(disabled: boolean) {
  const account = { id: "sa1", name: "Lab kiosk", policy: "member_read", projectName: null, description: "", responsibleName: "Ada", disabled };
  const Stub = createRoutesStub([
    {
      path: "/admin/accounts/service-accounts/:id",
      Component: () => <DialogProvider><AdminServiceAccount /></DialogProvider>,
      loader: () => ({ account, panel: {}, options: {}, canReceiveEvents: false }),
      action: async ({ request }) => {
        posts.push(Object.fromEntries(await request.formData()));
        return refuse ? Response.json({ error: refuse }, { status: 400 }) : null;
      },
    },
  ]);
  const { container } = renderDom(<Stub initialEntries={["/admin/accounts/service-accounts/sa1"]} />);
  await settle();
  return container;
}

beforeEach(() => {
  posts.length = 0;
  refuse = null;
});

it("asks before turning an account off", async () => {
  const page = await mount(false);
  const dialog = () => document.querySelector("[role=dialog]")!;
  await click(page, "Turn off");
  expect(dialog().textContent).toContain("Turn off Lab kiosk?");
  await click(dialog(), "Cancel");
  expect(posts).toEqual([]);
  await click(page, "Turn off");
  await click(dialog(), "Turn off");
  expect(posts).toEqual([{ intent: "disable" }]);
});

it("turns an account back on without asking", async () => {
  await click(await mount(true), "Turn on");
  expect(posts).toEqual([{ intent: "enable" }]);
});

it("says why an account could not be turned back on", async () => {
  refuse = "The responsible person must be a current member.";
  const page = await mount(true);
  expect(page.querySelector("[role=alert]")).toBeNull();
  await click(page, "Turn on");
  expect(page.querySelector("[role=alert]")!.textContent).toBe(
    "Lab kiosk is still turned off. The responsible person must be a current member. You can change its details in Edit.",
  );
});
