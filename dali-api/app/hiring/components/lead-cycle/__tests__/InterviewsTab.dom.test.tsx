// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from "vitest";

const { confirm, toastError } = vi.hoisted(() => ({ confirm: vi.fn(), toastError: vi.fn() }));
vi.mock("~/hooks/useUserTimeZone", () => ({ useUserTimeZone: () => "America/New_York" }));
vi.mock("~/components/ui/dialog", () => ({ useDialog: () => ({ confirm }) }));
vi.mock("~/components/ui/toast", () => ({ useToast: () => ({ error: toastError, success: vi.fn(), info: vi.fn() }) }));
vi.mock("~/hiring/components/ConfidentialityGate", () => ({ ConfidentialityGate: () => <div data-testid="gate" /> }));

import { act, useState } from "react";
import { createMemoryRouter, MemoryRouter, RouterProvider } from "react-router";
import { renderDom, getButton } from "~/test-utils/render";
import { InterviewsTab } from "../InterviewsTab";

type Props = Parameters<typeof InterviewsTab>[0];

const future = new Date(Date.now() + 3 * 86_400_000);
const interview = (over: Record<string, unknown> = {}) => ({
  id: "i1",
  startTime: future.toISOString(),
  endTime: new Date(future.getTime() + 1_800_000).toISOString(),
  status: "Scheduled",
  availability: {},
  room: null,
  zoomJoinUrl: null,
  videoUrl: null,
  domainApplication: { id: "da1", domainId: "d1", domain: { name: "Design" }, application: { user: { firstName: "Ada", lastName: "Lovelace" } } },
  assignments: [],
  ...over,
});

const loadInterviews = vi.fn();

function mount({ interviewers = [] as unknown[], interviews = [interview()], pendingInvites = [] as unknown[], confidentialityRequired = null as string | null, hiringEmails = {} as Record<string, unknown>, availableRooms = [] as { id: string; name: string }[] | null, config = {} as Record<string, unknown>, savedConfig = undefined as Record<string, unknown> | undefined } = {}) {
  const base = { slotDurationMinutes: 30, bufferMinutes: 15, dayStartHour: 9, dayEndHour: 18, interviewStartDate: "", interviewEndDate: "", rescheduleNoticeHours: 12, cancelNoticeHours: 0, bookingNoticeHours: 12, timezone: "America/New_York", roomIds: [], holdRooms: false };
  const state = {
    config: { ...base, ...config },
    savedConfig: { ...base, ...(savedConfig ?? config) },
    setConfig: vi.fn(),
    configSaving: false,
    availableRooms,
    holdConflicts: null,
    interviewers,
    interviews,
    setInterviews: vi.fn(),
    pendingInvites,
    coverage: null,
    loadInterviews,
    loadInterviewers: vi.fn(),
    loadCoverage: vi.fn(),
    saveConfig: vi.fn(),
    keepTheirBookings: vi.fn(),
  } as unknown as Props["state"];
  const data = { confidentialityRequired, hiringEmails } as unknown as Props["data"];
  return renderDom(
    <MemoryRouter>
      <InterviewsTab data={data} cycleId="c1" tab="interviews" state={state} />
    </MemoryRouter>,
  );
}

const fetchMock = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("fetch", fetchMock);
});

describe("InterviewsTab settings left unsaved on another visit", () => {
  function Live({ saving = false }: { saving?: boolean }) {
    const saved = { slotDurationMinutes: 30, bufferMinutes: 15, dayStartHour: 9, dayEndHour: 18, interviewStartDate: "2027-01-05", interviewEndDate: "2027-01-09", rescheduleNoticeHours: 12, cancelNoticeHours: 0, bookingNoticeHours: 12, timezone: "America/New_York", roomIds: [], holdRooms: false };
    const [config, setConfig] = useState({ ...saved, interviewStartDate: "2027-01-07" });
    const state = { config, setConfig, savedConfig: saved, configSaving: saving, availableRooms: [], interviewers: [], interviews: [], pendingInvites: [], loadInterviews } as unknown as Props["state"];
    return (
      <>
        <output>{config.interviewStartDate}</output>
        <InterviewsTab data={{ confidentialityRequired: null, hiringEmails: {} } as unknown as Props["data"]} cycleId="c1" tab="interviews" state={state} />
      </>
    );
  }
  const shown = (saving?: boolean) => {
    const router = createMemoryRouter([{ path: "/", element: <Live saving={saving} /> }]);
    return renderDom(<RouterProvider router={router} />).container.querySelector("output")!.textContent;
  };

  it("go back to what is saved when the tab opens", () => {
    expect(shown()).toBe("2027-01-05");
  });

  it("stay while a save is still running", () => {
    expect(shown(true)).toBe("2027-01-07");
  });
});

