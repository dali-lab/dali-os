// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { ConsoleFigures } from "../ConsoleFigures";
import { NeedsYou } from "../NeedsYou";
import { ProjectsTable } from "../ProjectsTable";
import type { NeedsItem, ProjectRow } from "~/lib/infra/console-model";
import { app, fleet, machine } from "~/lib/infra/__tests__/fleet-fixture";
import { button, click, mountInRouter, text, unmount } from "./page-fixture";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const fetchMock = vi.fn();

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} unobserve() {} });
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockResolvedValue(new Response(JSON.stringify({ ok: true })));
});
afterEach(() => {
  unmount();
  vi.unstubAllGlobals();
  fetchMock.mockReset();
});

const bodies = () => fetchMock.mock.calls.map((c) => JSON.parse(c[1].body as string));

async function typeInto(label: string, value: string) {
  const input = [...document.body.querySelectorAll<HTMLInputElement>("input")].find((i) => i.closest("label,div")?.textContent?.includes(label));
  if (!input) throw new Error(`no input for ${label}`);
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

describe("ConsoleFigures", () => {
  it("shows last month's cost, the project count, running apps and what needs you", async () => {
    await mountInRouter(createElement(ConsoleFigures, { figures: { lastMonth: 412.4, projectsWithInfra: 22, flyRunning: 30, flyTotal: 88, needsYou: 9 } }));
    const t = text();
    for (const s of ["$412", "Fly and Neon last month, est.", "22", "projects with infrastructure", "30 of 88", "Fly apps running", "9", "things need you"]) {
      expect(t).toContain(s);
    }
  });

  it("colors needs you amber only when something does", async () => {
    await mountInRouter(createElement(ConsoleFigures, { figures: { lastMonth: null, projectsWithInfra: 0, flyRunning: 0, flyTotal: 0, needsYou: 0 } }));
    expect(text()).toContain("—");
    expect(document.body.querySelector(".text-os-amber")).toBeNull();
    unmount();
    await mountInRouter(createElement(ConsoleFigures, { figures: { lastMonth: 1, projectsWithInfra: 1, flyRunning: 0, flyTotal: 0, needsYou: 1 } }));
    expect(text()).toContain("thing needs you");
    expect(document.body.querySelector(".text-os-amber")?.textContent).toBe("1");
  });
});

const item = (over: Partial<NeedsItem> & Pick<NeedsItem, "id" | "tag" | "title">): NeedsItem => ({ subtitle: "Sub", projectId: "p1", action: null, ...over });

const mountNeeds = (items: NeedsItem[], isAdmin = true) =>
  mountInRouter(
    createElement(NeedsYou, {
      items,
      isAdmin,
      linkProjects: [{ projectId: "p1", name: "Trails", flyOrgSlug: null }],
    }),
    [{ path: "/api/infra/fly-org" }],
  );

describe("NeedsYou", () => {
  it("says so when nothing needs attention", async () => {
    await mountNeeds([]);
    expect(text()).toContain("Nothing needs attention right now.");
  });

  it("shows each item's tag, title, subtitle and a link to the project's page", async () => {
    await mountNeeds([item({ id: "a", tag: "Cleanup", title: "2 branches unused for 30+ days", subtitle: "Deserto · 1 database" })]);
    expect(text()).toContain("Cleanup");
    expect(text()).toContain("2 branches unused for 30+ days");
    expect(text()).toContain("Deserto · 1 database");
    expect(button("Open")?.getAttribute("href")).toBe("/projects/p1/infrastructure");
  });

  it("gives Core who aren't Admin no way to assign a database or link a Fly org", async () => {
    await mountNeeds(
      [
        item({ id: "a", tag: "No owner", title: "3 databases", projectId: null, action: { kind: "assign-databases", unlinked: 3, matches: [{ neonProjectId: "np-2", databaseName: "Deserto db", neonOrgId: "org", projectId: "p2", projectName: "Deserto" }] } }),
        item({ id: "b", tag: "No owner", title: "1 Fly org", projectId: null, action: { kind: "link-fly-orgs", orgs: [{ orgSlug: "custom-tours", projectId: "p1", projectName: "Trails", reason: "no-project" }] } }),
      ],
      false,
    );
    expect(button("Review matches")).toBeUndefined();
    expect(button("Review 1")).toBeUndefined();
    expect(text().match(/Admin only/g)).toHaveLength(2);
  });

  it("offers no Open link for an item that belongs to no project", async () => {
    await mountNeeds([item({ id: "a", tag: "No owner", title: "x", projectId: null })]);
    expect(button("Open")).toBeUndefined();
  });

  it("links a missing Fly person to Fly and copies their email", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    await mountNeeds([
      item({ id: "a", tag: "Access", title: "Lynn Conway isn't in the trails Fly org", action: { kind: "fly-invite", href: "https://fly.io/dashboard/trails/members", emails: ["lynn@example.edu"] } }),
    ]);
    expect(button(/Invite in Fly/)?.getAttribute("href")).toBe("https://fly.io/dashboard/trails/members");
    await click(button("Copy email"));
    expect(writeText).toHaveBeenCalledWith("lynn@example.edu");
    expect(text()).toContain("Copied 1 email");
  });

  it("links people who haven't confirmed to the web vault", async () => {
    await mountNeeds([item({ id: "a", tag: "Access", title: "3 people", action: { kind: "vault-open", href: "https://vault.example.edu/members" } })]);
    expect(button(/Open in Vaultwarden/)?.getAttribute("href")).toBe("https://vault.example.edu/members");
  });

  it("adds staffed people to their groups, one request per project, then reports one toast", async () => {
    fetchMock.mockImplementation(async () => new Response(JSON.stringify({ ok: true, added: 2 })));
    await mountNeeds([
      item({
        id: "a",
        tag: "Access",
        title: "4 staffed people",
        action: { kind: "vault-add", projects: [{ projectId: "p1", name: "Trails", count: 3 }, { projectId: "p2", name: "Deserto", count: 1 }] },
      }),
    ]);
    await click(button("Add 4"));
    expect(bodies()).toEqual([{ intent: "vault.sync", projectId: "p1" }, { intent: "vault.sync", projectId: "p2" }]);
    expect(text()).toContain("Added 4 people to their groups");
  });

  it("names the project whose group couldn't be updated", async () => {
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ ok: true, added: 3 }))).mockResolvedValueOnce(new Response(JSON.stringify({ error: "x" }), { status: 400 }));
    await mountNeeds([
      item({ id: "a", tag: "Access", title: "t", action: { kind: "vault-add", projects: [{ projectId: "p1", name: "Trails", count: 3 }, { projectId: "p2", name: "Deserto", count: 1 }] } }),
    ]);
    await click(button("Add 4"));
    expect(text()).toContain("Added 3 people. The Deserto group wasn't updated.");
  });

  it("raises a limit through the existing dialog and the quota action", async () => {
    await mountNeeds([
      item({ id: "a", tag: "Limit", title: "The Tours database is at 82%", action: { kind: "raise-limit", projectId: "p1", database: { id: "np-1", name: "Tours", limitHours: 1000 } } }),
    ]);
    await click(button("Raise limit"));
    expect(text()).toContain("stops at 1,000 CU-hours a month");
    const submit = [...document.body.querySelectorAll<HTMLButtonElement>("button[type=submit]")].find((b) => b.textContent === "Raise limit");
    await click(submit);
    expect(bodies()[0]).toEqual({ intent: "neon.quota.raise", projectId: "p1", neonProjectId: "np-1", computeHours: 2000 });
    expect(text()).toContain("Raised the limit for Tours to 2,000 CU-hours");
  });

  describe("no longer staffed", () => {
    const people = [{ projectId: "p1", projectName: "Trails", name: "Alan Kay", email: "alan@example.edu", lastTerm: "26S" }];
    const setup = () =>
      mountNeeds([item({ id: "a", tag: "Access", title: "1 person no longer staffed", action: { kind: "vault-remove", people } })]);

    it("lists each person and removes only the one chosen, after a destructive confirm", async () => {
      await setup();
      await click(button("Review 1"));
      expect(text()).toContain("Alan Kay");
      expect(text()).toContain("last staffed in 26S");
      expect(text()).toContain("Nobody is removed automatically");
      await click(button("Remove"));
      expect(text()).toContain("Remove Alan Kay from the Trails group?");
      expect(fetchMock).not.toHaveBeenCalled();
      const confirm = [...document.body.querySelectorAll<HTMLButtonElement>("button")].filter((b) => b.textContent === "Remove").pop();
      await click(confirm);
      expect(bodies()).toEqual([{ intent: "vault.remove", projectId: "p1", emails: ["alan@example.edu"] }]);
      expect(text()).toContain("Removed Alan Kay from the Trails group");
    });

    it("removes nobody when the confirm is cancelled", async () => {
      await setup();
      await click(button("Review 1"));
      await click(button("Remove"));
      await click(button("Cancel"));
      expect(fetchMock).not.toHaveBeenCalled();
    });
  });

  describe("cleanup", () => {
    const branches = {
      kind: "cleanup-branches" as const,
      projectId: "p1",
      projectName: "Deserto",
      databases: [{ neonProjectId: "np-1", name: "Deserto db", branches: [{ id: "b1", name: "old-a", idleDays: 60 }, { id: "b2", name: "old-b", idleDays: 70 }] }],
    };

    it("lists every branch name and needs the count typed before it deletes", async () => {
      fetchMock.mockImplementation(async () => new Response(JSON.stringify({ ok: true, done: 2, total: 2, failed: [] })));
      await mountNeeds([item({ id: "a", tag: "Cleanup", title: "2 branches", action: branches })]);
      await click(button("Review 2"));
      expect(text()).toContain("old-a");
      expect(text()).toContain("old-b");
      expect(text()).toContain("Unused for 70 days");
      const del = button("Delete 2") as HTMLButtonElement;
      expect(del.disabled).toBe(true);
      await typeInto("Type 2 to confirm", "1");
      expect((button("Delete 2") as HTMLButtonElement).disabled).toBe(true);
      await typeInto("Type 2 to confirm", "2");
      await click(button("Delete 2"));
      expect(bodies()).toEqual([
        { intent: "cleanup.branches", projectId: "p1", items: [{ neonProjectId: "np-1", branchId: "b1" }, { neonProjectId: "np-1", branchId: "b2" }] },
      ]);
      expect(text()).toContain("Deleted 2 Deserto branches");
    });

    it("sends only the branches left ticked and asks for that count", async () => {
      fetchMock.mockImplementation(async () => new Response(JSON.stringify({ ok: true, done: 1, total: 1, failed: [] })));
      await mountNeeds([item({ id: "a", tag: "Cleanup", title: "2 branches", action: branches })]);
      await click(button("Review 2"));
      await click(document.body.querySelector("input[type=checkbox]") as HTMLElement);
      expect(text()).toContain("Type 1 to confirm");
      await typeInto("Type 1 to confirm", "1");
      await click(button("Delete 1"));
      expect(bodies()[0].items).toEqual([{ neonProjectId: "np-1", branchId: "b2" }]);
    });

    it("reports a partial result with what failed and why", async () => {
      fetchMock.mockImplementation(
        async () =>
          new Response(JSON.stringify({ ok: true, done: 1, total: 2, failed: [{ name: "old-b", reason: "Neon didn't delete it because its compute is running." }] })),
      );
      await mountNeeds([item({ id: "a", tag: "Cleanup", title: "2 branches", action: branches })]);
      await click(button("Review 2"));
      await typeInto("Type 2 to confirm", "2");
      await click(button("Delete 2"));
      expect(text()).toContain("1 of 2 Deserto branches deleted. 1 couldn't be deleted: old-b. Neon didn't delete it because its compute is running.");
    });

    it("sends branches in batches of five", async () => {
      const many = Array.from({ length: 12 }, (_, i) => ({ id: `b${i}`, name: `br-${i}`, idleDays: 40 }));
      fetchMock.mockImplementation(async () => new Response(JSON.stringify({ ok: true, done: 5, total: 5, failed: [] })));
      await mountNeeds([item({ id: "a", tag: "Cleanup", title: "12 branches", action: { ...branches, databases: [{ neonProjectId: "np-1", name: "db", branches: many }] } })]);
      await click(button("Review 12"));
      await typeInto("Type 12 to confirm", "12");
      await click(button("Delete 12"));
      expect(bodies().map((b) => b.items.length)).toEqual([5, 5, 2]);
    });

    it("lets a Core member who isn't an admin read the list but not delete", async () => {
      await mountNeeds([item({ id: "a", tag: "Cleanup", title: "2 branches", action: branches })], false);
      await click(button("Review 2"));
      expect(text()).toContain("old-a");
      expect(text()).toContain("Only an admin can delete these.");
      expect(button(/^Delete/)).toBeUndefined();
    });

    it("holds preview apps whose pull request is open, with a link to it", async () => {
      await mountNeeds([
        item({
          id: "a",
          tag: "Cleanup",
          title: "2 Fly apps",
          action: {
            kind: "cleanup-apps",
            apps: [
              { projectId: "p1", projectName: "DALI OS", app: "dali-api-pr-5", asleepDays: 100 },
              { projectId: "p1", projectName: "DALI OS", app: "dali-api-pr-9", asleepDays: 100 },
            ],
          },
        }),
      ]);
      await click(button("Review 2"));
      await typeInto("Type 2 to confirm", "2");
      await click(button("Delete 2"));
      expect(bodies()).toEqual([
        { intent: "cleanup.apps", items: [{ projectId: "p1", app: "dali-api-pr-5" }, { projectId: "p1", app: "dali-api-pr-9" }] },
      ]);
    });
  });

  it("assigns a database to the project it matches, one at a time", async () => {
    fetchMock.mockImplementation(async () => new Response(JSON.stringify({ ok: true, projectName: "Deserto", databaseName: "Deserto db" })));
    await mountNeeds([
      item({
        id: "a",
        tag: "No owner",
        title: "7 databases",
        projectId: null,
        action: { kind: "assign-databases", unlinked: 3, matches: [{ neonProjectId: "np-2", databaseName: "Deserto db", neonOrgId: "org", projectId: "p2", projectName: "Deserto" }] },
      }),
    ]);
    await click(button("Review matches"));
    expect(text()).toContain("Matches Deserto");
    expect(text()).toContain("2 other databases have no match");
    await click(button("Assign"));
    expect(bodies()).toEqual([{ intent: "neon.assign", projectId: "p2", neonProjectId: "np-2" }]);
    expect(fetchMock.mock.calls[0][0]).toBe("/api/infra/console");
    expect(text()).toContain("Assigned Deserto db to Deserto");
  });

  it("opens the Link Fly org dialog filled in for the org that was picked", async () => {
    await mountNeeds([
      item({
        id: "a",
        tag: "No owner",
        title: "1 Fly org",
        projectId: null,
        action: { kind: "link-fly-orgs", orgs: [{ orgSlug: "custom-tours", projectId: "p1", projectName: "Trails", reason: "no-project" }] },
      }),
    ]);
    await click(button("Review 1"));
    expect(text()).toContain("A token is saved and no project uses it · matches Trails");
    await click(button("Link"));
    expect(text()).toContain("Link a Fly org");
    expect((document.body.querySelector("input[placeholder='dali-lab-48']") as HTMLInputElement).value).toBe("custom-tours");
  });

  it("lists Vaultwarden groups without a project, counts only", async () => {
    await mountNeeds([
      item({ id: "a", tag: "No owner", title: "2 groups", projectId: null, action: { kind: "vault-groups", groups: [{ id: "g1", name: "Old group", memberCount: 3 }, { id: "g2", name: "Spare", memberCount: 1 }] } }),
    ]);
    await click(button("Review 2"));
    expect(text()).toContain("Old group");
    expect(text()).toContain("3 members");
    expect(text()).toContain("1 member");
  });
});

