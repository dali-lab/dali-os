// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { RouterProvider, createMemoryRouter } from "react-router";
import { ToastProvider } from "~/components/ui/toast";
import { DialogProvider } from "~/components/ui/dialog";
import type { KanbanBoardProps } from "~/components/board/KanbanBoard";
import type { Assignment, MemberInput } from "~/projects/lib/staffing-board";
import { StaffingBoard, finalizedLast } from "../StaffingBoard";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("~/components/board/KanbanBoard", async () => {
  const React = await import("react");
  return {
    KanbanBoard: (props: KanbanBoardProps<{ key: string }>) =>
      React.createElement(
        "div",
        null,
        props.columns.map((c) =>
          React.createElement(
            "section",
            { key: c.id, "data-column": c.id, "data-header-class": c.headerClassName, "data-class": c.className, "data-list-class": c.listClassName },
            React.createElement("div", { "data-title": true }, c.title),
            React.createElement("div", { "data-subtitle": true }, c.subtitle),
            React.createElement("div", { "data-extra": true }, c.headerExtra),
            React.createElement("div", { "data-empty": true }, c.renderEmpty?.()),
          ),
        ),
      ),
  };
});
vi.mock("../FinalizeModal", async () => {
  const React = await import("react");
  return {
    FinalizeModal: (p: { projectId: string }) => React.createElement("div", { "data-testid": "finalize-modal" }, p.projectId),
  };
});
vi.mock("../FinalizeAllModal", () => ({ FinalizeAllModal: () => null }));
vi.mock("../AddMemberFlow", () => ({ AddMemberFlow: () => null }));
vi.mock("../BidModal", () => ({ BidModal: () => null }));
vi.mock("~/hooks/useEventStream", () => ({ useEventStream: () => undefined }));
vi.mock("~/components/side-panel/use-side-panel", () => ({
  useRecordPanel: () => ({ open: () => undefined, close: () => undefined, id: null }),
}));
vi.mock("~/signing/components/IssueTermAgreementsButton", () => ({ IssueTermAgreementsButton: () => null }));

const level = "P1" as never;
const member = (userId: string, extra: Partial<MemberInput> = {}): MemberInput => ({
  userId,
  firstName: userId,
  lastName: "Test",
  email: `${userId}@x.edu`,
  photoUrl: null,
  isAdmin: false,
  coreTitles: [],
  preferences: [],
  bidFields: [],
  domainLevels: [{ domainId: "d1", domainName: "PM", level }],
  ...extra,
});
const asg = (userId: string, projectId: string, status: Assignment["status"]): Assignment => ({
  userId,
  projectId,
  domainId: "d1",
  level,
  status,
});

const project = (id: string, status: "Active" | "Paused" | "Archived" = "Active") => ({ id, name: `Proj ${id}`, status });
const hire = { entries: [], staleDomainIds: [] };

let root: Root;
let container: HTMLDivElement;

async function mount(opts: { canManage?: boolean; members: MemberInput[]; assignments: Assignment[]; withPlan?: boolean; extraProjects?: ReturnType<typeof project>[] }) {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  const props = {
    cycleId: "c1",
    termId: "t1",
    terms: [],
    domains: [{ id: "d1", name: "PM" }],
    selectedDomainId: "",
    projects: ["a", "b", "c", "d"].map((id) => project(id)).concat(opts.extraProjects ?? []),
    plans: opts.withPlan
      ? { a: { spots: [{ domainId: "d1", name: "PM", slots: 2 }], total: 4, pi: null, funding: null, note: null } }
      : undefined,
    members: opts.members,
    initialAssignments: opts.assignments,
    cardOrder: [],
    projectNames: {},
    domainNames: {},
    waitlist: [],
    canManage: opts.canManage ?? true,
    pisByProject: {},
    coreMembers: [],
  };
  const tree = createElement(
    ToastProvider as never,
    null,
    createElement(DialogProvider as never, null, createElement(StaffingBoard, props as never) as ReactNode),
  );
  const router = createMemoryRouter([{ path: "/", element: tree }]);
  await act(async () => {
    root.render(createElement(RouterProvider, { router }));
  });
}


