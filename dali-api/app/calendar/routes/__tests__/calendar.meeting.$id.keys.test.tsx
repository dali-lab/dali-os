// @vitest-environment jsdom
//
// The check-in card and the attendance roster are siblings in the Attendance
// section, and both are keyed by the occurrence so their state doesn't carry
// across occurrences. While those two keys were identical, every re-render
// re-created the check-in card and left the node it replaced behind: React
// indexes existing keyed children by key, so the duplicate hid the card's own
// fiber from both the match and the cleanup. The card and its QR piled up down
// the page as attendance came in — in production one meeting reached nine
// copies. This drives the page through real re-renders and asserts one of each
// survives.
import { describe, it, expect, afterEach, vi } from "vitest";

// The route module pulls the whole server stack in at import time; the
// component under test needs none of it.
vi.mock("~/lib/db.server", () => ({ prisma: {} }));
vi.mock("~/lib/auth", () => ({ requireAuth: vi.fn(), redirectToPortalUnlessLabMember: vi.fn(async () => null) }));
vi.mock("~/lib/login-next", () => ({ redirectToLogin: vi.fn() }));
vi.mock("~/lib/roles", () => ({ getUserRoles: vi.fn(), isProjectMember: vi.fn() }));
vi.mock("~/wallet/lib/wallet-token.server", () => ({ walletTokensConfigured: vi.fn() }));
vi.mock("~/lib/display-scan.server", () => ({
  getActiveDisplayScan: vi.fn(),
  startDisplayScan: vi.fn(),
  stopDisplayScan: vi.fn(),
}));
vi.mock("qrcode", () => ({ default: { toString: vi.fn() } }));

import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createRoutesStub, useNavigate } from "react-router";
import { DialogProvider } from "~/components/ui/dialog";
import { ToastProvider } from "~/components/ui/toast";
import CalendarMeetingPage from "../calendar.meeting.$id";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const OCCURRENCE = "2026-09-30T13:00:00.000Z";

function panel(status: "Here" | null) {
  return {
    meetingId: "meeting-1",
    meetingTitle: "Check-in",
    occurrenceStart: OCCURRENCE,
    startIso: OCCURRENCE,
    endIso: "2026-09-30T14:00:00.000Z",
    viewerId: "organizer-1",
    selfCheckIn: true,
    canMark: true,
    canSeeTimes: true,
    isCoreOrAdmin: false,
    isOrganizer: true,
    canChangeNow: true,
    changeWindowEndsAt: "2026-10-07T14:00:00.000Z",
    rows: [
      {
        userId: "u1",
        name: "Stephanie Xu",
        photoUrl: null,
        optional: false,
        status,
        late: false,
        reason: null,
        source: status ? ("SelfCheckIn" as const) : null,
        markedByUserId: status ? "u1" : null,
        markedByName: status ? "Stephanie Xu" : null,
        markedAfterMeeting: false,
        checkedInAt: null,
        arrivedAt: null,
        markedAt: null,
        lastChange: null,
        before: null,
      },
    ],
    optionalUserIds: [] as string[],
    pendingRequests: [],
    names: { u1: "Stephanie Xu" } as Record<string, string>,
  };
}

let container: HTMLDivElement;
let root: Root;

const LOADER_DATA = {
  meetingId: "meeting-1",
  meetingLabel: "AI Learning Platform — 26F Project Check-in",
  typeLabel: "Team",
  isCoreMeeting: false,
  organizerName: "Madison Dunaway",
  selectedAtIso: OCCURRENCE,
  occurrenceStart: OCCURRENCE,
  prevOccurrence: null,
  nextOccurrence: null,
  location: null,
  description: null,
  notePageId: "note-1",
  canOpenNote: true,
  whiteboardPageId: null,
  canAddWhiteboard: false,
  hasType: true,
  canAddNote: false,
  canSetProject: false,
  projectId: null,
  projectName: null,
  meetingType: "Team",
  meetingUrl: null,
  canManage: true,
  canInvite: false,
  // `busyWith: null` leaves that banner's slot empty, which is what sends this
  // section's children down React's keyed-map path. `on: true` gives the test a
  // button that re-renders the page without opening a dialog or a modal.
  ipadScan: { on: true, busyWith: null, ended: false },
  selfCheckIn: true,
  canEnableSelfCheckIn: false,
  canDisableSelfCheckIn: false,
  panel: panel("Here"),
  viewerInvited: true,
  viewerPresent: true,
  checkInUrl: "https://os.test/calendar/check-in/meeting-1",
  checkInQrSvg: "<svg></svg>",
  walletConfigured: false,
  proposals: [] as { id: string; proposedStartIso: string; proposerName: string }[],
};