const row = (over: Partial<ProjectRow> & Pick<ProjectRow, "projectId" | "name">): ProjectRow => ({
  icon: "ok",
  note: null,
  isProtected: false,
  apps: "1 · 1 running",
  databases: "None",
  lastMonth: 10,
  spark: [],
  ...over,
});

const mountTable = (rows: ProjectRow[], withoutInfra: { projectId: string; name: string }[] = [], fleets = {}) =>
  mountInRouter(createElement(ProjectsTable, { rows, withoutInfra, fleets, manage: { isAdmin: true, protectedFly: ["dali-api-prod"], protectedNeon: [] } }));

describe("ProjectsTable", () => {
  it("shows each project's apps, databases and last month, with a link to its page", async () => {
    await mountTable([row({ projectId: "p1", name: "Deserto", apps: "6 · 0 running", databases: "2 · 24 branches", lastMonth: 22.75 })]);
    for (const s of ["Deserto", "6 · 0 running", "2 · 24 branches", "$22.75", "Last month", "30 days"]) expect(text()).toContain(s);
    expect(document.body.querySelector("a[aria-label='Open Deserto']")?.getAttribute("href")).toBe("/projects/p1/infrastructure");
  });

  it("keeps the order it is given, marks protected projects and shows what is wrong", async () => {
    await mountTable([
      row({ projectId: "a", name: "DALI OS", isProtected: true, lastMonth: 148.9 }),
      row({ projectId: "b", name: "Trail conditions map", icon: "watch", note: "Staging memory at 96%", lastMonth: 122.37 }),
      row({ projectId: "c", name: "BRIC Games", icon: "asleep", apps: "1 · asleep", lastMonth: null }),
    ]);
    const names = [...document.body.querySelectorAll("li button[aria-expanded]")].map((b) => b.textContent);
    expect(names.join("|")).toContain("DALI OS");
    expect(names[0]).toContain("Protected");
    expect(names[1]).toContain("Staging memory at 96%");
    expect(names[2]).not.toContain("Protected");
    expect(document.body.querySelector("[aria-label='Needs a look']")).toBeTruthy();
    expect(document.body.querySelector("[aria-label='Asleep']")).toBeTruthy();
    expect(text()).toContain("—");
  });

  it("collapses projects without infrastructure into one line that expands", async () => {
    await mountTable([], [
      { projectId: "x", name: "Classmoji" },
      { projectId: "y", name: "Theater Auditions" },
      { projectId: "z", name: "Third" },
      { projectId: "w", name: "Fourth" },
    ]);
    expect(text()).toContain("4 projects without infrastructure · Classmoji, Theater Auditions and 2 more");
    expect(document.body.querySelector("a[href='/projects/x/infrastructure']")).toBeNull();
    await click(button("Show"));
    expect(document.body.querySelector("a[href='/projects/x/infrastructure']")?.textContent).toBe("Classmoji");
    await click(button("Hide"));
    expect(document.body.querySelector("a[href='/projects/x/infrastructure']")).toBeNull();
  });

  it("opens a project's machine and database controls from its row", async () => {
    const f = fleet({
      projectId: "p1",
      name: "Deserto",
      flyOrgSlug: "deserto",
      fly: { orgSlug: "deserto", apps: [app("deserto-web", [machine({ appName: "deserto-web", state: "started" })]), app("dali-api-prod")] },
    });
    await mountTable([row({ projectId: "p1", name: "Deserto" })], [], { p1: f });
    expect(text()).not.toContain("deserto-web");
    await click(document.body.querySelector("li button[aria-expanded]") as HTMLElement);
    expect(text()).toContain("deserto-web");
    expect(document.body.querySelector("button[aria-label='Stop']")).toBeTruthy();
    expect(document.body.querySelector("button[aria-label='Destroy app']")).toBeTruthy();
    expect(text()).toContain("Protected");
  });
});