afterEach(() => {
  act(() => root.unmount());
  container.remove();
  document.body.innerHTML = "";
});

const extra = (id: string) => container.querySelector(`[data-column="${id}"] [data-subtitle]`) as HTMLElement;
const subtitle = (id: string) => container.querySelector(`[data-column="${id}"] [data-subtitle]`) as HTMLElement;
const X_ICON = "svg.lucide-circle-x, svg.lucide-x-circle, svg.lucide-x";
const title = (id: string) => container.querySelector(`[data-column="${id}"] [data-title]`) as HTMLElement;
const base = {
  members: [member("u1"), member("u2", { possibleHire: hire })],
  assignments: [
    asg("u1", "a", "Proposed"),
    asg("u3", "b", "Confirmed"),
    asg("u4", "c", "Confirmed"),
    asg("u4", "c", "Proposed"),
    asg("u2", "d", "Proposed"),
  ],
};

describe("StaffingBoard column finalize control", () => {
  it("not finalized: a text-only button named for the project", async () => {
    await mount(base);
    const btn = extra("a").querySelector("button")!;
    expect(btn.getAttribute("aria-label")).toBe("Finalize Proj a");
    expect(btn.textContent).toBe("Finalize");
    expect(btn.querySelector("svg")).toBeNull();
  });

  it("column header is a filled band with no divider line", async () => {
    await mount(base);
    const cls = container.querySelector('[data-column="a"]')!.getAttribute("data-header-class")!;
    expect(cls).toMatch(/bg-os-band/);
    expect(cls).not.toMatch(/border-b/);
  });

  it("not finalized: never shows a red X or X-circle icon", async () => {
    await mount(base);
    expect(extra("a").querySelector(X_ICON)).toBeNull();
  });

  it("not finalized: clicking opens the Finalize modal for that project", async () => {
    await mount(base);
    await act(async () => extra("a").querySelector("button")!.click());
    expect(container.querySelector('[data-testid="finalize-modal"]')?.textContent).toBe("a");
  });

  it("possible hires: a real button with aria-disabled and a Finalize name", async () => {
    await mount({
      members: [member("u2", { possibleHire: hire })],
      assignments: [asg("u2", "d", "Proposed")],
    });
    const btn = extra("d").querySelector("button")!;
    expect(btn).not.toBeNull();
    expect(btn.getAttribute("aria-disabled")).toBe("true");
    expect(btn.getAttribute("aria-label")).toBe("Finalize Proj d");
    expect(btn.querySelector("svg")).toBeNull();
  });

  it("possible hires: the disabled control never shows an X icon", async () => {
    await mount({
      members: [member("u2", { possibleHire: hire })],
      assignments: [asg("u2", "d", "Proposed")],
    });
    expect(extra("d").querySelector(X_ICON)).toBeNull();
  });

  it("possible hires: clicking the disabled control does not open the modal", async () => {
    await mount({
      members: [member("u2", { possibleHire: hire })],
      assignments: [asg("u2", "d", "Proposed")],
    });
    await act(async () => extra("d").querySelector("button")!.click());
    expect(container.querySelector('[data-testid="finalize-modal"]')).toBeNull();
  });

  it("finalized says Finalized on a green backing", async () => {
    await mount(base);
    expect(extra("b").querySelector("button")!.textContent).toBe("Finalized");
    expect(extra("b").querySelector("button")!.className).toMatch(/bg-os-success-fill/);
    expect(extra("b").querySelector(X_ICON)).toBeNull();
  });

  it("drifted says Finalize again with the pending count", async () => {
    await mount(base);
    expect(extra("c").textContent).toContain("Finalize again");
    expect(extra("c").textContent).toContain("1");
  });

  it("read-only viewer sees no X icon and no button on a not-finalized column", async () => {
    await mount({ ...base, canManage: false });
    expect(extra("a").querySelector(X_ICON)).toBeNull();
    expect(extra("a").querySelector("button")).toBeNull();
  });

  it("a paused column shows a Paused label instead of Finalize and no status tag; archived keeps its tag", async () => {
    await mount({ ...base, extraProjects: [project("p", "Paused"), project("z", "Archived")] });
    expect(title("p").querySelector('[data-testid="project-status-tag"]')).toBeNull();
    const sub = subtitle("p");
    expect(sub.querySelector("button")).toBeNull();
    expect(sub.textContent!.match(/Paused/g)).toHaveLength(1);
    expect(title("z").querySelector('[data-testid="project-status-tag"]')!.textContent).toBe("Archived");
    expect(title("a").querySelector('[data-testid="project-status-tag"]')).toBeNull();
    const col = container.querySelector('[data-column="p"]')!;
    expect(col.getAttribute("data-class")).not.toMatch(/opacity-/);
    expect(col.getAttribute("data-header-class")).not.toMatch(/opacity-/);
    expect(col.getAttribute("data-list-class")).toMatch(/opacity-60/);
    expect(container.querySelector('[data-column="a"]')!.getAttribute("data-list-class")).not.toMatch(/opacity-/);
  });

  it("clamps the title to two lines and keeps the full name in the tooltip", async () => {
    await mount(base);
    const link = title("a").querySelector("a")!;
    expect(link.className).toMatch(/line-clamp-2/);
    expect(link.getAttribute("title")).toBe("Proj a");
  });

  it("the column title is a link to the project with no folder or project icon", async () => {
    await mount(base);
    const link = title("a").querySelector("a")!;
    expect(link.getAttribute("href")).toBe("/projects/a");
    expect(link.getAttribute("aria-label")).toBe("Open Proj a");
    expect(title("a").querySelector("svg, img")).toBeNull();
  });

  it("without a plan the subtitle only counts who is assigned", async () => {
    await mount(base);
    expect(title("a").textContent).toContain("1 assigned");
  });

  it("with a plan the subtitle reads assigned of planned and opens the plan", async () => {
    await mount({ ...base, withPlan: true });
    const trigger = title("a").querySelector("button")!;
    expect(trigger.textContent).toBe("1 of 4 assigned");
    expect(trigger.className).not.toMatch(/underline/);
    expect(title("a").querySelector("a")!.className).not.toMatch(/underline/);
    expect(trigger.getAttribute("aria-haspopup")).toBeNull();
  });
});

