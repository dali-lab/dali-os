// @vitest-environment jsdom
import { act, Activity, useState } from "react";
import { createRoutesStub, Link, redirect } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PageBarSlotProvider, usePageBarTargetSetters, usePageMenu } from "~/components/shell/page-bar-slot";
import { DialogProvider } from "~/components/ui/dialog";
import { ToastProvider } from "~/components/ui/toast";
import { getButton, renderDom, typeInto } from "~/test-utils/render";

vi.mock("~/hooks/useIsMobile", () => ({ useIsMobile: () => false, useMediaQuery: () => false }));
vi.mock("~/lib/db.server", () => ({ prisma: {} }));
vi.mock("~/lib/auth", () => ({ requireAuth: vi.fn() }));
vi.mock("~/lib/roles", () => ({ isCore: vi.fn(), isAdmin: vi.fn() }));
vi.mock("~/lib/groups.server", () => ({ listAllGroups: vi.fn() }));
vi.mock("~/lib/activities.server", () => ({}));
vi.mock("~/activities/mechanics/registry", () => ({ mechanicClient: () => null }));
vi.mock("~/admin/components/ActivityTeamsEditor", () => ({ ActivityTeamsEditor: () => null }));

import AdminActivityEditor from "~/admin/routes/admin.activities.$id";

const base = {
  id: "a1", name: "Fall hunt", kind: "scavenger-hunt", status: "Draft", termId: null, audienceEveryone: true, audienceRoles: [],
  assignedGroupId: null, config: {}, scoring: "Individual", teamSize: 2, startsAt: "2026-10-01T16:00:00.000Z", endsAt: "2026-10-08T16:00:00.000Z",
};
const sent = vi.fn();
let failWith: string | null = null;

function Bar() {
  const { statusRef, actionsRef } = usePageBarTargetSetters();
  const { items } = usePageMenu();
  return (
    <div id="bar">
      <div id="status" ref={statusRef} />
      <div id="actions" ref={actionsRef} />
      <div id="menu">
        {items.map((i) => i && <button key={i.key} disabled={i.disabled} onClick={() => "onSelect" in i && i.onSelect?.()}>{i.label}</button>)}
      </div>
    </div>
  );
}

async function mount(activity: Partial<typeof base> = {}, eventCount = 0) {
  const byId: Record<string, typeof base> = {
    a1: { ...base, ...activity },
    a2: { ...base, id: "a2", name: "Fall hunt (copy)" },
  };
  const Page = () => {
    const [away, setAway] = useState(false);
    return (
      <ToastProvider><DialogProvider><PageBarSlotProvider><Bar /><Link to="/a2">Next</Link>
        <button onClick={() => setAway((v) => !v)}>Switch tab</button>
        <Activity mode={away ? "hidden" : "visible"}><AdminActivityEditor /></Activity>
      </PageBarSlotProvider></DialogProvider></ToastProvider>
    );
  };
  const Stub = createRoutesStub([
    {
      path: "/:id",
      Component: Page,
      loader: ({ params }) => ({ activity: byId[params.id!], terms: [], groups: [], eventCount, roster: [], teams: [], nameByUserId: {}, viewerIsAdmin: true }),
      action: async ({ request, params }) => {
        const body = Object.fromEntries(await request.formData());
        sent(body);
        if (failWith) return Response.json({ error: failWith }, { status: 400 });
        const status = { publish: "Published", unpublish: "Draft", archive: "Archived" }[String(body.intent)];
        if (status) byId[params.id!] = { ...byId[params.id!], status };
        if (body.intent === "save") byId[params.id!] = { ...byId[params.id!], name: String(body.name).trim() };
        return redirect(body.intent === "clone" ? "/a2" : `/${params.id}`);
      },
    },
  ]);
  const { container } = renderDom(<Stub initialEntries={["/a1"]} />);
  await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
  return container;
}
const nameField = (c: HTMLElement) => c.querySelector<HTMLInputElement>('input[name="name"]')!;
const rows = (c: HTMLElement) => [...c.querySelectorAll("#menu button")].map((b) => b.textContent);
const click = (scope: ParentNode, name: string) => act(async () => { getButton(scope as HTMLElement, name).click(); await new Promise((r) => setTimeout(r, 0)); });
const answer = (name: string) => click(document.querySelector("[role=dialog]")!, name);

beforeEach(() => {
  sent.mockReset();
  failWith = null;
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
});

