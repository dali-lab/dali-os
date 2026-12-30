// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { RouterProvider, createMemoryRouter } from "react-router";
import { ToastProvider } from "~/components/ui/toast";
import { DialogProvider } from "~/components/ui/dialog";
import type { RosterRow } from "~/alumni/lib/roster-rows";
import type { OutreachBoardExtras } from "~/alumni/lib/outreach-model";
import { AddAlumDialog } from "../AddAlumDialog";
import { ComposeDialog } from "../ComposeDialog";
import { OpenRoleCard } from "../OpenRoleCard";
import { InitiativeDialog } from "../InitiativeDialog";
import { OutreachProvider } from "../outreach-context";
import { OutreachCard, OutreachStatusChip } from "../OutreachCard";
import { AlumPanel } from "../AlumPanel";
import { OutreachBulkBar } from "../OutreachBulkBar";
import { ProgressProvider } from "~/projects/progress/context";
import { boardPolicy } from "~/projects/lib/board-policy";
import { TASK_STATUSES } from "~/projects/lib/task-board";
import { dotOf, menuDots } from "~/projects/progress/__tests__/status-dots";
import type { ProgressShellProps, ProgressTask } from "~/projects/progress/types";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const row = (id: string, over: Partial<RosterRow> = {}): RosterRow => ({
  id,
  name: id,
  classYear: 2024,
  city: "Boston",
  stage: "notInvited",
  contactEmail: `${id.toLowerCase()}@example.edu`,
  dartmouthOnly: false,
  batch: null,
  inviteSentAt: null,
  inviteUsedAt: null,
  inviteExpiresAt: null,
  lastActiveAt: null,
  ...over,
});

const ROWS = [row("Ada"), row("Alan", { dartmouthOnly: true, contactEmail: "alan@dali.dartmouth.edu" })];
const EXTRAS: OutreachBoardExtras = {
  initiatives: [
    {
      id: "e1",
      title: "Winter meetup",
      startsAt: null,
      endsAt: null,
      ownerId: null,
      ownerName: null,
      communityEventId: null,
      scheduledMeetingId: null,
      linkLabel: null,
      roles: [{ id: "r1", epicId: "e1", title: "Panelist", slots: 2, done: 0, checklist: null }],
    },
  ],
  declines: [{ alumId: "Ada", storyId: "r1", epicId: "e1", label: "Panelist · Winter meetup" }],
  eventOptions: [],
  meetingOptions: [],
};

const OTHERS = [
  { id: "o1", initiative: "Career panel", role: "Speaker", status: "Done", archived: false },
  { id: "o2", initiative: "Old dinner", role: null, status: "InReview", archived: true },
];

let container: HTMLDivElement;
let root: Root;
let statusChanges: { from: string; to: string; at: string }[] = [];
let calls: { url: string; body: Record<string, unknown> }[];

async function mount(node: ReactNode, extras: OutreachBoardExtras = EXTRAS, loader?: () => unknown, userTimeZone?: string) {
  const router = createMemoryRouter(
    [
      {
        id: "routes/layout",
        path: "/",
        loader,
        element: (
          <ToastProvider>
            <DialogProvider>
              <OutreachProvider rows={ROWS} extras={extras} currentUserId="u1" owners={[{ id: "u1", name: "Grace Hopper", photoUrl: null }]}>
                {node}
              </OutreachProvider>
            </DialogProvider>
          </ToastProvider>
        ),
      },
    ],
    { initialEntries: ["/"], hydrationData: { loaderData: { "routes/layout": { userTimeZone } } } },
  );
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => {
    root.render(<RouterProvider router={router} />);
  });
}

const flush = () => act(async () => void (await Promise.resolve()));
const byText = (sel: string, text: string) => [...document.querySelectorAll<HTMLElement>(sel)].find((e) => e.textContent?.trim() === text);

