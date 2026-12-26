// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from "vitest";

const { confirm, toastError } = vi.hoisted(() => ({ confirm: vi.fn(), toastError: vi.fn() }));
vi.mock("~/components/ui/dialog", () => ({ useDialog: () => ({ confirm }) }));
vi.mock("~/components/ui/toast", () => ({ useToast: () => ({ error: toastError, success: vi.fn(), info: vi.fn() }) }));
vi.mock("~/hiring/components/ConfidentialityGate", () => ({ ConfidentialityGate: () => <div data-testid="gate" /> }));

import { act } from "react";
import { renderDom as renderBare, getButton } from "~/test-utils/render";
import { DecisionsTab, DecisionList, hasDecisionsToRelease, usePendingDecisions, type DecisionListContext } from "../DecisionsTab";
import type { PendingDecision } from "~/hiring/lib/lead-cycle-types";
import type { AddedAfterCycleRow } from "~/hiring/lib/post-cycle-accept.server";
import { createRoutesStub, MemoryRouter } from "react-router";

vi.setSystemTime(new Date("2027-01-20T16:00:00Z"));

const renderDom = (ui: React.ReactElement) => renderBare(<MemoryRouter>{ui}</MemoryRouter>);

const decision = (id: string, over: Record<string, unknown> = {}) =>
  ({
    id,
    stage: "Final",
    type: "Accepted",
    interviewRoundId: null,
    openSiblingDomains: [],
    domainApplication: { domain: { name: "Design" }, application: { user: { firstName: "Ada", lastName: "Lovelace" }, startTerm: null } },
    madeBy: { firstName: "Grace", lastName: "Hopper" },
    ...over,
  }) as unknown as PendingDecision;

const ctx = (over: Partial<DecisionListContext> = {}): DecisionListContext => ({
  cycleId: "c1",
  tab: "decisions",
  confidentialityRequired: null,
  hiringEmails: { "decision:Accepted": { subject: "s", body: "b" } },
  termId: null,
  startTermIds: [],
  startTermCandidates: [],
  offerRespondBy: null,
  waitlistRespondBy: null,
  activeRoundInterviewRoundId: null,
  slotFor: (d) => `decision:${d.type}` as never,
  ...over,
});

function Lists({ initial, kind, context }: { initial: PendingDecision[]; kind: "invites" | "finalize" | "outcomes"; context: DecisionListContext }) {
  const decisions = usePendingDecisions(initial);
  return <DecisionList kind={kind} decisions={decisions} ctx={context} />;
}

const TERMS = [
  { id: "t-26f", code: "26F", sortKey: 20264 },
  { id: "t-27w", code: "27W", sortKey: 20271 },
  { id: "t-27s", code: "27S", sortKey: 20272 },
];
const choiceCtx = (over: Partial<DecisionListContext> = {}) =>
  ctx({
    termId: "t-26f",
    startTermIds: ["t-27w", "t-27s"],
    startTermCandidates: TERMS,
    hiringEmails: { "decision:Accepted": { subject: "Welcome", body: "Starting in {{startTerm}}." } },
    ...over,
  });
const withApp = (id: string, startTermId: string | null) =>
  decision(id, {
    domainApplication: {
      domain: { name: "Design" },
      application: { id: `app-${id}`, startTermId, user: { firstName: "Ada", lastName: "Lovelace" }, startTerm: null },
    },
  });

describe("hasDecisionsToRelease", () => {
  const invite = decision("i", { type: "InvitedToInterview", interviewRoundId: "iv1" });
  it.each([
    ["a final outcome", [decision("a")], ["outcomes"], {}, true],
    ["an outcome that isn't final yet", [decision("a", { stage: "Draft" })], ["outcomes"], {}, false],
    ["an outcome on a tab that lists invites", [decision("a")], ["invites"], { activeRoundInterviewRoundId: "iv1" }, false],
    ["an invite to this round", [invite], ["invites"], { activeRoundInterviewRoundId: "iv1" }, true],
    ["an invite to another round", [invite], ["invites"], { activeRoundInterviewRoundId: "iv2" }, false],
    ["an unsigned agreement", [decision("a")], ["outcomes"], { confidentialityRequired: { versionId: "v" } }, false],
    ["nothing pending", [], ["outcomes"], {}, false],
  ])("with %s", (_l, pending, kinds, over, expected) => {
    expect(hasDecisionsToRelease(pending, kinds as never, ctx(over as never))).toBe(expected);
  });
});

