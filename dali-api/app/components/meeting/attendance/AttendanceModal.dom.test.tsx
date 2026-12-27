// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import type { AttendancePanelData, PanelRow } from "./types";

const confirm = vi.fn();
const prompt = vi.fn();
const toast = Object.assign(vi.fn(), { info: vi.fn(), error: vi.fn(), success: vi.fn() });

vi.mock("~/components/ui/dialog", () => ({ useDialog: () => ({ confirm, prompt, choice: vi.fn() }) }));
vi.mock("~/components/ui/toast", () => ({ useToast: () => toast }));
vi.mock("react-router", () => ({ useRevalidator: () => ({ revalidate: vi.fn() }) }));
vi.mock("~/components/AttendeeScanner", () => ({
  AttendeeScanner: ({ onMarked }: { onMarked: (id: string) => void }) => (
    <button type="button" data-testid="fake-scan" onClick={() => onMarked("zoe")}>
      scan
    </button>
  ),
}));

const { AttendanceModal } = await import("./AttendanceModal");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const NOW = new Date("2026-12-18T20:05:00.000Z").getTime();

const row = (over: Partial<PanelRow> & { userId: string; name: string }): PanelRow => ({
  photoUrl: null,
  optional: false,
  status: null,
  late: false,
  reason: null,
  source: null,
  markedByUserId: null,
  markedByName: null,
  markedAfterMeeting: false,
  checkedInAt: null,
  arrivedAt: null,
  markedAt: null,
  lastChange: null,
  before: null,
  ...over,
});

const basePanel = (over: Partial<AttendancePanelData> = {}): AttendancePanelData => ({
  meetingId: "m1",
  meetingTitle: "Design sync",
  occurrenceStart: "2026-12-18T20:00:00.000Z",
  startIso: "2026-12-18T20:00:00.000Z",
  endIso: "2026-12-18T21:00:00.000Z",
  viewerId: "ada",
  selfCheckIn: false,
  canMark: true,
  canSeeTimes: true,
  isCoreOrAdmin: false,
  isOrganizer: true,
  canChangeNow: true,
  changeWindowEndsAt: "2026-12-25T21:00:00.000Z",
  rows: [
    row({ userId: "ada", name: "Ada Lovelace", status: "Here", source: "Marker" }),
    row({ userId: "ava", name: "Ava Brown", status: "Here", source: "Scan" }),
    row({ userId: "zoe", name: "Zoe Park" }),
    row({ userId: "eli", name: "Eli Grant" }),
    row({ userId: "pri", name: "Priya Nair" }),
  ],
  optionalUserIds: [],
  pendingRequests: [{ id: "req1", userId: "pri", name: "Priya Nair", reason: "Exam at 3" }],
  names: { ada: "Ada Lovelace", ava: "Ava Brown", zoe: "Zoe Park", eli: "Eli Grant", pri: "Priya Nair", sam: "Sam Ortiz" },
  ...over,
});

let container: HTMLDivElement;
let root: Root;
let fetchMock: ReturnType<typeof vi.fn>;
let onRefresh: Mock<() => void>;
let onClose: Mock<() => void>;

function render(panel: AttendancePanelData, canScan = false) {
  act(() =>
    root.render(
      <AttendanceModal
        open
        panel={panel}
        canScan={canScan}
        onClose={onClose}
        onPanel={vi.fn()}
        onRefresh={onRefresh}
        now={() => NOW}
      />,
    ),
  );
}

const byLabel = (label: string) => document.querySelector<HTMLElement>(`button[aria-label="${label}"]`);
const buttonByText = (text: string) =>
  [...document.querySelectorAll<HTMLButtonElement>("button")].find((b) => b.textContent?.trim() === text);
const posted = () => fetchMock.mock.calls.map(([url, init]) => ({ url, body: JSON.parse((init as RequestInit).body as string) }));