async function mount(
  overrides: Partial<typeof LOADER_DATA> = {},
  proposalAction: (args: { request: Request }) => unknown = () => ({ ok: true }),
) {
  const Stub = createRoutesStub([
    {
      path: "/calendar/meeting/:id",
      loader: () => ({ ...LOADER_DATA, ...overrides }),
      action: () => ({ ok: true }),
      Component: CalendarMeetingPage,
    },
    { path: "/api/scheduled-meetings/:id/proposal", action: proposalAction },
  ]);
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => {
    root.render(
      createElement(
        ToastProvider,
        null,
        createElement(
          DialogProvider,
          null,
          createElement(Stub, { initialEntries: ["/calendar/meeting/meeting-1"] }),
        ),
      ),
    );
  });
}

/** One per rendered CheckInPanel. */
function checkInCards() {
  return [...container.querySelectorAll("h3")].filter(
    (h) => h.textContent?.trim() === "Self check-in",
  ).length;
}

/** One per rendered attendance panel. */
function rosterNames() {
  return [...container.querySelectorAll("*")].filter(
    (el) => el.children.length === 0 && el.textContent?.trim() === "Stephanie Xu",
  ).length;
}

function ipadButton(): HTMLButtonElement {
  const btn = [...container.querySelectorAll("button")].find((b) =>
    b.textContent?.includes("attendance tracking from iPad"),
  );
  if (!btn) throw new Error("iPad tracking button not rendered");
  return btn as HTMLButtonElement;
}

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe("meeting page attendance section", () => {
  it("keeps one check-in card and one roster across re-renders", async () => {
    await mount();
    expect(checkInCards()).toBe(1);
    expect(rosterNames()).toBe(1);

    // A fetcher round-trip re-renders the page the way marking attendance does.
    for (let i = 0; i < 3; i++) {
      await act(async () => {
        ipadButton().click();
      });
    }

    expect(checkInCards()).toBe(1);
    expect(rosterNames()).toBe(1);
  });

  it("starts the check-in card fresh on another meeting at the same time", async () => {
    let go!: (to: string) => void;
    const Page = () => {
      const navigate = useNavigate();
      go = (to) => void navigate(to);
      return createElement(CalendarMeetingPage);
    };
    const Stub = createRoutesStub([
      {
        path: "/calendar/meeting/:id",
        loader: ({ params }) => ({
          ...LOADER_DATA,
          meetingId: params.id,
          viewerPresent: params.id === "meeting-1",
          panel: { ...panel("Here"), startIso: new Date().toISOString(), endIso: new Date(Date.now() + 3_600_000).toISOString() },
        }),
        Component: Page,
      },
    ]);
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () =>
      root.render(
        createElement(
          ToastProvider,
          null,
          createElement(DialogProvider, null, createElement(Stub, { initialEntries: ["/calendar/meeting/meeting-1"] })),
        ),
      ),
    );
    const checkInButton = () => [...container.querySelectorAll("button")].find((b) => b.textContent === "Check in");
    expect(checkInButton()).toBeUndefined();
    await act(async () => go("/calendar/meeting/meeting-2"));
    expect(checkInButton()).toBeTruthy();
  });

  it("shows the panel's here count for the occurrence", async () => {
    await mount({ panel: panel(null) });
    expect(container.querySelector("[data-testid=attendance-panel]")?.textContent).toContain("0 of 1 here");
    expect(container.textContent).toContain("Not marked · 1");
  });

  it("offers Turn off self check-in and confirms that check-ins stay", async () => {
    await mount({ canDisableSelfCheckIn: true });
    const btn = [...container.querySelectorAll("button")].find((b) => b.textContent?.includes("Turn off self check-in"))!;
    await act(async () => btn.click());
    expect(document.body.textContent).toContain("The 1 person who already checked in stays checked in.");
  });
});

describe("proposed times", () => {
  const proposals = [
    { id: "p1", proposedStartIso: "2026-10-01T14:00:00.000Z", proposerName: "Ada" },
    { id: "p2", proposedStartIso: "2026-10-02T14:00:00.000Z", proposerName: "Grace" },
  ];
  const button = (label: string, index: number) =>
    [...container.querySelectorAll("button")].filter((b) => b.textContent === label)[index]!;

  it("answering one proposal does not abort another's answer still going out", async () => {
    const signals: AbortSignal[] = [];
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    await mount({ proposals }, async ({ request }) => {
      signals.push(request.signal);
      await gate;
      return { ok: true };
    });

    await act(async () => button("Accept", 0).click());
    await act(async () => button("Accept", 0).click());

    expect(signals).toHaveLength(2);
    expect(signals.every((s) => !s.aborted)).toBe(true);
    release();
    await act(async () => {});
  });

  it("brings a proposal back and says why when the answer fails", async () => {
    await mount({ proposals }, () => Response.json({ error: "Already answered" }, { status: 409 }));

    await act(async () => button("Decline", 0).click());
    await act(async () => new Promise((r) => setTimeout(r, 20)));

    expect(container.textContent).toContain("Already answered");
    expect(container.textContent).toContain("Ada");
  });

  it("says when nobody is on the attendance list", async () => {
    await mount({ panel: { ...panel("Here"), rows: [] } });
    expect(container.textContent).toContain("Nobody is on the attendance list yet.");
  });
});
