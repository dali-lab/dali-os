// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createRoutesStub } from "react-router";
import { DialogProvider } from "~/components/ui/dialog";
import { ToastProvider } from "~/components/ui/toast";
import type { LoaderData } from "~/calendar/lib/types";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("~/calendar/components/scheduling", () => ({ ParticipantPicker: () => null }));

const { AccountSection } = await import("~/calendar/components/CalendarsPanel");
const { ClassesManagerBody, hitSummary } = await import("~/calendar/components/ClassesManager");

let container: HTMLDivElement;
let root: Root;

async function mount(
  Component: () => React.ReactElement,
  action: (args: { request: Request }) => unknown,
  extraRoutes: Parameters<typeof createRoutesStub>[0] = [],
) {
  const Stub = createRoutesStub([{ path: "/", Component, loader: () => null, action: action as never }, ...extraRoutes]);
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () =>
    root.render(
      createElement(
        ToastProvider,
        null,
        createElement(DialogProvider, null, createElement(Stub, { initialEntries: ["/"] })),
      ),
    ),
  );
  await act(async () => {});
}

let release: () => void;
const gated = (result: unknown = null) => async () => {
  await new Promise<void>((r) => (release = r));
  return result;
};
const submitForm = (selector: string) =>
  act(async () => container.querySelector<HTMLFormElement>(selector)!.requestSubmit());
const confirmDialog = (label: string) =>
  act(async () =>
    Array.from(document.body.querySelectorAll<HTMLButtonElement>("button")).find((b) => b.textContent === label)!.click(),
  );

const sleep = (ms: number) => act(async () => void (await new Promise((r) => setTimeout(r, ms))));
const byLabel = (label: string) => container.querySelector<HTMLButtonElement>(`button[aria-label='${label}']`)!;

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const accountLink = {
  id: "l1",
  provider: "Google",
  externalEmail: "a@x.edu",
  displayName: null,
  subCalendars: [
    { id: "c1", summary: "Work", primary: false, color: null, enabled: true, writable: true },
    { id: "c2", summary: "Home", primary: false, color: null, enabled: true, writable: true },
  ],
} as unknown as Parameters<typeof AccountSection>[0]["link"];

const accountSection = () =>
  createElement(AccountSection, {
    link: accountLink,
    calendars: [],
    hiddenCals: new Set<string>(),
    toggleHiddenCal: () => {},
    showAvailabilityToggle: false,
    defaultEventDest: null,
    setMain: () => {},
  });

describe("calendar rows in the settings panel", () => {
  it("shows a rename failure on that calendar, not in the new calendar form", async () => {
    await mount(
      accountSection,
      async () => ({ error: "Google refused the rename" }),
    );
    await act(async () => byLabel("Rename Work").click());
    await act(async () =>
      container.querySelector<HTMLFormElement>("form:has(input[value='cal-rename'])")!.requestSubmit(),
    );
    await sleep(50);

    const message = Array.from(container.querySelectorAll("p")).find((p) =>
      p.textContent?.includes("Google refused the rename"),
    )!;
    expect(message).toBeTruthy();
    expect(message.closest("form:has(input[value='cal-create'])")).toBeNull();
  });
});

describe("calendar colour swatch", () => {
  it("opens the palette and submits the picked colour", async () => {
    const seen: Record<string, FormDataEntryValue>[] = [];
    await mount(accountSection, async ({ request }) => {
      seen.push(Object.fromEntries(await request.formData()));
      return null;
    });
    await act(async () => byLabel("Change the color of Work").click());
    await act(async () => document.body.querySelector<HTMLButtonElement>("button[aria-label='Color 10']")!.click());
    await sleep(20);
    expect(seen).toContainEqual(
      expect.objectContaining({ intent: "cal-recolor", linkId: "l1", calendarId: "c1", color: "#d50000" }),
    );
    expect(document.body.querySelector("button[aria-label='Color 10']")).toBeNull();
  });

  it("shows and hides a calendar on the grid with the shared switch", async () => {
    const toggled: string[] = [];
    const panel = () => createElement(AccountSection, { ...accountSection().props, toggleHiddenCal: (id: string) => toggled.push(id) });
    await mount(panel, async () => null);
    const toggle = document.body.querySelector<HTMLInputElement>("input[role=switch][aria-label='Show Work on grid']")!;
    expect(toggle.checked).toBe(true);
    await act(async () => toggle.click());
    expect(toggled).toEqual(["c1"]);
  });
});

