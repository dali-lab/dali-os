// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("~/components/ui/dialog", () => ({ useDialog: () => ({ confirm: vi.fn(async () => true) }) }));
const { toastError } = vi.hoisted(() => ({ toastError: vi.fn() }));
vi.mock("~/components/ui/toast", () => ({ useToast: () => ({ success: vi.fn(), info: vi.fn(), error: toastError }) }));

import { act } from "react";
import { renderDom } from "~/test-utils/render";
import { useLeadCycleData, type LeadCycleDataState } from "../use-lead-cycle-data";

const fetchMock = vi.fn();
let latest: LeadCycleDataState;

type HarnessProps = { viewRoundId: string; hasInterviews?: boolean; initialStatus?: string; revalidateKey?: unknown };
function Harness({ viewRoundId, hasInterviews = true, initialStatus = "Draft", revalidateKey = null }: HarnessProps) {
  latest = useLeadCycleData({
    cycleId: "c1",
    viewRoundId,
    isMemberCycle: false,
    hasInterviews,
    initialStatus,
    revalidateKey,
  });
  return null;
}

const json = (body: unknown, ok = true) => Promise.resolve({ ok, status: ok ? 200 : 500, json: () => Promise.resolve(body) });

function route(interviews: () => Promise<unknown>) {
  fetchMock.mockImplementation((url: string) => {
    if (url.includes("/interviews?")) return interviews();
    if (url.includes("/status")) return json({ currentStatus: "Open" });
    if (url.includes("/rooms")) return json({ rooms: [{ id: "r1", name: "Room A" }] });
    if (url.includes("/reviewers")) return json([]);
    if (url.includes("/interviewers")) return json([]);
    if (url.includes("/interview-config")) return json(null);
    if (url.includes("/coverage")) return json(null);
    return json({});
  });
}

async function mount(props: HarnessProps) {
  const view = renderDom(<Harness {...props} />);
  await act(async () => {});
  return view;
}

beforeEach(() => {
  fetchMock.mockReset();
  toastError.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});

describe("useLeadCycleData", () => {
  it("fetches round data with the round id and refetches when the round changes", async () => {
    route(() => json({ interviews: [], pending: [] }));
    const view = await mount({ viewRoundId: "interview-1" });
    const urls = () => fetchMock.mock.calls.map((c) => c[0] as string);
    expect(urls()).toContain("/api/hiring/cycles/c1/interviews?round=interview-1");
    expect(urls()).toContain("/api/hiring/cycles/c1/interviewers?round=interview-1");
    expect(urls()).toContain("/api/hiring/cycles/c1/coverage?round=interview-1");

    view.rerender(<Harness viewRoundId="interview-2" />);
    await act(async () => {});
    expect(urls()).toContain("/api/hiring/cycles/c1/interviews?round=interview-2");
  });

  it("skips the interview fetches when the cycle has no interviews", async () => {
    route(() => json({ interviews: [], pending: [] }));
    await mount({ viewRoundId: "interview-1", hasInterviews: false });
    expect(fetchMock.mock.calls.map((c) => c[0] as string).some((u) => u.includes("/interviews?"))).toBe(false);
  });

  it("sets empty interviews and invites when the response is not ok", async () => {
    route(() => json({ error: "nope" }, false));
    await mount({ viewRoundId: "interview-1" });
    expect(latest.interviews).toEqual([]);
    expect(latest.pendingInvites).toEqual([]);
  });

  it("tolerates the legacy array shape of the interviews response", async () => {
    route(() => json([{ id: "i1" }]));
    await mount({ viewRoundId: "interview-1" });
    expect(latest.interviews).toEqual([{ id: "i1" }]);
    expect(latest.pendingInvites).toEqual([]);
  });

  it("reads interviews and pending invites from the current response shape", async () => {
    route(() => json({ interviews: [{ id: "i1" }], pending: [{ id: "p1" }] }));
    await mount({ viewRoundId: "interview-1" });
    expect(latest.interviews).toEqual([{ id: "i1" }]);
    expect(latest.pendingInvites).toEqual([{ id: "p1" }]);
  });

  it("picks up a server-side status change and the room list on load", async () => {
    route(() => json({ interviews: [], pending: [] }));
    await mount({ viewRoundId: "interview-1" });
    expect(latest.cycleStatus).toBe("Open");
    expect(latest.availableRooms).toEqual([{ id: "r1", name: "Room A" }]);
  });

  it("marks a copied round as its own once it's saved", async () => {
    route(() => json({ interviews: [], pending: [] }));
    const rest = fetchMock.getMockImplementation()!;
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      if (!url.includes("/interview-config")) return rest(url);
      const id = init?.method === "POST" ? "ic2" : null;
      return json({ id, interviewStartDate: "2026-01-05T05:00:00Z", interviewEndDate: "2026-01-09T05:00:00Z", timezone: "America/New_York", rooms: [] });
    });
    await mount({ viewRoundId: "interview-2" });
    expect(latest.config.id).toBeNull();
    await act(async () => latest.saveConfig());
    expect(latest.config.id).toBe("ic2");
    expect(latest.config).toEqual(latest.savedConfig);
    expect(JSON.stringify(latest.config)).toBe(JSON.stringify(latest.savedConfig));
  });

  it("clears a round's settings when the next round has none", async () => {
    route(() => json({ interviews: [], pending: [] }));
    const rest = fetchMock.getMockImplementation()!;
    fetchMock.mockImplementation((url: string) =>
      url.includes("/interview-config?round=interview-1")
        ? json({ id: "ic1", interviewStartDate: "2026-01-05T05:00:00Z", interviewEndDate: "2026-01-09T05:00:00Z", timezone: "America/New_York", rooms: [] })
        : rest(url),
    );
    const view = await mount({ viewRoundId: "interview-1" });
    expect(latest.config.interviewStartDate).toBe("2026-01-05");
    view.rerender(<Harness viewRoundId="interview-2" />);
    await act(async () => {});
    expect(latest.config).toMatchObject({ interviewStartDate: "", interviewEndDate: "" });
    expect(latest.savedConfig).toEqual(latest.config);
  });

  it("follows the status the page reloads with", async () => {
    route(() => json({ interviews: [], pending: [] }));
    const view = await mount({ viewRoundId: "interview-1" });
    expect(latest.cycleStatus).toBe("Open");
    view.rerender(<Harness viewRoundId="interview-1" initialStatus="UnderReview" revalidateKey={{}} />);
    expect(latest.cycleStatus).toBe("UnderReview");
  });

  const changes = [
    ["adding a reviewer", () => latest.addReviewer("u1", "d1")],
    ["removing a reviewer", () => latest.removeReviewer("cr1")],
    ["adding an interviewer", () => latest.addInterviewer("u1", "d1")],
    ["removing an interviewer", () => latest.removeInterviewer("ci1")],
  ] as const;

  it.each(changes)("says why %s was refused", async (_name, change) => {
    route(() => json({ interviews: [], pending: [] }));
    await mount({ viewRoundId: "interview-1" });
    fetchMock.mockImplementation(() => json({ error: "They have interviews booked." }, false));
    await act(async () => change());
    expect(toastError).toHaveBeenCalledExactlyOnceWith("They have interviews booked.");
  });

  it.each(changes)("says when %s can't reach the server", async (_name, change) => {
    route(() => json({ interviews: [], pending: [] }));
    await mount({ viewRoundId: "interview-1" });
    fetchMock.mockRejectedValue(new TypeError("Failed to fetch"));
    await act(async () => change());
    expect(toastError).toHaveBeenCalledExactlyOnceWith("Couldn't reach the server.");
  });
});