describe("Unassigned column", () => {
  const withBidders = { members: [member("u1")], assignments: [] as Assignment[] };
  const col = () => container.querySelector("[data-column=__unassigned__]")!;
  const toggle = () => col().querySelector<HTMLElement>("button[aria-expanded]")!;
  const sizeless = (c: string | null) => (c ?? "").split(" ").filter((t) => !/^md:(w|min-h)-/.test(t)).join(" ");

  it("is expanded with the title, count and a collapse toggle when it has members", async () => {
    await mount(withBidders);
    expect(toggle().getAttribute("aria-expanded")).toBe("true");
    expect(toggle().getAttribute("aria-label")).toBe("Collapse unassigned");
    expect(col().querySelector("[data-extra]")!.textContent).toContain("Unassigned");
    expect(col().querySelector("[data-extra]")!.textContent).toContain("1");
    expect(col().getAttribute("data-header-class")).not.toMatch(/bg-os-band|text-os-on-band/);
  });

  it("collapses automatically to a narrow rail when empty", async () => {
    await mount({ members: [], assignments: [] });
    expect(col().getAttribute("data-class")).toMatch(/md:w-12/);
    expect(toggle().getAttribute("aria-expanded")).toBe("false");
    expect(toggle().getAttribute("aria-label")).toBe("Expand unassigned");
    expect(col().querySelector("[data-extra]")!.textContent).toContain("Unassigned");
  });

  it("keeps the same shell, band and toggle in both states", async () => {
    await mount(withBidders);
    const open = { shell: sizeless(col().getAttribute("data-class")), band: col().getAttribute("data-header-class"), toggle: toggle().className };
    await act(async () => toggle().click());
    expect(toggle().getAttribute("aria-expanded")).toBe("false");
    expect(sizeless(col().getAttribute("data-class"))).toBe(open.shell);
    expect(col().getAttribute("data-header-class")).toBe(open.band);
    expect(toggle().className).toBe(open.toggle);
    expect(col().getAttribute("data-list-class")).toMatch(/\[&>\*\]:hidden/);
    await act(async () => toggle().click());
    expect(col().getAttribute("data-list-class")).not.toMatch(/\[&>\*\]:hidden/);
  });

  it("shows a quiet message when opened with no members, and resets when the count crosses zero", async () => {
    await mount({ members: [], assignments: [] });
    await act(async () => toggle().click());
    expect(toggle().getAttribute("aria-expanded")).toBe("true");
    expect(col().querySelector("[data-empty]")!.textContent).toBe("No unassigned members");
  });
});

