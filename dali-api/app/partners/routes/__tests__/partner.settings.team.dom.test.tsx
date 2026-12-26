// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { RouterProvider, createMemoryRouter } from "react-router";
import { renderDom, click } from "~/test-utils/render";

vi.mock("~/lib/db.server", () => ({ prisma: {} }));
vi.mock("~/lib/events/emit.server", () => ({ withEvents: vi.fn() }));
vi.mock("~/partners/lib/partner-contact-records.server", () => ({}));
vi.mock("~/partners/lib/partner-org-records.server", () => ({}));
vi.mock("~/partners/lib/partner-auth.server", () => ({}));
vi.mock("~/partners/lib/invites.server", () => ({}));
vi.mock("~/lib/photo", () => ({}));
vi.mock("~/lib/notification-settings.server", () => ({}));
vi.mock("~/components/PhotoUploadField", () => ({ PhotoUploadField: () => null }));
vi.mock("~/components/settings/AppearanceSettingsBlock", () => ({ AppearanceSettingsBlock: () => null }));
vi.mock("~/components/settings/PasskeysSettingsBlock", () => ({ PasskeysSettingsBlock: () => null }));
vi.mock("~/components/settings/TimeZoneField", () => ({ TimeZoneField: () => null }));

import { DialogProvider } from "~/components/ui/dialog";
import { ToastProvider } from "~/components/ui/toast";
import PartnerSettings from "../partner.settings";

const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });
let view: ReturnType<typeof renderDom>;

async function mount(primaryContactId: string | null) {
  const org = {
    id: "o1",
    name: "Tuck",
    website: null,
    logoUrl: null,
    logoPreviewUrl: null,
    primaryContactId,
    showcaseConsent: false,
    myMembershipId: "me",
    myRole: null,
    members: [
      { id: "me", role: null, contact: { name: "Pat", email: "pat@example.com" } },
      { id: "m2", role: null, contact: { name: "Sam", email: "sam@example.com" } },
    ],
    pendingInvites: [{ id: "i1", email: "new@example.com", expires: "Jan 1" }],
  };
  const router = createMemoryRouter([
    {
      path: "/",
      Component: PartnerSettings,
      loader: () => ({
        me: { userId: "u1", firstName: "Pat", lastName: "Tuck", pronouns: null, timeZone: null, photoUrl: null },
        photoPreviewUrl: null,
        orgs: [org],
        replies: { inApp: true, email: true },
      }),
    },
  ]);
  view = renderDom(
    <ToastProvider>
      <DialogProvider>
        <RouterProvider router={router} />
      </DialogProvider>
    </ToastProvider>,
  );
  await settle();
}

const row = (name: string) => [...document.querySelectorAll("li")].find((li) => li.textContent?.includes(name))!;
const buttons = (name: string) =>
  [...row(name).querySelectorAll("button")].map((b) => b.getAttribute("aria-label") ?? b.textContent?.trim());

afterEach(() => view.unmount());

describe("partner team rows", () => {
  it("show a single action as a button, and an invite is only revoked after asking", async () => {
    await mount(null);
    expect(buttons("sam@example.com")).toEqual(["Make primary contact"]);
    expect(buttons("new@example.com")).toEqual(["Revoke invite"]);
    click(row("new@example.com").querySelector("button")!);
    await settle();
    expect(document.body.textContent).toContain("Revoke invite for new@example.com?");
  });

  it("puts the Invited tag under the address, so a long one can't run into Revoke invite", async () => {
    await mount(null);
    const [address, status] = row("new@example.com").querySelector("div")!.children;
    expect(address.textContent).toBe("new@example.com");
    expect(address.className).toContain("truncate");
    expect(status.textContent).toBe("InvitedExpires Jan 1");
    expect(status.querySelector("[data-meaning]")).not.toBeNull();
  });

  it("keep two actions in a menu named after the person", async () => {
    await mount("me");
    expect(buttons("pat@example.com")).toEqual([]);
    expect(buttons("sam@example.com")).toEqual(["Actions for Sam"]);
    click(row("sam@example.com").querySelector("button")!);
    await settle();
    expect([...document.querySelectorAll('[role="menuitem"]')].map((e) => e.textContent?.trim())).toEqual([
      "Make primary contact",
      "Remove",
    ]);
  });

  it("have no actions for someone who isn't the primary contact", async () => {
    await mount("m2");
    expect(buttons("sam@example.com")).toEqual([]);
  });
});

it("scrolls to Notifications with its title below the page header", async () => {
  await mount("me");
  expect(document.getElementById("notifications")!.className).toMatch(/(^| )scroll-mt-\[[^\]]*--spacing-os-topbar[^\]]*--os-shell-header-h/);
});
