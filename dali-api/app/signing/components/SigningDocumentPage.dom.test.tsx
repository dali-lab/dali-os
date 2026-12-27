// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { click, renderDom } from "~/test-utils/render";

vi.mock("~/components/doc", () => ({ DocEditor: () => <div data-testid="editor" /> }));
vi.mock("~/hooks/useUserTimeZone", () => ({ useUserTimeZone: () => "America/New_York" }));
vi.mock("~/components/ui/dialog", () => ({ useDialog: () => ({ confirm: vi.fn(), prompt: vi.fn() }), useConfirmSubmit: () => () => vi.fn() }));
vi.mock("~/signing/routes/core.agreements.$id", () => ({}));

import { OverflowMenu } from "~/components/shell/OverflowMenu";
import { PageBarSlotProvider, usePageBarTargetSetters } from "~/components/shell/page-bar-slot";
import { SigningDocumentDetail } from "./SigningDocumentDetail";

const version = (over: object = {}) => ({ id: "v1", versionNumber: 1, publishedAt: "2026-01-02T00:00:00Z", createdAt: "2026-01-01T00:00:00Z", createdBy: null, body: [], ...over });
const sent = vi.fn();
const Bar = () => <div id="bar" ref={usePageBarTargetSetters().actionsRef} />;
const inForce = { id: "b1", version: { id: "v1", versionNumber: 1 }, scopeKey: "app", rescindedAt: null, cycle: null, term: null, signatures: [] };

async function mount({ versions = [version()], bindings = [] as object[], url = "/a", locked = [] as string[] } = {}) {
  const data = {
    document: { id: "d1", name: "Mentor agreement", slug: "mentor", kind: "General", gateScope: "None", audience: "Manual", cadence: "Once", requiresMenteeCountersign: false, archivedAt: null, versions, bindings },
    rosters: { b1: { signed: [], outstanding: null } },
    variablePreview: {}, currentTermCode: null, activateScopeKey: "app", lockedVersionIds: locked, pendingRecipients: [], collabToken: null,
  };
  const router = createMemoryRouter(
    [{ path: "/a", loader: () => data, action: async ({ request }) => { sent(Object.fromEntries(await request.formData())); return null; }, element: <PageBarSlotProvider><Bar /><OverflowMenu /><SigningDocumentDetail /></PageBarSlotProvider> }],
    { initialEntries: [url] },
  );
  const { container } = renderDom(<RouterProvider router={router} />);
  await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
  return container;
}

const primaries = (c: HTMLElement) =>
  [...c.querySelectorAll<HTMLElement>(".dali-btn--primary")].filter((b) => !b.closest("[hidden]")).map((b) => b.textContent?.trim());
const go = (el: HTMLElement) => act(async () => { el.click(); await new Promise((r) => setTimeout(r, 0)); });
const tab = (c: HTMLElement, name: string) =>
  [...c.querySelectorAll<HTMLElement>("[data-slot='tabs'] a, [data-slot='settings'] a")].find((t) => (t.getAttribute("aria-label") ?? t.textContent) === name)!;

describe("the agreement page", () => {
  it.each([
    ["a draft", { versions: [version({ publishedAt: null })] }, ["Publish"]],
    ["a published version that isn't in force", {}, ["Put in force"]],
    ["the version in force", { bindings: [inForce] }, ["New version"]],
    ["no versions", { versions: [] }, ["New version"]],
  ])("has one main button for %s", async (_, over, expected) => {
    expect(primaries(await mount(over))).toEqual(expected);
  });

  it("publishes the version on screen from the page bar, and only from its document", async () => {
    const versions = [version({ id: "v7", publishedAt: null })];
    const c = await mount({ versions });
    await go(c.querySelector<HTMLElement>("#bar button")!);
    expect(sent).toHaveBeenCalledWith({ intent: "publish", versionId: "v7" });
    await go(tab(c, "Settings"));
    expect(c.querySelector("#bar button")).toBeNull();
  });

  it("says which version is on screen and whether it is a draft, and previews it", async () => {
    const c = await mount({ versions: [version({ versionNumber: 3, publishedAt: null })] });
    expect(c.textContent).toContain("Draft");
    expect(c.textContent).toContain("Version 3");
    await go([...c.querySelectorAll("button")].find((b) => /^(Edit draft|New version)$/.test(b.textContent?.trim() ?? ""))!);
    await go([...c.querySelectorAll("button")].find((b) => b.textContent?.trim() === "Preview")!);
    expect([...c.querySelectorAll("button")].some((b) => b.textContent?.trim() === "Keep editing")).toBe(true);
  });

  it("shows its name, and opens signatures and settings from the tab row", async () => {
    const c = await mount({ bindings: [inForce] });
    expect(c.querySelector("h1")?.textContent).toBe("Mentor agreement");
    expect(c.textContent).not.toContain("In force and signatories");
    await go(tab(c, "Signatures"));
    expect(c.textContent).toContain("In force and signatories");
    await go(tab(c, "Settings"));
    expect(c.querySelector("[aria-label='Agreement settings']")).not.toBeNull();
    expect(c.textContent).not.toContain("In force and signatories");
  });

  it("opens settings from a link", async () => {
    expect((await mount({ url: "/a?view=settings" })).querySelector("[aria-label='Agreement settings']")).not.toBeNull();
  });

  it("goes back to the document when a new version is started from another tab", async () => {
    const c = await mount({ bindings: [inForce], url: "/a?view=settings" });
    await go([...c.querySelectorAll("button")].find((b) => b.textContent?.trim() === "New version")!);
    expect(tab(c, "Document").getAttribute("aria-current")).toBe("page");
    expect(c.textContent).toContain("Save version");
  });
});