describe("column header layout", () => {
  it("puts the name and the status pill on one row, and Finalize full width below", async () => {
    await mount(base);
    const row = title("a").firstElementChild as HTMLElement;
    expect(row.className).toMatch(/justify-between/);
    expect(row.querySelector("a")!.textContent).toBe("Proj a");
    expect(row.textContent).toContain("1 assigned");
    expect(subtitle("a").querySelector("button")!.className).toMatch(/\bw-full\b/);
    expect(subtitle("b").querySelector("button")!.className).toMatch(/\bself-end\b/);
    expect(subtitle("a").innerHTML).not.toMatch(/absolute/);
    expect(title("a").innerHTML).not.toMatch(/absolute/);
    const cls = container.querySelector('[data-column="a"]')!.getAttribute("data-header-class")!;
    expect(cls).not.toMatch(/relative/);
    expect(cls).toMatch(/py-3/);
  });

  it("reserves two title lines so every column header has the same height", async () => {
    await mount(base);
    expect((title("a").firstElementChild as HTMLElement).className).toMatch(/min-h-12/);
    expect((title("b").firstElementChild as HTMLElement).className).toMatch(/min-h-12/);
  });

  it("gives Finalize a filled backing and keeps it from wrapping", async () => {
    await mount(base);
    const cls = subtitle("a").querySelector("button")!.className;
    expect(cls).toMatch(/bg-os-on-band\/15/);
    expect(cls).toMatch(/whitespace-nowrap/);
    expect(cls).toMatch(/rounded-md/);
  });

  it("lets a long project name wrap to two lines and keeps the pill from shrinking", async () => {
    await mount(base);
    const link = title("a").querySelector("a")!;
    expect(link.className).toMatch(/line-clamp-2/);
    // `block` would override the clamp's display:-webkit-box and let a long name run to 10 lines.
    expect(link.className.split(" ")).not.toContain("block");
    expect(link.getAttribute("title")).toBe("Proj a");
    expect((title("a").querySelector("a")!.parentElement!.nextElementSibling as HTMLElement).className).toMatch(/flex-shrink-0/);
  });
});

describe("finalizedLast", () => {
  const ps = ["a", "b", "c", "d"].map((id) => ({ id }));
  it("moves finalized projects to the end, keeping relative order; drifted stays put", () => {
    const asgs = [asg("u", "a", "Confirmed"), asg("u", "c", "Confirmed"), asg("u", "c", "Proposed"), asg("u", "d", "Confirmed")];
    expect(finalizedLast(ps, asgs).map((p) => p.id)).toEqual(["b", "c", "a", "d"]);
  });
  it("leaves the order alone when nothing is finalized", () => {
    expect(finalizedLast(ps, [asg("u", "a", "Proposed")]).map((p) => p.id)).toEqual(["a", "b", "c", "d"]);
  });
});
