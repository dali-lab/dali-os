// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";

const confirm = vi.fn();
const toast = { success: vi.fn(), error: vi.fn(), info: vi.fn() };
const dialog = { confirm };
vi.mock("react-router", () => ({
  Link: ({ children }: { children: React.ReactNode }) => <a>{children}</a>,
  useRevalidator: () => ({ revalidate: vi.fn(), state: "idle" }),
}));
vi.mock("~/hooks/useQueuedSearchParams", () => ({ useQueuedSearchParams: () => [new URLSearchParams(), vi.fn()] }));
vi.mock("~/components/ui/dialog", () => ({ useDialog: () => dialog }));
vi.mock("~/components/ui/toast", () => ({ useToast: () => toast }));
vi.mock("~/hooks/useEventStream", () => ({ useEventStream: () => {} }));
vi.mock("~/components/side-panel/use-side-panel", () => ({ useRecordPanel: () => ({ open: vi.fn() }) }));
vi.mock("../BidSidePanel", () => ({ BidSidePanel: () => null }));
const addFlow = vi.hoisted(() => ({
  props: null as null | { members: { userId: string }[]; onStaffToProject: (userId: string, projectId: string) => void },
}));
vi.mock("../AddMemberFlow", () => ({
  AddMemberFlow: (props: NonNullable<typeof addFlow.props>) => {
    addFlow.props = props;
    return null;
  },
}));
const filters = vi.hoisted(() => ({ props: null as null | { search: { onChange: (v: string) => void } } }));
vi.mock("../StaffingFilters", () => ({
  StaffingFilters: (props: { search: { onChange: (v: string) => void }; end: React.ReactNode }) => {
    filters.props = props;
    return props.end;
  },
}));
vi.mock("../TermSetup", () => ({ TermSetup: () => null }));
vi.mock("../FinalizeModal", () => ({ FinalizeModal: () => null }));
vi.mock("../FinalizeAllModal", () => ({ FinalizeAllModal: () => null }));
import { renderDom, click } from "~/test-utils/render";
import type { Assignment, MemberInput } from "../../lib/staffing-board";
import { StaffingBoard } from "../StaffingBoard";

const member = (userId: string, firstName: string, lastName: string): MemberInput => ({
  userId,
  firstName,
  lastName,
  email: null,
  photoUrl: null,
  isAdmin: false,
  coreTitles: [],
  preferences: [],
  bidFields: [],
  domainLevels: [{ domainId: "d1", domainName: "Data Dev", level: "P1" }],
});
const row = (userId: string, projectId: string, status: Assignment["status"]): Assignment => ({
  userId,
  projectId,
  domainId: "d1",
  level: "P1",
  status,
});
const members = [member("u1", "Ada", "Lovelace"), member("u2", "Alan", "Turing")];

function Board({ assignments, canManage = true, outsideDomain }: { assignments: Assignment[]; canManage?: boolean; outsideDomain?: MemberInput[] }) {
  return (
    <StaffingBoard
      cycleId="c1"
      termId="t1"
      terms={[]}
      domains={[{ id: "d1", name: "Data Dev" }]}
      selectedDomainId=""
      projects={[
        { id: "p1", name: "Atlas", status: "Active" },
        { id: "p2", name: "Beacon", status: "Active" },
      ]}
      members={members}
      outsideDomain={outsideDomain}
      initialAssignments={assignments}
      cardOrder={NO_ORDER}
      projectNames={{ p1: "Atlas", p2: "Beacon" }}
      domainNames={{ d1: "Data Dev" }}
      waitlist={[]}
      possibleHires={[]}
      canManage={canManage}
      pisByProject={{}}
      coreMembers={[]}
    />
  );
}
const NO_ORDER: { userId: string; columnKey: string; sortKey: number }[] = [];

let saves: { url: string; body: Record<string, unknown> }[];
let respond: (url: string) => Response | Promise<Response>;
beforeEach(() => {
  saves = [];
  respond = () => Response.json({ ok: true });
  confirm.mockReset().mockResolvedValue(true);
  toast.error.mockReset();
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    if (!init?.method) return Response.json({ overrides: {}, externalMentors: [] });
    saves.push({ url, body: JSON.parse(String(init.body)) });
    return respond(url);
  });
});
afterEach(() => vi.unstubAllGlobals());

async function mount(assignments: Assignment[]) {
  let view!: ReturnType<typeof renderDom>;
  await act(async () => {
    view = renderDom(<Board assignments={assignments} />);
  });
  return view;
}

const byLabel = (label: string) => document.body.querySelector<HTMLElement>(`[aria-label="${label}"]`)!;
const menuItem = (text: string) =>
  [...document.body.querySelectorAll<HTMLElement>("[role='menuitem']")].find((el) => el.textContent === text)!;
const column = (name: string) =>
  [...document.body.querySelectorAll<HTMLElement>("[data-testid='board-column']")].find((c) =>
    c.textContent?.startsWith(name),
  )!;

async function choose(...path: string[]) {
  click(byLabel("Actions for Ada Lovelace"));
  for (const step of path.slice(0, -1)) click(menuItem(step));
  await act(async () => menuItem(path[path.length - 1]).click());
}

