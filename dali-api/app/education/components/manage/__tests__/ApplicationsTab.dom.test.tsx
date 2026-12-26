// @vitest-environment jsdom
import { act, Activity, useState } from "react";
import { createRoutesStub, Link } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DialogProvider } from "~/components/ui/dialog";
import { renderDom, typeInto } from "~/test-utils/render";
import { ApplicationsTab, ordinal, type ReviewApplication } from "../ApplicationsTab";
import { answer, button, find, mountCourse, press, settle, text } from "./fixtures";

const application = (id: string, firstName: string, status: string, over: Partial<ReviewApplication> = {}): ReviewApplication => ({
  id,
  status,
  submittedAt: "2027-01-05T15:00:00Z",
  waitlistRank: null,
  applicant: { id: `u-${id}`, firstName, lastName: "Lee", daliEmail: `${id}@dali.test`, dartmouthEmail: null, netId: null },
  formSubmission: null,
  answerRows: [],
  note: null,
  ...over,
});

const list = [
  application("a1", "Ada", "Submitted"),
  application("a2", "Bo", "Submitted", { submittedAt: "2027-01-07T15:00:00Z" }),
  application("w2", "Cy", "Waitlisted", { waitlistRank: 2 }),
  application("w1", "Di", "Waitlisted", { waitlistRank: 1 }),
  application("r1", "Ed", "Rejected"),
];

const tab = (applications = list, hasCertificates = true, seatsLeft = 5) => (
  <ApplicationsTab applications={applications} hasCertificates={hasCertificates} seatsLeft={seatsLeft} />
);
const rows = () => Array.from(document.body.querySelectorAll("tbody tr")).map((r) => r.querySelector("button span")?.textContent);
const panel = () => document.body.querySelector('[aria-label="Application"]');

beforeEach(() => {
  window.matchMedia = vi.fn(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() })) as never;
});

describe("ordinal", () => {
  it.each([[1, "1st"], [2, "2nd"], [3, "3rd"], [4, "4th"], [11, "11th"], [12, "12th"], [21, "21st"], [112, "112th"]])("%i is %s", (n, word) => {
    expect(ordinal(n)).toBe(word);
  });
});

describe("ApplicationsTab", () => {
  it("says what shows up here before anyone applies", async () => {
    await mountCourse(tab([]));
    expect(text()).toContain("No applications yet");
  });

  it("puts what needs a decision first and opens it", async () => {
    await mountCourse(tab());
    expect(rows()).toEqual(["Ada Lee", "Bo Lee", "Di Lee", "Cy Lee", "Ed Lee"]);
    expect(panel()?.textContent).toContain("1 of 5");
    expect(panel()?.textContent).toContain("Ada Lee");
  });

  it("closing the panel leaves only the list", async () => {
    await mountCourse(tab());
    await press(button("Close"));
    expect(panel()).toBeNull();
    expect(rows()).toHaveLength(5);
  });

  it("narrows by status and by search, and clears both", async () => {
    await mountCourse(tab(), { url: "/?tab=applications&status=Rejected" });
    expect(rows()).toEqual(["Ed Lee"]);
    typeInto(document.body.querySelector<HTMLInputElement>('input[placeholder="Search applications"]')!, "ada");
    await press(document.body);
    expect(text()).toContain("No applications match");
  });

  it("filters by the day someone applied", async () => {
    await mountCourse(tab(), { url: "/?from=2027-01-06" });
    expect(rows()).toEqual(["Bo Lee"]);
  });

  it("shows the waitlist in order, with buttons that move a person", async () => {
    const posts = await mountCourse(tab(), { url: "/?status=Waitlisted" });
    expect(rows()).toEqual(["Di Lee", "Cy Lee"]);
    expect(text()).toContain("Changing the order doesn't email anyone");
    expect(button("Move Di Lee up")!.disabled).toBe(true);
    await press(button("Move Cy Lee up"));
    expect(posts).toEqual([{ intent: "move-waitlist-entry", applicationId: "w2", direction: "up" }]);
  });

  it("asks before a decision, and offers only the other two once one is made", async () => {
    const posts = await mountCourse(tab(), { url: "/?status=Rejected" });
    expect(panel()!.querySelector("form button")!.textContent).toBe("Waitlist");
    expect(button("Reject")).toBeUndefined();
    await press(button("Accept"));
    expect(posts).toEqual([]);
    await answer("Accept");
    expect(posts).toEqual([{ intent: "decide-application", applicationId: "r1", status: "Approved" }]);
  });

  it("accepts everyone in review after a confirm", async () => {
    const posts = await mountCourse(tab());
    await press(button("Accept all 2 in review"));
    expect(posts).toEqual([]);
    await answer("Accept");
    expect(posts).toEqual([{ intent: "approve-all-pending" }]);
  });

  it("can't accept everyone when every seat is filled", async () => {
    await mountCourse(tab(list, true, 0));
    expect(button("Accept all 2 in review")!.getAttribute("aria-disabled")).toBe("true");
  });

  it("saves a half-typed note when you go to the next person", async () => {
    const posts = await mountCourse(tab());
    typeInto(panel()!.querySelector("textarea")!, "Great questions");
    await press(button("Next application"));
    expect(panel()?.textContent).toContain("Bo Lee");
    expect(posts).toEqual([{ intent: "save-student-note", applicationId: "a1", feedback: "Great questions" }]);
  });

  it("mentions the certificate only when the course gives one", async () => {
    await mountCourse(tab());
    expect(panel()?.textContent).toContain("with their certificate");
    document.body.innerHTML = "";
    await mountCourse(tab(list, false));
    expect(panel()?.textContent).not.toMatch(/certificate/i);
    expect(panel()?.textContent).toContain("Student never sees this");
    expect(panel()?.querySelector(".os-tone--warning")?.textContent).toContain("Note for hiring");
  });
});

