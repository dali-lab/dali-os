// @vitest-environment jsdom
import { act, type ReactNode } from "react";
import { createRoutesStub, redirect, useLoaderData } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { getButton, renderDom, typeInto } from "~/test-utils/render";
import { ToastProvider } from "~/components/ui/toast";
import { DialogProvider } from "~/components/ui/dialog";
import { defaultTimelineFor } from "~/hiring/lib/applicant-groups";
import type { Timeline } from "~/hiring/lib/cycle-timeline";
import { SetupSaveBar } from "../SetupSaveBar";
import { TargetDomainsCard } from "../TargetDomainsCard";
import { TermDatesCard } from "../TermDatesCard";
import { TimelineCard } from "../TimelineCard";
import { ApplicationEventsCard } from "../ApplicationEventsCard";

const terms = [
  { id: "t-27w", code: "27W", sortKey: 270 },
  { id: "t-27s", code: "27S", sortKey: 271 },
];
type Row = {
  termId: string | null;
  openDate: string | null;
  closeDate: string | null;
  startTermIds: string[];
  timeline: Timeline;
  picked: string[];
};
let row: Row;
let answer: (form: FormData) => unknown;
let posted: FormData[];

const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 30)); });
const bar = (c: HTMLElement) => c.querySelector<HTMLElement>("[data-save-bar]");
const save = async (c: HTMLElement) => {
  await act(async () => getButton(c, "Save changes").click());
  await settle();
};
const pick = async (trigger: HTMLElement, option: () => HTMLElement) => {
  await act(async () => trigger.click());
  await settle();
  await act(async () => option().click());
  await settle();
};
const labelled = (c: HTMLElement, label: string) =>
  [...c.querySelectorAll<HTMLElement>("button")].find((b) => b.getAttribute("aria-label")?.includes(label))!;
const optionNamed = (text: string) => () =>
  [...document.querySelectorAll<HTMLElement>("[role=option]")].find((o) => o.textContent?.includes(text))!;
const day = (n: string) => () =>
  [...document.querySelectorAll<HTMLButtonElement>("button")].find((b) => b.textContent === n && !b.disabled)!;

async function open(body: (data: Row) => ReactNode) {
  const Page = () => <>{body(useLoaderData() as Row)}</>;
  const Stub = createRoutesStub([
    {
      path: "/",
      Component: Page,
      loader: () => structuredClone(row),
      action: async ({ request }) => {
        const form = await request.formData();
        posted.push(form);
        return answer(form);
      },
    },
  ]);
  const view = renderDom(
    <ToastProvider>
      <DialogProvider>
        <Stub initialEntries={["/"]} />
      </DialogProvider>
    </ToastProvider>,
  );
  await settle();
  return view;
}

const dates = (d: Row, status = "Draft") => (
  <TermDatesCard
    termId={d.termId}
    termOptions={terms.map(({ id, code }) => ({ id, code }))}
    openDate={d.openDate}
    closeDate={d.closeDate}
    cycleStatus={status}
    startTermIds={d.startTermIds}
    startTermCandidates={terms}
    showStartTerms
    offerRespondBy={null}
    waitlistRespondBy={null}
    showRespondBy
  />
);
const timeline = (d: Row, status = "Draft") => (
  <TimelineCard timeline={d.timeline} roundsWithBoards={[]} cycleStatus={status} isDefault={false} />
);
const roundName = (c: HTMLElement) => c.querySelector<HTMLInputElement>('input[aria-label="Round name"]')!;
const storedRound = () => (row.timeline.find((b) => b.kind === "delib") as { label: string }).label;

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  posted = [];
  answer = () => redirect("/");
  row = {
    termId: "t-27w",
    openDate: "2027-01-04T05:00:00Z",
    closeDate: "2027-01-16T04:59:59Z",
    startTermIds: [],
    timeline: defaultTimelineFor("Students"),
    picked: [],
  };
});

describe("term and dates", () => {
  it("takes the window the server fills in, so one save clears the bar", async () => {
    row = { ...row, termId: null, openDate: null, closeDate: null };
    answer = (form) => {
      row = { ...row, termId: String(form.get("termId")), openDate: "2027-01-04T05:00:00Z", closeDate: "2027-01-16T04:59:59Z" };
      return redirect("/");
    };
    const { container } = await open((d) => <SetupSaveBar>{dates(d)}</SetupSaveBar>);
    await pick(labelled(container, "Term") ?? getButton(container, "Pick a term"), optionNamed("27W"));
    expect(bar(container)).not.toBeNull();
    await save(container);
    expect(posted).toHaveLength(1);
    expect(bar(container)).toBeNull();
  });

  it("shows nothing to save when a stored start term is before the cycle's term", async () => {
    row = { ...row, termId: "t-27s", startTermIds: ["t-27w", "t-27s"] };
    const { container } = await open((d) => <SetupSaveBar>{dates(d)}</SetupSaveBar>);
    expect(bar(container)).toBeNull();
  });

  it("stops the queue at a refused close date and says why", async () => {
    answer = (form) =>
      form.get("intent") === "save-term-dates"
        ? Response.json({ error: "That close date has passed." }, { status: 400 })
        : redirect("/");
    const { container } = await open((d) => (
      <SetupSaveBar>
        {dates(d, "Open")}
        {timeline(d, "Open")}
      </SetupSaveBar>
    ));
    await pick(labelled(container, "Applications close"), day("5"));
    typeInto(roundName(container), "First look");
    await save(container);
    expect(posted.map((f) => f.get("intent"))).toEqual(["save-term-dates"]);
    expect(bar(container)?.textContent).toContain("That close date has passed.");
  });
});

