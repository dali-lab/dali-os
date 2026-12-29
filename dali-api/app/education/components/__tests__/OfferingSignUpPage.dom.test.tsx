// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createRoutesStub } from "react-router";

vi.mock("~/hooks/useUserTimeZone", () => ({ useUserTimeZone: () => "UTC" }));

import { OfferingSignUpPage, type SignUpPageOffering } from "../OfferingSignUpPage";
import { DialogProvider } from "~/components/ui/dialog";

vi.setSystemTime(new Date("2026-12-25T17:00:00Z"));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

const future = new Date(Date.now() + 5 * 86_400_000).toISOString();
const base: SignUpPageOffering = {
  id: "o1",
  title: "Intro to React",
  type: "Miniseries",
  status: "Published",
  photos: [],
  registrationClosesAt: future,
  sessions: [1, 2, 3].map((n) => ({
    id: `s${n}`,
    sequence: n,
    title: `Session ${n}`,
    datetime: `2027-01-${10 + n}T23:00:00Z`,
    endsAt: `2027-01-${11 + n}T00:30:00Z`,
    location: "DALI Lab",
  })),
  instructors: [{ userId: "i1", name: "Ada Lovelace", photoUrl: null }],
};

const header = {
  id: "o1",
  title: "Intro to React",
  type: "Miniseries",
  status: "Published",
  iconEmoji: null,
  coverSrc: null,
  capacity: 20,
  approvedCount: 5,
  closedOutAt: null,
  registrationOpensAt: "2026-12-01T15:00:00Z",
  registrationClosesAt: future,
  endsAt: null,
  sessions: base.sessions,
  certificate: "80% of sessions",
  sessionsForCertificate: 3,
} as unknown as Props["course"];

type Props = Parameters<typeof OfferingSignUpPage>[0];
function mount(over: Partial<Props> = {}, action?: () => Promise<Response>) {
  const props: Props = {
    course: header,
    offering: base,
    descriptionHtml: "",
    myStatus: null,
    isManager: false,
    canApply: true,
    signUpsOpen: true,
    base: "/education",
    ...over,
  };
  const Stub = createRoutesStub([
    {
      path: "/",
      Component: () => createElement(DialogProvider, null, createElement(OfferingSignUpPage, props)),
      action,
    },
  ]);
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => root.render(createElement(Stub, { initialEntries: ["/"] })));
}

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const aside = () => container.querySelector("aside")!;
const text = () => aside().textContent ?? "";

