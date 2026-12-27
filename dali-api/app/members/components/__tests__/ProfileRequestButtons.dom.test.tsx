// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createRoutesStub } from "react-router";
import { DialogProvider } from "~/components/ui/dialog";
import { ProfileRequestButtons } from "../ProfileRequestButtons";
import { RequestHistory } from "../RequestHistory";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

type Props = Parameters<typeof ProfileRequestButtons>[0];

async function mount(overrides: Partial<Props>) {
  const props: Props = {
    isSelf: false,
    openTo: { coffeeChats: false, resumeReviews: false },
    firstName: "Ada",
    requests: { coffeeChat: { state: "open" }, resumeReview: { state: "open" }, history: [] },
    ...overrides,
  };
  const Stub = createRoutesStub([{ path: "/", Component: () => createElement(DialogProvider, null, createElement(ProfileRequestButtons, props), createElement(RequestHistory, { entries: props.requests.history, firstName: props.firstName })) }]);
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => {
    root.render(createElement(Stub, { initialEntries: ["/"] }));
  });
}

const labels = () => Array.from(container.querySelectorAll("button")).map((b) => b.textContent?.trim());

describe("ProfileRequestButtons", () => {
  it("shows only the coffee chat button when only coffee chats are on", async () => {
    await mount({ openTo: { coffeeChats: true, resumeReviews: false } });
    expect(labels()).toEqual(["Coffee chat"]);
  });

  it("shows only the resume review button when only resume reviews are on", async () => {
    await mount({ openTo: { coffeeChats: false, resumeReviews: true } });
    expect(labels()).toEqual(["Resume review"]);
  });

  it("shows both buttons when both are on", async () => {
    await mount({ openTo: { coffeeChats: true, resumeReviews: true } });
    expect(labels()).toEqual(["Coffee chat", "Resume review"]);
  });

  it("shows nothing when the person is open to neither", async () => {
    await mount({});
    expect(container.querySelectorAll("button")).toHaveLength(0);
  });

  it("shows nothing on your own profile", async () => {
    await mount({ isSelf: true, openTo: { coffeeChats: true, resumeReviews: true } });
    expect(container.querySelectorAll("button")).toHaveLength(0);
  });

  it("keeps a waiting coffee chat disabled without affecting the resume review button", async () => {
    await mount({
      openTo: { coffeeChats: true, resumeReviews: true },
      requests: { coffeeChat: { state: "waiting" }, resumeReview: { state: "open" }, history: [] },
    });
    const [coffee, resume] = Array.from(container.querySelectorAll("button"));
    expect(coffee.textContent?.trim()).toBe("Coffee chat invite sent");
    expect(coffee.disabled).toBe(true);
    expect(resume.disabled).toBe(false);
  });

  it("disables a declined kind and says when it opens again, leaving the other kind on", async () => {
    await mount({
      openTo: { coffeeChats: true, resumeReviews: true },
      requests: {
        coffeeChat: { state: "cooldown", opensAt: "2027-01-02T17:00:00Z" },
        resumeReview: { state: "open" },
        history: [],
      },
    });
    const [coffee, resume] = Array.from(container.querySelectorAll("button"));
    expect(coffee.textContent?.trim()).toBe("Coffee chat");
    expect(coffee.disabled).toBe(true);
    expect(resume.disabled).toBe(false);
    expect(container.textContent).toContain("Another coffee chat can be requested on Jan 2.");
  });

  it("hides the history section when there are no requests", async () => {
    await mount({ openTo: { coffeeChats: true, resumeReviews: false } });
    expect(container.textContent).not.toContain("Requests between you");
  });

  it("lists the history newest first with the decline reason quoted", async () => {
    await mount({
      openTo: { coffeeChats: true, resumeReviews: false },
      requests: {
        coffeeChat: { state: "open" },
        resumeReview: { state: "open" },
        history: [
          { id: "b", kind: "CoffeeChat", direction: "sent", status: "Declined", createdAt: "2026-11-30T15:00:00Z", respondedAt: "2026-12-03T15:00:00Z", declineReason: "Traveling until January" },
          { id: "a", kind: "ResumeReview", direction: "sent", status: "Accepted", createdAt: "2026-10-01T15:00:00Z", respondedAt: "2026-10-12T15:00:00Z", declineReason: null },
        ],
      },
    });
    const items = Array.from(container.querySelectorAll("li")).map((li) => li.textContent);
    expect(items[0]).toContain("Declined Dec 3");
    expect(items[0]).toContain("\u201CTraveling until January\u201D");
    expect(items[1]).toContain("Accepted Oct 12");
  });

  it("shows the history to a recipient even when the member is open to nothing, with Accept and Decline on a waiting request", async () => {
    await mount({
      requests: {
        coffeeChat: { state: "open" },
        resumeReview: { state: "open" },
        history: [
          { id: "r1", kind: "CoffeeChat", direction: "received", status: "Pending", createdAt: "2026-12-06T15:00:00Z", respondedAt: null, declineReason: null },
        ],
      },
    });
    expect(container.textContent).toContain("Coffee chat from Ada");
    expect(container.textContent).toContain("Received Dec 6, waiting");
    expect(labels()).toEqual(["Accept", "Decline"]);
  });

  it("does not offer answers on a request the viewer sent", async () => {
    await mount({
      requests: {
        coffeeChat: { state: "waiting" },
        resumeReview: { state: "open" },
        history: [
          { id: "s1", kind: "CoffeeChat", direction: "sent", status: "Pending", createdAt: "2026-12-06T15:00:00Z", respondedAt: null, declineReason: null },
        ],
      },
    });
    expect(labels()).not.toContain("Accept");
    expect(container.textContent).toContain("Sent Dec 6, waiting");
  });
});