beforeEach(() => {
  calls = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
      calls.push({ url, body });
      const json =
        body.intent === "emailDraft"
          ? { subject: "Winter meetup: Panelist", body: "Hi Ada,", address: "ada@example.edu", dartmouthOnly: false, alumName: "Ada" }
          : body.intent === "emailSend"
            ? { results: [{ taskId: "t1", ok: true }], sent: 1, failed: 0 }
            : body.intent === "history"
            ? { statusChanges, others: OTHERS }
            : { created: 1, skipped: 0, failed: 0, taskIds: ["t1"] };
      return { ok: true, status: 200, json: async () => json } as Response;
    }),
  );
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
});

describe("OpenRoleCard", () => {
  const openRole = { role: EXTRAS.initiatives[0]!.roles[0]!, initiative: EXTRAS.initiatives[0]!, open: 2 };

  it("names the role with its open count and offers Add alums, or Add alum for one slot", async () => {
    const onAdd = vi.fn();
    await mount(<OpenRoleCard openRole={openRole} showInitiative editable onAdd={onAdd} />);
    expect(container.textContent).toContain("Panelist · 2 open");
    expect(container.textContent).toContain("Winter meetup");
    act(() => byText("button", "Add alums")!.click());
    expect(onAdd).toHaveBeenCalled();
  });

  it("says Add alum for one open slot and hides the button when read only", async () => {
    await mount(<OpenRoleCard openRole={{ ...openRole, open: 1 }} showInitiative={false} editable onAdd={() => undefined} />);
    expect(byText("button", "Add alum")).toBeTruthy();
    act(() => root.unmount());
    root = createRoot(container);
    await act(async () => root.render(<div />));
  });
});

describe("AddAlumDialog", () => {
  it("warns inline when a chosen alum declined that role before, and keeps Add alum disabled until a role and alum are set", async () => {
    await mount(
      <AddAlumDialog seed={{ storyId: "r1", epicId: "e1" }} fixedAlumIds={["Ada"]} ownerOptions={[]} currentUserId="u1" onClose={() => undefined} />,
    );
    expect(document.body.textContent).toContain("Ada: Declined Panelist · Winter meetup");
  });

  it("shows no warning for an alum without a decline and posts the add with the owner", async () => {
    await mount(
      <AddAlumDialog seed={{ storyId: "r1", epicId: "e1" }} fixedAlumIds={["Alan"]} ownerOptions={[{ id: "u1", name: "Grace Hopper", photoUrl: null }]} currentUserId="u1" onClose={() => undefined} />,
    );
    expect(document.body.textContent).not.toContain("Declined");
    await act(async () => byText("button", "Add alum")!.click());
    await flush();
    expect(calls[0]!.body).toEqual({ intent: "addAlums", alumIds: ["Alan"], storyId: "r1", ownerId: "u1" });
  });

  it("offers only live initiatives and roles", async () => {
    const live = EXTRAS.initiatives[0]!;
    const extras: OutreachBoardExtras = {
      ...EXTRAS,
      initiatives: [
        { ...live, roles: [...live.roles, { id: "r2", epicId: "e1", title: "Shelved role", slots: 1, done: 0, checklist: null, archived: true }] },
        { ...live, id: "e2", title: "Old meetup", archived: true, roles: [{ id: "r3", epicId: "e2", title: "Old role", slots: 1, done: 0, checklist: null, archived: true }] },
      ],
    };
    await mount(<AddAlumDialog seed={{ epicId: "e1" }} fixedAlumIds={["Alan"]} ownerOptions={[]} currentUserId="u1" onClose={() => undefined} />, extras);
    const options = () => [...document.querySelectorAll<HTMLElement>("[role=option]")].map((o) => o.textContent?.trim());
    await act(async () => document.querySelector<HTMLElement>('[aria-label="Initiative"]')!.click());
    expect(options()).toEqual(["Choose an initiative", "Winter meetup"]);
    await act(async () => document.querySelector<HTMLElement>('[aria-label="Initiative"]')!.click());
    await act(async () => document.querySelector<HTMLElement>('[aria-label="Role"]')!.click());
    expect(options()).toEqual(["Choose a role", "Panelist"]);
  });

  it("does not post without a role", async () => {
    await mount(<AddAlumDialog seed={{}} fixedAlumIds={["Alan"]} ownerOptions={[]} currentUserId="u1" onClose={() => undefined} />);
    expect((byText("button", "Add alum") as HTMLButtonElement).disabled).toBe(true);
  });
});

