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
    expect(text).toContain("0 of 1 course");
    expect(text).not.toContain("courses");
  });

  it("gives the member a link only to forms still open, and to courses", () => {
    const items = standingItems(compliance as never, true);
    expect(items.map((i) => i.key)).toEqual(["intent", "bids", "ce"]);
    expect(items.map((i) => i.action !== null)).toEqual([false, true, true]);
  });

  it("asks for the reflection once the course is done", async () => {
    const reflecting = { ce: { termCode: "26F", credits: 1, compliant: false, reflected: false }, agreements: [], staffingForms: [] } as never;
    await render(createElement(StandingCard, { compliance: reflecting, isSelf: true, termCode: "26F" }));
    expect(container.textContent).toContain("Reflection not submitted");
    expect(container.querySelector('a[href="/education/ce-credit"]')?.textContent).toBe("Write your reflection");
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
    const items = standingItems(compliance as never, false);
    expect(items.filter((i) => i.key !== "ce").every((i) => i.action === null)).toBe(true);
    await render(createElement(StandingCard, { compliance, isSelf: false, termCode: "26S" }));
    expect([...container.querySelectorAll("button")].map((b) => b.textContent)).toEqual(["Nudge"]);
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
      events: [{ key: "p", date: "2026-03-30T15:00:00Z", verb: "Joined", title: "Tuck Alumni Connect", meta: "Project · Engineering", level: "P1", strong: true, assignmentId: "a1" }],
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

  it("keeps the card and title in the public view, without an inner scroll", async () => {
    await render(createElement(HistoryTimeline, { groups, plain: true }));
    expect(container.textContent).toContain("History");
    expect(container.querySelector("section")!.className).not.toContain("overflow-y-auto");
  });

  it("labels each term with a plain heading, not a filled band or an uppercase label, and nothing in bold", async () => {
    await render(createElement(HistoryTimeline, { groups }));
    const term = container.querySelector("h4")!;
    expect(term.className).not.toMatch(/uppercase|\bbg-/);
    expect(container.innerHTML).not.toMatch(/font-(bold|extrabold)/);
  });

  it("links a signed agreement to its signed copy only when it has somewhere to go", async () => {
    const signed = { key: "signed-1", date: "2026-04-02T12:00:00.000Z", verb: "Signed", title: "Member agreement", meta: "26S", strong: false };
    await render(createElement(HistoryTimeline, { groups: [{ termCode: "26S", events: [{ ...signed, href: "/sign/b1" }, { ...signed, key: "signed-2" }] }] }));
    expect([...container.querySelectorAll("a")].map((a) => a.getAttribute("href"))).toEqual(["/sign/b1"]);
  });

  it("lets Core put a level editor beside a project", async () => {
    await render(createElement(HistoryTimeline, { groups, renderTrailing: (e) => (e.assignmentId ? createElement("span", null, "edit-level") : null) }));
    expect(container.textContent).toContain("edit-level");
  });
});

it("dates forms and agreements by the reader's own day, and leaves a term's start day alone", async () => {
  const forms = { ce: null, agreements: [], staffingForms: [{ slot: "x", slotLabel: "Staffing form", submitted: true, submittedAt: "2026-10-14T03:00:00.000Z", fillLink: "/f" }] } as never;
  const event = (key: string, date: string) => ({ key, date, verb: "Signed", title: key, meta: "", strong: false });
  const groups = [{ termCode: "26F", events: [event("late", "2026-10-12T03:00:00.000Z"), event("term-start", "2026-09-14")] }];
  const Stub = createRoutesStub([
    {
      id: "routes/layout",
      path: "/",
      loader: () => ({ userTimeZone: "America/Los_Angeles" }),
      Component: () => createElement("div", null, createElement(StandingCard, { compliance: forms, isSelf: true, termCode: "26F" }), createElement(HistoryTimeline, { groups })),
    },
  ]);
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => root.render(createElement(Stub, { initialEntries: ["/"] })));
  await act(async () => void (await new Promise((r) => setTimeout(r, 20))));
  expect(container.textContent).toContain("Submitted Oct 13");
  expect(container.textContent).toContain("Oct 11");
  expect(container.textContent).toContain("Sep 14");
});