function ListsWithSetter({ initial, context, termId }: { initial: PendingDecision[]; context: DecisionListContext; termId: string }) {
  const decisions = usePendingDecisions(initial);
  return (
    <>
      <button type="button" onClick={() => decisions.setStartTerm(initial[0]!, termId)}>
        set term
      </button>
      <DecisionList kind="outcomes" decisions={decisions} ctx={context} />
    </>
  );
}

const fetchMock = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("fetch", fetchMock);
});

describe("DecisionList", () => {
  it("shows only finals on the outcomes list and drafts on the finalize list", () => {
    const initial = [decision("f1"), decision("d1", { stage: "Draft" })];
    const outcomes = renderDom(<Lists initial={initial} kind="outcomes" context={ctx()} />);
    expect(outcomes.container.textContent).toContain("1 waiting.");
    expect(outcomes.container.textContent).toContain("Release all (1)");
    outcomes.unmount();
    const finalize = renderDom(<Lists initial={initial} kind="finalize" context={ctx()} />);
    expect(finalize.container.textContent).toContain("Finalize all (1)");
  });

  it("shows the empty copy when nothing is waiting", () => {
    const { container } = renderDom(<Lists initial={[]} kind="finalize" context={ctx()} />);
    expect(container.textContent).toContain("No drafts to finalize.");
  });

  it("shows the confidentiality gate instead of the list", () => {
    const { container } = renderDom(<Lists initial={[decision("f1")]} kind="outcomes" context={ctx({ confidentialityRequired: "unsigned" })} />);
    expect(container.querySelector('[data-testid="gate"]')).not.toBeNull();
    expect(container.textContent).not.toContain("Ada Lovelace");
  });

  it("disables release for a decision whose email is not written", () => {
    const { container } = renderDom(<Lists initial={[decision("f1")]} kind="outcomes" context={ctx({ hiringEmails: {} })} />);
    expect(getButton(container, "Release").getAttribute("aria-disabled")).toBe("true");
  });

  it("holds back an acceptance with no start term when the cycle offers a choice", () => {
    const { container } = renderDom(<Lists initial={[withApp("f1", null)]} kind="outcomes" context={choiceCtx()} />);
    expect(getButton(container, "Release").getAttribute("aria-disabled")).toBe("true");
    expect(container.textContent).toContain("Release all (0)");
    expect(container.textContent).toContain("No start term");
  });

  it("releases an acceptance whose applicant picked a start term", () => {
    const { container } = renderDom(<Lists initial={[withApp("f1", "t-27s")]} kind="outcomes" context={choiceCtx()} />);
    expect(getButton(container, "Release").hasAttribute("aria-disabled")).toBe(false);
    expect(container.textContent).toContain("Release all (1)");
  });

  it("does not hold back an acceptance whose email doesn't quote {{startTerm}}", () => {
    const context = choiceCtx({ hiringEmails: { "decision:Accepted": { subject: "Welcome", body: "Hi {{firstName}}" } } });
    const { container } = renderDom(<Lists initial={[withApp("f1", null)]} kind="outcomes" context={context} />);
    expect(getButton(container, "Release").hasAttribute("aria-disabled")).toBe(false);
  });

  it("shows no start term picker on a cycle without start terms (Lab members)", () => {
    const { container } = renderDom(<Lists initial={[withApp("f1", null)]} kind="outcomes" context={ctx()} />);
    expect(container.textContent).not.toContain("No start term");
    expect(container.textContent).not.toContain("Cycle default");
  });

  it("sets a start term and then lets the acceptance release", async () => {
    fetchMock.mockResolvedValue({ ok: true, json: () => Promise.resolve({ startTermId: "t-27w" }) });
    const { container } = renderDom(<ListsWithSetter initial={[withApp("f1", null)]} context={choiceCtx()} termId="t-27w" />);
    await act(async () => getButton(container, "set term").click());
    expect(fetchMock).toHaveBeenCalledWith("/api/hiring/decisions/f1/start-term", expect.objectContaining({ method: "POST", credentials: "include" }));
    expect(String(fetchMock.mock.calls[0][1].body)).toBe("termId=t-27w");
    expect(getButton(container, "Release").hasAttribute("aria-disabled")).toBe(false);
    expect(container.textContent).toContain("Release all (1)");
  });

  it("toasts the server error and keeps the release held when setting a start term fails", async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 400, json: () => Promise.resolve({ error: "Unknown term" }) });
    const { container } = renderDom(<ListsWithSetter initial={[withApp("f1", null)]} context={choiceCtx()} termId="t-nope" />);
    await act(async () => getButton(container, "set term").click());
    expect(toastError).toHaveBeenCalledWith("Unknown term");
    expect(getButton(container, "Release").getAttribute("aria-disabled")).toBe("true");
  });

  it("releases one decision after confirming and removes it from the list", async () => {
    confirm.mockResolvedValue(true);
    fetchMock.mockResolvedValue({ ok: true });
    const { container } = renderDom(<Lists initial={[decision("f1")]} kind="outcomes" context={ctx()} />);
    await act(async () => getButton(container, "Release").click());
    expect(fetchMock).toHaveBeenCalledWith("/api/hiring/decisions/f1/release", { method: "POST", credentials: "include" });
    expect(container.textContent).not.toContain("Ada Lovelace");
  });

  it("keeps a decision in the list and toasts the server error when its release is refused", async () => {
    confirm.mockResolvedValue(true);
    fetchMock.mockResolvedValue({ ok: false, status: 409, json: () => Promise.resolve({ error: "Set the offer response date first." }) });
    const { container } = renderDom(<Lists initial={[decision("f1")]} kind="outcomes" context={ctx()} />);
    await act(async () => getButton(container, "Release").click());
    expect(toastError).toHaveBeenCalledWith("Set the offer response date first.");
    expect(container.textContent).toContain("Ada Lovelace");
  });

  it("keeps a decision in the list when the release request can't reach the server", async () => {
    confirm.mockResolvedValue(true);
    fetchMock.mockRejectedValue(new TypeError("Failed to fetch"));
    const { container } = renderDom(<Lists initial={[decision("f1")]} kind="outcomes" context={ctx()} />);
    await act(async () => getButton(container, "Release").click());
    expect(toastError).toHaveBeenCalledWith("Couldn't reach the server.");
    expect(container.textContent).toContain("Ada Lovelace");
  });

  it("removes only the decisions that released and names why the rest didn't", async () => {
    confirm.mockResolvedValue(true);
    fetchMock.mockImplementation((url: string) =>
      Promise.resolve(
        url.includes("/r1/")
          ? { ok: true }
          : { ok: false, status: 409, json: () => Promise.resolve({ error: "Set the offer response date first." }) },
      ),
    );
    const initial = [
      decision("r1", { type: "Rejected", domainApplication: { domain: { name: "Design" }, application: { user: { firstName: "Bea", lastName: "Byte" }, startTerm: null } } }),
      decision("a1"),
      decision("a2", { domainApplication: { domain: { name: "Design" }, application: { user: { firstName: "Cy", lastName: "Coder" }, startTerm: null } } }),
    ];
    const context = ctx({ hiringEmails: { "decision:Accepted": { subject: "s", body: "b" }, "decision:Rejected": { subject: "s", body: "b" } } });
    const { container } = renderDom(<Lists initial={initial} kind="outcomes" context={context} />);
    await act(async () => getButton(container, "Release all (3)").click());
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(container.textContent).not.toContain("Bea Byte");
    expect(container.textContent).toContain("Ada Lovelace");
    expect(container.textContent).toContain("Cy Coder");
    expect(toastError).toHaveBeenCalledWith("Released 1 of 3. 2 couldn't be released: Set the offer response date first.");
  });

  it("releases all without an error toast when every release succeeds", async () => {
    confirm.mockResolvedValue(true);
    fetchMock.mockResolvedValue({ ok: true });
    const { container } = renderDom(<Lists initial={[decision("a1")]} kind="outcomes" context={ctx()} />);
    await act(async () => getButton(container, "Release all (1)").click());
    expect(toastError).not.toHaveBeenCalled();
    expect(container.textContent).not.toContain("Ada Lovelace");
  });

  it("uses the stronger warning when an acceptance would close an open sibling application", async () => {
    confirm.mockResolvedValue(false);
    const d = decision("f1", { openSiblingDomains: [{ name: "Web", closeDate: null }] });
    const { container } = renderDom(<Lists initial={[d]} kind="outcomes" context={ctx()} />);
    await act(async () => getButton(container, "Release").click());
    expect(confirm.mock.calls[0][0]).toMatchObject({ title: "Accept and close Web?", confirmLabel: "Accept and close" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("finalizes a draft and moves it to the final stage", async () => {
    fetchMock.mockResolvedValue({ ok: true, json: () => Promise.resolve({ id: "f9" }) });
    const { container } = renderDom(<Lists initial={[decision("d1", { stage: "Draft" })]} kind="finalize" context={ctx()} />);
    await act(async () => getButton(container, "Finalize").click());
    expect(fetchMock).toHaveBeenCalledWith("/api/hiring/decisions/d1/finalize", { method: "POST", credentials: "include" });
    expect(container.textContent).not.toContain("1 waiting.");
  });

  it("toasts the server error when finalizing fails", async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 409, json: () => Promise.resolve({ error: "Already finalized" }) });
    const { container } = renderDom(<Lists initial={[decision("d1", { stage: "Draft" })]} kind="finalize" context={ctx()} />);
    await act(async () => getButton(container, "Finalize").click());
    expect(toastError).toHaveBeenCalledWith("Already finalized");
    expect(container.textContent).toContain("1 waiting.");
  });

  it("limits the invites list to the round it feeds", () => {
    const initial = [
      decision("i1", { type: "InvitedToInterview", interviewRoundId: "interview-2" }),
      decision("i2", { type: "InvitedToInterview", interviewRoundId: null }),
    ];
    const { container } = renderDom(<Lists initial={initial} kind="invites" context={ctx({ activeRoundInterviewRoundId: "interview-2" })} />);
    expect(container.textContent).toContain("1 waiting.");
  });
});