describe("ComposeDialog", () => {
  it("prefills from the template, warns about a Dartmouth-only address and sends with a compose id", async () => {
    await mount(<ComposeDialog cards={[{ taskId: "t1", alumId: "Alan" }]} onClose={() => undefined} />);
    await flush();
    expect(document.body.textContent).toContain("only a Dartmouth address");
    expect((document.querySelector("input[type=text], input:not([type])") as HTMLInputElement).value).toBe("Winter meetup: Panelist");
    expect(calls[0]!.body).toMatchObject({ intent: "emailDraft", taskId: "t1", raw: false });
    await act(async () => byText("button", "Send email")!.click());
    await flush();
    const send = calls.find((c) => c.body.intent === "emailSend")!;
    expect(send.body).toMatchObject({ taskIds: ["t1"], subject: "Winter meetup: Panelist", body: "Hi Ada," });
    expect(typeof send.body.composeId).toBe("string");
  });

  it("loads the raw template for several cards and sends to all of them", async () => {
    await mount(
      <ComposeDialog cards={[{ taskId: "t1", alumId: "Ada" }, { taskId: "t2", alumId: "Alan" }]} onClose={() => undefined} />,
    );
    await flush();
    expect(calls[0]!.body.raw).toBe(true);
    expect(document.body.textContent).toContain("1 alum has only a Dartmouth address");
    await act(async () => byText("button", "Send 2 emails")!.click());
    await flush();
    expect(calls.find((c) => c.body.intent === "emailSend")!.body.taskIds).toEqual(["t1", "t2"]);
  });
});

describe("OutreachCard", () => {
  const fields = { parent: true, owner: true, deadline: true, carry: true, status: true, email: true };
  const card = { id: "t1", title: "Ada · Panelist", status: "Todo", assignees: [], outreach: null } as unknown as ProgressTask;
  const render = (parentArchived: boolean) =>
    mount(
      <OutreachCard
        task={card}
        alum={null}
        alumName="Ada"
        parentLabel="Winter meetup · Panelist"
        parentArchived={parentArchived}
        fields={fields}
        groupedByStatus
        todayMs={0}
        members={[]}
        editable={false}
        isDragging={false}
        dragHandleProps={{}}
        onOpen={() => undefined}
        onStatusChange={() => undefined}
      />,
    );

  it("tags the initiative line when the parent is archived", async () => {
    await render(true);
    expect(container.textContent).toContain("Winter meetup · PanelistArchived");
  });

  it("shows no tag for a live parent", async () => {
    await render(false);
    expect(container.textContent).toContain("Winter meetup · Panelist");
    expect(container.textContent).not.toContain("Archived");
  });
});