describe("OfferingSignUpPage", () => {
  it("offers one sign-up for every session, with the deadline and the seats, and no certificate line", () => {
    mount();
    const link = aside().querySelector('a[href="/education/o1/apply"]');
    expect(link?.textContent).toBe("Sign up");
    expect(text()).toContain("One sign-up covers every session.");
    expect(text()).toMatch(/days? left to sign up/);
    expect(text()).toContain("15 of 20 left");
    expect(text()).not.toContain("Certificate");
    expect(text()).not.toContain("80% of sessions");
    expect(container.textContent).toContain("Mon, Jan 11");
    const rows = Array.from(container.querySelectorAll("ol li")).map((li) => li.textContent);
    expect(rows[0]).toContain("Mon, Jan 11");
    expect(rows[0]).toContain("6:00 – 7:30 PM ET");
  });

  it("offers the waitlist when every seat is filled", () => {
    mount({ course: { ...header, approvedCount: 20 } });
    expect(text()).toContain("Full, with a waitlist");
    expect(aside().querySelector('a[href="/education/o1/apply"]')?.textContent).toBe("Join the waitlist");
  });

  it("shows no review note under Apply when a reviewed course has seats", () => {
    mount({ offering: { ...base, requiresReview: true } });
    expect(aside().querySelector('a[href="/education/o1/apply"]')?.textContent).toBe("Apply");
    expect(text()).not.toContain("An instructor reads each application");
    expect(text()).not.toContain("You hear back either way");
  });

  it("offers an application, not a waitlist, when a reviewed course is full", () => {
    mount({ offering: { ...base, requiresReview: true }, course: { ...header, approvedCount: 20 } });
    expect(aside().querySelector('a[href="/education/o1/apply"]')?.textContent).toBe("Apply");
    expect(text()).toContain("SeatsFull");
    expect(text()).not.toContain("with a waitlist");
    expect(text()).not.toContain("if a seat opens");
    expect(text()).toContain("An instructor reads each application and can add you to the waitlist.");
  });

  it("offers Read more once a late image makes the description too tall", () => {
    const observers = new Set<() => void>();
    const resized = () => observers.forEach((run) => run());
    let height = 200;
    vi.stubGlobal("ResizeObserver", class {
      constructor(private run: () => void) {}
      observe() { observers.add(this.run); }
      disconnect() { observers.delete(this.run); }
    });
    const heights = [
      vi.spyOn(HTMLElement.prototype, "scrollHeight", "get").mockImplementation(() => height),
      vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockImplementation(function (this: HTMLElement) {
        return this.className.includes("max-h-80") ? Math.min(height, 320) : height;
      }),
    ];
    const button = (label: string) => [...container.querySelectorAll("button")].find((b) => b.textContent === label);
    mount({ descriptionHtml: "<p>Hello</p><img src='x.png' alt=''>" });
    expect(button("Read more")).toBeUndefined();
    height = 700;
    act(resized);
    act(() => button("Read more")!.click());
    act(resized);
    act(() => button("Show less")!.click());
    expect(button("Read more")).toBeDefined();
    heights.forEach((h) => h.mockRestore());
    vi.unstubAllGlobals();
  });

  it("says someone is enrolled and lets them withdraw", () => {
    mount({ myStatus: "Approved", canApply: false });
    expect(text()).toContain("You're enrolled");
    expect(text()).toContain("Withdraw");
  });

  it("tells an enrolled student to contact the instructor once the course has started", () => {
    const started = { ...base, sessions: [{ ...base.sessions[0]!, datetime: "2026-01-05T15:00:00Z", endsAt: "2026-01-05T16:00:00Z" }, ...base.sessions.slice(1)] };
    mount({ offering: started, myStatus: "Approved", canApply: false });
    expect(text()).toContain("Contact the instructor to drop this course.");
    expect(aside().querySelector("button[type=submit]")).toBeNull();
  });

  it("still lets a waitlisted student withdraw after the course has started", () => {
    const started = { ...base, sessions: [{ ...base.sessions[0]!, datetime: "2026-01-05T15:00:00Z", endsAt: "2026-01-05T16:00:00Z" }] };
    mount({ offering: started, myStatus: "Waitlisted", canApply: false });
    expect(text()).toContain("Withdraw");
  });

  it("says the person is on the waitlist, with their place in line", () => {
    mount({ myStatus: "Waitlisted", myWaitlistRank: 3, canApply: false });
    expect(text()).toContain("You're number 3 on the waitlist");
  });

  it("tells a rejected applicant their sign-up wasn't accepted while sign-up is still open", () => {
    mount({ myStatus: "Rejected", canApply: false, signUpsOpen: true });
    expect(text()).toContain("Your sign-up wasn't accepted");
    expect(text()).not.toContain("Sign-up is closed");
    expect(text()).not.toContain("Withdraw");
  });

  it("shows a pending application as in review with an edit link", () => {
    mount({ myStatus: "Submitted", offering: { ...base, requiresReview: true } });
    expect(text()).toContain("In review");
    expect(aside().querySelector('a[href="/education/o1/apply"]')?.textContent).toContain("Edit application");
  });

  it("says a withdrawn person can sign up again while open", () => {
    mount({ myStatus: "Withdrawn" });
    expect(text()).toContain("You withdrew");
    expect(aside().querySelector('a[href="/education/o1/apply"]')).not.toBeNull();
  });

  it("says Apply for offerings that need review", () => {
    mount({ offering: { ...base, requiresReview: true } });
    expect(aside().querySelector('a[href="/education/o1/apply"]')?.textContent).toBe("Apply");
    expect(container.textContent).toMatch(/left to apply/);
  });

  it("says when sign-up opens for a course that isn't open yet", () => {
    mount({ canApply: false, signUpsOpen: false, opensAt: "2027-03-03T15:00:00Z" });
    expect(text()).toContain("Sign-up opens Mar 3");
    expect(text()).not.toContain("Sign-up is closed");
  });

  it("shows the last day with hours left and the closing time", () => {
    const now = "2026-12-19T10:00:00Z";
    mount({ now, offering: { ...base, registrationClosesAt: "2026-12-19T17:30:00Z" } });
    expect(container.textContent).toContain("Last day to sign up, 7 hours left");
    expect(container.textContent).toContain("Closes Sat, Dec 19, 12:30 PM ET");
  });

  it("confirms before withdrawing, then shows the server's error", async () => {
    const action = vi.fn(async () => Response.json({ error: "Too late to withdraw" }, { status: 400 }));
    mount({ myStatus: "Approved", canApply: false }, action);
    const withdraw = [...aside().querySelectorAll("button")].find((b) => b.textContent === "Withdraw")!;
    await act(async () => withdraw.click());
    expect(action).not.toHaveBeenCalled();
    const confirmBtn = [...document.body.querySelectorAll("button")].find(
      (b) => b.textContent === "Withdraw" && !aside().contains(b),
    )!;
    await act(async () => confirmBtn.click());
    await act(async () => {});
    expect(action).toHaveBeenCalledTimes(1);
    expect(text()).toContain("Too late to withdraw");
  });

  it("says sign-up is closed and offers no way in", () => {
    mount({ canApply: false, signUpsOpen: false });
    expect(text()).toContain("Sign-up is closed");
    expect(container.textContent).not.toMatch(/left to sign up/);
    expect(aside().querySelector("a")).toBeNull();
  });

  it("uses portal links on the portal", () => {
    mount({ base: "/portal/education" });
    expect(aside().querySelector('a[href="/portal/education/o1/apply"]')).not.toBeNull();
  });

  it("hides the photo gallery when there are no photos, and shows it when there are", () => {
    mount();
    expect(container.textContent).not.toContain("Posters and photos");
    act(() => root.unmount());
    container.remove();
    mount({ offering: { ...base, photos: [{ key: "k", src: "https://x/p.png" }] } });
    expect(container.textContent).toContain("Posters and photos");
  });
});
