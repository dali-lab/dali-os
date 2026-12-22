// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { RouterProvider, createMemoryRouter } from "react-router";
import { DialogProvider } from "~/components/ui/dialog";
import { ToastProvider } from "~/components/ui/toast";
import type { RosterRow } from "~/alumni/lib/roster-rows";
import { AlumniPage, type AlumniOutreachData } from "../AlumniPage";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const row = (id: string, over: Partial<RosterRow> = {}): RosterRow => ({
  id,
  name: id,
  classYear: 2024,
  city: null,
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

const ROWS = [
  row("Ada", { classYear: 2022, stage: "onboarded", lastActiveAt: "2026-11-20T12:00:00.000Z" }),
  row("Grace", { stage: "invited", batch: "2026-11", inviteSentAt: "2026-11-10T12:00:00.000Z" }),
  row("Alan", { stage: "notInvited", contactEmail: "alan@dali.dartmouth.edu", dartmouthOnly: true }),
  row("Edsger", { stage: "linkExpired", batch: "2026-10", inviteSentAt: "2026-10-01T12:00:00.000Z", inviteExpiresAt: "2026-10-10T12:00:00.000Z" }),
];

const OUTREACH: AlumniOutreachData = {
  board: null,
  extras: { initiatives: [], declines: [], eventOptions: [], meetingOptions: [] },
  currentUserId: "u1",
  owners: [],
};

let container: HTMLDivElement;
let root: Root;
let fetchMock: ReturnType<typeof vi.fn>;

async function render(url = "/core/alumni?tab=roster") {
  const router = createMemoryRouter(
    [
      {
        path: "/core/alumni",
        element: (
          <ToastProvider>
            <DialogProvider>
              <AlumniPage rows={ROWS} outreach={OUTREACH} />
            </DialogProvider>
          </ToastProvider>
        ),
      },
    ],
    { initialEntries: [url] },
  );
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => {
    root.render(<RouterProvider router={router} />);
  });
  return router;
}

const text = () => container.textContent ?? "";
const names = () => [...container.querySelectorAll("[data-testid=roster-name]")].map((e) => e.textContent);
const stageChip = (label: string) =>
  [...container.querySelectorAll<HTMLButtonElement>("[aria-label='Filter by stage'] button")].find((b) => b.textContent!.startsWith(label))!;
const buttonOrNull = (label: string) => [...container.querySelectorAll("button")].find((b) => b.textContent?.trim() === label) ?? null;
const button = (label: string) => buttonOrNull(label)!;
const click = (el: Element) => act(async () => el.dispatchEvent(new MouseEvent("click", { bubbles: true })));

beforeEach(() => {
  fetchMock = vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ toSend: 1, personal: 1, dartmouthOnly: 1, noAddress: 0, alreadyInvited: 0, eligible: 2, skippedNotInvitable: 2, subject: "Join", bodyText: "Hi" }) }));
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

