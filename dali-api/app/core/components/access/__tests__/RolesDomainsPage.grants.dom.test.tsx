// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createRoutesStub } from "react-router";
import { DialogProvider } from "~/components/ui/dialog";
import { ToastProvider } from "~/components/ui/toast";
import { getButton } from "~/test-utils/render";
import { SidePanelSlotProvider } from "~/components/side-panel/slot";
import { RolesDomainsPage } from "../RolesDomainsPage";
import type { AccessDomain, AccessMember } from "~/core/lib/access";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const domains: AccessDomain[] = [{ id: "d-web", name: "Web", active: true, isSystem: false, usage: [] }];
const ada: AccessMember = {
  id: "u1",
  name: "Ada Lovelace",
  email: null,
  photoUrl: null,
  isLabMember: true,
  isAlum: false,
  access: "none",
  envAdmin: false,
  coreTitles: [{ id: "ca-1", title: "PM" }] as AccessMember["coreTitles"],
  domains: [{ domainId: "d-web", level: "P1", eligibilityId: "e1", leadAssignmentId: "dla-1" }],
  otherLeads: [{ id: "dla-0", domainId: "d-web", term: "25F" }] as AccessMember["otherLeads"],
};

const posts: Record<string, string>[] = [];
let container: HTMLDivElement;
let root: Root;

async function openDrawer(viewerIsAdmin: boolean) {
  posts.length = 0;
  container = document.createElement("div");
  document.body.appendChild(container);
  const data = { members: [ada], domains, term: "26F", viewerIsAdmin };
  const Stub = createRoutesStub([
    {
      path: "/",
      action: async ({ request }) => {
        posts.push(Object.fromEntries(await request.formData()) as Record<string, string>);
        return { ok: true };
      },
      Component: () =>
        createElement(ToastProvider, null, createElement(DialogProvider, null, createElement(SidePanelSlotProvider, null, createElement(RolesDomainsPage, { data })))),
    },
  ]);
  root = createRoot(container);
  await act(async () => root.render(createElement(Stub)));
  await act(async () =>
    [...container.querySelectorAll<HTMLButtonElement>("tbody button")].find((b) => b.textContent === "Ada Lovelace")!.click(),
  );
}

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const labelled = (label: string) => document.body.querySelector<HTMLElement>(`[aria-label="${label}"]`);
const leadBox = () => labelled("Leads Web") as HTMLInputElement;

describe("RolesDomainsPage Core title and lead controls", () => {
  it("shows a Core member the titles and leads without a way to change them", async () => {
    await openDrawer(false);
    expect(document.body.textContent).toContain("PM");
    expect(labelled("Remove PM")).toBeNull();
    expect(labelled("Core title")).toBeNull();
    expect(labelled("Remove Web lead for 25F")).toBeNull();
    expect(leadBox().checked).toBe(true);
    expect(leadBox().disabled).toBe(true);
    expect(labelled("Web level")).not.toBeNull();
    expect(document.body.textContent).toContain("Only admins can change Core titles and lead roles.");
  });

  it("gives an Admin every control", async () => {
    await openDrawer(true);
    expect(labelled("Remove PM")).not.toBeNull();
    expect(labelled("Remove Web lead for 25F")).not.toBeNull();
    expect(leadBox().disabled).toBe(false);
    expect([...document.body.querySelectorAll("button")].some((b) => b.textContent?.trim() === "Add")).toBe(true);
  });

  it.each([
    ["Remove PM", 'Remove the “PM” Core title from Ada Lovelace?', { intent: "remove-core-title", assignmentId: "ca-1" }],
    ["Leads Web", "Remove Ada Lovelace as Web lead?", { intent: "remove-domain-lead", assignmentId: "dla-1" }],
    ["Remove Web lead for 25F", "Remove Ada Lovelace as Web lead for 25F?", { intent: "remove-domain-lead", assignmentId: "dla-0" }],
  ])("%s asks first", async (label, asks, sent) => {
    await openDrawer(true);
    const dialog = () => [...document.querySelectorAll("[role=dialog]")].find((d) => d.textContent?.includes(asks));
    const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 10))));
    await act(async () => labelled(label)!.click());
    await act(async () => getButton(dialog()!, "Cancel").click());
    await settle();
    expect(posts).toEqual([]);
    await act(async () => labelled(label)!.click());
    await act(async () => getButton(dialog()!, "Remove").click());
    await settle();
    expect(posts).toEqual([sent]);
  });
});