async function click(el: Element | null | undefined) {
  if (!el) throw new Error("element not found");
  await act(async () => {
    (el as HTMLElement).click();
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  fetchMock = vi.fn(async () => new Response(JSON.stringify({ ok: true }), { status: 200 }));
  vi.stubGlobal("fetch", fetchMock);
  onRefresh = vi.fn();
  onClose = vi.fn();
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

describe("AttendanceModal", () => {
  it("asks who made it, counts the required people and lists pending requests apart from the grid", () => {
    render(basePanel());
    expect(document.body.textContent).toContain("Who made it to Design sync?");
    expect(document.body.textContent).toContain("Started 5 min ago. Tap the people who are here.");
    expect(document.querySelector("[data-testid='attendance-prompt-summary']")?.textContent).toBe("2 of 5 here");
    expect(document.body.textContent).toContain("Can’t make it · 1");
    expect(document.body.textContent).toContain("“Exam at 3”");
    expect(byLabel("Priya Nair")).toBeNull();
    expect(byLabel("Ava Brown, Checked in")).not.toBeNull();
    expect(buttonByText("Skip attendance")).toBeUndefined();
  });

  it("opens with focus on the summary, not the close button, in regular weight", () => {
    render(basePanel());
    const summary = document.querySelector<HTMLElement>("[data-testid='attendance-prompt-summary']")!;
    expect(document.activeElement).toBe(summary);
    expect(document.activeElement).not.toBe(byLabel("Close"));
    expect(summary.className).toContain("font-normal");
    expect(summary.className).not.toContain("font-heading");
  });

  it("marks a tapped person here and sends the status it last saw", async () => {
    render(basePanel());
    await click(byLabel("Zoe Park"));
    expect(posted()).toEqual([
      {
        url: "/api/scheduled-meetings/m1/attendance",
        body: { userId: "zoe", occurrenceStart: "2026-12-18T20:00:00.000Z", expectedStatus: null, status: "here" },
      },
    ]);
    expect(onRefresh).toHaveBeenCalled();
  });

  it("marks everyone still unmarked here, on time, and nobody else", async () => {
    render(basePanel());
    await click(buttonByText("Mark everyone here"));
    const bodies = posted().map((p) => p.body);
    expect(bodies.map((b) => b.userId).sort()).toEqual(["eli", "zoe"]);
    expect(bodies.every((b) => b.status === "here" && b.late === false && b.expectedStatus === null)).toBe(true);
  });

  it("asks before marking absent someone whose pass was scanned, and does nothing on cancel", async () => {
    render(basePanel());
    confirm.mockResolvedValueOnce(false);
    await click(byLabel("Change attendance for Ava Brown"));
    await click([...document.querySelectorAll("[role='menuitem']")].find((el) => el.textContent?.includes("Absent")));
    expect(confirm).toHaveBeenCalledWith({
      title: "Mark Ava absent?",
      description: "Ava already checked in. Their check-in stays in the history either way.",
      confirmLabel: "Mark absent",
    });
    expect(fetchMock).not.toHaveBeenCalled();

    confirm.mockResolvedValueOnce(true);
    await click(byLabel("Change attendance for Ava Brown"));
    await click([...document.querySelectorAll("[role='menuitem']")].find((el) => el.textContent?.includes("Absent")));
    expect(posted()[0]!.body).toMatchObject({ userId: "ava", status: "absent", expectedStatus: "here" });
  });

  it("tells the marker who got there first instead of overwriting", async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ error: "conflict", current: { status: "Here", late: false, markedByUserId: "sam" } }), {
        status: 409,
      }),
    );
    render(basePanel());
    await click(byLabel("Zoe Park"));
    expect(toast.info).toHaveBeenCalledWith("Zoe Park was just marked Here by Sam Ortiz.");
  });

  it("shows a pass scanned elsewhere as it arrives", () => {
    const panel = basePanel();
    render(panel);
    render({
      ...panel,
      rows: panel.rows.map((r) => (r.userId === "zoe" ? { ...r, status: "Here", source: "Scan" } : r)),
    });
    expect(toast.info).toHaveBeenCalledWith("Zoe P. was scanned in.");
    expect(byLabel("Zoe Park, Checked in just now")).not.toBeNull();
    expect(document.querySelector("[data-testid='attendance-prompt-summary']")?.textContent).toBe("3 of 5 here");
  });

  it("lets the organizer excuse a can't make it request and refreshes after", async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ request: { id: "req1", reason: "Exam at 3", state: "Approved", userId: "pri", name: "Priya Nair" } })),
    );
    render(basePanel());
    await click(buttonByText("Excuse"));
    expect(posted()[0]).toEqual({ url: "/api/scheduled-meetings/m1/requests/req1/decision", body: { decision: "approve" } });
    expect(onRefresh).toHaveBeenCalled();
  });

  it("hides the decision buttons from a marker who isn't the organizer or Core", () => {
    render(basePanel({ isOrganizer: false }));
    expect(document.body.textContent).toContain("Exam at 3");
    expect(buttonByText("Excuse")).toBeUndefined();
  });

  it("offers pass scanning on project meetings and lists each scan", async () => {
    render(basePanel(), true);
    expect(document.body.textContent).toContain("Scan passes or tap names, whichever is faster.");
    await click([...document.querySelectorAll("[role='radio']")].find((el) => el.textContent === "Scan passes"));
    await click(document.querySelector("[data-testid='fake-scan']"));
    expect(document.body.textContent).toContain("Zoe P. is here");
    expect(document.body.textContent).toContain("just now");
  });

  it("closes with Done", async () => {
    render(basePanel());
    await click(buttonByText("Done"));
    expect(onClose).toHaveBeenCalled();
  });
});