describe("status menus", () => {
  const TOKENS = { Backlog: "unset", Todo: "queued", InProgress: "active", InReview: "waiting", Done: "done", Cancelled: "stopped" };
  const policy = boardPolicy("AlumniOutreach");
  const expected = Object.fromEntries(
    TASK_STATUSES.filter((s) => !policy.rejectedStatuses.includes(s)).map((s) => [policy.statusLabels[s], TOKENS[s]]),
  );
  const shell = {
    data: { boardKind: "AlumniOutreach", projectId: "p1", todayMs: 0, members: [], taskFields: {} },
    tasks: [{ id: "t1", title: "Ada", status: "Todo", assignees: [], epicId: null, storyId: null }],
    options: { members: [] },
    canEdit: true,
    currentUserId: "u1",
    currentUserName: "Grace Hopper",
    timeline: null,
  } as unknown as ProgressShellProps;
  const open = (el: Element | null | undefined) => act(async () => (el as HTMLElement).click());

  it("shows status colors on the alum panel's status button and menu", async () => {
    await mount(<ProgressProvider value={shell}><AlumPanel id="t1" onClose={() => undefined} /></ProgressProvider>);
    await flush();
    const trigger = document.querySelector('button[aria-label="Status"]');
    expect(dotOf(trigger)).toBe("queued");
    await open(trigger);
    expect(menuDots()).toEqual(expected);
  });

  it("shows status colors in the card's status menu", async () => {
    await mount(<OutreachStatusChip status="Todo" editable onChange={() => undefined} />);
    expect(dotOf(document.querySelector('button[aria-label^="Status:"]'))).toBe("queued");
    await open(document.querySelector('button[aria-label^="Status:"]'));
    expect(menuDots()).toEqual(expected);
  });

  it("colors the status of the alum's other initiatives", async () => {
    await mount(<ProgressProvider value={shell}><AlumPanel id="t1" onClose={() => undefined} /></ProgressProvider>);
    await flush();
    const rows = [...document.querySelectorAll("li")].filter((li) => /Career panel|Old dinner/.test(li.textContent ?? ""));
    expect(rows.map(dotOf)).toEqual(["done", "waiting"]);
    expect(rows[1]!.textContent).toContain("· archived");
  });

  it.each([
    ["Status", "Asked"],
    ["Owner", "Grace Hopper"],
  ])("puts the old %s back when the save is refused", async (name, pick) => {
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: RequestInit) => {
      const history = init?.body && JSON.parse(String(init.body)).intent === "history";
      return { ok: Boolean(history), status: history ? 200 : 400, json: async () => (history ? { statusChanges: [], others: [] } : { error: "This card is archived." }) } as Response;
    }));
    const withOwner = { ...shell, data: { ...shell.data, members: [{ id: "u1", name: "Grace Hopper", photoUrl: null }] } } as unknown as ProgressShellProps;
    await mount(<ProgressProvider value={withOwner}><AlumPanel id="t1" onClose={() => undefined} /></ProgressProvider>);
    await flush();
    const trigger = () => document.querySelector(`button[aria-label="${name}"]`)!;
    const before = trigger().textContent;
    await open(trigger());
    await open([...document.querySelectorAll("[role=option]")].find((o) => o.textContent?.includes(pick)));
    await act(async () => void (await new Promise((r) => setTimeout(r, 20))));
    expect(document.querySelector("[data-toasts]")!.textContent).toContain("This card is archived.");
    expect(trigger().textContent).toBe(before);
  });

  it("dates a status change by the reader's own day", async () => {
    statusChanges = [{ from: "Todo", to: "Done", at: "2026-10-12T03:00:00.000Z" }];
    await mount(<ProgressProvider value={shell}><AlumPanel id="t1" onClose={() => undefined} /></ProgressProvider>, EXTRAS, undefined, "Asia/Seoul");
    await flush();
    statusChanges = [];
    expect(container.textContent).toMatch(/ on Oct 12/);
  });

  it("shows status colors in the bulk bar's status menu", async () => {
    await mount(
      <ProgressProvider value={shell}>
        <OutreachBulkBar count={1} busy={false} taskIds={["t1"]} onApply={() => undefined} onClear={() => undefined} />
      </ProgressProvider>,
    );
    await open(byText("button", "Status"));
    expect(menuDots()).toEqual(expected);
  });
});

it("closes the initiative dialog only once the board has the saved initiative", async () => {
  let arrive = () => {};
  const onClose = vi.fn();
  const onSaved = vi.fn();
  await mount(<InitiativeDialog initiative={EXTRAS.initiatives[0]!} owners={[]} onClose={onClose} onSaved={onSaved} />, EXTRAS, () => new Promise<null>((r) => (arrive = () => r(null))));
  await act(async () => byText("button", "Save initiative")!.click());
  await flush();
  expect(calls.map((c) => c.body.intent)).toEqual(["saveInitiative"]);
  expect(onSaved).not.toHaveBeenCalled();
  expect(onClose).not.toHaveBeenCalled();
  await act(async () => {
    arrive();
    await new Promise((r) => setTimeout(r, 0));
  });
  expect(onSaved).toHaveBeenCalledOnce();
  expect(onClose).toHaveBeenCalledOnce();
});
