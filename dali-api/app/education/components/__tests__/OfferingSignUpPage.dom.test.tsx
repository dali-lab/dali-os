// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createRoutesStub } from "react-router";

vi.mock("~/hooks/useUserTimeZone", () => ({ useUserTimeZone: () => "UTC" }));

import { OfferingSignUpPage, type SignUpPageOffering } from "../OfferingSignUpPage";
import { DialogProvider } from "~/components/ui/dialog";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

const future = new Date(Date.now() + 5 * 86_400_000).toISOString();
const base: SignUpPageOffering = {
  id: "o1",
  title: "Intro to React",
  type: "Miniseries",
  status: "Published",
  coverSrc: null,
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

type Props = Parameters<typeof OfferingSignUpPage>[0];
function mount(over: Partial<Props> = {}) {
  const props: Props = {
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
    { path: "/", Component: () => createElement(DialogProvider, null, createElement(OfferingSignUpPage, props)) },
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
  it("offers sign-up for every session of an open series, with the deadline strip", () => {
    mount();
    const link = aside().querySelector('a[href="/education/o1/apply"]');
    expect(link?.textContent).toContain("Sign up for all 3 sessions");
    expect(container.textContent).toMatch(/days? left to sign up/);
    expect(container.textContent).toContain("3 sessions, one sign-up");
  });

  it("shows Signed up and Withdraw once approved, with the course hub", () => {
    mount({ myStatus: "Approved", canApply: false });
    expect(text()).toContain("Signed up");
    expect(text()).toContain("Withdraw");
    expect(aside().querySelector('a[href="/education/o1/hub"]')).not.toBeNull();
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

  it("says the person is on the waitlist", () => {
    mount({ myStatus: "Waitlisted", canApply: false });
    expect(text()).toContain("On the waitlist");
  });

  it("shows a closed sign-up button to people who don't teach it", () => {
    mount({ canApply: false, signUpsOpen: false });
    expect(text()).toContain("Sign-ups closed");
    expect(container.textContent).not.toMatch(/left to sign up/);
  });

  it("shows only Manage to an instructor once sign-ups close", () => {
    mount({ isManager: true, canApply: false, signUpsOpen: false });
    expect(text()).toContain("Manage");
    expect(text()).not.toContain("Sign-ups closed");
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