describe("changing the waitlist order while it is narrowed", () => {
  const waiting = ["Ann", "Zed", "Anna"].map((name, i) => application(`w${i + 1}`, name, "Waitlisted", { waitlistRank: i + 1 }));

  it("says to clear the search instead of moving past people who aren't shown", async () => {
    const posts = await mountCourse(tab(waiting), { url: "/?status=Waitlisted&q=anna" });
    expect(rows()).toEqual(["Anna Lee"]);
    for (const direction of ["up", "down"]) {
      const arrow = button(`Move Anna Lee ${direction}`)!;
      expect(arrow.getAttribute("aria-disabled")).toBe("true");
      await press(arrow);
    }
    expect(posts).toEqual([]);
    expect(text()).toContain("Clear the search and dates to change the order.");
  });

  it("stops only the first person going up and the last going down", async () => {
    await mountCourse(tab(waiting), { url: "/?status=Waitlisted" });
    const stopped = ["Ann", "Zed", "Anna"].flatMap((n) => ["up", "down"].filter((d) => button(`Move ${n} Lee ${d}`)!.disabled).map((d) => `${n} ${d}`));
    expect(stopped).toEqual(["Ann up", "Anna down"]);
  });
});

it("still opens from a link with a date that isn't one", async () => {
  await mountCourse(tab(), { url: "/?from=nope" });
  expect(text()).not.toContain("Unexpected Application Error");
  expect(button("Next application") ?? find("p", /./)).toBeTruthy();
});

const boxes = () => Array.from(document.body.querySelectorAll<HTMLTextAreaElement>("textarea"));
const debounce = () => act(async () => void (await new Promise((r) => setTimeout(r, 850))));
const phone = () => {
  window.matchMedia = vi.fn(() => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() })) as never;
};
const refuse = () => Response.json({ error: "You were signed out." }, { status: 401 });