describe("StaffingBoard moves", () => {
  it("asks before moving someone off a project they were finalized on", async () => {
    await mount([row("u1", "p1", "Confirmed")]);
    confirm.mockResolvedValue(false);
    await choose("Move to", "Beacon");
    expect(confirm).toHaveBeenCalledWith(
      expect.objectContaining({ title: "Move Ada Lovelace from Atlas to Beacon?" }),
    );
    expect(saves).toEqual([]);
    expect(column("Atlas").textContent).toContain("Ada Lovelace");
  });

  it("moves a proposed placement without asking", async () => {
    await mount([row("u1", "p1", "Proposed")]);
    await choose("Move to", "Beacon");
    expect(confirm).not.toHaveBeenCalled();
    expect(saves[0].body).toMatchObject({ userId: "u1", projectId: "p2", fromProjectId: "p1" });
    expect(column("Beacon").textContent).toContain("Ada Lovelace");
  });

  it("puts the person back and names them when the save fails, keeping edits that arrived meanwhile", async () => {
    let answer!: (ok: boolean) => void;
    confirm.mockImplementation(() => new Promise<boolean>((resolve) => (answer = resolve)));
    respond = () => Response.json({ error: "The term is closed." }, { status: 409 });
    const view = await mount([row("u1", "p1", "Confirmed")]);
    await choose("Move to", "Beacon");

    await act(async () => view.rerender(<Board assignments={[row("u1", "p1", "Confirmed"), row("u2", "p2", "Proposed")]} />));
    await act(async () => answer(true));

    expect(toast.error).toHaveBeenCalledWith("Couldn't move Ada Lovelace. The term is closed.");
    expect(column("Atlas").textContent).toContain("Ada Lovelace");
    expect(column("Beacon").textContent).toContain("Alan Turing");
    expect(column("Beacon").textContent).not.toContain("Ada Lovelace");
  });

  it("places someone on a second project and leaves the first alone", async () => {
    await mount([row("u1", "p1", "Confirmed")]);
    await choose("Also place on", "Beacon");
    expect(saves[0].body).toMatchObject({ userId: "u1", projectId: "p2" });
    expect(saves[0].body).not.toHaveProperty("fromProjectId");
    expect(column("Atlas").textContent).toContain("Ada Lovelace");
    expect(column("Beacon").textContent).toContain("Ada Lovelace");
  });
});

describe("StaffingBoard edits", () => {
  it("reports a role that didn't save", async () => {
    await mount([row("u1", "p1", "Proposed")]);
    respond = () => Response.json({}, { status: 500 });
    click(byLabel("Role for Ada Lovelace: mentee"));
    await act(async () => (document.body.querySelector("[role='option']") as HTMLElement).click());
    expect(saves[0].body).toEqual({ cycleId: "c1", userId: "u1", isMentor: true });
    expect(toast.error).toHaveBeenCalledWith("Couldn't change Ada Lovelace's role. Try again.");
    expect(byLabel("Role for Ada Lovelace: mentee")).not.toBeNull();
  });

  it("confirms a promotion before saving it", async () => {
    await mount([row("u1", "p1", "Proposed")]);
    confirm.mockResolvedValue(false);
    click(byLabel("Data Dev P1 for Ada Lovelace"));
    await act(async () => byLabel("P2, promotion").click());
    expect(confirm).toHaveBeenCalledWith(expect.objectContaining({ title: "Promote Ada Lovelace to P2 in Data Dev?" }));
    expect(saves).toEqual([]);
  });

  it("won't drop someone's only domain on a project", async () => {
    await mount([row("u1", "p1", "Proposed")]);
    click(byLabel("Data Dev P1 for Ada Lovelace"));
    await act(async () => (document.body.querySelector("input[type='checkbox']") as HTMLElement).click());
    expect(toast.error).toHaveBeenCalledWith(expect.stringContaining("Ada Lovelace needs at least one domain"));
    expect(saves).toEqual([]);
  });
});

describe("StaffingBoard columns", () => {
  it("shows each project's state, and a line for a column with no one in it", async () => {
    await mount([row("u1", "p1", "Confirmed")]);
    expect(column("Atlas").textContent).toContain("Finalized");
    expect(column("Beacon").textContent).toContain("Not finalized");
    expect(column("Beacon").textContent).toContain("No one placed yet.");
  });

  it("says no one matches in a column and, when no column has anyone, offers to clear", async () => {
    await mount([row("u1", "p1", "Confirmed"), row("u2", "p2", "Confirmed")]);
    act(() => filters.props!.search.onChange("ada"));
    expect(column("Beacon").textContent).toContain("No one here matches.");
    act(() => filters.props!.search.onChange("zzz"));
    expect(document.body.querySelector("[data-no-results]")!.textContent).toContain("No one matches");
    act(() => [...document.body.querySelectorAll("button")].find((b) => b.textContent === "Clear filters")!.click());
    expect(document.body.querySelector("[data-no-results]")).toBeNull();
    expect(column("Atlas").textContent).toContain("Ada Lovelace");
  });

  it("gives read-only viewers no controls", async () => {
    await act(async () => {
      renderDom(<Board assignments={[row("u1", "p1", "Proposed")]} canManage={false} />);
    });
    expect(column("Atlas").querySelectorAll("button")).toHaveLength(0);
    expect(document.body.textContent).not.toContain("Finalize projects");
  });
});

describe("Add member while a domain filter is on", () => {
  it("finds and places someone the filter hides, without a card for them", async () => {
    const hidden = { ...member("u3", "Mary", "Jackson"), domainLevels: [{ domainId: "d2", domainName: "Design", level: "P2" as const }] };
    await act(async () => void renderDom(<Board assignments={[]} outsideDomain={[hidden]} />));
    expect(addFlow.props!.members.map((m) => m.userId)).toEqual(["u1", "u2", "u3"]);
    expect(document.body.textContent).not.toContain("Mary Jackson");
    await act(async () => addFlow.props!.onStaffToProject("u3", "p1"));
    expect(toast.error).not.toHaveBeenCalled();
    expect(saves[0].body).toMatchObject({ userId: "u3", projectId: "p1" });
  });
});