describe("the onboarding activity editor", () => {
  it.each([
    ["a draft", {}, 0, "Draft", ["Duplicate", "Archive", "Delete"], true],
    ["a draft people took part in", {}, 3, "Draft", ["Duplicate", "Archive"], true],
    ["a live one", { status: "Published" }, 0, "Live", ["Duplicate", "Unpublish", "Archive"], false],
    ["an archived one", { status: "Archived" }, 0, "Archived", ["Duplicate"], true],
  ])("puts the state and actions of %s in the page bar", async (_what, activity, events, status, menu, canPublish) => {
    const c = await mount(activity, events);
    expect(c.querySelector("#status")!.textContent).toBe(status);
    expect(rows(c)).toEqual(menu);
    expect(!!c.querySelector("#actions button")).toBe(canPublish);
  });

  it("shows no save bar until something changes, and Discard puts it back", async () => {
    const c = await mount();
    expect(c.querySelector("[data-save-bar]")).toBeNull();
    typeInto(nameField(c), "Winter hunt");
    expect(c.querySelector("[data-save-bar]")).not.toBeNull();
    await click(c, "Discard");
    expect(nameField(c).value).toBe("Fall hunt");
    expect(c.querySelector("[data-save-bar]")).toBeNull();
  });

  it("sends the edited values and puts the bar away once they are saved", async () => {
    const c = await mount();
    typeInto(nameField(c), "Winter hunt");
    await click(c, "Save changes");
    expect(sent).toHaveBeenCalledWith(expect.objectContaining({ intent: "save", name: "Winter hunt", audienceEveryone: "on", startsAt: base.startsAt, endsAt: base.endsAt }));
    expect(c.querySelector("[data-save-bar]")).toBeNull();
    expect(nameField(c).value).toBe("Winter hunt");
  });

  it("keeps the edits and says why when a save is refused", async () => {
    failWith = "End must be after start.";
    const c = await mount();
    typeInto(nameField(c), "Winter hunt");
    await click(c, "Save changes");
    expect(c.querySelector("[data-save-bar]")!.textContent).toContain("End must be after start.");
    expect(nameField(c).value).toBe("Winter hunt");
  });

  it("keeps refused edits unsaved after the activity's state changes", async () => {
    failWith = "End must be after start.";
    const c = await mount({ status: "Published" });
    typeInto(nameField(c), "Winter hunt");
    await click(c, "Save changes");
    failWith = null;
    await click(c.querySelector("#menu")!, "Unpublish");
    await answer("Unpublish");
    expect(c.querySelector("#status")!.textContent).toBe("Draft");
    expect(nameField(c).value).toBe("Winter hunt");
    expect(c.querySelector("[data-save-bar]")).not.toBeNull();
  });

  it("does not bring refused edits back once they are discarded", async () => {
    failWith = "End must be after start.";
    const c = await mount();
    typeInto(nameField(c), "Winter hunt");
    await click(c, "Save changes");
    await click(c, "Discard");
    failWith = null;
    await click(c.querySelector("#actions")!, "Publish");
    expect(c.querySelector("#status")!.textContent).toBe("Live");
    expect(c.querySelector("[data-save-bar]")).toBeNull();
  });

  it("says why a delete was refused, once", async () => {
    failWith = "Someone has already taken part.";
    const c = await mount();
    await click(c.querySelector("#menu")!, "Delete");
    await answer("Delete");
    const toasts = () => document.querySelector("[data-toasts]")!.textContent!.split(failWith!).length - 1;
    expect(toasts()).toBe(1);
    await click(c, "Switch tab");
    await click(c, "Switch tab");
    expect(toasts()).toBe(1);
  });

  it("keeps unsaved edits while its tab is hidden", async () => {
    const c = await mount();
    typeInto(nameField(c), "Winter hunt");
    await click(c, "Switch tab");
    await click(c, "Switch tab");
    expect(nameField(c).value).toBe("Winter hunt");
    expect(c.querySelector("[data-save-bar]")).not.toBeNull();
    await click(c, "Discard");
    expect(nameField(c).value).toBe("Fall hunt");
  });

  it("holds Publish and Duplicate back while there are unsaved edits", async () => {
    const c = await mount();
    typeInto(nameField(c), "Winter hunt");
    await click(c.querySelector("#actions")!, "Publish");
    expect(sent).not.toHaveBeenCalled();
    expect(getButton(c.querySelector<HTMLElement>("#menu")!, "Duplicate").disabled).toBe(true);
  });

  it.each([
    ["Unpublish", "unpublish", { status: "Published" }],
    ["Archive", "archive", {}],
    ["Delete", "delete", {}],
  ])("asks before %s", async (label, intent, activity) => {
    const c = await mount(activity);
    await click(c.querySelector("#menu")!, label);
    expect(sent).not.toHaveBeenCalled();
    expect(document.querySelector("[role=dialog]")!.textContent).toContain("Fall hunt");
    await answer(label);
    expect(sent).toHaveBeenCalledWith({ intent });
  });

  it("shows the copy's own name after duplicating", async () => {
    const c = await mount();
    await click(c.querySelector("#menu")!, "Duplicate");
    expect(sent).toHaveBeenCalledWith({ intent: "clone" });
    expect(nameField(c).value).toBe("Fall hunt (copy)");
  });
});