describe("pending decisions while something is running", () => {
  const onChanged = vi.fn();
  function Live({ initial, kind = "outcomes" }: { initial: PendingDecision[]; kind?: "outcomes" | "finalize" }) {
    return <DecisionList kind={kind} decisions={usePendingDecisions(initial, onChanged)} ctx={ctx()} />;
  }
  const person = (id: string, firstName: string, over: Record<string, unknown> = {}) =>
    decision(id, { domainApplication: { domain: { name: "Design" }, application: { user: { firstName, lastName: "X" }, startTerm: null } }, ...over });
  const refuse = (body: object) => ({ ok: false, status: 409, json: () => Promise.resolve(body) });
  const buttons = (c: HTMLElement, label: string) => [...c.querySelectorAll("button")].filter((b) => b.textContent === label);
  const posted = () => fetchMock.mock.calls.map((call) => call[0]);

  it("leaves a decision that is being released out of Release all", async () => {
    confirm.mockResolvedValue(true);
    let finish!: (res: unknown) => void;
    fetchMock.mockImplementationOnce(() => new Promise((resolve) => (finish = resolve)));
    const { container } = renderDom(<Live initial={[person("a", "Ada"), person("b", "Bea")]} />);
    await act(async () => buttons(container, "Release")[0].click());
    const all = getButton(container, "Release all (1)");
    expect(all.disabled || all.getAttribute("aria-disabled") === "true").toBe(true);
    await act(async () => all.click());
    expect(posted()).toEqual(["/api/hiring/decisions/a/release"]);
    await act(async () => finish({ ok: true }));
    expect(container.textContent).not.toContain("Ada X");
    expect(onChanged).toHaveBeenCalledTimes(1);
  });

  it("releases a decision once when it goes out while Release all waits on its confirm", async () => {
    let agree!: (ok: boolean) => void;
    confirm.mockImplementationOnce(() => new Promise((resolve) => (agree = resolve))).mockResolvedValue(true);
    fetchMock.mockResolvedValue({ ok: true });
    const { container } = renderDom(<Live initial={[person("a", "Ada"), person("b", "Bea")]} />);
    await act(async () => getButton(container, "Release all (2)").click());
    await act(async () => buttons(container, "Release")[0].click());
    await act(async () => agree(true));
    expect(posted()).toEqual(["/api/hiring/decisions/a/release", "/api/hiring/decisions/b/release"]);
  });

  it("drops a decision someone else already released, without an error", async () => {
    confirm.mockResolvedValue(true);
    fetchMock.mockResolvedValue(refuse({ error: "Already released.", alreadyReleased: true }));
    const { container } = renderDom(<Live initial={[person("a", "Ada")]} />);
    await act(async () => getButton(container, "Release").click());
    expect(container.textContent).not.toContain("Ada X");
    expect(toastError).not.toHaveBeenCalled();
  });

  it("carries on past a draft that is already final, and keeps the ones refused", async () => {
    const draft = { stage: "Draft" };
    fetchMock.mockImplementation((url: string) =>
      Promise.resolve(
        url.includes("/a/")
          ? refuse({ error: "Already finalized", alreadyFinalized: true })
          : url.includes("/b/")
            ? refuse({ error: "This applicant withdrew." })
            : { ok: true, json: () => Promise.resolve({ id: "c2" }) },
      ),
    );
    const { container } = renderDom(<Live kind="finalize" initial={[person("a", "Ada", draft), person("b", "Bea", draft), person("c", "Cy", draft)]} />);
    await act(async () => getButton(container, "Finalize all (3)").click());
    expect(posted()).toHaveLength(3);
    expect(container.textContent).toContain("Bea X");
    expect(container.textContent).not.toContain("Ada X");
    expect(container.textContent).not.toContain("Cy X");
    expect(toastError).toHaveBeenCalledExactlyOnceWith("This applicant withdrew.");
  });

  it("stops waiting when finalizing can't reach the server", async () => {
    fetchMock.mockRejectedValue(new TypeError("Failed to fetch"));
    const { container } = renderDom(<Live kind="finalize" initial={[person("a", "Ada", { stage: "Draft" })]} />);
    await act(async () => getButton(container, "Finalize").click());
    expect(toastError).toHaveBeenCalledWith("Couldn't reach the server.");
    expect(getButton(container, "Finalize all (1)").disabled).toBe(false);
  });

  it("shows decisions that arrive when the page reloads its data", () => {
    const view = renderDom(<Live initial={[person("a", "Ada")]} />);
    view.rerender(<MemoryRouter><Live initial={[person("b", "Bea")]} /></MemoryRouter>);
    expect(view.container.textContent).toContain("Bea X");
    expect(view.container.textContent).not.toContain("Ada X");
  });
});