describe("Alumni page", () => {
  it("opens on the Outreach tab by default", async () => {
    await render("/core/alumni");
    expect(text()).toContain("Outreach is not available");
    expect(container.querySelector("table")).toBeNull();
  });

  it("shows the roster on ?tab=roster with each stage count in the strip", async () => {
    await render();
    expect(names()).toEqual(["Ada", "Alan", "Edsger", "Grace"]);
    expect(stageChip("Not invited").textContent).toContain("1");
    expect(stageChip("Onboarded").textContent).toContain("1");
    expect(stageChip("Link expired").textContent).toContain("1");
  });

  it("marks an alum whose only address is a Dartmouth one", async () => {
    await render();
    expect(text()).toContain("Dartmouth address only");
    expect(text()).toContain("alan@dali.dartmouth.edu");
  });

  it("filters by a stage chip and clears it on a second click", async () => {
    await render();
    await click(stageChip("Invited"));
    expect(names()).toEqual(["Grace"]);
    await click(stageChip("Invited"));
    expect(names()).toHaveLength(4);
  });

  it("says which stage and search match nobody and clears each on its own", async () => {
    await render("/core/alumni?tab=roster&stage=linkExpired&q=zzz");
    expect(names()).toEqual([]);
    expect(text()).toContain("No alumni with expired links match “zzz”");
    expect(container.querySelector("[data-empty-state-art=search]")).not.toBeNull();
    await click(button("Clear search"));
    expect(names()).toEqual(["Edsger"]);
  });

  it("offers Show every stage when only a stage is on and nobody is in it", async () => {
    await render("/core/alumni?tab=roster&stage=signedIn");
    expect(text()).toContain("No alumni who signed in");
    expect(buttonOrNull("Clear search")).toBeNull();
    await click(button("Show every stage"));
    expect(names()).toHaveLength(4);
  });

  it("offers only Clear search when a query matches nobody and no stage is on", async () => {
    await render("/core/alumni?tab=roster&q=zzz");
    expect(text()).toContain("No alumni match “zzz”");
    expect(buttonOrNull("Show every stage")).toBeNull();
  });

  it("shows last sign-in as Never when there is none", async () => {
    await render();
    expect(text()).toContain("Never");
    expect(text()).toContain("Nov 20, 2026");
  });

  it("sorts by a column header", async () => {
    await render();
    await click(container.querySelector("th[aria-sort] button[type=button]:not([aria-label])")!.closest("th")!.querySelector("button")!);
    expect(names()[0]).toBe("Grace");
  });

  it("offers a bulk bar for a selection with the sends that fit it", async () => {
    await render();
    const boxes = [...container.querySelectorAll<HTMLInputElement>("tbody input[type=checkbox]")];
    await click(boxes.find((b) => b.getAttribute("aria-label") === "Select Alan")!);
    await click(boxes.find((b) => b.getAttribute("aria-label") === "Select Edsger")!);
    await click(boxes.find((b) => b.getAttribute("aria-label") === "Select Ada")!);
    const bar = container.querySelector("[data-testid=roster-bulk-bar]")!;
    expect(bar.textContent).toContain("3 selected");
    expect(bar.textContent).toContain("Send invite");
    expect(bar.textContent).toContain("Send new link");
    expect(bar.textContent).toContain("Set batch");
    expect(bar.textContent).toContain("Copy emails");
    const note = [...bar.querySelectorAll("span")].find((el) => el.textContent === "1 row not eligible for a send")!;
    expect(note.className).toContain("text-muted-foreground");
  });

  it("selects a range with shift-click and every shown row with Cmd+A", async () => {
    await render();
    const box = (name: string) => container.querySelector<HTMLInputElement>(`tbody input[aria-label="Select ${name}"]`)!;
    await click(box("Ada"));
    await act(async () => box("Edsger").dispatchEvent(new MouseEvent("click", { bubbles: true, shiftKey: true })));
    const bar = () => container.querySelector("[data-testid=roster-bulk-bar]");
    expect(bar()!.textContent).toContain("3 selected");
    expect(box("Grace").checked).toBe(false);
    await act(async () => window.dispatchEvent(new KeyboardEvent("keydown", { key: "a", metaKey: true, cancelable: true })));
    expect(bar()!.textContent).toContain("4 selected");
  });

  it("sends new links for the rows that need one", async () => {
    await render();
    const boxes = [...container.querySelectorAll<HTMLInputElement>("tbody input[type=checkbox]")];
    await click(boxes.find((b) => b.getAttribute("aria-label") === "Select Edsger")!);
    const button = [...container.querySelectorAll("[data-testid=roster-bulk-bar] button")].find((b) => b.textContent === "Send new link")!;
    await click(button);
    const call = fetchMock.mock.calls.find((c) => c[0] === "/api/alumni-roster")!;
    expect(JSON.parse((call[1] as RequestInit).body as string)).toEqual({ intent: "newLinks", userIds: ["Edsger"] });
  });

  it("opens the send dialog with the Dartmouth-only switch off and previews counts", async () => {
    await render();
    const boxes = [...container.querySelectorAll<HTMLInputElement>("tbody input[type=checkbox]")];
    await click(boxes.find((b) => b.getAttribute("aria-label") === "Select Alan")!);
    await click([...container.querySelectorAll("[data-testid=roster-bulk-bar] button")].find((b) => b.textContent === "Send invite")!);
    await act(async () => {
      await new Promise((r) => setTimeout(r, 300));
    });
    const dialog = document.querySelector("[role=dialog]")!;
    expect(dialog.textContent).toContain("Send invites");
    expect((dialog.querySelector("input[role=switch]") as HTMLInputElement).checked).toBe(false);
    const sent = JSON.parse((fetchMock.mock.calls[0]![1] as RequestInit).body as string);
    expect(sent).toMatchObject({ intent: "preview", userIds: ["Alan"], includeDartmouthOnly: false });
    expect(dialog.textContent).toContain("Send 1 invite");
  });
});