describe("calendar rows while a write is in flight", () => {
  const modal = accountSection;

  it("shows the new name and closes the field the moment rename is saved", async () => {
    await mount(modal, gated());
    await act(async () => byLabel("Rename Work").click());
    const input = container.querySelector<HTMLInputElement>("input[name='summary']")!;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    await act(async () => {
      setter.call(input, "Office");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await submitForm("form:has(input[value='cal-rename'])");

    expect(container.querySelector("form:has(input[value='cal-rename'])")).toBeNull();
    expect(container.textContent).toContain("Office");
    await act(async () => release());
  });

  it("opens the field again with the error when the rename fails", async () => {
    await mount(modal, gated({ error: "Google refused the rename" }));
    await act(async () => byLabel("Rename Work").click());
    await submitForm("form:has(input[value='cal-rename'])");
    await act(async () => release());
    await sleep(20);

    expect(container.querySelector("form:has(input[value='cal-rename'])")).not.toBeNull();
    expect(container.textContent).toContain("Google refused the rename");
  });

  it("hides a calendar being deleted and brings it back if the delete fails", async () => {
    await mount(modal, gated({ error: "Google refused the delete" }));
    await act(async () => byLabel("Delete Work").click());
    await confirmDialog("Delete");

    expect(byLabel("Delete Work")).toBeNull();
    expect(byLabel("Delete Home")).not.toBeNull();
    await act(async () => release());
    await sleep(20);
    expect(byLabel("Delete Work")).not.toBeNull();
    expect(container.textContent).toContain("Google refused the delete");
  });
});

describe("ClassesManagerBody", () => {
  const cls = (id: string, extra: Record<string, unknown> = {}) => ({
    id,
    title: `Class ${id}`,
    periodCode: null,
    meetings: [],
    location: null,
    storage: "Local",
    linkId: null,
    calendarId: null,
    destinationLabel: "In DALI only",
    termId: "t1",
    offeringCrn: `crn-${id}`,
    subject: null,
    courseNumber: null,
    section: null,
    pendingChange: null,
    kept: false,
    level: null,
    sectionType: null,
    sectionDates: null,
    ...extra,
  });
  const dataWith = (classes: unknown[], extra: Record<string, unknown> = {}) =>
    ({
      classTerm: { id: "t1", code: "27W" },
      classTerms: [{ id: "t1", code: "27W" }],
      classDestinations: [{ kind: "local", label: "In DALI only" }],
      memberClasses: classes,
      notTakingClassTermIds: [],
      ...extra,
    }) as unknown as LoaderData;
  const changed = cls("a", {
    pendingChange: { kinds: ["room"], summary: "Room is now Kemeny 105 (was Kemeny 008).", offeringFingerprint: "f1" },
  });
  const byText = (text: string) =>
    Array.from(container.querySelectorAll<HTMLButtonElement>("button")).find((b) => b.textContent?.trim() === text);

  it("shows Dartmouth's change on the class row with level and type", async () => {
    await mount(() => createElement(ClassesManagerBody, { data: dataWith([{ ...changed, level: "Grad", sectionType: "Seminar" }]) }), () => null);
    expect(container.textContent).toContain("Dartmouth changed this class.");
    expect(container.textContent).toContain("Room is now Kemeny 105 (was Kemeny 008).");
    expect(container.textContent).toContain("Grad");
    expect(container.textContent).toContain("Seminar");
    expect(byLabel("Update Class a from the timetable")).toBeNull();
  });

  it("updates the calendar, shows progress, then confirms the new room", async () => {
    const seen: string[] = [];
    await mount(
      () => createElement(ClassesManagerBody, { data: dataWith([changed]) }),
      async ({ request }) => {
        seen.push(String((await request.formData()).get("intent")));
        await new Promise<void>((r) => (release = r));
        return null;
      },
    );
    await act(async () => byText("Update calendar")!.click());
    expect(seen).toEqual(["class-refresh"]);
    expect(container.textContent).toContain("Updating your calendar.");
    expect(byText("Update calendar")!.disabled).toBe(true);
    expect(byText("Keep mine")).toBeUndefined();
    await act(async () => release());
    await sleep(20);
    expect(container.textContent).toContain("Updated. Room is now Kemeny 105.");
    await act(async () => byText("Dismiss")!.click());
    expect(container.textContent).not.toContain("Updated.");
  });

  it("keeps the member's version", async () => {
    const seen: string[] = [];
    await mount(
      () => createElement(ClassesManagerBody, { data: dataWith([changed]) }),
      async ({ request }) => {
        seen.push(String((await request.formData()).get("intent")));
        return null;
      },
    );
    await act(async () => byText("Keep mine")!.click());
    await sleep(20);
    expect(seen).toEqual(["class-keep-mine"]);
  });

  it("notes a kept version and a section's own dates", async () => {
    await mount(
      () =>
        createElement(ClassesManagerBody, {
          data: dataWith([cls("a", { kept: true, sectionDates: { startDate: "2027-01-11", endDate: "2027-03-05" } })]),
        }),
      () => null,
    );
    expect(container.textContent).toContain("Jan 11 to Mar 5");
    expect(container.textContent).toContain("Kept your version");
  });

  it("offers to stop reminders when the member has no classes this term", async () => {
    const seen: Record<string, string>[] = [];
    await mount(
      () => createElement(ClassesManagerBody, { data: dataWith([]) }),
      async ({ request }) => {
        seen.push(Object.fromEntries(await request.formData()) as Record<string, string>);
        return null;
      },
    );
    await act(async () => byText("I'm not taking classes in 27W")!.click());
    await sleep(20);
    expect(seen).toEqual([{ intent: "class-term-optout", termId: "t1" }]);
  });

  it("shows the opted-out state and lets the member undo it", async () => {
    const seen: Record<string, string>[] = [];
    await mount(
      () => createElement(ClassesManagerBody, { data: dataWith([], { notTakingClassTermIds: ["t1"] }) }),
      async ({ request }) => {
        seen.push(Object.fromEntries(await request.formData()) as Record<string, string>);
        return null;
      },
    );
    expect(container.textContent).toContain("You're not taking classes in 27W");
    expect(container.querySelector("input[placeholder^='Add a class']")).toBeNull();
    await act(async () => byText("I'm taking classes")!.click());
    await sleep(20);
    expect(seen).toEqual([{ intent: "class-term-optout", termId: "t1", undo: "1" }]);
  });
});

describe("ClassesManagerBody while a write is in flight", () => {
  const cls = (id: string) => ({
    id,
    title: `Class ${id}`,
    periodCode: null,
    meetings: [],
    location: null,
    storage: "Local",
    linkId: null,
    calendarId: null,
    destinationLabel: "In DALI only",
    termId: "t1",
    offeringCrn: null,
    subject: null,
    courseNumber: null,
    section: null,
    pendingChange: null,
    kept: false,
    level: null,
    sectionType: null,
    sectionDates: null,
  });
  const data = {
    classTerm: { id: "t1", code: "26F" },
    classTerms: [{ id: "t1", code: "26F" }],
    notTakingClassTermIds: [],
    classDestinations: [{ kind: "local", label: "In DALI only" }],
    memberClasses: [cls("a"), cls("b")],
  } as unknown as LoaderData;
  const hit = (crn: string) => ({
    crn,
    subject: "COSC",
    number: "052",
    section: "01",
    title: `Course ${crn}`,
    periodCode: "10",
    periodText: null,
    building: null,
    room: null,
    instructor: null,
    crosslist: null,
    distributive: null,
    shortTitle: null,
    level: "Undergrad" as const,
    sectionType: null,
    instructors: [],
    description: null,
    prerequisites: null,
    distributives: [],
    worldCulture: null,
    sessions: [],
    startDate: null,
    endDate: null,
    enrollLimit: null,
  });

  it("hides a class being removed and brings it back if the removal fails", async () => {
    await mount(() => createElement(ClassesManagerBody, { data }), gated({ error: "Google refused" }));
    await act(async () => byLabel("Remove Class a").click());
    await confirmDialog("Remove");

    expect(byLabel("Remove Class a")).toBeNull();
    expect(byLabel("Remove Class b")).not.toBeNull();
    await act(async () => release());
    await sleep(20);
    expect(byLabel("Remove Class a")).not.toBeNull();
  });

  it("marks several quick-added sections as Added while their requests are still out", async () => {
    await mount(
      () => createElement(ClassesManagerBody, { data }),
      gated(),
      [{ path: "/api/timetable/courses", loader: () => ({ courses: [hit("1"), hit("2")] }) }],
    );
    const search = container.querySelector<HTMLInputElement>("input[placeholder^='Add a class']")!;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    await act(async () => {
      setter.call(search, "COSC");
      search.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await sleep(400);

    const addButtons = () => Array.from(container.querySelectorAll<HTMLButtonElement>("button")).filter((b) => b.textContent?.trim() === "Add");
    expect(addButtons()).toHaveLength(2);
    await act(async () => addButtons()[0]!.click());
    expect(addButtons()).toHaveLength(1);
    await act(async () => addButtons()[0]!.click());
    expect(addButtons()).toHaveLength(0);
    expect(container.textContent?.match(/Added(?! by hand)/g)).toHaveLength(2);
    await act(async () => release());
  });

  const timed = {
    ...hit("9"),
    title: "Full-Stack Web Development",
    sectionType: "Lecture",
    distributives: ["INT or TMV"],
    worldCulture: "NW, CI",
    description: "Build and deploy web apps.",
    prerequisites: "COSC 10.",
    instructors: [{ netid: "f001", name: "Ada Lovelace", isPrimary: true }],
    startDate: "2027-01-05T05:00:00Z",
    endDate: "2027-03-16T04:00:00Z",
    sessions: [
      { days: [4], startMin: 735, endMin: 785, isXHour: true, building: "Kemeny", room: "007", startDate: null, endDate: null },
      { days: [1, 3, 5], startMin: 610, endMin: 675, isXHour: false, building: "Kemeny", room: "008", startDate: null, endDate: null },
    ],
  };
  async function searchFor(hits: unknown[], action: (args: { request: Request }) => unknown) {
    await mount(
      () => createElement(ClassesManagerBody, { data }),
      action,
      [{ path: "/api/timetable/courses", loader: () => ({ courses: hits }) }],
    );
    const search = container.querySelector<HTMLInputElement>("input[placeholder^='Add a class']")!;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    await act(async () => {
      setter.call(search, "cosc 52");
      search.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await sleep(400);
  }

  it("shows a result's level, type and meeting, and its description when expanded", async () => {
    await searchFor([timed], () => null);
    expect(container.textContent).toContain("1 section in 26F");
    expect(container.textContent).toContain("Undergrad");
    const tags = Array.from(container.querySelectorAll("span")).map((e) => e.textContent);
    expect(tags).toEqual(expect.arrayContaining(["INT or TMV", "NW", "CI"]));
    expect(container.textContent).toContain("Mon, Wed, Fri 10:10 to 11:15 am · Kemeny 008, X-hour Thu · Ada Lovelace");
    expect(container.textContent).not.toContain("Build and deploy web apps.");
    await act(async () => byLabel("Show details for COSC 052.01").click());
    expect(container.textContent).toContain("Thu 12:15 to 1:05 pm · Kemeny 007");
    expect(container.textContent).toContain("Build and deploy web apps.");
    expect(container.textContent).toContain("PrerequisitesCOSC 10.".replace("Prerequisites", "Prerequisites "));
  });

  const sent = () => {
    const seen: Record<string, string>[] = [];
    const action = async ({ request }: { request: Request }) => {
      const form = Object.fromEntries(await request.formData()) as Record<string, string>;
      seen.push(form);
      return form.intent === "class-add" ? { classId: "new-class" } : null;
    };
    return { seen, action };
  };
  const addButton = () => [...container.querySelectorAll<HTMLButtonElement>("button")].find((b) => b.textContent?.trim() === "Add")!;
  const toastButton = (label: string) =>
    Array.from(document.body.querySelectorAll<HTMLButtonElement>("button")).find((b) => b.textContent === label);

  it("adds a section with its X-hour by default and offers Undo", async () => {
    const { seen, action } = sent();
    await searchFor([timed], action);
    await act(async () => addButton().click());
    await sleep(30);
    expect(seen[0]).toMatchObject({
      intent: "class-add",
      title: "COSC 52 Full-Stack Web Development",
      offeringCrn: "9",
      periodCode: "10",
      includeXHour: "1",
      location: "Kemeny 008",
      termId: "t1",
    });
    expect(document.body.textContent).toContain("Added COSC 52 and its X-hour to your DALI calendar");
    await act(async () => toastButton("Undo")!.click());
    await sleep(20);
    expect(seen[1]).toEqual({ intent: "class-remove", classId: "new-class" });
  });

  it("leaves the X-hour out when the member unticks it in the details", async () => {
    const { seen, action } = sent();
    await searchFor([timed], action);
    await act(async () => byLabel("Show details for COSC 052.01").click());
    const x = container.querySelector<HTMLInputElement>("input[aria-label='Add the X-hour for COSC 052.01']")!;
    expect(x.checked).toBe(true);
    await act(async () => x.click());
    await act(async () => addButton().click());
    await sleep(30);
    expect(seen[0]).toMatchObject({ intent: "class-add", includeXHour: "" });
    expect(document.body.textContent).toContain("Added COSC 52 to your DALI calendar");
  });

  it("opens the form with the course filled in for a section with no set time", async () => {
    const { seen, action } = sent();
    await searchFor([{ ...hit("7"), periodCode: "AR", periodText: "Arranged", building: "Kemeny", room: "105" }], action);
    expect(addButton().title).toBe("Set its times, then add it");
    await act(async () => container.querySelector<HTMLButtonElement>("button[title='Set its times, then add it']")!.click());
    expect(seen).toEqual([]);
    expect(container.querySelector<HTMLInputElement>("input[name='title']")!.value).toBe("COSC 52 Course 7");
    expect(container.querySelector<HTMLInputElement>("input[name='location']")!.value).toBe("Kemeny 105");
    expect(container.querySelector<HTMLInputElement>("input[name='offeringCrn']")!.value).toBe("7");
    expect(container.textContent).toContain("Dartmouth lists this as “Arranged”");
  });

  it("opens an empty form from Add it yourself", async () => {
    await mount(() => createElement(ClassesManagerBody, { data }), () => null);
    await act(async () =>
      Array.from(container.querySelectorAll<HTMLButtonElement>("button")).find((b) => b.textContent === "Add it yourself")!.click(),
    );
    expect(container.textContent).toContain("Add a class yourself");
    expect(container.querySelector<HTMLInputElement>("input[name='title']")!.value).toBe("");
    expect(container.querySelector<HTMLInputElement>("input[name='intent']")!.value).toBe("class-add");
  });

  it("edits a class in place in the list", async () => {
    await mount(() => createElement(ClassesManagerBody, { data }), () => null);
    await act(async () => byLabel("Edit Class a").click());
    expect(container.querySelector<HTMLInputElement>("input[name='intent']")!.value).toBe("class-update");
    expect(container.querySelector<HTMLInputElement>("input[name='classId']")!.value).toBe("a");
    expect(byLabel("Edit Class a")).toBeNull();
    expect(byLabel("Edit Class b")).not.toBeNull();
  });
});

describe("class rows", () => {
  const row = (extra: Record<string, unknown> = {}) => ({
    id: "c1",
    title: "COSC 52 Full-Stack Web Development",
    periodCode: "10",
    meetings: [{ kind: "main", days: [1, 3, 5], startMin: 610, endMin: 675 }],
    location: "Kemeny 008",
    storage: "Google",
    linkId: "l1",
    calendarId: "cal",
    destinationLabel: "a@x.edu · Classes",
    termId: "t1",
    offeringCrn: "9",
    subject: "COSC",
    courseNumber: "052",
    section: "01",
    pendingChange: null,
    kept: false,
    level: null,
    sectionType: null,
    sectionDates: null,
    xHour: { kind: "xhour", days: [4], startMin: 735, endMin: 785, location: "Kemeny 007" },
    ...extra,
  });
  const dataOf = (c: unknown) =>
    ({
      classTerm: { id: "t1", code: "27W" },
      classTerms: [{ id: "t1", code: "27W" }],
      classDestinations: [{ kind: "google-dedicated", linkId: "l1", label: "a@x.edu · Classes calendar" }],
      memberClasses: [c],
      notTakingClassTermIds: [],
    }) as unknown as LoaderData;
  const xBox = () =>
    container.querySelector<HTMLInputElement>("input[aria-label='Put the X-hour for COSC 52 Full-Stack Web Development on your calendar']");

  it("shows an X-hour that isn't on the calendar and turns it on, with Undo", async () => {
    const seen: Record<string, string>[] = [];
    await mount(
      () => createElement(ClassesManagerBody, { data: dataOf(row()) }),
      async ({ request }) => {
        seen.push(Object.fromEntries(await request.formData()) as Record<string, string>);
        return null;
      },
    );
    expect(container.textContent).toContain("Thu 12:15 to 1:05 pm · Kemeny 007 · not on your calendar");
    expect(xBox()!.checked).toBe(false);
    await act(async () => xBox()!.click());
    await sleep(30);
    expect(seen[0]).toEqual({ intent: "class-xhour", classId: "c1", on: "1" });
    expect(document.body.textContent).toContain("Added the X-hour for COSC 52 to your Classes calendar");
    await act(async () =>
      Array.from(document.body.querySelectorAll<HTMLButtonElement>("button")).find((b) => b.textContent === "Undo")!.click(),
    );
    await sleep(20);
    expect(seen[1]).toEqual({ intent: "class-xhour", classId: "c1", on: "0" });
  });

  it("has no X-hour line for a class without one", async () => {
    await mount(() => createElement(ClassesManagerBody, { data: dataOf(row({ xHour: null })) }), () => null);
    expect(xBox()).toBeNull();
    expect(container.textContent).not.toContain("X-hour");
  });

  it("warns that removing a Google class deletes its events there", async () => {
    await mount(
      () =>
        createElement(ClassesManagerBody, {
          data: dataOf(row({ meetings: [row().meetings[0], { kind: "xhour", days: [4], startMin: 735, endMin: 785 }] })),
        }),
      () => null,
    );
    await act(async () => byLabel("Remove COSC 52 Full-Stack Web Development").click());
    expect(document.body.textContent).toContain("Remove COSC 52?");
    expect(document.body.textContent).toContain(
      "This deletes its class and X-hour events from your Classes calendar on Google. Notes or links you added to those events in Google are deleted too.",
    );
  });
});

describe("hitSummary", () => {
  const base = {
    crn: "10745", subject: "AAAS", number: "014", section: "01", title: "PreColonial African History",
    shortTitle: null, level: "Undergrad" as const, sectionType: "Lecture", periodCode: "2A", periodText: null,
    building: null, room: null, instructor: null, crosslist: null, description: null, prerequisites: null,
    distributive: null, distributives: [], worldCulture: null, startDate: null, endDate: null, enrollLimit: null,
  };

  it("lists every main meeting when a section has more than one, longest first", () => {
    expect(
      hitSummary({
        ...base,
        instructors: [{ netid: "d001", name: "Grace Hopper", isPrimary: true }],
        sessions: [
          { days: [3], startMin: 995, endMin: 1045, isXHour: false, building: "Carson", room: "060", startDate: null, endDate: null },
          { days: [2, 4], startMin: 865, endMin: 975, isXHour: false, building: "Carson", room: "060", startDate: null, endDate: null },
        ],
      }),
    ).toBe("Tue, Thu 2:25 to 4:15 pm · Carson 060, Wed 4:35 to 5:25 pm · Carson 060 · Grace Hopper");
  });

  it("names the X-hour day after the main meetings", () => {
    expect(
      hitSummary({
        ...base,
        instructors: [],
        sessions: [
          { days: [4], startMin: 735, endMin: 785, isXHour: true, building: null, room: null, startDate: null, endDate: null },
          { days: [1, 3, 5], startMin: 610, endMin: 675, isXHour: false, building: null, room: null, startDate: null, endDate: null },
        ],
      }),
    ).toBe("Mon, Wed, Fri 10:10 to 11:15 am, X-hour Thu");
  });

  it("says when a section has no set time", () => {
    expect(hitSummary({ ...base, instructors: [], sessions: [] })).toBe("Arranged with the instructor, no set time");
  });
});