describe("DecisionsTab", () => {
  function Tab({
    cycleStatus,
    showFinalize,
    acceptAfterCycle,
    context = ctx(),
  }: {
    cycleStatus: string;
    showFinalize: boolean;
    acceptAfterCycle?: AddedAfterCycleRow[] | null;
    context?: DecisionListContext;
  }) {
    const decisions = usePendingDecisions([decision("f1"), decision("d1", { stage: "Draft" })]);
    return (
      <DecisionsTab
        cycleStatus={cycleStatus}
        showFinalize={showFinalize}
        decisions={decisions}
        ctx={context}
        onComplete={vi.fn()}
        acceptAfterCycle={acceptAfterCycle}
      />
    );
  }

  const added: AddedAfterCycleRow[] = [
    { domainApplicationId: "da-9", name: "Ada Park", domain: "UI/UX Design", acceptedBy: "Grace Hopper", acceptedAt: "2027-01-14T15:00:00.000Z" },
  ];

  it("shows Accept after the cycle with the people already added, each linked to their application", () => {
    const Stub = createRoutesStub([
      { path: "/", Component: () => <Tab cycleStatus="Completed" showFinalize={false} acceptAfterCycle={added} /> },
    ]);
    const { container } = renderBare(<Stub />);
    expect(container.querySelector("#accept-after-cycle")).not.toBeNull();
    expect(getButton(container, "Add applicant")).toBeTruthy();
    expect(container.textContent).toContain("Added after the cycle");
    expect(container.textContent).toContain("Accepted Jan 14 by Grace Hopper");
    expect(container.querySelector('a[href="/hiring/applications/da-9"]')?.textContent).toBe("View application");
  });

  it("hides Accept after the cycle when it isn't offered or the agreement isn't signed", () => {
    const off = renderDom(<Tab cycleStatus="Completed" showFinalize={false} acceptAfterCycle={null} />);
    expect(off.container.querySelector("#accept-after-cycle")).toBeNull();
    const gated = renderDom(
      <Tab cycleStatus="Completed" showFinalize={false} acceptAfterCycle={[]} context={ctx({ confidentialityRequired: "unsigned" as never })} />,
    );
    expect(gated.container.querySelector("#accept-after-cycle")).toBeNull();
  });

  it("shows drafts, releases and the complete card for an under review cycle", () => {
    const { container } = renderDom(<Tab cycleStatus="UnderReview" showFinalize />);
    expect(container.querySelector("#finalize")).not.toBeNull();
    expect(container.querySelector("#release")).not.toBeNull();
    expect(container.textContent).toContain("Complete the cycle");
  });

  it("hides the complete card unless the cycle is under review", () => {
    const { container } = renderDom(<Tab cycleStatus="Open" showFinalize={false} />);
    expect(container.querySelector("#finalize")).toBeNull();
    expect(container.textContent).not.toContain("Complete the cycle");
  });
});
