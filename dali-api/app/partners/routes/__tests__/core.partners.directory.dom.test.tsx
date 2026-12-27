// @vitest-environment jsdom
import { act } from "react";
import { RouterProvider, createMemoryRouter, redirect } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getButton, renderDom, typeInto } from "~/test-utils/render";

vi.mock("~/lib/db.server", () => ({ prisma: {} }));
vi.mock("~/lib/roles", () => ({ isCore: vi.fn() }));
vi.mock("~/lib/auth", () => ({ requireAuth: vi.fn(), isLabMemberSession: vi.fn() }));
vi.mock("~/partners/lib/partner-org-records.server", () => ({}));
vi.mock("~/partners/lib/partner-contact-records.server", () => ({}));
vi.mock("~/partners/lib/partner-directory.server", () => ({}));
vi.mock("~/partners/lib/magic-link.server", () => ({}));
vi.mock("~/components/os-page", async (orig) => ({
  ...(await orig<typeof import("~/components/os-page")>()),
  PageRowControls: ({ controls }: { controls: { items: { key: string; label: string; onSelect: () => void }[] }[] }) =>
    controls[0]!.items.map((i) => <button key={i.key} onClick={i.onSelect}>{`New: ${i.label}`}</button>),
}));

import { DialogProvider } from "~/components/ui/dialog";
import { ToastProvider } from "~/components/ui/toast";
import PartnersDirectory from "../core.partners.directory";

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
});
afterEach(() => vi.unstubAllGlobals());

const wait = async (ms: number) => {
  for (const end = Date.now() + ms; Date.now() < end; ) await act(async () => void (await new Promise((r) => setTimeout(r, 5))));
};
const row = { id: "o1", kind: "org", name: "Tuck", email: null, type: null, status: "Prospect", title: null, website: null, logoUrl: null, orgNames: [], memberCount: 0, activeProjectCount: 0 };

async function open(respond: (form: Record<string, string>) => unknown, loaderMs = 0, url = "/") {
  let first = true;
  const router = createMemoryRouter(
    [
      {
        path: "/",
        Component: PartnersDirectory as never,
        loader: async () => {
          if (!first) await new Promise((r) => setTimeout(r, loaderMs));
          first = false;
          return { rows: [row] };
        },
        action: async ({ request }) => respond(Object.fromEntries(await request.formData()) as Record<string, string>),
      },
      { path: "/core/partners/orgs/:id", Component: () => <p>The new record</p> },
    ],
    { initialEntries: [url] },
  );
  renderDom(<ToastProvider><DialogProvider><RouterProvider router={router} /></DialogProvider></ToastProvider>);
  await wait(20);
  return router;
}
const dialog = () => document.querySelector<HTMLElement>("[role=dialog]");
const field = (name: string) => dialog()!.querySelector<HTMLInputElement>(`input[name=${name}]`)!;
const press = async (label: string) => {
  await act(async () => getButton(document.body, label).click());
  await wait(20);
};

describe("adding a partner", () => {
  it("keeps the dialog and what was typed when it is refused, and starts the next one clean", async () => {
    await open(() => ({ error: "That address belongs to a DALI member." }));
    await press("New: Individual partner");
    typeInto(field("name"), "Ada");
    typeInto(field("email"), "ada@dali.dartmouth.edu");
    await press("Create");
    expect(dialog()!.textContent).toContain("That address belongs to a DALI member.");
    expect(field("name").value).toBe("Ada");
    expect(field("email").value).toBe("ada@dali.dartmouth.edu");
    await press("Cancel");
    await press("Discard");
    await press("New: Contact");
    expect(dialog()!.textContent).not.toContain("That address belongs");
    expect(field("name").value).toBe("");
  });

  it("opens the new record", async () => {
    const posted: Record<string, string>[] = [];
    await open((form) => {
      posted.push(form);
      return redirect("/core/partners/orgs/o2");
    });
    await press("New: Organization");
    typeInto(field("name"), "tuck");
    expect(dialog()!.textContent).toContain("already exists");
    await press("Create");
    expect(posted).toEqual([{ intent: "org-create", name: "tuck", website: "" }]);
    expect(document.body.textContent).toContain("The new record");
  });

  it("posts a contact and an individual with their own fields", async () => {
    const posted: Record<string, string>[] = [];
    await open((form) => {
      posted.push(form);
      return { error: "No" };
    });
    await press("New: Contact");
    typeInto(field("name"), "Ada");
    typeInto(field("email"), "ada@example.com");
    await press("Create");
    await press("Cancel");
    await press("Discard");
    await press("New: Individual partner");
    typeInto(field("name"), "Ada");
    typeInto(field("email"), "ada@example.com");
    await press("Create");
    expect(posted).toEqual([
      { intent: "contact-create", name: "Ada", email: "ada@example.com", title: "", affiliation: "" },
      { intent: "org-create", isIndividual: "on", name: "Ada", email: "ada@example.com" },
    ]);
  });
});

it("keeps a search still on its way to the URL when the list is sorted", async () => {
  const router = await open(() => null, 400);
  typeInto(document.querySelector<HTMLInputElement>('input[placeholder="Search the directory"]')!, "tuck");
  await wait(350);
  await act(async () => [...document.querySelectorAll<HTMLElement>("th button")].find((b) => b.textContent?.includes("Name"))!.click());
  await wait(900);
  const search = new URLSearchParams(router.state.location.search);
  expect(search.get("q")).toBe("tuck");
  expect(search.size).toBeGreaterThan(1);
});
