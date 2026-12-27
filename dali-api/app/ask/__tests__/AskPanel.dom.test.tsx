// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { RouterProvider, createMemoryRouter } from "react-router";
import AskPanel, { composerPlaceholder, footerNote, resetTime, sourceMeta } from "../components/AskPanel";
import { linkCitations } from "../components/AskAnswer";
import { newTurn, type AskThread, type AskThreadState, type AskTurn } from "../thread";
import { ASK_PANEL } from "~/lib/side-panel";
import { FALLBACK_STARTERS, type StarterIndex } from "../starters";

vi.mock("~/components/activities/HuntSpot", () => ({
  HuntSpot: ({ spot, recheck }: { spot: string; recheck?: string }) => <span data-spot={spot} data-recheck={recheck} />,
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
Element.prototype.scrollIntoView ??= () => {};

let container: HTMLDivElement;
let root: Root;

function fakeThread(state: AskThreadState) {
  return {
    getState: () => state,
    subscribe: () => () => {},
    ask: vi.fn(async () => {}),
    retry: vi.fn(async () => {}),
    stop: vi.fn(),
    reset: vi.fn(),
    setPage: vi.fn(),
    busy: false,
  } as unknown as AskThread & { ask: ReturnType<typeof vi.fn>; retry: ReturnType<typeof vi.fn>; stop: ReturnType<typeof vi.fn>; reset: ReturnType<typeof vi.fn>; setPage: ReturnType<typeof vi.fn> };
}

const INDEX: StarterIndex = {
  audience: "member",
  articles: [
    {
      slug: "rooms",
      title: "Rooms",
      paths: ["/rooms"],
      questions: ["Can I book a room every week this term?", "Why can't I move a booking that started?"],
    },
  ],
  docs: [],
};

function mount(state: AskThreadState, opts: { path?: string; index?: StarterIndex | null } = {}) {
  const thread = fakeThread(state);
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  const panel = <AskPanel panel={ASK_PANEL} onClose={() => {}} thread={thread} starterIndex={opts.index === undefined ? INDEX : opts.index} />;
  const router = createMemoryRouter([{ path: "*", element: panel }], { initialEntries: [opts.path ?? "/nowhere"] });
  act(() => root.render(<RouterProvider router={router} />));
  return thread;
}

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const text = () => document.body.textContent ?? "";
const button = (label: string) =>
  [...document.body.querySelectorAll<HTMLButtonElement>("button")].find(
    (b) => b.textContent?.trim() === label || b.getAttribute("aria-label") === label,
  );
const turn = (over: Partial<AskTurn>): AskTurn => ({ ...newTurn(1, "When is the launch?"), ...over });

function type(value: string) {
  const input = document.body.querySelector<HTMLTextAreaElement>("textarea")!;
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  return input;
}

describe("AskPanel empty", () => {
  it("offers the audience's questions off any article and asks one when clicked", () => {
    const thread = mount({ turns: [], remaining: null });
    expect(text()).toContain("What do you want to know?");
    expect(document.body.querySelector('[data-empty-state-art="answer-card"]')).not.toBeNull();
    expect(text()).not.toContain("Reading:");
    expect(button("Start over")).toBeUndefined();
    const first = FALLBACK_STARTERS.member.questions[0];
    act(() => button(first)!.click());
    expect(thread.ask).toHaveBeenCalledWith(first);
    expect(document.body.querySelector("textarea")?.getAttribute("placeholder")).toBe("Ask about docs, meetings or tasks");
  });

  it("uses the role's fallback list for Core", () => {
    mount({ turns: [], remaining: null }, { index: { ...INDEX, audience: "core" } });
    expect(text()).toContain(FALLBACK_STARTERS.core.questions[0]);
  });

  it("shows the page's article as a chip, heading, questions, an also question and a matching placeholder", () => {
    const thread = mount({ turns: [], remaining: null }, { path: "/rooms" });
    expect(text()).toContain("Reading: Rooms");
    expect(text()).toContain("Questions about rooms");
    expect(text()).not.toContain("What do you want to know?");
    expect(text()).toContain("Also");
    expect(document.body.querySelector("textarea")?.getAttribute("placeholder")).toBe("Ask about rooms, or anything else");
    expect(thread.setPage).toHaveBeenCalledWith({ path: "/rooms", articleSlug: "rooms", title: "Rooms" });
    act(() => button("Why can't I move a booking that started?")!.click());
    expect(thread.ask).toHaveBeenCalledWith("Why can't I move a booking that started?");
    act(() => button(FALLBACK_STARTERS.member.also)!.click());
    expect(thread.ask).toHaveBeenLastCalledWith(FALLBACK_STARTERS.member.also);
  });

  it("tells the thread which page it is on and clears it when the panel closes", () => {
    const thread = mount({ turns: [], remaining: null }, { path: "/calendar" });
    expect(thread.setPage).toHaveBeenCalledWith({ path: "/calendar" });
    act(() => root.unmount());
    expect(thread.setPage).toHaveBeenLastCalledWith(null);
    root = createRoot(container);
  });

  it("builds the placeholder from the topic, or a follow-up once there are turns", () => {
    expect(composerPlaceholder(false, { topic: "rooms" })).toBe("Ask about rooms, or anything else");
    expect(composerPlaceholder(false, { topic: null })).toBe("Ask about docs, meetings or tasks");
    expect(composerPlaceholder(true, { topic: "rooms" })).toBe("Ask a follow-up");
  });

  it("has no full page link, since Ask isn't a page", () => {
    mount({ turns: [], remaining: null });
    expect(document.body.querySelector('a[aria-label="Open full page"]')).toBeNull();
  });

  it("sends with Enter and keeps Shift+Enter for a new line", () => {
    const thread = mount({ turns: [], remaining: null });
    const input = type("Who runs the design team?");
    act(() => {
      input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", shiftKey: true, bubbles: true }));
    });
    expect(thread.ask).not.toHaveBeenCalled();
    act(() => {
      input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    });
    expect(thread.ask).toHaveBeenCalledWith("Who runs the design team?");
    expect(input.value).toBe("");
  });

  it("keeps the send button off until there's text", () => {
    mount({ turns: [], remaining: null });
    expect(button("Ask")!.disabled).toBe(true);
    type("x");
    expect(button("Ask")!.disabled).toBe(false);
  });
});

describe("AskPanel turns", () => {
  it("shows the answer with linked citations and the cited sources", () => {
    mount({
      turns: [
        turn({
          status: "done",
          steps: [{ label: "Searching", done: true }],
          text: "It moved to **May 4** [1]. See https://evil.example/x ![x](https://evil.example/p.png)",
          answer: "It moved to **May 4** [1].",
          sources: [
            { kind: "document", title: "Kickoff notes", url: "/documents/p1", date: "2026-10-30T12:00:00Z", ref: "s1", n: 1 },
          ],
        }),
      ],
      remaining: 20,
    });
    expect(text()).toContain("When is the launch?");
    expect(text()).toContain("Searching");
    const cite = [...document.body.querySelectorAll("a")].find((a) => a.textContent === "[1]")!;
    expect(cite.getAttribute("href")).toBe("/documents/p1");
    const sourceRow = [...document.body.querySelectorAll("a")].find((a) => a.textContent?.includes("Kickoff notes"))!;
    expect(sourceRow.getAttribute("href")).toBe("/documents/p1");
    expect(document.body.querySelector('a[href^="https://"]')).toBeNull();
    expect(document.body.querySelector("img")).toBeNull();
    expect(button("Start over")).toBeTruthy();
  });

  it("starts over", () => {
    const thread = mount({ turns: [turn({ status: "done", text: "ok", answer: "ok" })], remaining: null });
    act(() => button("Start over")!.click());
    expect(thread.reset).toHaveBeenCalled();
  });

  it("shows live steps and a Stop button while thinking", () => {
    const thread = mount({
      turns: [turn({ status: "running", steps: [{ label: "Checking your tasks", done: false }] })],
      remaining: null,
    });
    expect(text()).toContain("Checking your tasks");
    expect(button("Ask")).toBeUndefined();
    act(() => button("Stop")!.click());
    expect(thread.stop).toHaveBeenCalled();
  });

  it("offers Try again on an error", () => {
    const thread = mount({ turns: [turn({ status: "error", error: "Something went wrong." })], remaining: null });
    expect(document.body.querySelector('[role="alert"]')?.textContent).toContain("Something went wrong.");
    act(() => button("Try again")!.click());
    expect(thread.retry).toHaveBeenCalledWith(1);
  });

  it("explains the daily limit and turns the field off until it resets", () => {
    const retryAt = Date.now() + 3_600_000;
    mount({ turns: [turn({ status: "limited", retryAt })], remaining: 0 });
    expect(text()).toContain("You've used today's questions");
    expect(text()).toContain(`You can ask again after ${resetTime(retryAt)}`);
    expect(document.body.querySelector("textarea")!.disabled).toBe(true);
  });

  it("says when a turn was stopped", () => {
    mount({ turns: [turn({ status: "stopped" })], remaining: null });
    expect(text()).toContain("Stopped.");
  });
});

describe("footerNote", () => {
  it("is just the AI note until few questions are left", () => {
    for (const remaining of [null, 49, 6, 0]) {
      expect(footerNote(remaining)).toEqual({ count: null, note: "Written by AI from DALI docs, meetings and tasks." });
    }
  });

  it("adds the count at five or fewer", () => {
    expect(footerNote(5).count).toBe("5 questions left today.");
    expect(footerNote(1).count).toBe("1 question left today.");
  });

  it("never names the daily total in the panel", () => {
    mount({ turns: [], remaining: 50 });
    expect(text()).not.toMatch(/50/);
  });
});

describe("sourceMeta", () => {
  it("labels the kind, with a due date for tasks", () => {
    expect(sourceMeta({ kind: "document", date: null }, "America/New_York")).toBe("Document");
    expect(sourceMeta({ kind: "transcript", date: "2026-10-30T12:00:00Z" }, "America/New_York")).toMatch(/^Transcript · /);
    expect(sourceMeta({ kind: "task", date: "2026-11-21T00:00:00Z" }, "America/New_York")).toMatch(/^Task · due Nov 21/);
  });

  it("dates a meeting in the reader's time zone", () => {
    expect(sourceMeta({ kind: "meeting", date: "2026-12-28T00:30:00Z" }, "Asia/Seoul")).toMatch(/^Meeting · Dec 28/);
    expect(sourceMeta({ kind: "meeting", date: "2026-12-28T00:30:00Z" }, "America/New_York")).toMatch(/^Meeting · Dec 27/);
  });
});

describe("linkCitations", () => {
  it("turns markers into citation links and leaves existing links alone", () => {
    expect(linkCitations("A [1] and B [2][3]. [c](x)")).toBe(
      "A [1](#ask-cite-1) and B [2](#ask-cite-2)[3](#ask-cite-3). [c](x)",
    );
  });
});

describe("the scavenger hunt spot", () => {
  it("sits under the answer and checks again when the answer finishes", () => {
    mount({ turns: [turn({ status: "done", text: "Friday", answer: "Friday" })], remaining: null });
    const spot = document.body.querySelector("[data-spot='ask-dali']");
    expect(spot?.getAttribute("data-recheck")).toBe("done");
    const answer = document.body.querySelector("section[aria-busy]")!;
    expect(answer.compareDocumentPosition(spot!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("is there before a first question, for a member who already asked one", () => {
    mount({ turns: [], remaining: null });
    expect(document.body.querySelector("[data-spot='ask-dali']")).not.toBeNull();
  });
});