describe("the timeline", () => {
  it("drops a refusal for good once a later save goes through", async () => {
    let refuse = true;
    answer = (form) => {
      if (refuse) return Response.json({ error: "A round with boards can't be removed." }, { status: 409 });
      row = { ...row, timeline: JSON.parse(String(form.get("timeline"))) };
      return redirect("/");
    };
    const { container } = await open((d) => <SetupSaveBar>{timeline(d)}</SetupSaveBar>);
    typeInto(roundName(container), "First look");
    await save(container);
    expect(bar(container)?.textContent).toContain("A round with boards can't be removed.");
    refuse = false;
    await save(container);
    expect(storedRound()).toBe("First look");
    expect(container.textContent).not.toContain("A round with boards can't be removed.");
    typeInto(roundName(container), "Second look");
    await settle();
    expect(bar(container)?.textContent).not.toContain("A round with boards can't be removed.");
  });
});

describe("target domains", () => {
  const domains = ["Design", "Dev"].map((displayName) => ({ id: displayName, displayName }));
  const card = (d: Row) => (
    <TargetDomainsCard
      cycleDomains={d.picked.map((id) => ({ domainId: id, isReady: false, domain: { displayName: id } }))}
      eligibleDomains={domains}
      cycleStatus="Draft"
      challengeFor={() => null}
    />
  );
  const box = (c: HTMLElement, label: string) =>
    [...c.querySelectorAll("label")].find((l) => l.textContent?.trim() === label)!.querySelector<HTMLInputElement>("input")!;

  it("keeps the first pick when a second follows before it saves", async () => {
    const finish: (() => void)[] = [];
    answer = async (form) => {
      await new Promise<void>((resolve) => finish.push(resolve));
      row = { ...row, picked: JSON.parse(String(form.get("domainIds"))) };
      return null;
    };
    const { container } = await open(card);
    await act(async () => box(container, "Design").click());
    await act(async () => box(container, "Dev").click());
    await settle();
    expect(posted.map((f) => JSON.parse(String(f.get("domainIds"))))).toEqual([["Design"], ["Design", "Dev"]]);
    finish.forEach((done) => done());
    await settle();
    expect(box(container, "Design").checked).toBe(true);
    expect(box(container, "Dev").checked).toBe(true);
  });

  it("puts a pick back and says why when it is refused", async () => {
    answer = () => Response.json({ error: "Applicants already picked Dev." }, { status: 409 });
    const { container } = await open(card);
    await act(async () => box(container, "Dev").click());
    await settle();
    expect(box(container, "Dev").checked).toBe(false);
    expect(container.textContent).toContain("Applicants already picked Dev.");
  });

  it("says why a domain can't be marked ready", async () => {
    row = { ...row, picked: ["Dev"] };
    answer = () => Response.json({ error: "Add a challenge first." }, { status: 409 });
    const { container } = await open(card);
    await act(async () => box(container, "Ready").click());
    await settle();
    expect(document.body.textContent).toContain("Add a challenge first.");
  });
});

describe("a new application event", () => {
  it.each(["Cancel", "Close"])("asks before %s throws away what was typed", async (how) => {
    const { container } = await open(() => (
      <ApplicationEventsCard cycleId="c1" events={[]} announcementTemplateBound recipientCount={3} checkIns={{}} />
    ));
    await act(async () => getButton(container, "New event").click());
    await settle();
    const dialog = document.querySelector<HTMLElement>("[role=dialog]")!;
    const title = dialog.querySelector<HTMLInputElement>('input[type="text"]')!;
    title.focus();
    typeInto(title, "Info session");
    const button = [...dialog.querySelectorAll<HTMLElement>("button")].find((b) => b.textContent === how || b.getAttribute("aria-label") === how)!;
    await act(async () => button.click());
    await settle();
    expect(document.querySelector("[role=dialog] form")).not.toBeNull();
    expect(document.querySelectorAll("[role=dialog], [role=alertdialog]").length).toBeGreaterThan(1);
  });
});