describe("Infrastructure tables on a phone", () => {
  it("keeps only status, name, last month and the link below md, and every column from md", async () => {
    await mountTable([row({ projectId: "p1", name: "Deserto", apps: "6 · 0 running", databases: "2 · 24 branches", lastMonth: 22.75 })]);
    const r = document.body.querySelector<HTMLElement>('[data-testid="infra-project-row"]')!;
    expect(r.className).toContain("grid-cols-[1.5rem_minmax(0,1fr)_auto_1.5rem]");
    expect(r.className).toContain("md:grid-cols-[1.5rem_minmax(0,1fr)_7rem_9rem_6.5rem_6rem_1.5rem]");
    const cells = [...r.children] as HTMLElement[];
    const byText = (s: string) => cells.find((c) => c.textContent === s)!;
    expect(byText("6 · 0 running").className).toContain("hidden md:block");
    expect(byText("2 · 24 branches").className).toContain("hidden md:block");
    expect(byText("$22.75").className).not.toContain("hidden");
    expect(cells.filter((c) => !c.className.includes("hidden")).length).toBe(4);
  });

  it("stacks a Needs you item's tag over its title below sm", async () => {
    await mountNeeds([item({ id: "a", tag: "Cleanup", title: "Unused branches" })]);
    const li = document.body.querySelector("section[aria-label='Needs you'] li")!;
    expect(li.className).toContain("grid-cols-[minmax(0,1fr)_auto]");
    expect(li.className).toContain("sm:grid-cols-[6.5rem_1fr_auto]");
    expect((li.firstElementChild as HTMLElement).className).toContain("col-span-2 sm:col-span-1");
  });
});
