// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createRoutesStub } from "react-router";
import { HistoryTimeline, StandingCard, standingItems } from "../ProfileActivity";
import { TEXT_ACTION, TOUCH_TARGET } from "../profile-styles";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

async function render(el: ReturnType<typeof createElement>) {
  const Stub = createRoutesStub([{ path: "/", Component: () => el }]);
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => root.render(createElement(Stub, { initialEntries: ["/"] })));
}

const compliance = {
  ce: { termCode: "26S", credits: 0, compliant: false },
  agreements: [],
  staffingForms: [
    { slot: "intent", slotLabel: "Intent to Work", formName: "Intent", fillLink: "/forms/fill/a", submitted: true, submittedAt: "2026-10-28T12:00:00Z" },
    { slot: "bids", slotLabel: "Project Bids", formName: "Bids", fillLink: "/forms/fill/b", submitted: false, submittedAt: null },
  ],
} as never;

describe("StandingCard", () => {
  it("dates each submitted form without a done count", async () => {
    await render(createElement(StandingCard, { compliance, isSelf: true, termCode: "26S" }));
    const text = container.textContent ?? "";
    expect(text).toContain("26S standing");
    expect(text).not.toContain("done");
    expect(text).toContain("Submitted Oct 28");
    expect(text).toContain("0 of 1 earned");
  });

  it("links the member to each form, submitted or not, and to courses", () => {
    const items = standingItems(compliance as never, true, "UTC");
    expect(items.map((i) => i.key)).toEqual(["intent", "bids", "ce"]);
    expect(items.map((i) => i.action !== null)).toEqual([true, true, true]);
  });

  it("lets Core open a submitted response in a popup", async () => {
    const withResponse = {
      ce: null,
      agreements: [],
      staffingForms: [
        {
          slot: "intent-to-work",
          slotLabel: "Intent to Work",
          formName: "Intent",
          fillLink: "/forms/fill/a",
          submitted: true,
          submittedAt: "2026-10-28T12:00:00Z",
          response: { answers: [{ label: "Hours per week", value: "10" }], detailHref: "/core/intent-to-work/u1" },
        },
      ],
    } as never;
    await render(createElement(StandingCard, { compliance: withResponse, isSelf: false, termCode: "26S" }));
    const view = [...container.querySelectorAll("button")].find((b) => b.textContent === "View")!;
    expect(view.className).toContain(TEXT_ACTION);
    expect(view.className).toContain(TOUCH_TARGET);
    await act(async () => view.click());
    const dialog = document.body.textContent ?? "";
    expect(dialog).toContain("Hours per week");
    expect(dialog).toContain("Open in Core");
    const openInCore = [...document.querySelectorAll("a")].find((a) => a.textContent === "Open in Core")!;
    expect(openInCore.className).toContain(TEXT_ACTION);
  });

  it("gives Core no form links, and a Nudge for missing CE credit", async () => {
    const items = standingItems(compliance as never, false, "UTC");
    expect(items.filter((i) => i.key !== "ce").every((i) => i.action === null)).toBe(true);
    await render(createElement(StandingCard, { compliance, isSelf: false, termCode: "26S" }));
    expect([...container.querySelectorAll("button")].map((b) => b.textContent)).toContain("Nudge");
  });

  it("asks a member with a credit for the reflection, and tells Core it is missing", async () => {
    const waiting = { ...(compliance as object), ce: { termCode: "26S", credits: 1, compliant: false, reflected: false } } as never;
    await render(createElement(StandingCard, { compliance: waiting, isSelf: true, termCode: "26S" }));
    expect(container.querySelector('a[href="/education/ce-credit"]')!.textContent).toBe("Write your reflection");
    act(() => root.unmount());
    container.remove();
    await render(createElement(StandingCard, { compliance: waiting, isSelf: false, termCode: "26S" }));
    expect(container.textContent).toContain("reflection not submitted");
    expect(container.querySelector('a[href="/education/ce-credit"]')).toBeNull();
  });

  it("sends Core's nudge once and then says so", async () => {
    const sent: unknown[] = [];
    const Stub = createRoutesStub([
      {
        path: "/",
        action: async ({ request }: { request: Request }) => {
          sent.push((await request.formData()).get("intent"));
          return { nudged: true };
        },
        Component: () => createElement(StandingCard, { compliance, isSelf: false, termCode: "26S" }),
      },
    ]);
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => root.render(createElement(Stub, { initialEntries: ["/"] })));
    const nudge = () => [...container.querySelectorAll("button")].find((b) => b.textContent?.startsWith("Nudge"))!;
    await act(async () => nudge().click());
    await act(async () => void (await new Promise((r) => setTimeout(r, 20))));
    expect(nudge().textContent).toBe("Nudged");
    await act(async () => nudge().click());
    expect(sent).toEqual(["nudge-ce"]);
  });

  it("never shows Nudge on your own profile", async () => {
    await render(createElement(StandingCard, { compliance, isSelf: true, termCode: "26S" }));
    expect(container.textContent).not.toContain("Nudge");
  });

  it("renders nothing with nothing to stand on", async () => {
    await render(createElement(StandingCard, { compliance: { ce: null, agreements: [], staffingForms: [] } as never, isSelf: true, termCode: "26S" }));
    expect(container.textContent).toBe("");
  });
});

describe("HistoryTimeline", () => {
  const groups = [
    {
      termCode: "26S",
      events: [{ key: "p", date: "2026-03-30T00:00:00Z", verb: "Joined", isDay: true, title: "Tuck Alumni Connect", meta: "Project · Engineering", level: "P1", strong: true, assignmentId: "a1" }],
    },
  ];

  it("shows each term band with its events", async () => {
    await render(createElement(HistoryTimeline, { groups }));
    const text = container.textContent ?? "";
    expect(text).toContain("History");
    expect(text).toContain("26S");
    expect(text).toContain("Mar 30");
    expect(text).toContain("Joined Tuck Alumni Connect");
    expect(text).toContain("Project · Engineering · P1 · Mar 30");
  });

  it("leaves the level out of the meta line when Core's level editor sits beside it", async () => {
    await render(createElement(HistoryTimeline, { groups, renderTrailing: () => createElement("span", null, "P1 editor") }));
    const text = container.textContent ?? "";
    expect(text).toContain("Project · Engineering · Mar 30");
    expect(text).not.toContain("Engineering · P1");
  });

  it("says so when there is nothing to show", async () => {
    await render(createElement(HistoryTimeline, { groups: [] }));
    expect(container.textContent).toContain("Nothing here yet.");
  });

  it("dates a term's first day as that day everywhere, and a moment by the reader's own day", async () => {
    const event = { verb: "Signed", meta: "26S", strong: false };
    const both = [
      {
        termCode: "26S",
        events: [
          { ...event, key: "day", title: "A", date: "2026-03-30T00:00:00Z", isDay: true },
          { ...event, key: "moment", title: "B", date: "2026-03-30T03:00:00Z", href: "/sign/b1" },
        ],
      },
    ];
    await render(createElement(HistoryTimeline, { groups: both }));
    const rows = [...container.querySelectorAll("li")].map((li) => li.textContent);
    expect(rows[0]).toContain("Mar 30");
    expect(rows[1]).toContain("Mar 29");
    expect(container.querySelector('a[href="/sign/b1"]')!.textContent).toBe("B");
  });

  it("lets Core put a level editor beside a project", async () => {
    await render(createElement(HistoryTimeline, { groups, renderTrailing: (e) => (e.assignmentId ? createElement("span", null, "edit-level") : null) }));
    expect(container.textContent).toContain("edit-level");
  });
});