describe("InterviewsTab", () => {
  it("renders the schedule card with the applicant and their interview", () => {
    const { container } = mount();
    expect(container.textContent).toContain("Interview schedule");
    expect(container.textContent).toContain("Ada Lovelace");
    expect(container.textContent).toContain("Design");
    expect(container.textContent).toContain("1 applicant");
  });

  it("replaces the schedule with the confidentiality gate until the agreement is signed", () => {
    const { container } = mount({ confidentialityRequired: "unsigned" });
    expect(container.querySelector('[data-testid="gate"]')).not.toBeNull();
    expect(container.textContent).not.toContain("Ada Lovelace");
  });

  it("cancels an interview through the cancel endpoint and refetches", async () => {
    confirm.mockResolvedValue(true);
    fetchMock.mockResolvedValue({ ok: true, json: () => Promise.resolve({}) });
    const { container } = mount();
    await act(async () => getButton(container, "Cancel interview").click());
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/hiring/interviews/i1/cancel",
      expect.objectContaining({ method: "POST", body: JSON.stringify({ notifyApplicant: true }) }),
    );
    expect(loadInterviews).toHaveBeenCalledTimes(1);
  });

  it("does nothing when the cancel confirm is dismissed", async () => {
    confirm.mockResolvedValue(false);
    const { container } = mount();
    await act(async () => getButton(container, "Cancel interview").click());
    expect(fetchMock).not.toHaveBeenCalled();
    expect(loadInterviews).not.toHaveBeenCalled();
  });

  it("toasts the server error and skips the refetch when cancelling is refused", async () => {
    confirm.mockResolvedValue(true);
    fetchMock.mockResolvedValue({ ok: false, json: () => Promise.resolve({ error: "Too late to cancel" }) });
    const { container } = mount();
    await act(async () => getButton(container, "Cancel interview").click());
    expect(toastError).toHaveBeenCalledWith("Too late to cancel");
    expect(loadInterviews).not.toHaveBeenCalled();
  });

  it("offers no cancel button for a past interview", () => {
    const past = new Date(Date.now() - 86_400_000).toISOString();
    const { container } = mount({ interviews: [interview({ startTime: past })] });
    expect(container.textContent).not.toContain("Cancel interview");
  });

  it("disables resend until the invite reminder email is written", () => {
    const pending = [{ id: "p1", invitedAt: new Date().toISOString(), withdrawn: false, domainApplication: { id: "da2", domain: { name: "Web" }, application: { user: { id: "u2", firstName: "Grace", lastName: "Hopper" } } } }];
    const without = mount({ interviews: [], pendingInvites: pending });
    expect(getButton(without.container, "Resend invite").getAttribute("aria-disabled")).toBe("true");
    without.unmount();
    const bound = mount({ interviews: [], pendingInvites: pending, hiringEmails: { "notification:InterviewInviteReminder": { subject: "s", body: "b" } } });
    expect(getButton(bound.container, "Resend invite").hasAttribute("aria-disabled")).toBe(false);
  });

  it("toasts the server error when a reassignment is refused", async () => {
    confirm.mockResolvedValue(true);
    fetchMock.mockResolvedValue({ ok: false, json: () => Promise.resolve({ error: "Interviewer is already booked" }) });
    const seated = { id: "a1", role: "InDomain", status: "Active", cycleInterviewer: { userId: "u1", user: { firstName: "Alan", lastName: "Turing", daliEmail: null }, domain: { name: "Design" } } };
    const pool = [
      { id: "ci1", userId: "u1", domainId: "d1", user: { firstName: "Alan", lastName: "Turing", daliEmail: null }, domain: { id: "d1", name: "Design" } },
      { id: "ci2", userId: "u2", domainId: "d1", user: { firstName: "Edsger", lastName: "Dijkstra", daliEmail: null }, domain: { id: "d1", name: "Design" } },
    ];
    const { container } = mount({
      interviewers: pool,
      interviews: [interview({ assignments: [seated], availability: { u2: "free" } })],
    });
    await act(async () => (container.querySelector('[aria-label="Reassign in-domain interviewer"]') as HTMLElement).click());
    const option = Array.from(document.querySelectorAll('[role="option"]')).find((o) => o.textContent?.includes("Edsger Dijkstra")) as HTMLElement;
    await act(async () => option.click());
    expect(fetchMock).toHaveBeenCalledWith("/api/hiring/interviews/i1/reassign", expect.objectContaining({ method: "POST" }));
    expect(toastError).toHaveBeenCalledWith("Interviewer is already booked");
  });

  const ROUND = { interviewStartDate: "2026-01-05", interviewEndDate: "2026-01-09" };
  const buttons = (c: HTMLElement) => [...c.querySelectorAll("button")].map((b) => b.textContent);

  it("lets a round that copied the last round's settings be saved as they are", () => {
    const { container } = mount({ config: { id: null, ...ROUND } });
    expect(container.textContent).toContain("Copied from the last round.");
    expect(getButton(container, "Save changes").disabled).toBe(false);
    expect(buttons(container)).not.toContain("Discard");
  });

  it("offers Discard once a copied round is edited", () => {
    const { container } = mount({ config: { id: null, ...ROUND, bufferMinutes: 5 }, savedConfig: { id: null, ...ROUND } });
    expect(container.textContent).toContain("Unsaved changes");
    expect(buttons(container)).toContain("Discard");
  });

  it("shows no save bar for a saved round with no edits", () => {
    const { container } = mount({ config: { id: "ic1", ...ROUND } });
    expect(buttons(container)).not.toContain("Save changes");
  });

  it("says when there are no rooms to book, but not while they load", () => {
    expect(mount({ availableRooms: [] }).container.textContent).toContain("No rooms to book");
    expect(mount({ availableRooms: null }).container.textContent).not.toContain("No rooms to book");
    expect(mount({ availableRooms: [{ id: "r1", name: "Studio" }] }).container.textContent).not.toContain("No rooms to book");
  });
});