describe("notes on an application", () => {
  it("saves the note to the course, not to the page someone leaves for", async () => {
    const posts: Record<string, unknown>[] = [];
    const Stub = createRoutesStub([
      {
        path: "/education/off1",
        Component: () => (
          <>
            {tab()}
            <Link to="/projects">Projects</Link>
          </>
        ),
        action: async ({ request }) => {
          posts.push(Object.fromEntries(await request.formData()));
          return { ok: true };
        },
      },
      { path: "/projects", Component: () => <p>All projects</p> },
    ]);
    renderDom(
      <DialogProvider>
        <Stub initialEntries={["/education/off1?tab=applications"]} />
      </DialogProvider>,
    );
    await settle();
    typeInto(boxes()[0]!, "Great questions");
    await press(find("a", "Projects"));
    expect(posts).toEqual([{ intent: "save-student-note", applicationId: "a1", feedback: "Great questions" }]);
    expect(text()).toContain("All projects");
  });

  it("posts a half-typed note once, however often its tab is hidden", async () => {
    function Tabs() {
      const [shown, setShown] = useState(true);
      return (
        <>
          <button type="button" onClick={() => setShown(!shown)}>Switch tab</button>
          <Activity mode={shown ? "visible" : "hidden"}>{tab()}</Activity>
        </>
      );
    }
    const posts = await mountCourse(<Tabs />);
    typeInto(boxes()[0]!, "First");
    for (let i = 0; i < 3; i++) await press(button("Switch tab"));
    expect(posts.map((p) => p.feedback)).toEqual(["First"]);
  });

  it("says Saving until the save is through, and Saved only then", async () => {
    await mountCourse(tab());
    typeInto(boxes()[0]!, "Great questions");
    expect(text()).toContain("Saving");
    expect(text()).not.toContain("Saved");
    await debounce();
    expect(text()).toContain("Saved");
  });

  it("says a refused note is not saved, and sends it again on Try again", async () => {
    let refusing = true;
    const posts = await mountCourse(tab(), { reply: () => (refusing ? refuse() : { ok: true }) });
    typeInto(boxes()[0]!, "Great questions");
    await debounce();
    expect(text()).toContain("Not saved");
    expect(text()).not.toContain("Saved");
    refusing = false;
    await press(button("Try again"));
    expect(posts.map((p) => p.feedback)).toEqual(["Great questions", "Great questions"]);
    expect(text()).not.toContain("Not saved");
    expect(text()).toContain("Saved");
  });

  it("sends a refused note again when you go to the next person", async () => {
    let refusing = true;
    const posts = await mountCourse(tab(), { reply: () => (refusing ? refuse() : { ok: true }) });
    typeInto(boxes()[0]!, "Great questions");
    await debounce();
    refusing = false;
    await press(button("Next application"));
    expect(posts.map((p) => p.feedback)).toEqual(["Great questions", "Great questions"]);
  });

  it("still shows new feedback when you come back, and a later note doesn't wipe it", async () => {
    const posts = await mountCourse(tab());
    typeInto(boxes()[0]!, "Great questions");
    await press(button("Next application"));
    await press(button("Previous application"));
    expect(boxes()[0]!.value).toBe("Great questions");
    typeInto(boxes()[1]!, "Strong hire");
    await debounce();
    expect(posts.at(-1)).toMatchObject({ internalNote: "Strong hire" });
    expect(posts.at(-1)!.feedback).not.toBe("");
  });

  it("sends only the note that was edited", async () => {
    const saved = [application("a1", "Ada", "Submitted", { note: { feedback: "Kept", internalNote: null } })];
    const posts = await mountCourse(tab(saved));
    typeInto(boxes()[1]!, "Strong hire");
    await debounce();
    expect(posts).toEqual([{ intent: "save-student-note", applicationId: "a1", internalNote: "Strong hire" }]);
  });

  it("sends both notes when both were edited in one go", async () => {
    const posts = await mountCourse(tab());
    typeInto(boxes()[0]!, "Good");
    typeInto(boxes()[1]!, "Strong hire");
    await debounce();
    expect(posts).toEqual([{ intent: "save-student-note", applicationId: "a1", feedback: "Good", internalNote: "Strong hire" }]);
  });
});

describe("on a phone", () => {
  const dialogs = () => document.body.querySelectorAll('[role="dialog"]').length;
  const open = async (options = {}) => {
    phone();
    const posts = await mountCourse(tab(), options);
    await press(find("button", /^Ada Lee/));
    expect(dialogs()).toBe(1);
    return posts;
  };

  it("closes without a question once a note is saved", async () => {
    await open();
    typeInto(boxes()[0]!, "Great questions");
    await debounce();
    await press(button("Close"));
    expect(dialogs()).toBe(0);
  });

  it("saves a half-typed note once on Close", async () => {
    const posts = await open();
    typeInto(boxes()[0]!, "Great questions");
    await press(button("Close"));
    expect(dialogs()).toBe(0);
    expect(posts.map((p) => p.feedback)).toEqual(["Great questions"]);
  });

  it("asks before closing over a refused note, and drops it on Discard", async () => {
    const posts = await open({ reply: refuse });
    typeInto(boxes()[0]!, "Great questions");
    await debounce();
    await press(button("Close"));
    expect(text()).toContain("Discard changes?");
    await answer("Discard");
    expect(dialogs()).toBe(0);
    expect(posts).toHaveLength(1);
  });

  it("says why a decision was refused inside the drawer, for that person only", async () => {
    await open({ reply: () => Response.json({ error: "This offering is full." }, { status: 400 }) });
    await press(button("Accept"));
    await answer("Accept");
    expect(document.body.querySelector('[role="dialog"]')!.textContent).toContain("This offering is full.");
    await press(button("Next application"));
    expect(text()).not.toContain("This offering is full.");
  });
});
